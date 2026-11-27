// ============================================================
//  backend/scripts/lib/cloudflared.js — túnel de Cloudflare
//
//  Publica la API local (puerto 4000) en internet con HTTPS para que el
//  menú del cliente, servido desde Firebase Hosting, pueda pedir su
//  comanda. El menú NO necesita puertos abiertos en el router: el túnel
//  sale del local (conexión saliente) y Cloudflare le pone el HTTPS.
//
//  Se registra `cloudflared` como SERVICIO de Windows (arranca con el
//  equipo y se reinicia solo), exactamente como pide la operación:
//
//      cloudflared service install <TOKEN>
//
//  El TOKEN se saca del panel de Cloudflare Zero Trust
//  (Networks → Tunnels → el túnel → «Install connector») y ya lleva
//  dentro el identificador del túnel: no hay que pegar credenciales.json.
//
//  Todo Node puro (fs + child_process), sin dependencias externas: tiene
//  que funcionar dentro del .exe compilado con @yao-pkg/pkg.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ES_WINDOWS = process.platform === 'win32';

// Nombre del servicio de Windows que crea `cloudflared service install`.
const SERVICIO = 'cloudflared';

// URL que cloudflared imprime al abrirse un túnel rápido (sin token).
const RE_TRYCLOUDFLARE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

// Ejecuta un comando capturando salida, sin abrir ventanas.
function ejecutar(comando) {
    const r = spawnSync(comando, { shell: true, encoding: 'utf8', windowsHide: true });
    return {
        ok: !r.error && r.status === 0,
        codigo: r.status,
        salida: `${r.stdout || ''}${r.stderr || ''}`.trim(),
        error: r.error,
    };
}

// ─── Localizar el ejecutable ─────────────────────────────────
// Orden: carpeta «bin» que deja el instalador junto al .exe → PATH →
// ubicaciones típicas de una instalación manual. Devuelve la ruta o null.
function buscarCloudflared({ dirInstalacion, binDir } = {}) {
    const candidatos = [
        binDir && path.join(binDir, 'cloudflared.exe'),
        dirInstalacion && path.join(dirInstalacion, 'bin', 'cloudflared.exe'),
        dirInstalacion && path.join(dirInstalacion, 'cloudflared.exe'),
        process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'cloudflared', 'cloudflared.exe'),
        process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'cloudflared', 'cloudflared.exe'),
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'cloudflared', 'cloudflared.exe'),
    ].filter(Boolean);

    const enDisco = candidatos.find((c) => fs.existsSync(c));
    if (enDisco) return enDisco;

    const enPath = ejecutar('where cloudflared');
    if (enPath.ok) {
        const primera = enPath.salida.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
        if (primera && fs.existsSync(primera)) return primera;
    }
    return null;
}

// Versión instalada («2024.x.y»), o null si no se puede consultar.
function version(cloudflared) {
    const r = ejecutar(`"${cloudflared}" --version`);
    const m = /cloudflared version (\S+)/i.exec(r.salida) || /^(\d+\.\d+\.\S+)/.exec(r.salida);
    return m ? m[1] : null;
}

// ─── Estado del servicio ─────────────────────────────────────
// Se consulta el registro (mismo mecanismo que el instalador de Inno) y
// `sc query` para saber si además está corriendo.
function servicioEstado() {
    if (!ES_WINDOWS) return { instalado: false, corriendo: false, detalle: 'solo aplica a Windows' };

    const enRegistro = ejecutar(`reg query "HKLM\\SYSTEM\\CurrentControlSet\\Services\\${SERVICIO}"`);
    const instalado = enRegistro.ok;

    let corriendo = false;
    if (instalado) {
        const query = ejecutar(`sc query ${SERVICIO}`);
        corriendo = /STATE\s*:\s*\d+\s+RUNNING/i.test(query.salida);
    }
    return { instalado, corriendo, detalle: instalado ? (corriendo ? 'en ejecución' : 'detenido') : 'no instalado' };
}

