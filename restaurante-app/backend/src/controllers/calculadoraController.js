// ============================================================
//  controllers/calculadoraController.js — vuelto/cambio
//  Lo usa la tablet al momento de cobrar (FASE 3) y cualquier
//  usuario autenticado puede consultarlo.
// ============================================================
const tasaModel = require('../models/tasaModel');
const monedaService = require('../services/monedaService');
const { ApiError } = require('../middlewares/errorHandler');

// GET /api/v1/calculadora/vuelto?total_usd=10&moneda=VES&monto_recibido=500
// También acepta `total_cop` (el importe de la cuenta en pesos): cuando se
// paga en pesos se usa ese y el vuelto sale exacto, sin conversiones.
function calcularVuelto(req, res) {
    const totalUsd = Number(req.query.total_usd);
    const totalCop = req.query.total_cop === undefined ? null : Number(req.query.total_cop);
    const moneda = String(req.query.moneda ?? '').toUpperCase();
    const montoRecibido = Number(req.query.monto_recibido);

    if (!Number.isFinite(totalUsd) || totalUsd < 0) {
        throw ApiError.badRequest('total_usd debe ser un número mayor o igual a 0');
    }
    if (totalCop !== null && (!Number.isFinite(totalCop) || totalCop < 0)) {
        throw ApiError.badRequest('total_cop debe ser un número mayor o igual a 0');
    }
    if (!Number.isFinite(montoRecibido) || montoRecibido <= 0) {
        throw ApiError.badRequest('monto_recibido debe ser un número mayor que 0');
    }

    const { tasas } = tasaModel.tasasDeHoy();
    const calculo = monedaService.calcularVuelto({
        totalUsd, monedaPago: moneda, montoRecibido, tasas, totalCop,
    });

    return res.json({ ok: true, ...calculo });
}

module.exports = { calcularVuelto };