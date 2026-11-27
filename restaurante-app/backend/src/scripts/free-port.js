// ============================================================
//  scripts/free-port.js — libera el puerto del servidor
//  Evita el error EADDRINUSE al hacer `npm run dev` cuando
//  queda escuchando un proceso anterior del backend.
//  Uso: node src/scripts/free-port.js
// ============================================================
const { spawnSync } = require('child_process');

// Mismo puerto que usa el servidor (PORT del .env, por defecto 4000)
const env = require('../config/env');
const PORT = env.PORT;

function ejecutar(comando, args) {
    const r = spawnSync(comando, args, { encoding: 'utf8' });
    if (r.error) return { ok: false, out: '' };
    return { ok: r.status === 0, out: r.stdout || '' };
}

// Devuelve los PID que están en estado LISTENING en el puerto
function pidsEscuchando() {
    if (process.platform === 'win32') {
        const { out } = ejecutar('netstat', ['-ano', '-p', 'tcp']);
        const pids = new Set();
        const re = new RegExp(`^TCP\\s+\\S*:${PORT}\\s+\\S+\\s+LISTENING\\s+(\\d+)$`, 'i');
        for (const linea of out.split(/\r?\n/)) {
            const m = linea.trim().match(re);
            if (m) pids.add(m[1]);
        }
        return [...pids];
    }
    // macOS / Linux: lsof -ti tcp:PORT (fallback: fuser PORT/tcp)
    const lsof = ejecutar('lsof', ['-ti', `tcp:${PORT}`]);
    if (lsof.ok && lsof.out.trim()) return lsof.out.trim().split(/\s+/);
    const fuser = ejecutar('fuser', [`${PORT}/tcp`]);
    if (fuser.ok && fuser.out.trim()) return fuser.out.trim().split(/\s+/);
    return [];
}

function matar(pid) {
    if (process.platform === 'win32') {
        ejecutar('taskkill', ['/F', '/PID', pid]);
    } else {
        ejecutar('kill', ['-9', pid]);
    }
}

async function main() {
    const pids = pidsEscuchando();
    if (pids.length === 0) {
        console.log(`[free-port] Puerto ${PORT} libre ✓`);
        return;
    }
    for (const pid of pids) {
        console.log(`[free-port] Puerto ${PORT} ocupado → cerrando PID ${pid}...`);
        matar(pid);
    }
    // taskkill/kill tardan un instante en liberar el socket
    await new Promise((resolve) => setTimeout(resolve, 300));
    const restantes = pidsEscuchando();
    if (restantes.length > 0) {
        console.warn(`[free-port] ⚠️  El puerto ${PORT} sigue ocupado por PID ${restantes.join(', ')}`);
        process.exitCode = 1;
        return;
    }
    console.log(`[free-port] Puerto ${PORT} liberado ✓`);
}

main();