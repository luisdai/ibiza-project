// ============================================================
//  models/tasaModel.js — tasas de cambio (consultas preparadas)
//  Base: USD. tasa = unidades de `moneda` por 1 USD.
// ============================================================
const db = require('../config/db');
const { MONEDAS } = require('../services/monedaService');
const { fechaLocal } = require('../utils/fecha');

// Tasas por defecto (mismas del seed) cuando una moneda nunca se ha registrado
const DEFAULTS = { USD: 1.0, COP: 4000, VES: 36.5 };

// Statements preparados
const stmts = {
    porFecha: db.prepare('SELECT moneda, tasa FROM tasas_cambio WHERE fecha = ? ORDER BY moneda'),
    upsert: db.prepare(`
        INSERT INTO tasas_cambio (moneda, tasa, fecha)
        VALUES (?, ?, ?)
        ON CONFLICT (moneda, fecha)
        DO UPDATE SET tasa = excluded.tasa, creado_en = datetime('now','localtime')
    `),
    // Última tasa registrada de una moneda (cualquier fecha), como respaldo
    ultimaTasa: db.prepare(
        'SELECT tasa FROM tasas_cambio WHERE moneda = ? ORDER BY fecha DESC, id DESC LIMIT 1'
    ),
    historial: db.prepare(`
        SELECT fecha, moneda, tasa FROM tasas_cambio
        WHERE moneda = ? AND fecha <= ?
        ORDER BY fecha DESC LIMIT ?
    `),
};

// La fecha de la tasa del día es la LOCAL (igual que las órdenes y pagos),
// por eso `fechaLocal` viene de utils/fecha y se reexporta igual que antes.

// Tasas del día; garantiza que existan TODAS las monedas.
// Si falta alguna para hoy, usa la última tasa registrada de esa
// moneda (cualquier fecha); si nunca se ha registrado, aplica el
// valor por defecto (DEFAULTS). Así el sistema nunca se bloquea
// por falta de tasa al abrir una orden o calcular totales.
function tasasDeHoy(fecha = fechaLocal()) {
    let filas = stmts.porFecha.all(fecha);
    const presentes = new Set(filas.map((r) => r.moneda));
    for (const moneda of MONEDAS) {
        if (!presentes.has(moneda)) {
            const ultima = stmts.ultimaTasa.get(moneda);
            stmts.upsert.run(moneda, ultima ? ultima.tasa : DEFAULTS[moneda], fecha);
        }
    }
    filas = stmts.porFecha.all(fecha);
    return { fecha, tasas: filas };
}

// Inserta o actualiza la tasa de una moneda para una fecha
function upsertTasa({ moneda, tasa, fecha = fechaLocal() }) {
    stmts.upsert.run(moneda, tasa, fecha);
    return { moneda, tasa, fecha };
}

// Últimos `limite` días de una moneda
function historial(moneda, limite = 30) {
    return stmts.historial.all(moneda, fechaLocal(), limite);
}

module.exports = { MONEDAS, fechaLocal, tasasDeHoy, upsertTasa, historial };