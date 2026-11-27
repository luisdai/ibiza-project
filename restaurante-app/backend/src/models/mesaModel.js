// ============================================================
//  models/mesaModel.js — mesas con su área y total acumulado
// ============================================================
const db = require('../config/db');

const baseSelect = `
    SELECT m.id, m.numero, m.capacidad, m.estado, m.token_qr, m.area_id, m.activo,
           a.nombre AS area_nombre, a.posicion AS area_posicion,
           COALESCE((
               SELECT SUM(o.total_usd) FROM ordenes o
               WHERE o.mesa_id = m.id AND o.estado = 'abierta'
           ), 0) AS total_acumulado_usd,
           COALESCE((
               SELECT SUM(o.total_cop) FROM ordenes o
               WHERE o.mesa_id = m.id AND o.estado = 'abierta'
           ), 0) AS total_acumulado_cop
    FROM mesas m
    JOIN areas a ON a.id = m.area_id
`;

// Una mesa quitada del salón (`activo = 0`) no se muestra… salvo que
// todavía tenga una cuenta abierta: entonces debe verse para poder
// cobrarla, y desaparece sola al cerrarla.
const SOLO_VISIBLES = `
    (m.activo = 1 OR EXISTS (
        SELECT 1 FROM ordenes o WHERE o.mesa_id = m.id AND o.estado = 'abierta'
    ))
`;

const stmts = {
    listar: db.prepare(
        `${baseSelect} WHERE ${SOLO_VISIBLES} ORDER BY a.posicion, CAST(m.numero AS INTEGER), m.numero`
    ),
    porArea: db.prepare(
        `${baseSelect} WHERE m.area_id = ? AND ${SOLO_VISIBLES} ORDER BY CAST(m.numero AS INTEGER), m.numero`
    ),
    porId: db.prepare(`${baseSelect} WHERE m.id = ?`),
    porToken: db.prepare(
        `SELECT m.*, a.nombre AS area_nombre, a.posicion AS area_posicion
         FROM mesas m JOIN areas a ON a.id = m.area_id
         WHERE m.token_qr = ?`
    ),
    porNumero: db.prepare(
        `SELECT m.*, a.nombre AS area_nombre, a.posicion AS area_posicion
         FROM mesas m JOIN areas a ON a.id = m.area_id
         WHERE m.numero = ?`
    ),
    setEstado: db.prepare('UPDATE mesas SET estado = ? WHERE id = ?'),
    regenerarToken: db.prepare('UPDATE mesas SET token_qr = lower(hex(randomblob(16))) WHERE id = ?'),
    listarAreas: db.prepare('SELECT id, nombre, posicion FROM areas ORDER BY posicion'),
};

function listar(areaId = null) {
    return areaId ? stmts.porArea.all(areaId) : stmts.listar.all();
}

function porId(id) {
    return stmts.porId.get(id) || null;
}

function porToken(token) {
    return stmts.porToken.get(token) || null;
}

// Mesa por su número visible ("1", "7"…), usado por los QR sin token
function porNumero(numero) {
    return stmts.porNumero.get(String(numero)) || null;
}

function setEstado(id, estado) {
    stmts.setEstado.run(estado, id);
}

function ocupar(id) {
    setEstado(id, 'ocupada');
}

function liberar(id) {
    setEstado(id, 'libre');
}

// Genera un token QR nuevo (32 hex aleatorios) y lo devuelve
function regenerarToken(id) {
    stmts.regenerarToken.run(id);
    return porId(id).token_qr;
}

function listarAreas() {
    return stmts.listarAreas.all();
}

module.exports = { listar, porId, porToken, porNumero, setEstado, ocupar, liberar, regenerarToken, listarAreas };