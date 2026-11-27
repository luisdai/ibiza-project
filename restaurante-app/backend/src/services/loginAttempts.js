// ============================================================
//  services/loginAttempts.js — anti fuerza bruta (por IP)
//  Bloquea al cliente tras MAX_INTENTOS fallos consecutivos
//  durante BLOQUEO_MINUTOS. En memoria (por IP).
// ============================================================
const env = require('../config/env');

const store = new Map(); // ip -> { fallos, bloqueadoHasta(ms) }

function estado(ip) {
    const e = store.get(ip);
    if (!e) return { bloqueado: false, fallos: 0 };

    const ahora = Date.now();
    if (e.bloqueadoHasta && e.bloqueadoHasta <= ahora) {
        // bloqueo vencido: se limpia solo
        store.delete(ip);
        return { bloqueado: false, fallos: 0 };
    }
    return {
        bloqueado: Boolean(e.bloqueadoHasta && e.bloqueadoHasta > ahora),
        fallos: e.fallos,
        hasta: e.bloqueadoHasta,
    };
}

function registrarFallo(ip) {
    const e = store.get(ip) || { fallos: 0, bloqueadoHasta: null };
    e.fallos += 1;

    if (e.fallos >= env.MAX_INTENTOS) {
        e.bloqueadoHasta = Date.now() + env.BLOQUEO_MINUTOS * 60_000;
        e.fallos = 0; // reinicia el contador mientras dure el bloqueo
    }
    store.set(ip, e);
    return { ...e };
}

function limpiar(ip) {
    store.delete(ip);
}

// Limpieza periódica de entradas viejas (cada 10 min, sin bloquear el proceso)
setInterval(() => {
    const ahora = Date.now();
    for (const [ip, e] of store) {
        if (e.bloqueadoHasta && e.bloqueadoHasta <= ahora) store.delete(ip);
    }
}, 10 * 60_000).unref();

module.exports = { estado, registrarFallo, limpiar };