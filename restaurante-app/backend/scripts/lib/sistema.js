// ============================================================
//  backend/scripts/lib/sistema.js — entorno del servidor local
//
//  Lo usa `ibizi-runner.exe`, el ÚNICO proceso (y único servicio de
//  Windows) que queda en la laptop del cliente. Resuelve las cuatro cosas
//  que antes no tenían dueño y provocaban caídas sin rastro:
//
//    · error.log en <datos>\logs\ (fs.appendFileSync): nada de cierres
//      silenciosos ni servicios con «Error 1067» sin pista.
//    · Manejadores globales de excepción y promesas rechazadas.
//    · Regla de entrada del Firewall de Windows para 4000, 8090 y 8092.
//    · Abrir la interfaz local en el navegador de la laptop.
//
//  Todo Node puro (fs + child_process), sin dependencias externas: tiene
//  que poder viajar dentro del snapshot de @yao-pkg/pkg.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync, spawn } = require('node:child_process');

const ES_WINDOWS = process.platform === 'win32';

// Nombre único de la regla de firewall del sistema (una sola para los dos
// puertos). Es el que usa el desinstalador para retirarla.
const REGLA_FIREWALL = 'Ibizi System';

// ─── Carpeta de datos del cliente ────────────────────────────
// %PROGRAMDATA%\IbiziServer: todo lo escribible vive ahí (BD, fotos,
// bundles OTA, .env y logs), nunca dentro del .exe.
function resolverDirDatos(dirDatos) {
    return path.resolve(
        dirDatos
        || process.env.IBIZI_DATA_DIR
        || path.join(process.env.PROGRAMDATA || process.env.APPDATA || os.tmpdir(), 'IbiziServer')
    );
}

// ─── Log de errores ──────────────────────────────────────────
function abrirLogErrores(dirDatos) {
    const dir = path.join(resolverDirDatos(dirDatos), 'logs');
    try {
        fs.mkdirSync(dir, { recursive: true });
    } catch { /* sin permisos: se sigue logueando a consola */ }

    const archivo = path.join(dir, 'error.log');

    return {
        archivo,
        // Escritura síncrona a propósito: si el proceso está a punto de
        // morir, un write asíncrono no llegaría a volcarse en el disco.
        escribir(mensaje) {
            const linea = `[${new Date().toISOString()}] ${mensaje}\n`;
            try {
                fs.appendFileSync(archivo, linea, 'utf8');
            } catch { /* el disco no es escribible: queda la consola */ }
            console.error(linea.trimEnd());
        },
    };
}

// Convierte cualquier cosa lanzada (Error, string, objeto) en texto útil.
function formatearError(e) {
    if (e instanceof Error) return e.stack || `${e.name}: ${e.message}`;
    if (typeof e === 'string') return e;
    try {
        return JSON.stringify(e);
    } catch {
        return String(e);
    }
}

// Instala los manejadores globales. NO cierra el proceso a propósito: en un
// restaurante una caída significa el sistema muerto hasta que alguien vaya a
// la laptop; se registra el fallo (con traza) y se sigue sirviendo. Si el
// proceso muere de verdad, winsw/sc lo reinician (onfailure + sc failure).
function configurarManejadoresGlobales(dirDatos) {
    const log = abrirLogErrores(dirDatos);

    process.on('uncaughtException', (e) => {
        log.escribir(`✗ uncaughtException: ${formatearError(e)}`);
    });
    process.on('unhandledRejection', (motivo) => {
        log.escribir(`✗ unhandledRejection: ${formatearError(motivo)}`);
    });
    // Avisos no fatales (desuso, límites de memoria…): ayudan a reconstruir
    // por qué se cayó el servicio horas después.
    process.on('warning', (w) => log.escribir(`· warning: ${w.name}: ${w.message}`));

    return log;
}

// ─── Firewall de Windows ─────────────────────────────────────
const comandoAgregar = (puertos) =>
    `netsh advfirewall firewall add rule name="${REGLA_FIREWALL}" ` +
    `dir=in action=allow protocol=TCP localport=${puertos.join(',')} profile=any`;

// Abre los puertos del sistema (API 4000, POS tablet 8090 y menú QR 8092)
// para toda la red local. Idempotente: se retira la regla previa y se vuelve
// a crear, así un cambio de puertos no deja reglas huérfanas.
function asegurarFirewall({ puertos = [4000, 8090, 8092], log } = {}) {
    if (!ES_WINDOWS) return { ok: false, mensaje: 'solo aplica a Windows' };

    const avisar = (texto) => (log ? log.escribir(texto) : console.warn(texto));
    const comando = comandoAgregar(puertos);

    try {
        execSync(`netsh advfirewall firewall delete rule name="${REGLA_FIREWALL}"`, { stdio: 'pipe' });
    } catch { /* no existía: es lo normal la primera vez */ }

    try {
        execSync(comando, { stdio: 'pipe' });
        return { ok: true, mensaje: `regla «${REGLA_FIREWALL}» activa (TCP ${puertos.join(', ')})` };
    } catch (e) {
        // Sin Administrador netsh falla con "requires elevation": las
        // tablets no verán el servidor. Queda en error.log con el comando
        // exacto para no dejarlo en un «no funciona» sin explicación.
        avisar(
            '⚠️  No se pudo abrir el Firewall de Windows (¿sin permisos de Administrador?).\n' +
            '   Las tablets no verán el servidor hasta ejecutarlo como Administrador:\n' +
            `   ${comando}\n` +
            `   Detalle: ${e.message}`
        );
        return { ok: false, mensaje: e.message };
    }
}

// Retira la regla (lo llama `--uninstall` y el desinstalador de Inno).
function quitarFirewall({ log } = {}) {
    if (!ES_WINDOWS) return { ok: false, mensaje: 'solo aplica a Windows' };
    try {
        execSync(`netsh advfirewall firewall delete rule name="${REGLA_FIREWALL}"`, { stdio: 'pipe' });
        return { ok: true, mensaje: `regla «${REGLA_FIREWALL}» retirada` };
    } catch {
        return { ok: true, mensaje: 'la regla no existía' };
    }
}

// ─── Interfaz local en la laptop ─────────────────────────────
// Abre la URL en el navegador PREDETERMINADO. `start` es un comando interno
// de cmd, así que hay que pasar por él; `detached` + unref para que el
// servidor no quede atado a la vida del navegador.
function abrirNavegador(url) {
    if (!ES_WINDOWS) return false;
    try {
        const p = spawn('cmd', ['/c', 'start', '', url], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
        });
        p.unref();
        return true;
    } catch {
        return false;
    }
}

module.exports = {
    ES_WINDOWS,
    REGLA_FIREWALL,
    resolverDirDatos,
    abrirLogErrores,
    formatearError,
    configurarManejadoresGlobales,
    asegurarFirewall,
    quitarFirewall,
    abrirNavegador,
};
