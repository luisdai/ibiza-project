// ============================================================
//  models/categoriaModel.js — categorías del menú
//  Cada categoría define en qué impresora sale (bar / parrilla / ambas).
// ============================================================
const db = require('../config/db');

const stmts = {
    listar: db.prepare(`
        SELECT c.id, c.nombre, c.impresora, c.activo, c.posicion,
               (SELECT COUNT(*) FROM productos p WHERE p.categoria_id = c.id) AS productos
        FROM categorias c
        ORDER BY c.posicion, c.nombre
    `),
    porId: db.prepare('SELECT * FROM categorias WHERE id = ?'),
    porNombre: db.prepare('SELECT * FROM categorias WHERE nombre = ? COLLATE NOCASE'),
    crear: db.prepare('INSERT INTO categorias (nombre, impresora, posicion) VALUES (?, ?, ?)'),
    siguientePosicion: db.prepare('SELECT COALESCE(MAX(posicion), 0) + 1 AS p FROM categorias'),
    // Cuántos productos cuelgan de la categoría: el borrado se NIEGA si hay
    // alguno, así que primero se cuenta.
    productos: db.prepare('SELECT COUNT(*) AS n FROM productos WHERE categoria_id = ?'),
    eliminar: db.prepare('DELETE FROM categorias WHERE id = ?'),
    // Edición campo a campo (renombrar / cambiar de impresora): se construye
    // el UPDATE sólo con lo que llega y SIEMPRE con placeholders.
    actualizar: (campos) => {
        const permitidos = ['nombre', 'impresora', 'activo', 'posicion'];
        const usados = permitidos.filter((c) => Object.prototype.hasOwnProperty.call(campos, c));
        const sql = `UPDATE categorias SET ${usados.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`;
        return db.prepare(sql).run(...usados.map((c) => campos[c]), campos.id);
    },
};

function listar() {
    return stmts.listar.all();
}

function porId(id) {
    return stmts.porId.get(id) || null;
}

// Búsqueda sin distinguir mayúsculas: evita duplicar «Bebidas»/«bebidas»
function porNombre(nombre) {
    return stmts.porNombre.get(String(nombre)) || null;
}

function crear({ nombre, impresora = 'bar', posicion = null }) {
    const pos = posicion ?? stmts.siguientePosicion.get().p;
    const r = stmts.crear.run(nombre, impresora, pos);
    return porId(r.lastInsertRowid);
}

// Renombrar (y/o cambiar la impresora) una categoría existente. El
// catálogo de productos no se toca: los productos siguen colgando del
// mismo `categoria_id`, sólo cambia el nombre que se muestra.
function actualizar(id, campos) {
    if (!campos || !Object.keys(campos).length) return porId(id);
    stmts.actualizar({ ...campos, id });
    return porId(id);
}

// Cuántos productos tiene la categoría (0 = se puede borrar).
function contarProductos(id) {
    return stmts.productos.get(id)?.n ?? 0;
}

// Borra la categoría del catálogo. Devuelve `{ borrados, productos }`:
// `productos` es lo que colgaba de ella (el controlador no borra una
// categoría con productos: los dejaría huérfanos y sin impresora).
function eliminar(id) {
    const productos = contarProductos(id);
    const r = stmts.eliminar.run(id);
    return { borrados: r.changes, productos };
}

module.exports = { listar, porId, porNombre, crear, actualizar, contarProductos, eliminar };
