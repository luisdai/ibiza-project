// ============================================================
//  models/cierreModel.js — cierres de caja (corte e historial)
//  Cada cierre agrupa los cobros que todavía no estaban cerrados
//  (`pagos.cierre_id IS NULL`), así que ningún pago se cuenta dos
//  veces y el historial queda exacto para siempre.
// ============================================================
const db = require('../config/db');
const { redondear } = require('../services/monedaService');

const stmts = {
    crear: db.prepare(`
        INSERT INTO cierres_caja
            (usuario_id, desde, cobros, ordenes, total_usd, total_cop, total_ves,
             orden_max_id, detalle, notas)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    porId: db.prepare('SELECT * FROM cierres_caja WHERE id = ?'),
    listar: db.prepare('SELECT * FROM cierres_caja ORDER BY id DESC LIMIT ?'),
    // Cobros que entraron en un cierre concreto (para el detalle histórico)
    pagosDeCierre: db.prepare(`
        SELECT p.id, p.orden_id, p.metodo, p.moneda_pagada, p.monto_total, p.monto_usd,
               p.persona, p.vuelto, p.creado_en,
               m.numero AS mesa_numero, o.personas AS orden_personas
        FROM pagos p
        JOIN ordenes o ON o.id = p.orden_id
        JOIN mesas m ON m.id = o.mesa_id
        WHERE p.cierre_id = ?
        ORDER BY p.id
    `),
    // Una fila por CUENTA que entró en el cierre: es lo que sale impreso en
    // el papel del cierre del día (mesa, mesero y lo cobrado por esa cuenta).
    cuentasDeCierre: db.prepare(`
        SELECT o.id AS orden_id, m.numero AS mesa_numero, a.nombre AS area_nombre,
               u.nombre AS mesero,
               ROUND(SUM(p.monto_usd), 2) AS total_usd,
               COUNT(p.id)               AS cobros,
               MIN(p.creado_en)          AS primer_cobro_en,
               MAX(p.creado_en)          AS ultimo_cobro_en
        FROM pagos p
        JOIN ordenes o ON o.id = p.orden_id
        JOIN mesas m ON m.id = o.mesa_id
        JOIN areas a ON a.id = m.area_id
        LEFT JOIN usuarios u ON u.id = o.usuario_id
        WHERE p.cierre_id = ?
        GROUP BY o.id
        ORDER BY o.id
    `),
    // Productos vendidos en el cierre: suma las cantidades de los ítems de
    // TODAS las cuentas que entraron (para el “qué se vendió” del papel).
    productosDeCierre: db.prepare(`
        SELECT d.nombre_producto AS nombre,
               SUM(d.cantidad)                     AS cantidad,
               ROUND(SUM(d.subtotal_usd), 2)       AS total_usd,
               ROUND(SUM(d.subtotal_cop), 2)       AS total_cop
        FROM orden_detalles d
        WHERE d.orden_id IN (SELECT DISTINCT orden_id FROM pagos WHERE cierre_id = ?)
        GROUP BY d.nombre_producto
        ORDER BY cantidad DESC, d.nombre_producto
    `),
    usuarioNombre: db.prepare('SELECT nombre FROM usuarios WHERE id = ?'),
    ultimo: db.prepare('SELECT * FROM cierres_caja ORDER BY id DESC LIMIT 1'),
};

// Agrupa en un objeto { moneda: { total, total_usd, cantidad } }
function agruparPor(pagos, campo) {
    const grupos = {};
    for (const p of pagos) {
        const clave = p[campo] ?? 'otro';
        if (!grupos[clave]) grupos[clave] = { total: 0, total_usd: 0, cantidad: 0 };
        grupos[clave].total = redondear(grupos[clave].total + (Number(p.monto_total) || 0));
        grupos[clave].total_usd = redondear(grupos[clave].total_usd + (Number(p.monto_usd) || 0));
        grupos[clave].cantidad += 1;
    }
    return grupos;
}

// Resumen de lo que hay sin cerrar (para mostrarlo antes de cerrar)
function pendiente() {
    const pagos = db.prepare('SELECT * FROM pagos WHERE cierre_id IS NULL ORDER BY id').all();
    const totalUsd = redondear(pagos.reduce((a, p) => a + (Number(p.monto_usd) || 0), 0));
    const porMoneda = { USD: 0, COP: 0, VES: 0 };
    for (const p of pagos) {
        if (p.moneda_pagada in porMoneda) {
            porMoneda[p.moneda_pagada] = redondear(porMoneda[p.moneda_pagada] + p.monto_total);
        }
    }
    const ultimo = stmts.ultimo.get() || null;
    return {
        cobros: pagos.length,
        ordenes: new Set(pagos.map((p) => p.orden_id)).size,
        total_usd: totalUsd,
        total_por_moneda: porMoneda,
        por_metodo: agruparPor(pagos, 'metodo'),
        desde: pagos.length > 0 ? pagos[0].creado_en : null,
        hasta: pagos.length > 0 ? pagos[pagos.length - 1].creado_en : null,
        ultimo_cierre_en: ultimo ? ultimo.cerrado_en : null,
    };
}

// Crea el cierre con todo lo pendiente y marca esos cobros como cerrados.
// Todo ocurre en una sola transacción: o se cierra completo o no se cierra.
function cerrar({ usuarioId = null, notas = null }) {
    return db.transaction(() => {
        const pendientes = db.prepare('SELECT * FROM pagos WHERE cierre_id IS NULL ORDER BY id').all();
        if (pendientes.length === 0) {
            return { cierre: null, vacio: true };
        }

        const totalUsd = redondear(pendientes.reduce((a, p) => a + (Number(p.monto_usd) || 0), 0));
        const porMoneda = { USD: 0, COP: 0, VES: 0 };
        for (const p of pendientes) {
            if (p.moneda_pagada in porMoneda) {
                porMoneda[p.moneda_pagada] = redondear(porMoneda[p.moneda_pagada] + p.monto_total);
            }
        }

        const detalle = {
            por_metodo: agruparPor(pendientes, 'metodo'),
            por_moneda: agruparPor(pendientes, 'moneda_pagada'),
        };

        // Corte por id de orden (no por fecha): deja fuera del siguiente
        // periodo TODAS las cuentas que existían al cerrar, incluidas las
        // creadas en el mismo segundo. Así el reporte arranca de 0 exacto.
        const ordenMaxId = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM ordenes').get().m;

        const r = stmts.crear.run(
            usuarioId,
            pendientes[0].creado_en,
            pendientes.length,
            new Set(pendientes.map((p) => p.orden_id)).size,
            totalUsd,
            porMoneda.COP,
            porMoneda.VES,
            ordenMaxId,
            JSON.stringify(detalle),
            notas
        );

        const cierreId = r.lastInsertRowid;
        const marcar = db.prepare('UPDATE pagos SET cierre_id = ? WHERE id = ?');
        for (const p of pendientes) marcar.run(cierreId, p.id);

        // Se devuelve el detalle COMPLETO (pagos, cuentas y productos): con
        // él la tablet imprime el cierre del día sin una segunda llamada.
        return { cierre: porId(cierreId), vacio: false };
    })();
}

// Fila de la BD → objeto con detalle tipado
function presentar(fila) {
    if (!fila) return null;
    let detalle = null;
    if (fila.detalle) {
        try { detalle = JSON.parse(fila.detalle); } catch { detalle = null; }
    }
    return {
        id: fila.id,
        cerrado_en: fila.cerrado_en,
        desde: fila.desde,
        usuario_id: fila.usuario_id,
        cobros: fila.cobros,
        ordenes: fila.ordenes,
        total_usd: redondear(fila.total_usd),
        total_cop: redondear(fila.total_cop),
        total_ves: redondear(fila.total_ves),
        notas: fila.notas ?? null,
        detalle,
    };
}

function listar(limite = 20) {
    const n = Math.min(Math.max(Number(limite) || 20, 1), 100);
    return stmts.listar.all(n).map(presentar);
}

function porId(id) {
    const cierre = presentar(stmts.porId.get(id));
    if (!cierre) return null;
    cierre.pagos = stmts.pagosDeCierre.all(id).map((p) => ({
        id: p.id,
        orden_id: p.orden_id,
        mesa_numero: p.mesa_numero,
        metodo: p.metodo,
        moneda: p.moneda_pagada,
        monto: redondear(p.monto_total),
        monto_usd: redondear(p.monto_usd),
        persona: p.persona ?? null,
        orden_personas: p.orden_personas ?? null,
        vuelto: redondear(p.vuelto ?? 0),
        creado_en: p.creado_en,
    }));

    // Totales RECIBIDOS por moneda (lo que físicamente entró en cada una),
    // distintos de `total_usd`, que es el equivalente comparable de todo.
    // Es lo que muestra el papel del cierre del día.
    const porMoneda = { USD: 0, COP: 0, VES: 0 };
    for (const p of cierre.pagos) {
        if (p.moneda in porMoneda) porMoneda[p.moneda] = redondear(porMoneda[p.moneda] + p.monto);
    }
    cierre.total_por_moneda = porMoneda;

    // Cuentas cobradas (para la lista del papel)
    cierre.cuentas = stmts.cuentasDeCierre.all(id).map((c) => ({
        orden_id: c.orden_id,
        mesa_numero: c.mesa_numero,
        area_nombre: c.area_nombre ?? null,
        mesero: c.mesero ?? null,
        cobros: c.cobros,
        total_usd: redondear(c.total_usd),
        primer_cobro_en: c.primer_cobro_en ?? null,
        ultimo_cobro_en: c.ultimo_cobro_en ?? null,
    }));

    // Productos vendidos (cantidad y total) en el periodo cerrado
    cierre.productos = stmts.productosDeCierre.all(id).map((p) => ({
        nombre: p.nombre,
        cantidad: Number(p.cantidad) || 0,
        total_usd: redondear(p.total_usd),
        total_cop: p.total_cop != null ? redondear(p.total_cop) : null,
    }));

    // Quién cerró la caja (encabezado del papel)
    const usuario = cierre.usuario_id ? stmts.usuarioNombre.get(cierre.usuario_id) : null;
    cierre.usuario = usuario?.nombre ?? null;

    return cierre;
}

module.exports = { pendiente, cerrar, listar, porId };
