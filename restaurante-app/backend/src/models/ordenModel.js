// ============================================================
//  models/ordenModel.js — órdenes (cuentas por mesa)
//  - Abrir cuenta, agregar ítems (transaccional), cerrar
//  - Snapshot de tasas del día en cada operación
// ============================================================
const db = require('../config/db');
const { redondear, tasaDe } = require('../services/monedaService');
const inventarioService = require('../services/inventarioService');
const { fechaLocal } = require('../utils/fecha');
const { serializarNombres } = require('../utils/personas');

const stmts = {
    abiertaDeMesa: db.prepare(
        "SELECT * FROM ordenes WHERE mesa_id = ? AND estado = 'abierta' ORDER BY id LIMIT 1"
    ),
    crear: db.prepare(
        'INSERT INTO ordenes (mesa_id, usuario_id, personas, tasa_usd_ves, tasa_usd_cop) VALUES (?, ?, ?, ?, ?)'
    ),
    personas: db.prepare('UPDATE ordenes SET personas = ? WHERE id = ?'),
    personasYNombre: db.prepare('UPDATE ordenes SET personas = ?, nombres = ? WHERE id = ?'),
    // La persona más alta usada en la cuenta (ítems o abonos): sirve para
    // no dejar bajar los comensales por debajo de lo ya repartido.
    personasUsadas: db.prepare(`
        SELECT MAX(persona) AS max
        FROM (
            SELECT persona FROM orden_detalles WHERE orden_id = ?
            UNION ALL
            SELECT persona FROM pagos WHERE orden_id = ?
        )
        WHERE persona IS NOT NULL
    `),
    porId: db.prepare(`
        SELECT o.*, m.numero AS mesa_numero, m.area_id, a.nombre AS area_nombre
        FROM ordenes o
        JOIN mesas m ON m.id = o.mesa_id
        JOIN areas a ON a.id = m.area_id
        WHERE o.id = ?
    `),
    totalActual: db.prepare('SELECT total_usd, total_cop FROM ordenes WHERE id = ?'),
    detalle: db.prepare('SELECT * FROM orden_detalles WHERE orden_id = ? ORDER BY id'),
    // Detalle enriquecido con la impresora de la categoría (para separar tickets)
    //
    // OJO: tiene que traer `subtotal_cop` y `precio_unitario_cop`. El papel
    // se imprime en PESOS (la moneda del menú); sin esas columnas el ticket
    // salía con «2x Mojito ....... 0 COP (10.00 USD)» y un subtotal en cero,
    // que es justo lo que hacía desconfiar de la factura.
    detalleConImpresora: db.prepare(`
        SELECT d.id, d.producto_id, d.nombre_producto, d.cantidad, d.notas,
               d.precio_unitario_cop, d.subtotal_cop,
               d.precio_unitario_usd, d.subtotal_usd,
               COALESCE(c.impresora, 'bar') AS impresora
        FROM orden_detalles d
        LEFT JOIN productos p ON p.id = d.producto_id
        LEFT JOIN categorias c ON c.id = p.categoria_id
        WHERE d.orden_id = ?
        ORDER BY d.id
    `),
    insertarItem: db.prepare(`
        INSERT INTO orden_detalles
            (orden_id, producto_id, nombre_producto, cantidad,
             precio_unitario_cop, subtotal_cop, precio_unitario_usd, subtotal_usd, notas, persona)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    actualizarTotal: db.prepare(
        'UPDATE ordenes SET total_usd = ?, total_cop = ?, tasa_usd_ves = ?, tasa_usd_cop = ? WHERE id = ?'
    ),
    // Quitar un ítem NO toca el snapshot de tasas de la cuenta (la tasa con
    // la que se abrió sigue siendo la que rige ese consumo).
    actualizarTotales: db.prepare('UPDATE ordenes SET total_usd = ?, total_cop = ? WHERE id = ?'),
    itemDeOrden: db.prepare('SELECT * FROM orden_detalles WHERE id = ? AND orden_id = ?'),
    borrarItem: db.prepare('DELETE FROM orden_detalles WHERE id = ?'),
    // Bajarle unidades a una línea (x2 → x1): el precio unitario quedó
    // congelado en la comanda, así que el subtotal se rearma con él.
    actualizarCantidadItem: db.prepare(
        'UPDATE orden_detalles SET cantidad = ?, subtotal_cop = ?, subtotal_usd = ? WHERE id = ?'
    ),
    pagar: db.prepare(
        "UPDATE ordenes SET estado = 'pagada', cerrado_en = datetime('now','localtime') WHERE id = ?"
    ),
    cancelar: db.prepare(
        "UPDATE ordenes SET estado = 'cancelada', cerrado_en = datetime('now','localtime') WHERE id = ?"
    ),
    abiertas: db.prepare(`
        SELECT o.id, o.mesa_id, m.numero, m.area_id, a.nombre AS area_nombre,
               o.total_usd, o.personas, o.nombres, o.creado_en
        FROM ordenes o
        JOIN mesas m ON m.id = o.mesa_id
        JOIN areas a ON a.id = m.area_id
        WHERE o.estado = 'abierta'
        ORDER BY o.id
    `),
};

// Devuelve la orden abierta de la mesa o la crea con el snapshot de tasas.
// `personas` (comensales) es opcional: si la mesa ya tenía cuenta abierta y
// llega un número distinto, se actualiza para poder dividir la cuenta.
function abrirCuenta(mesaId, usuarioId, tasas, personas = null, nombres = null) {
    const comensales = Number.isInteger(personas) && personas > 0 ? personas : null;
    const existente = stmts.abiertaDeMesa.get(mesaId);
    if (existente) {
        if (comensales !== null && existente.personas !== comensales) {
            stmts.personas.run(comensales, existente.id);
            return { orden: stmts.porId.get(existente.id), creada: false };
        }
        return { orden: existente, creada: false };
    }

    const r = stmts.crear.run(
        mesaId,
        usuarioId ?? null,
        comensales,
        tasaDe('VES', tasas),
        tasaDe('COP', tasas)
    );
    const ordenId = Number(r.lastInsertRowid);
    // Los nombres solo se guardan si la cuenta nace con comensales.
    const serializados = conNombres(nombres, comensales);
    if (serializados !== null) stmts.personasYNombre.run(comensales, serializados, ordenId);
    return { orden: stmts.porId.get(ordenId), creada: true };
}

// Normaliza la lista de nombres para guardarla junto a los comensales.
// Si la cuenta no tiene comensales, no hay a quién nombrar (null).
function conNombres(nombres, comensales) {
    return comensales === null || nombres === undefined || nombres === null
        ? null
        : serializarNombres(nombres, comensales);
}

// Inserta ítems y recalcula el total de la orden, TODO en una transacción.
// `filas` ya vienen validadas por comandaService.construirFilas.
function agregarItems(ordenId, filas, tasas) {
    const totales = db.transaction(() => {
        // Se guarda el id de cada línea recién creada: es lo que permite
        // después devolver al inventario EXACTAMENTE lo que descontó esa
        // línea si se quita de la cuenta.
        const detalles = [];
        for (const f of filas) {
            const r = stmts.insertarItem.run(
                ordenId, f.producto_id, f.nombre_producto, f.cantidad,
                f.precio_unitario_cop, f.subtotal_cop,
                f.precio_unitario_usd, f.subtotal_usd, f.notas,
                f.persona ?? null
            );
            detalles.push({
                id: Number(r.lastInsertRowid),
                producto_id: f.producto_id,
                cantidad: f.cantidad,
            });
        }
        // El total en pesos y su equivalente en dólares se llevan por
        // separado: el de pesos es el importe de la cuenta (lo que se
        // imprime y se cobra) y el de dólares es la vista.
        const anterior = stmts.totalActual.get(ordenId);
        const suma = filas.reduce((acc, f) => acc + f.subtotal_usd, 0);
        const sumaCop = filas.reduce((acc, f) => acc + f.subtotal_cop, 0);
        const total = redondear((anterior?.total_usd ?? 0) + suma);
        const totalCop = redondear((anterior?.total_cop ?? 0) + sumaCop, 0);
        stmts.actualizarTotal.run(total, totalCop, tasaDe('VES', tasas), tasaDe('COP', tasas), ordenId);
        // El stock baja aquí, en la MISMA transacción del pedido: si algo
        // falla, no queda ni el ítem sin descontar ni un descuento sin ítem.
        // Sólo toca los artículos ligados a estos productos del menú.
        const inventario = inventarioService.descontarPorComanda(ordenId, detalles);
        return { total, totalCop, inventario };
    })();
    return totales.total;
}

// Quita un ítem de la cuenta y recalcula el total con lo que QUEDA en el
// detalle, en vez de restar el ítem del total guardado: si el ítem venía de
// otra tanda (con otra tasa o con redondeos distintos) la resta dejaría
// centavos fantasma en la cuenta. Todo en una transacción para que el total
// no pueda quedar desincronizado del detalle.
//
// `unidades` (opcional) es cuántas unidades salen de la línea: con 1 se baja
// un «x2» a «x1» y la línea sigue en la cuenta. Sin él, o si se piden más de
// las que hay, la línea sale entera (que es lo de siempre).
function quitarItem(ordenId, itemId, unidades = null) {
    return db.transaction(() => {
        const item = stmts.itemDeOrden.get(itemId, ordenId);
        if (!item) return null;

        const linea = Number(item.cantidad ?? 0);
        const quitar = unidades == null
            ? linea
            : Math.min(Math.trunc(Number(unidades)), linea);
        if (!(quitar > 0)) return null;
        const restante = linea - quitar;

        // Lo que esa línea había descontado del inventario vuelve al stock
        // (si el artículo no está ligado a nada, no hay nada que devolver):
        // todo si la línea sale entera, la parte de esas unidades si sólo se
        // le bajan. OJO con el orden: se devuelve ANTES de tocar la línea,
        // porque `inventario_movimientos.detalle_id` está a ON DELETE SET
        // NULL y al borrarla ya no habría forma de saber qué se descontó.
        if (restante === 0) {
            inventarioService.devolverPorDetalle(ordenId, itemId);
            stmts.borrarItem.run(itemId);
        } else {
            inventarioService.devolverUnidadesPorDetalle(ordenId, itemId, quitar);
            stmts.actualizarCantidadItem.run(
                restante,
                redondear((item.precio_unitario_cop ?? 0) * restante, 0),
                redondear((item.precio_unitario_usd ?? 0) * restante),
                itemId
            );
        }

        const quedan = stmts.detalle.all(ordenId);
        const total = redondear(quedan.reduce((acc, d) => acc + (d.subtotal_usd ?? 0), 0));
        const totalCop = redondear(quedan.reduce((acc, d) => acc + (d.subtotal_cop ?? 0), 0), 0);
        stmts.actualizarTotales.run(total, totalCop, ordenId);

        return { item, quitar, restante, total, totalCop, quedan: quedan.length };
    })();
}

function porId(id) {
    return stmts.porId.get(id) || null;
}

// Orden abierta de una mesa (o null)
function abiertaDeMesa(mesaId) {
    return stmts.abiertaDeMesa.get(mesaId) || null;
}

function detalle(ordenId) {
    return stmts.detalle.all(ordenId);
}

// Detalle con el destino de impresión de cada ítem (bar/parrilla)
function detalleConImpresora(ordenId) {
    return stmts.detalleConImpresora.all(ordenId);
}

// Cambia los comensales de una cuenta abierta (para dividirla).
// `nombres` es opcional: si llega `undefined` se conservan los que ya
// tenía la cuenta (cambiar el número de personas no borra los nombres).
function setPersonas(ordenId, personas, nombres = undefined) {
    const comensales = Number.isInteger(personas) && personas > 0 ? personas : null;
    const serializados = conNombres(nombres, comensales);
    if (nombres === undefined) {
        stmts.personas.run(comensales, ordenId);
    } else {
        stmts.personasYNombre.run(comensales, serializados, ordenId);
    }
    return stmts.porId.get(ordenId);
}

// Número de la persona más alta que ya tiene algo cargado en la cuenta
// (0 si nadie): con eso no se puede reducir la mesa a menos comensales
// de los que ya pidieron o pagaron.
function personasUsadas(ordenId) {
    return stmts.personasUsadas.get(ordenId, ordenId)?.max ?? 0;
}

function marcarPagada(ordenId) {
    stmts.pagar.run(ordenId);
}

// Cancelar la cuenta devuelve al inventario todo lo que quedara descontado
// (nada se vendió). La devolución mira el neto del libro, así que llamarla
// de nuevo no infla el stock.
function marcarCancelada(ordenId) {
    stmts.cancelar.run(ordenId);
    inventarioService.devolverPorOrden(ordenId);
}

// Cancela una orden vacía (sin items) y libera la mesa
function cancelarVaciaSiAplica(ordenId) {
    const orden = stmts.porId.get(ordenId);
    if (!orden) return false;
    if (orden.estado !== 'abierta') return false;
    const total = stmts.totalActual.get(ordenId);
    if (total && total.total_usd > 0) return false; // Tiene items, no cancelar
    marcarCancelada(ordenId);
    return true;
}

function listarAbiertas() {
    return stmts.abiertas.all();
}

// ─── Reporte de ventas del periodo ──────────────────────────
// "Periodo" = desde el ÚLTIMO CIERRE DE CAJA (o el día en curso si aún
// no hay ninguno). Al cerrar la caja, los cobros quedan marcados con su
// `cierre_id`, así que el reporte vuelve a 0 y empieza a sumar de nuevo:
// eso es lo que hace que "al cerrar el día la cuenta arranque en 0".
function reporteDelDia() {
    // Fecha local (no UTC): las órdenes se guardan con datetime('now','localtime'),
    // así que el reporte debe comparar contra la misma fecha.
    const hoy = fechaLocal();

    const ultimoCierre = db.prepare(
        'SELECT id, cerrado_en, total_usd, cobros, orden_max_id FROM cierres_caja ORDER BY id DESC LIMIT 1'
    ).get() || null;
    const desde = ultimoCierre?.cerrado_en || `${hoy} 00:00:00`;
    // Corte por id de orden: todo lo anterior al cierre queda fuera del
    // periodo (y por eso el reporte empieza en 0 al cerrar la caja).
    const ordenMaxId = ultimoCierre?.orden_max_id ?? 0;

    // Cuentas con movimiento en el periodo. Las que quedaron en 0 (cuentas
    // creadas y nunca usadas) no cuentan como venta.
    const ordenesHoy = db.prepare(`
        SELECT o.id, o.mesa_id, m.numero, m.area_id, a.nombre AS area_nombre,
               o.estado, o.total_usd, o.personas, o.usuario_id, u.nombre AS mesero,
               o.creado_en, o.cerrado_en
        FROM ordenes o
        JOIN mesas m ON m.id = o.mesa_id
        JOIN areas a ON a.id = m.area_id
        LEFT JOIN usuarios u ON u.id = o.usuario_id
        WHERE o.id > ?
          AND o.total_usd > 0            -- fuera las cuentas que quedaron en 0
        ORDER BY o.creado_en
    `).all(ordenMaxId);

    // Cobros del periodo: los que todavía no entraron en ningún cierre. Es la
    // misma fuente que usa la caja pendiente, así que ambos números cuadran.
    const pagosHoy = db.prepare(`
        SELECT p.metodo, p.moneda_pagada, p.monto_total, p.monto_usd, p.monto_recibido,
               p.vuelto, p.creado_en
        FROM pagos p
        WHERE p.cierre_id IS NULL
        ORDER BY p.creado_en
    `).all();

    // Cobros agrupados por método de pago y por la moneda en que se recibieron.
    // Cada fila de `pagos` es un cobro o un abono parcial, y `monto_total` es el
    // importe aplicado a la cuenta en la moneda pagada (USD/COP/VES).
    // `total_usd` es el equivalente en USD, que es lo comparable entre monedas
    // (necesario desde que una misma cuenta puede pagarse en varias monedas).
    const porMetodo = {};
    const porMoneda = {};
    for (const p of pagosHoy) {
        if (!porMetodo[p.metodo]) porMetodo[p.metodo] = { total: 0, total_usd: 0, cantidad: 0 };
        porMetodo[p.metodo].total += p.monto_total;
        porMetodo[p.metodo].total_usd += p.monto_usd ?? 0;
        porMetodo[p.metodo].cantidad += 1;

        if (!porMoneda[p.moneda_pagada]) porMoneda[p.moneda_pagada] = { total: 0, total_usd: 0, cantidad: 0 };
        porMoneda[p.moneda_pagada].total += p.monto_total;
        porMoneda[p.moneda_pagada].total_usd += p.monto_usd ?? 0;
        porMoneda[p.moneda_pagada].cantidad += 1;
    }

    for (const m of Object.keys(porMetodo)) {
        porMetodo[m].total = Math.round(porMetodo[m].total * 100) / 100;
        porMetodo[m].total_usd = Math.round(porMetodo[m].total_usd * 100) / 100;
    }
    for (const m of Object.keys(porMoneda)) {
        porMoneda[m].total = Math.round(porMoneda[m].total * 100) / 100;
        porMoneda[m].total_usd = Math.round(porMoneda[m].total_usd * 100) / 100;
    }

    // Total vendido por moneda (resumen del periodo): siempre las 3 monedas.
    const totalVendidoPorMoneda = { USD: 0, COP: 0, VES: 0 };
    for (const [m, d] of Object.entries(porMoneda)) totalVendidoPorMoneda[m] = d.total;

    const totalVendidoUsd = Math.round(
        pagosHoy.reduce((a, p) => a + (Number(p.monto_usd) || 0), 0) * 100
    ) / 100;

    // ─── Ventas del periodo ──────────────────────────────────
    // Una fila por cuenta que recibió cobros sin cerrar, con lo cobrado,
    // cuántos abonos y la hora del último. El detalle de lo vendido se
    // pide al abrir la fila (GET /ordenes/:id).
    const ventas = db.prepare(`
        SELECT o.id, o.mesa_id, m.numero, m.area_id, a.nombre AS area_nombre,
               o.estado, o.total_usd, o.personas, o.usuario_id, u.nombre AS mesero,
               o.creado_en, o.cerrado_en,
               ROUND(SUM(p.monto_usd), 2) AS pagado_usd,
               COUNT(p.id)               AS cobros,
               MAX(p.creado_en)          AS ultimo_cobro_en
        FROM pagos p
        JOIN ordenes o ON o.id = p.orden_id
        JOIN mesas m ON m.id = o.mesa_id
        JOIN areas a ON a.id = m.area_id
        LEFT JOIN usuarios u ON u.id = o.usuario_id
        WHERE p.cierre_id IS NULL
        GROUP BY o.id
        ORDER BY ultimo_cobro_en
    `).all();

    return {
        fecha: hoy,
        // Desde cuándo se cuentan las ventas (último cierre o inicio del día)
        desde,
        ultimo_cierre_en: ultimoCierre?.cerrado_en ?? null,
        total_ordenes: ordenesHoy.length,
        ordenes_pagadas: ordenesHoy.filter(o => o.estado === 'pagada').length,
        ordenes_canceladas: ordenesHoy.filter(o => o.estado === 'cancelada').length,
        ordenes_abiertas: ordenesHoy.filter(o => o.estado === 'abierta').length,
        total_vendido_por_moneda: totalVendidoPorMoneda,
        total_vendido_usd: totalVendidoUsd,
        por_metodo: porMetodo,
        por_moneda: porMoneda,
        ventas,
        ordenes: ordenesHoy,
        pagos: pagosHoy,
    };
}

module.exports = {
    abrirCuenta,
    agregarItems,
    quitarItem,
    porId,
    abiertaDeMesa,
    detalle,
    detalleConImpresora,
    setPersonas,
    personasUsadas,
    marcarPagada,
    marcarCancelada,
    cancelarVaciaSiAplica,
    listarAbiertas,
    reporteDelDia,
};