// ─── Instalación como servicio ───────────────────────────────
// `cloudflared service install <TOKEN>` crea el servicio y lo arranca.
// Necesita Administrador: si no lo hay, Windows devuelve un error de
// elevación y se lo contamos al usuario con el comando exacto para
// repetirlo en una consola elevada.
function instalarServicio({ token, cloudflared, log } = {}) {
    const avisar = (texto) => (log ? log.escribir(texto) : console.error(texto));

    if (!ES_WINDOWS) return { ok: false, mensaje: 'solo aplica a Windows' };

    const limpio = String(token ?? '').trim();
    if (!limpio) return { ok: false, mensaje: 'falta el TOKEN del túnel (panel de Cloudflare)' };

    const exe = cloudflared || buscarCloudflared();
    if (!exe) {
        return {
            ok: false,
            mensaje: 'no se encontró cloudflared.exe.\n' +
                '   Descárgalo en la laptop del cliente:\n' +
                '   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/\n' +
                '   y cópialo en C:\\Program Files\\IbiziServer\\bin\\cloudflared.exe',
        };
    }

    // Si ya estaba instalado se reinstala: sirve para ROTAR el token, que es
    // el caso normal cuando se cambia el túnel.
    const r = ejecutar(`"${exe}" service install ${limpio}`);
    if (!r.ok) {
        const elevacion = /denied|elevat|administrator|5\b/i.test(r.salida);
        avisar(`✗ cloudflared service install falló: ${r.salida || r.error?.message}`);
        return {
            ok: false,
            mensaje: elevacion
                ? 'Windows rechazó la instalación: hay que ejecutarlo COMO ADMINISTRADOR'
                : `cloudflared devolvió un error: ${r.salida || 'sin salida'}`,
        };
    }

    const estado = servicioEstado();
    return {
        ok: true,
        mensaje: `servicio «${SERVICIO}» ${estado.corriendo ? 'instalado y en ejecución' : 'instalado'}`,
        estado,
    };
}

// Detiene y desinstala el servicio (el túnel deja de publicar la API).
function quitarServicio({ cloudflared, log } = {}) {
    const avisar = (texto) => (log ? log.escribir(texto) : console.error(texto));
    if (!ES_WINDOWS) return { ok: false, mensaje: 'solo aplica a Windows' };

    const exe = cloudflared || buscarCloudflared();
    if (!exe) return { ok: false, mensaje: 'no se encontró cloudflared.exe' };

    ejecutar(`sc stop ${SERVICIO}`);
    const r = ejecutar(`"${exe}" service uninstall`);
    if (!r.ok) {
        avisar(`✗ cloudflared service uninstall falló: ${r.salida || r.error?.message}`);
        return { ok: false, mensaje: r.salida || 'no se pudo desinstalar el servicio' };
    }
    return { ok: true, mensaje: 'servicio del túnel retirado' };
}

// ─── Túnel rápido (diagnóstico, sin token) ───────────────────
// Abre un túnel TEMPORAL a `http://localhost:<puerto>` con una URL
// aleatoria `*.trycloudflare.com` que se imprime en la salida. Sirve para
// probar el menú publicado en Firebase antes de tener el túnel con nombre.
// Devuelve el proceso hijo (el llamante decide cuándo cortarlo).
function iniciarTunelRapido({ puerto = 4000, cloudflared, onUrl, log } = {}) {
    const exe = cloudflared || buscarCloudflared();
    if (!exe) return { ok: false, mensaje: 'no se encontró cloudflared.exe' };

    const hijo = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${puerto}`], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
    });

    const leer = (buf) => {
        const texto = buf.toString();
        const m = RE_TRYCLOUDFLARE.exec(texto);
        if (m) {
            if (onUrl) onUrl(m[0]);
            else console.log(`\n✅ URL pública del túnel: ${m[0]}`);
            if (log) log.escribir(`· túnel rápido activo en ${m[0]} (puerto ${puerto})`);
        }
    };
    hijo.stdout.on('data', leer);
    hijo.stderr.on('data', leer);

    return { ok: true, proceso: hijo, ruta: exe };
}

module.exports = {
    SERVICIO,
    ES_WINDOWS,
    RE_TRYCLOUDFLARE,
    buscarCloudflared,
    version,
    servicioEstado,
    instalarServicio,
    quitarServicio,
    iniciarTunelRapido,
    ejecutar,
    dirDescarga: () => path.join(os.tmpdir(), 'ibizi-cloudflared'),
};
