// ============================================================
//  backend/scripts/lib/servicios-windows.js — servicios nativos (winsw)
//
//  Registra UN servicio REAL de Windows (arranque automático, invisible y
//  con reinicio ante caída) que ejecuta el servidor IBIZA completo
//  (`ibizi-runner.exe --server`: API 4000 + menú QR 8092 en el mismo
//  proceso). Antes eran dos servicios winsw en paralelo.
//
//  ¿Por qué no `node-windows` directamente? node-windows genera un XML que
//  ejecuta `node <script>` usando el Node instalado, y extrae su winsw.exe
//  desde node_modules; dentro de un .exe empaquetado con pkg esa carpeta es
//  un snapshot de solo lectura y en la máquina del cliente no hay Node.
//
//  Se replica el MECANISMO que usa node-windows (probado en producción):
//  un wrapper winsw.exe renombrado al id del servicio + su XML hermano,
//  y se registra con `winsw.exe install`.
//
//    <dataDir>/servicios/<Servicio>/<Servicio>.xml
//    <dataDir>/servicios/<Servicio>/<servicio>.exe         ← winsw
//    <dataDir>/servicios/<Servicio>/<servicio>.exe.config
//
//  El arranque automático y el reinicio ante caída NO se dejan al XML: se
//  fijan además con `sc.exe config ... start= auto` y `sc.exe failure ...`
//  (el mecanismo propio de Windows, que no depende del parseo del XML).
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ID_VALIDO = /^[A-Za-z0-9_]+$/;

