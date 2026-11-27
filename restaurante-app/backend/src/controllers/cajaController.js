// ============================================================
//  controllers/cajaController.js — cierre de caja e historial
//  Solo admin: el cierre es un corte de dinero, no una acción de mesero.
// ============================================================
const cierreModel = require('../models/cierreModel');
const { ApiError } = require('../middlewares/errorHandler');

// ─── GET /api/v1/caja/pendiente ─────────────────────────────
// Lo que hay sin cerrar: cobros, órdenes, totales por moneda y por método.
function pendiente(req, res) {
    return res.json({ ok: true, pendiente: cierreModel.pendiente() });
}

// ─── POST /api/v1/caja/cierre  { notas? } (admin) ───────────
function cerrar(req, res) {
    const notas = typeof req.body?.notas === 'string' ? req.body.notas.trim().slice(0, 300) : null;
    const { cierre, vacio } = cierreModel.cerrar({ usuarioId: req.user.id, notas });

    if (vacio) {
        throw ApiError.badRequest('No hay cobros sin cerrar: la caja ya está al día');
    }
    return res.status(201).json({
        ok: true,
        mensaje: `Caja cerrada: ${cierre.cobros} cobros por ${cierre.total_usd} USD`,
        cierre,
    });
}

// ─── GET /api/v1/caja/cierres?limite=20 ─────────────────────
function listar(req, res) {
    return res.json({ ok: true, cierres: cierreModel.listar(req.query.limite) });
}

// ─── GET /api/v1/caja/cierres/:id ───────────────────────────
function detalle(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('ID inválido');

    const cierre = cierreModel.porId(id);
    if (!cierre) throw ApiError.notFound('Cierre no encontrado');
    return res.json({ ok: true, cierre });
}

module.exports = { pendiente, cerrar, listar, detalle };
