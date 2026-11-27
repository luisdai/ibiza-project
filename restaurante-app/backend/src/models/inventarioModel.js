// ============================================================
//  models/inventarioModel.js — inventario (existencias) y su libro
//
//  Dos tablas, una responsabilidad cada una:
//    · `inventario`             → el artículo y su stock actual (`cantidad`)
//    · `inventario_movimientos` → de dónde salió ese número (con signo)
//
//  Toda escritura de stock pasa por `aplicarMovimiento`: inserta la fila del
//  libro Y mueve `cantidad` en la MISMA transacción, así el stock no puede
//  quedar desincronizado de su historial.
//
//  El descuento por comanda y su devolución viven en
//  services/inventarioService.js; aquí sólo está el acceso a datos.
// ============================================================
const db = require('../config/db');

// ─── Artículos ──────────────────────────────────────────────
const stmts = {
    // Listado del panel: con el nombre del producto del menú que descuenta
    // (si lo tiene) y cuántos movimientos lleva registrados.
    listar: db.prepare(`
        SELECT i.*, p.nombre AS producto_nombre,
               (SELECT COUNT(*) FROM inventario_movimientos m WHERE m.inventario_id = i.id) AS movimientos
        FROM inventario i
        LEFT JOIN productos p ON p.id = i.producto_id
        ORDER BY i.nombre COLLATE NOCASE
    `),
    porId: db.prepare(`
        SELECT i.*, p.nombre AS producto_nombre
        FROM inventario i
        LEFT JOIN productos p ON p.id = i.producto_id
        WHERE i.id = ?
    `),
    // Artículos ligados a un producto del menú: son los que se descuentan
    // cuando ese producto se pide (puede haber más de uno: la receta).
    porProducto: db.prepare(
        'SELECT * FROM inventario WHERE producto_id = ? AND descuento <> 0'
    ),
    crear: db.prepare(`
        INSERT INTO inventario
            (nombre, medida, cantidad, minimo, descuento, producto_id,
             costo_cop, proveedor, fecha_ingreso, notas)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    // Edición campo a campo: el UPDATE se arma sólo con lo que llega, con
    // placeholders (nunca se interpola el valor del usuario).
    actualizar: (campos) => {
        const permitidos = [
            'nombre', 'medida', 'cantidad', 'minimo', 'descuento', 'producto_id',
            'costo_cop', 'proveedor', 'fecha_ingreso', 'notas',
        ];
        const usados = permitidos.filter((c) => Object.prototype.hasOwnProperty.call(campos, c));
        if (usados.length === 0) return null;
        const sql = `UPDATE inventario SET ${usados.map((c) => `${c} = ?`).join(', ')},
                     actualizado_en = datetime('now','localtime') WHERE id = ?`;
        return db.prepare(sql).run(...usados.map((c) => campos[c]), campos.id);
    },
    eliminar: db.prepare('DELETE FROM inventario WHERE id = ?'),
    // ¿Ya hay un artículo con ese nombre? (sin distinguir mayúsculas)
    yaExiste: db.prepare('SELECT id FROM inventario WHERE nombre = ? COLLATE NOCASE'),

    // ─── Libro de movimientos ───────────────────────────────
    insertarMovimiento: db.prepare(`
        INSERT INTO inventario_movimientos
            (inventario_id, tipo, cantidad, motivo, orden_id, detalle_id, usuario_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    // Suma al stock actual (con signo) y deja la hora del cambio.
    moverStock: db.prepare(`
        UPDATE inventario
        SET cantidad = cantidad + ?, actualizado_en = datetime('now','localtime')
        WHERE id = ?
    `),
    movimientos: db.prepare(`
        SELECT m.*, u.nombre AS usuario_nombre
        FROM inventario_movimientos m
        LEFT JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.inventario_id = ?
        ORDER BY m.id DESC
        LIMIT ?
    `),
    // Neto de una línea de comanda: lo descontado menos lo ya devuelto.
    // Negativo = todavía hay consumo sin devolver.
    netoDeDetalle: db.prepare(`
        SELECT inventario_id, SUM(cantidad) AS neto
        FROM inventario_movimientos
        WHERE detalle_id = ?
        GROUP BY inventario_id
    `),
    // Neto de toda la cuenta (para devolverlo al cancelar).
    netoDeOrden: db.prepare(`
        SELECT inventario_id, SUM(cantidad) AS neto
        FROM inventario_movimientos
        WHERE orden_id = ?
        GROUP BY inventario_id
    `),
};

// ¿El stock está por debajo del mínimo (o en negativo)? Se calcula al leer
// para que la pantalla no tenga que saber la regla.
function conAlerta(fila) {
    if (!fila) return fila;
    const cantidad = Number(fila.cantidad ?? 0);
    const minimo = Number(fila.minimo ?? 0);
    return { ...fila, negativo: cantidad < 0, bajo_minimo: cantidad <= minimo };
}

function listar() {
    return stmts.listar.all().map(conAlerta);
}

function porId(id) {
    return conAlerta(stmts.porId.get(id)) || null;
}

function yaExiste(nombre, exceptoId = null) {
    const fila = stmts.yaExiste.get(String(nombre));
    return !!fila && Number(fila.id) !== Number(exceptoId);
}

function crear(campos) {
    const r = stmts.crear.run(
        campos.nombre,
        campos.medida,
        campos.cantidad,
        campos.minimo,
        campos.descuento,
        campos.producto_id ?? null,
        campos.costo_cop,
        campos.proveedor ?? null,
        campos.fecha_ingreso,
        campos.notas ?? null,
    );
    return porId(r.lastInsertRowid);
}

// Crea el artículo con su existencia inicial, todo en una transacción. La
// existencia entra como un movimiento ('entrada') en vez de nacer escrita en
// la fila: así se cumple siempre que el stock de un artículo es la suma de
// su libro, y un artículo nuevo ya tiene su historial explicado.
const crearConEntrada = db.transaction((campos, usuarioId = null) => {
    const art = crear({ ...campos, cantidad: 0 });
    const inicial = Number(campos.cantidad ?? 0);
    if (inicial > 0) {
        aplicarMovimiento({
            inventarioId: art.id,
            tipo: 'entrada',
            cantidad: inicial,
            motivo: 'Existencia inicial',
            usuarioId,
        });
    }
    return porId(art.id);
});

function actualizar(id, campos) {
    stmts.actualizar({ ...campos, id });
    return porId(id);
}

// Borra el artículo y, con él, su libro de movimientos (ON DELETE CASCADE).
function eliminar(id) {
    const r = stmts.eliminar.run(id);
    return { borrados: r.changes };
}

function movimientos(inventarioId, limite = 50) {
    return stmts.movimientos.all(inventarioId, limite);
}

// ─── Escritura del stock ────────────────────────────────────
// Inserta la fila del libro y mueve `cantidad`, todo en una transacción.
// `cantidad` va con signo (positivo = entra, negativo = sale).
const aplicarMovimiento = db.transaction(
    ({ inventarioId, tipo, cantidad, motivo = null, ordenId = null, detalleId = null, usuarioId = null }) => {
        stmts.insertarMovimiento.run(
            inventarioId, tipo, cantidad, motivo, ordenId, detalleId, usuarioId
        );
        stmts.moverStock.run(cantidad, inventarioId);
        return porId(inventarioId);
    }
);

// Resumen para la cabecera de la pantalla: cuántos artículos son, cuántos
// están en alerta y cuánto vale lo que hay (costo unitario × existencia).
function resumen() {
    const filas = listar();
    const valor = filas.reduce(
        (acc, f) => acc + Number(f.costo_cop ?? 0) * Number(f.cantidad ?? 0), 0
    );
    return {
        articulos: filas.length,
        en_alerta: filas.filter((f) => f.bajo_minimo).length,
        valor_cop: Math.round(valor),
    };
}

module.exports = {
    listar,
    porId,
    porProducto: (productoId) => stmts.porProducto.all(productoId),
    yaExiste,
    crear,
    crearConEntrada,
    actualizar,
    eliminar,
    movimientos,
    aplicarMovimiento,
    netoDeDetalle: (detalleId) => stmts.netoDeDetalle.all(detalleId),
    netoDeOrden: (ordenId) => stmts.netoDeOrden.all(ordenId),
    resumen,
};
