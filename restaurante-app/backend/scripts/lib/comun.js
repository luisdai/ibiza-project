// ============================================================
//  backend/scripts/lib/comun.js — utilidades de los scripts
//
//  Lo comparten los scripts de despliegue de la raíz
//  (`scripts/setup-network.js`, `scripts/build-production.js`) y el
//  instalador del cliente (`backend/scripts/setup-client-laptop.js`):
//
//    · Detección de la IP local de la máquina (os.networkInterfaces()).
//    · Lectura/escritura idempotente de claves en un `.env`.
//    · Bloques autogenerados dentro de archivos de configuración JS.
//    · Ejecución de comandos multiplataforma (Windows / Linux / macOS).
//
//  Vive DENTRO de backend/ a propósito: así @yao-pkg/pkg lo incluye en el
//  ejecutable (los archivos fuera del paquete no entran en el snapshot).
//
//  Todo es código Node puro: sin dependencias externas.
// ============================================================
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ES_WINDOWS = process.platform === 'win32';

const RAIZ_BACKEND = path.resolve(__dirname, '..', '..');  // backend/
const RAIZ = path.resolve(RAIZ_BACKEND, '..');             // restaurante-app/
const ENV_BACKEND = path.join(RAIZ_BACKEND, '.env');
const CONFIG_QR = path.join(RAIZ, 'web-qr-client', 'src', 'config.js');
const CONFIG_TABLET = path.join(RAIZ, 'frontend-tablet', 'src', 'config.js');

// Marcas del bloque autogenerado (mismo formato en todos los archivos).
const MARCA_INICIO = '// >>> setup-network (autogenerado — no editar a mano) >>>';
const MARCA_FIN = '// <<< setup-network (autogenerado) <<<';

const PUERTO_BACKEND = 4000;
const PUERTO_QR_DEFECTO = 8092;

// ─── IP local ────────────────────────────────────────────────
const RE_IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

function esIpv4Valida(ip) {
    const texto = String(ip ?? '').trim();
    if (!RE_IPV4.test(texto)) return false;
    return texto.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255);
}

// Devuelve { nombre, ip } de la interfaz no interna más probable, o null.
// Wi-Fi/Ethernet van primero: los adaptadores virtuales (Docker, VirtualBox,
// WSL) suelen tener IPs 172.x/192.168.x y romperían el QR si se eligen.
function detectarIpLocal() {
    const candidatas = [];
    for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
        for (const dir of lista || []) {
            if (dir.family !== 'IPv4' || dir.internal) continue;
            if (!esIpv4Valida(dir.address)) continue;
            candidatas.push({ nombre, ip: dir.address });
        }
    }

    const prioridad = (n) => (/wi-?fi|wlan|ethernet|eth\d*|en\d/i.test(n) ? 0 : 1);
    candidatas.sort((a, b) => prioridad(a.nombre) - prioridad(b.nombre));
    return candidatas[0] || null;
}

// ─── .env: leer / escribir claves sin tocar el resto ─────────
function leerArchivo(archivo) {
    try {
        return fs.readFileSync(archivo, 'utf8');
    } catch {
        return '';
    }
}

