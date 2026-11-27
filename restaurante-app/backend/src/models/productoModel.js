// ============================================================
//  models/productoModel.js — productos con su categoría
//
//  El precio del menú vive en PESOS (`precio_cop`): es la verdad y no se
//  mueve cuando cambia la tasa del día. Al leer se agrega `precio_usd`, que
//  es solo la vista en dólares derivada de ese precio en pesos (los clientes
//  que ya pedían `precio_usd` siguen funcionando).
//
//  Lectura para el menú (solo activos y disponibles) y escritura para el
//  panel de administración: crear, editar (nombre / precio / descripción /
//  imagen / categoría) y listar todo, incluidos los apagados.
// ============================================================
const db = require('../config/db');
const tasaModel = require('./tasaModel');
const { precioUsdDesdeCop } = require('../services/monedaService');

const stmts = {
    // Menú activo y disponible (tablet mesero + web QR)
    listarActivos: db.prepare(`
        SELECT p.id, p.nombre, p.descripcion, p.precio_cop, p.precio_usd, p.imagen, p.opciones,
               p.disponible,
               c.id AS categoria_id, c.nombre AS categoria_nombre, c.impresora
        FROM productos p
        JOIN categorias c ON c.id = p.categoria_id
        WHERE p.activo = 1 AND p.disponible = 1
        ORDER BY c.posicion, p.nombre
    `),
    porId: db.prepare('SELECT * FROM productos WHERE id = ?'),
    // IN dinámico pero SIEMPRE con placeholders (sin interpolación de valores).
    // Solo productos activos y disponibles: nada de pedir items apagados del menú.
    // Incluye la impresora de la categoría (para separar tickets bar/parrilla).
    porIds: (ids) => {
        const placeholders = ids.map(() => '?').join(',');
        return db.prepare(
            `SELECT p.*, c.impresora FROM productos p
             JOIN categorias c ON c.id = p.categoria_id
             WHERE p.id IN (${placeholders}) AND p.activo = 1 AND p.disponible = 1`
        ).all(...ids);
    },
    // Listado del panel de administración: TODO el catálogo, activo o no
    listarTodos: db.prepare(`
        SELECT p.id, p.nombre, p.descripcion, p.precio_cop, p.precio_usd, p.imagen, p.imagen_min,
               p.opciones, p.disponible, p.activo, p.categoria_id,
               c.nombre AS categoria_nombre, c.impresora
        FROM productos p
        JOIN categorias c ON c.id = p.categoria_id
        ORDER BY c.posicion, c.nombre, p.nombre
    `),
    crear: db.prepare(`
        INSERT INTO productos
            (categoria_id, nombre, descripcion, precio_cop, precio_usd, imagen, imagen_min, opciones, disponible, activo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `),
    yaExiste: db.prepare(
        'SELECT id FROM productos WHERE categoria_id = ? AND nombre = ? COLLATE NOCASE'
    ),
    eliminar: db.prepare('DELETE FROM productos WHERE id = ?'),
    // ¿Cuántas líneas de comanda (histórico) usaron este producto? Es sólo
    // informativo: `orden_detalles.producto_id` está a ON DELETE SET NULL y
    // guarda el nombre y el precio como snapshot, así que el historial y las
    // cuentas de antaño siguen enteros después de borrar el producto.
    usos: db.prepare('SELECT COUNT(*) AS n FROM orden_detalles WHERE producto_id = ?'),
    // Edición campo a campo: se construye el UPDATE solo con lo que llega,
    // con placeholders (nunca se interpola el valor del usuario).
    actualizar: (campos) => {
        const permitidos = ['nombre', 'descripcion', 'precio_cop', 'precio_usd', 'imagen', 'imagen_min', 'opciones', 'categoria_id', 'disponible', 'activo'];
        const usados = permitidos.filter((c) => Object.prototype.hasOwnProperty.call(campos, c));
        const sql = `UPDATE productos SET ${usados.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`;
        return db.prepare(sql).run(...usados.map((c) => campos[c]), campos.id);
    },
};