function escapar(valor) {
    return String(valor)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Nombre del wrapper winsw para un servicio (misma convención que node-windows).
function nombreWrapper(nombre) {
    return `${nombre.replace(/[^\w]/gi, '').toLowerCase()}.exe`;
}

// El orden de los elementos es el que exige el XSD de winsw y el que produce
// node-windows: id, name, description, executable, argument*, logmode, logpath,
// stoptimeout, onfailure, resetfailure, depend*, env*, workingdirectory.
function generarXml(datos) {
    const {
        id,
        nombre,
        descripcion,
        ejecutable,
        argumentos = [],
        env = {},
        logDir,
        workingDirectory,
    } = datos;

    const x = [];
    x.push(`\t<id>${escapar(id)}</id>`);
    x.push(`\t<name>${escapar(nombre)}</name>`);
    x.push(`\t<description>${escapar(descripcion)}</description>`);
    x.push(`\t<executable>${escapar(ejecutable)}</executable>`);
    for (const a of argumentos) x.push(`\t<argument>${escapar(a)}</argument>`);
    x.push('\t<logmode>rotate</logmode>');
    if (logDir) x.push(`\t<logpath>${escapar(logDir)}</logpath>`);
    x.push('\t<stoptimeout>15 sec</stoptimeout>');
    x.push('\t<onfailure action="restart" delay="10 sec"/>');
    x.push('\t<resetfailure>1 hour</resetfailure>');
    for (const [clave, valor] of Object.entries(env)) {
        x.push(`\t<env name="${escapar(clave)}" value="${escapar(valor)}"/>`);
    }
    if (workingDirectory) x.push(`\t<workingdirectory>${escapar(workingDirectory)}</workingdirectory>`);

    return `<?xml version="1.0" encoding="UTF-8"?>\r\n<service>\r\n${x.join('\r\n')}\r\n</service>\r\n`;
}

// Ejecuta un comando de Windows capturando la salida y sin abrir ventanas.
function ejecutar(comando) {
    const r = spawnSync(comando, { shell: true, encoding: 'utf8', windowsHide: true });
    return {
        ok: !r.error && r.status === 0,
        codigo: r.status,
        salida: `${r.stdout || ''}${r.stderr || ''}`.trim(),
        error: r.error,
    };
}

// Espera bloqueante sin consumir CPU (proceso corto de instalación).
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Busca winsw.exe: primero en la carpeta «bin» que deja el instalador junto
// al .exe y, si no está, en node_modules (así `npm run service:install`
// funciona desde el repo, sin copiar nada a mano).
function buscarWinsw(winswDir) {
    const candidatos = [
        path.join(winswDir, 'winsw.exe'),
        path.resolve(__dirname, '..', '..', 'node_modules', 'node-windows', 'bin', 'winsw', 'winsw.exe'),
    ];
    return candidatos.find((c) => fs.existsSync(c)) || null;
}

function copiarWrapper(winswDir, destino) {
    const exe = buscarWinsw(winswDir);
    if (!exe) {
        throw new Error(
            `No se encontró el wrapper de servicios (winsw.exe) en ${winswDir}.\n` +
            '  El instalador debe copiarlo en la carpeta «bin» junto al ejecutable.\n' +
            '  En desarrollo:  cd backend && npm install'
        );
    }
    fs.copyFileSync(exe, destino);
    const conf = `${exe}.config`;
    if (fs.existsSync(conf)) fs.copyFileSync(conf, `${destino}.config`);
}

// ─── Paso 1: dejar los archivos listos (no toca el registro de Windows) ──
// Está separado a propósito: es la parte verificable sin permisos de
// administrador y sin ensuciar el SCM.
function prepararServicio(def, { dataDir, winswDir }) {
    const { nombre } = def;
    if (!ID_VALIDO.test(nombre)) throw new Error(`Nombre de servicio inválido: "${nombre}"`);
    if (!fs.existsSync(def.ejecutable)) {
        throw new Error(`No existe el ejecutable del servicio ${nombre}: ${def.ejecutable}`);
    }

    const dir = path.join(dataDir, 'servicios', nombre);
    const logDir = path.join(dataDir, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(logDir, { recursive: true });

    // El XML y el wrapper deben llamarse igual que el id del servicio: es la
    // convención con la que winsw encuentra su configuración al arrancar.
    fs.writeFileSync(path.join(dir, `${nombre}.xml`), generarXml({ ...def, id: nombre, logDir }), 'utf8');
    const wrapper = path.join(dir, nombreWrapper(nombre));
    copiarWrapper(winswDir, wrapper);

    return { dir, wrapper, xml: path.join(dir, `${nombre}.xml`) };
}

// ─── Paso 2: registrar, arrancar y dejar el reinicio configurado ─────────
function instalarServicio(def, { dataDir, winswDir }) {
    const { nombre } = def;
    const { wrapper } = prepararServicio(def, { dataDir, winswDir });

    // Idempotente: si ya estaba registrado se retira antes de reinstalar, así
    // una actualización del .exe no falla con "el servicio ya existe".
    ejecutar(`"${wrapper}" stop`);
    ejecutar(`"${wrapper}" uninstall`);
    dormir(700);   // el SCM tarda un instante en liberar el nombre

    const instalacion = ejecutar(`"${wrapper}" install`);
    if (!instalacion.ok) {
        return {
            ok: false,
            nombre,
            mensaje: `no se pudo registrar (¿permisos de administrador?)\n${instalacion.salida}`,
        };
    }

    // Arranque automático con Windows + reinicio ante caída, por el camino
    // oficial del propio Windows (independiente del XML de winsw).
    ejecutar(`sc config "${nombre}" start= auto`);
    ejecutar(`sc failure "${nombre}" reset= 86400 actions= restart/5000/restart/5000/restart/5000`);

    dormir(1500);  // el SCM necesita un momento antes de aceptar `start`
    const arranque = ejecutar(`"${wrapper}" start`);
    if (!arranque.ok && !/already running/i.test(arranque.salida)) {
        return { ok: false, nombre, mensaje: `registrado pero no arrancó\n${arranque.salida}` };
    }

    return { ok: true, nombre, mensaje: 'instalado y en ejecución' };
}

// Detiene y elimina un servicio (si existe).
function desinstalarServicio(nombre, { dataDir }) {
    const dir = path.join(dataDir, 'servicios', nombre);
    const wrapper = path.join(dir, nombreWrapper(nombre));

    if (!fs.existsSync(wrapper)) {
        return { ok: true, nombre, mensaje: 'no estaba instalado' };
    }

    ejecutar(`"${wrapper}" stop`);
    const r = ejecutar(`"${wrapper}" uninstall`);
    try {
        fs.rmSync(dir, { recursive: true, force: true });
    } catch {
        /* el servicio ya está dado de baja aunque la carpeta no se borre */
    }
    return { ok: true, nombre, mensaje: r.ok ? 'eliminado' : `eliminado con avisos: ${r.salida}` };
}

module.exports = {
    generarXml,
    prepararServicio,
    instalarServicio,
    desinstalarServicio,
    nombreWrapper,
    ejecutar,
};
