// ============================================================
//  models/historialPrecioModel.js — historial de precios de venta
//
//  Cada fila guarda las dos caras del precio en un momento dado: los pesos
//  que se cobran (`precio_cop`) y los dólares de referencia con la tasa de
//  ese día (`precio_usd`, `tasa_usd_cop`).
//
//  El dólar es el que se conserva cuando cambia la tasa: el recálculo
//  (ver controllers/productoController.recalcularPrecios) lee la ÚLTIMA
//  referencia en dólares de cada producto y desde ahí vuelve a calcular el
//  precio en pesos con la tasa nueva.
// ============================================================
const db = require('../config/db');

const MOTIVOS = ['inicial', 'manual', 'recalculo'];

const stmts = {
    insertar: db.prepare(`
        INSERT INTO historial_precios
            (producto_id, nombre_producto, precio_cop, precio_usd, tasa_usd_cop, motivo, usuario_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    ultimoDe: db.prepare(
        'SELECT * FROM historial_precios WHERE producto_id = ? ORDER BY id DESC LIMIT 1'
    ),
    // Última fila de CADA producto (una por producto con historial).
    ultimos: db.prepare(`
        SELECT h.*
        FROM historial_precios h
        WHERE h.id = (
            SELECT MAX(x.id) FROM historial_precios x WHERE x.producto_id = h.producto_id
        )
    `),
    listarDe: db.prepare(
        'SELECT * FROM historial_precios WHERE producto_id = ? ORDER BY id DESC LIMIT ?'
    ),
    // Movimientos recientes del local (todos los productos). El nombre sale
    // del snapshot y, si falta, del producto actual.
    listar: db.prepare(`
        SELECT h.id, h.producto_id, h.nombre_producto, h.precio_cop, h.precio_usd,
               h.tasa_usd_cop, h.motivo, h.usuario_id, h.creado_en
        FROM historial_precios h
        ORDER BY h.id DESC LIMIT ?
    `),
};

// Guarda un precio en el historial. Nunca lanza por datos flojos: si falta
// algo se usa un valor neutro, porque un problema del historial no debe
// impedir guardar el precio del menú.
function registrar({
    productoId = null,
    nombreProducto = '',
    precioCop = 0,
    precioUsd = 0,
    tasaUsdCop = 1,
    motivo = 'manual',
    usuarioId = null,
} = {}) {
    const cop = Number(precioCop);
    const usd = Number(precioUsd);
    const tasa = Number(tasaUsdCop);
    if (!Number.isFinite(cop) || cop < 0) return null;
    if (!Number.isFinite(usd) || usd < 0) return null;
    if (!Number.isFinite(tasa) || tasa <= 0) return null;

    const r = stmts.insertar.run(
        productoId ?? null,
        String(nombreProducto ?? '').trim() || 'Producto',
        cop,
        usd,
        tasa,
        MOTIVOS.includes(motivo) ? motivo : 'manual',
        usuarioId ?? null
    );
    return {
        id: r.lastInsertRowid,
        producto_id: productoId ?? null,
        nombre_producto: String(nombreProducto ?? '').trim() || 'Producto',
        precio_cop: cop,
        precio_usd: usd,
        tasa_usd_cop: tasa,
        motivo: MOTIVOS.includes(motivo) ? motivo : 'manual',
        usuario_id: usuarioId ?? null,
    };
}

function ultimoDe(productoId) {
    return stmts.ultimoDe.get(Number(productoId)) ?? null;
}

// Map producto_id → última fila del historial (la referencia en dólares).
function referencias() {
    const mapa = new Map();
    for (const fila of stmts.ultimos.all()) {
        if (fila.producto_id != null) mapa.set(fila.producto_id, fila);
    }
    return mapa;
}

// Historial: de un producto concreto o los últimos movimientos del local.
function listar({ productoId = null, limite = 50 } = {}) {
    let n = Number.parseInt(limite, 10);
    if (Number.isNaN(n)) n = 50;
    n = Math.min(Math.max(n, 1), 200);

    if (productoId != null) return stmts.listarDe.all(Number(productoId), n);
    return stmts.listar.all(n);
}

module.exports = { MOTIVOS, registrar, ultimoDe, referencias, listar };