// `opciones` vive en la BD como texto JSON; hacia afuera siempre sale
// como array (nunca rompe si el contenido quedó corrupto).
function parsearOpciones(fila) {
    if (!fila) return fila;
    let opciones = [];
    try {
        const crudo = typeof fila.opciones === 'string' ? JSON.parse(fila.opciones) : fila.opciones;
        if (Array.isArray(crudo)) opciones = crudo;
    } catch { opciones = []; }
    return { ...fila, opciones };
}

// Vista en dólares del precio (derivada del precio en pesos). A propósito
// NO se redondea: 26.000 COP con tasa 4.150 son 6,265060… USD, y redondear
// a 6,27 haría que el menú volviera a mostrar 26.021 pesos.
function conPrecioUsd(fila) {
    if (!fila || fila.precio_cop == null) return fila;
    const { tasas } = tasaModel.tasasDeHoy();
    const usd = precioUsdDesdeCop(fila.precio_cop, tasas);
    return usd == null ? fila : { ...fila, precio_usd: usd };
}

const preparar = (fila) => conPrecioUsd(parsearOpciones(fila));

function listarActivos() {
    return stmts.listarActivos.all().map(preparar);
}

function listarTodos() {
    return stmts.listarTodos.all().map(preparar);
}

function porId(id) {
    const fila = stmts.porId.get(id);
    return fila ? preparar(fila) : null;
}

function porIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    return stmts.porIds(ids).map(preparar);
}

// ¿Ya hay un producto con ese nombre en esa categoría? (sin distinguir
// mayúsculas: el menú no debe tener dos «Mojito»)
function yaExiste(categoriaId, nombre) {
    return !!stmts.yaExiste.get(categoriaId, String(nombre));
}

// Acepta `opciones` como array (se serializa) o ya serializado (string).
function serializarOpciones(opciones) {
    if (typeof opciones === 'string') return opciones;
    return JSON.stringify(Array.isArray(opciones) ? opciones : []);
}

// `precioCop` es el precio del menú (en pesos). `precioUsd` es la columna
// heredada: se guarda como espejo informativo de la vista en dólares, para
// que las bases viejas y las consultas SQL directas sigan viendo un número.
function crear({
    categoriaId,
    nombre,
    descripcion = null,
    precioCop,
    precioUsd = 0,
    imagen = null,
    imagenMin = null,
    opciones = [],
    disponible = 1,
}) {
    const r = stmts.crear.run(
        categoriaId, nombre, descripcion, precioCop, precioUsd,
        imagen, imagenMin, serializarOpciones(opciones), disponible
    );
    return porId(r.lastInsertRowid);
}

function actualizar(id, campos) {
    stmts.actualizar({ ...campos, id });
    return porId(id);
}

// Borra el producto del catálogo. Las comandas ya hechas NO se tocan: cada
// línea guarda su nombre y su precio, y `producto_id` pasa a NULL.
function eliminar(id) {
    const usos = stmts.usos.get(id)?.n ?? 0;
    const r = stmts.eliminar.run(id);
    return { borrados: r.changes, usos };
}

// Menú agrupado por categoría (para el autopedido QR)
// ORDER BY id conserva el orden de creación del catálogo.
function menuAgrupado() {
    const categorias = db.prepare(
        'SELECT id, nombre, impresora FROM categorias WHERE activo = 1 ORDER BY posicion'
    ).all();
    return categorias.map((c) => ({
        ...c,
        productos: db.prepare(
            'SELECT id, nombre, descripcion, precio_cop, precio_usd, imagen, opciones FROM productos WHERE categoria_id = ? AND activo = 1 AND disponible = 1 ORDER BY id'
        ).all(c.id).map(preparar),
    }));
}

module.exports = {
    listarActivos,
    listarTodos,
    porId,
    porIds,
    yaExiste,
    crear,
    actualizar,
    eliminar,
    menuAgrupado,
    parsearOpciones,
};
