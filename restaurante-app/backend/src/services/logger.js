// ============================================================
//  services/logger.js — log de errores del servidor
//
//  Escribe SIEMPRE en <LOGS_DIR>/error.log con fs.appendFileSync:
//  el MISMO archivo que usa `ibizi-runner.exe` (backend/scripts/lib/
//  sistema.js). Empaquetado en la laptop del cliente eso es
//  C:\ProgramData\IbiziServer\logs\error.log.
//
//  ¿Por qué síncrono? Si el proceso está a punto de morir (o el disco
//  está lento), una escritura asíncrona no llegaría al disco y el fallo
//  quedaría sin rastro: exactamente lo que producía el «Error 1067» del
//  servicio de Windows sin ninguna pista.
//
//  Lo usan: el manejador global de errores de Express, el controlador de
//  impresión y el endpoint /logs/cliente (por el que la tablet reporta
//  aquí los errores de generación/impresión de la factura).
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

const env = require('../config/env');

// Tope por línea: una traza enorme (p. ej. un bucle de reintentos) no debe
// llenar el disco de la laptop del cliente.
const MAX_LARGO = 4000;

const RUTA_LOG = path.join(env.LOGS_DIR, 'error.log');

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

// Añade una línea al log de errores. `origen` es una etiqueta corta para
// saber dónde falló (p. ej. 'http', 'factura', 'tablet').
function registrarError(origen, detalle) {
    const texto = `[${new Date().toISOString()}] [${origen}] ${detalle}`.slice(0, MAX_LARGO);
    try {
        fs.mkdirSync(env.LOGS_DIR, { recursive: true });
        fs.appendFileSync(RUTA_LOG, `${texto}\n`, 'utf8');
    } catch {
        /* disco no escribible: sólo queda la consola */
    }
    // console.error para que también se vea en la consola del servicio
    // (winsw la redirige a logs/ del wrapper).
    console.error(texto);
    return texto;
}

module.exports = { registrarError, formatearError, RUTA_LOG };