// Convierte el contenido de un .env en un objeto { CLAVE: valor }.
function parseEnv(contenido) {
    const salida = {};
    for (const linea of String(contenido ?? '').split(/\r?\n/)) {
        const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(linea);
        if (!m) continue;
        salida[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
    return salida;
}

// Añade o reemplaza claves conservando comentarios y orden del resto.
function upsertEnv(contenido, pares) {
    const lineas = String(contenido ?? '').split(/\r?\n/);

    for (const [clave, valor] of Object.entries(pares)) {
        if (valor === undefined || valor === null) continue;
        const re = new RegExp(`^\\s*${clave}\\s*=`);
        const idx = lineas.findIndex((l) => re.test(l));
        const texto = `${clave}=${valor}`;
        if (idx >= 0) {
            lineas[idx] = texto;
        } else {
            while (lineas.length && lineas[lineas.length - 1].trim() === '') lineas.pop();
            lineas.push(texto);
        }
    }

    return `${lineas.join('\n').replace(/\n+$/, '')}\n`;
}

function actualizarEnv(archivo, pares) {
    const contenido = upsertEnv(leerArchivo(archivo), pares);
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    fs.writeFileSync(archivo, contenido, 'utf8');
    return contenido;
}

// ─── Bloque autogenerado dentro de un archivo JS ─────────────
function escaparRegex(texto) {
    return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Reemplaza (o añade al final) el bloque delimitado por las marcas.
// Es idempotente: correrlo dos veces no duplica nada.
function actualizarBloque(archivo, codigo) {
    const contenido = leerArchivo(archivo);
    if (!contenido) return null;

    const bloque = `${MARCA_INICIO}\n${codigo.trimEnd()}\n${MARCA_FIN}`;
    const re = new RegExp(`${escaparRegex(MARCA_INICIO)}[\\s\\S]*?${escaparRegex(MARCA_FIN)}`);
    const nuevo = re.test(contenido)
        ? contenido.replace(re, bloque)
        : `${contenido.replace(/\s*$/, '')}\n\n${bloque}\n`;

    fs.writeFileSync(archivo, nuevo, 'utf8');
    return nuevo;
}

// Código del bloque que expone la IP del servidor a la app.
// Se inyecta igual en el config de la tablet y en el del menú QR.
function bloqueIpJs(ip) {
    return [
        '// IP del servidor local (backend + menú QR). La escribe',
        '// `scripts/setup-network.js` (Fase 2) y `scripts/build-production.js` (Fase 4).',
        "// Vacía ('') = detección automática (host que sirve la app, auto-descubrimiento",
        '// o Config → IP del servidor).',
        `export const IP_SERVIDOR = '${ip ?? ''}';`,
    ].join('\n');
}

// ─── Config de red persistida (lo que escribió la Fase 2) ────
function leerConfigRed() {
    const env = parseEnv(leerArchivo(ENV_BACKEND));
    const detectada = detectarIpLocal();
    const ip = esIpv4Valida(env.IP_LOCAL) ? env.IP_LOCAL : (detectada?.ip ?? null);

    return {
        ip,
        interfaz: detectada?.nombre ?? null,
        puertoBackend: Number.parseInt(env.PORT ?? '', 10) || PUERTO_BACKEND,
        puertoQr: Number.parseInt(env.QR_PORT ?? '', 10) || PUERTO_QR_DEFECTO,
        qrHost: env.QR_HOST || ip,
        tokenCloudflare: env.CLOUDFLARE_TOKEN || '',
        hostnameCloudflare: env.CLOUDFLARE_HOSTNAME || '',
        urlLocal: ip ? `http://${ip}:${PUERTO_QR_DEFECTO}` : null,
    };
}

// ─── Ejecución de comandos ───────────────────────────────────
const citar = (arg) => (/\s/.test(arg) ? `"${arg}"` : arg);

// Corre un comando en cwd con la salida heredada. Lanza si falla.
function correr(comando, args = [], cwd = RAIZ) {
    const rel = path.relative(RAIZ, cwd) || '.';
    console.log(`\n▶ ${comando} ${args.map(citar).join(' ')}   (en ${rel})`);

    // En Windows `npm`, `npx` y `gradlew` son scripts de cmd: hay que pasar
    // por shell y como una sola cadena. En Linux/macOS se executa directo.
    const r = ES_WINDOWS
        ? spawnSync([comando, ...args].map(citar).join(' '), { cwd, stdio: 'inherit', shell: true })
        : spawnSync(comando, args, { cwd, stdio: 'inherit' });

    if (r.error || r.status !== 0) {
        const detalle = r.error ? r.error.message : `código de salida ${r.status}`;
        throw new Error(`Falló «${comando} ${args.join(' ')}» → ${detalle}`);
    }
    return r;
}

module.exports = {
    ES_WINDOWS,
    RAIZ,
    RAIZ_BACKEND,
    ENV_BACKEND,
    CONFIG_QR,
    CONFIG_TABLET,
    PUERTO_BACKEND,
    PUERTO_QR_DEFECTO,
    esIpv4Valida,
    detectarIpLocal,
    leerArchivo,
    parseEnv,
    upsertEnv,
    actualizarEnv,
    actualizarBloque,
    bloqueIpJs,
    leerConfigRed,
    correr,
};
