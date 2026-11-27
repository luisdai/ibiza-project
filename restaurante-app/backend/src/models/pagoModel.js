// ============================================================
//  models/pagoModel.js — registro de pagos (cobros y abonos)
//  Una cuenta puede cobrarse en varias monedas: cada fila guarda
//  el importe aplicado en su moneda y su equivalente en USD.
// ============================================================
const db = require('../config/db');

const stmts = {
    crear: db.prepare(`
        INSERT INTO pagos
            (orden_id, usuario_id, metodo, moneda_pagada, monto_recibido,
             monto_total, monto_cop, monto_usd, persona, vuelto)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    porId: db.prepare('SELECT * FROM pagos WHERE id = ?'),
    deOrden: db.prepare('SELECT * FROM pagos WHERE orden_id = ? ORDER BY id'),
    // Cobros que todavía no entraron en ningún cierre de caja
    sinCerrar: db.prepare('SELECT * FROM pagos WHERE cierre_id IS NULL ORDER BY id'),
    marcarCierre: db.prepare('UPDATE pagos SET cierre_id = ? WHERE id = ?'),
};

function registrar({
    ordenId,
    usuarioId = null,
    metodo = 'efectivo',
    moneda,
    montoRecibido,
    montoTotal,
    montoCop,
    montoUsd,
    persona = null,
    vuelto = 0,
}) {
    const r = stmts.crear.run(
        ordenId,
        usuarioId,
        metodo,
        moneda,
        montoRecibido,
        montoTotal,
        montoCop ?? 0,
        montoUsd ?? 0,
        Number.isInteger(persona) && persona > 0 ? persona : null,
        vuelto
    );
    return stmts.porId.get(r.lastInsertRowid);
}

function deOrden(ordenId) {
    return stmts.deOrden.all(ordenId);
}

// Cobros pendientes de cierre de caja (los que no entraron en ningún cierre)
function sinCerrar() {
    return stmts.sinCerrar.all();
}

// Asocia una lista de pagos al cierre indicado (una sola transacción)
function asociarACierre(ids, cierreId) {
    const tx = db.transaction((lista) => {
        for (const id of lista) stmts.marcarCierre.run(cierreId, id);
    });
    tx(ids);
}

module.exports = { registrar, deOrden, sinCerrar, asociarACierre };
