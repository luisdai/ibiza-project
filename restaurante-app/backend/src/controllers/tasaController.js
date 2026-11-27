// ============================================================
//  controllers/tasaController.js — tasas de cambio del día
//  Solo admin puede modificar; cualquier usuario autenticado
//  puede consultar.
//
//  Al cambiar una tasa se publica la del día en Cloud Firestore: el menú
//  del cliente muestra los precios en pesos, y para eso necesita la tasa
//  (los precios del menú NO se mueven: sólo cambia su vista en divisas).
// ============================================================
const tasaModel = require('../models/tasaModel');
const firestoreSync = require('../services/firestoreSync');
const { ApiError } = require('../middlewares/errorHandler');

// Publica (sin bloquear) las tasas de hoy en el menú del cliente.
function publicarTasasDeHoy() {
    const { fecha, tasas } = tasaModel.tasasDeHoy();
    firestoreSync.sincronizarTasasEnSegundoPlano(tasas, fecha);
}

function validarMoneda(moneda) {
    const m = String(moneda ?? '').toUpperCase().trim();
    if (!tasaModel.MONEDAS.includes(m)) {
        throw ApiError.badRequest(`Moneda inválida. Válidas: ${tasaModel.MONEDAS.join(', ')}`);
    }
    return m;
}

function validarTasa(tasa) {
    const t = Number(tasa);
    if (!Number.isFinite(t) || t <= 0) {
        throw ApiError.badRequest('La tasa debe ser un número mayor que 0');
    }
    return t;
}

function validarFecha(fecha) {
    if (fecha === undefined || fecha === null || fecha === '') return tasaModel.fechaLocal();
    const f = String(fecha).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) {
        throw ApiError.badRequest('Fecha inválida. Formato esperado: YYYY-MM-DD');
    }
    return f;
}

// ─── GET /api/v1/tasas ──────────────────────────────────────
function listarHoy(req, res) {
    return res.json({ ok: true, ...tasaModel.tasasDeHoy() });
}

// ─── GET /api/v1/tasas/historial?moneda=VES&dias=30 ─────────
function historial(req, res) {
    const moneda = validarMoneda(req.query.moneda || 'VES');
    let dias = Number.parseInt(req.query.dias ?? '30', 10);
    if (Number.isNaN(dias)) dias = 30;
    dias = Math.min(Math.max(dias, 1), 365);

    return res.json({ ok: true, moneda, dias, historial: tasaModel.historial(moneda, dias) });
}

// ─── POST /api/v1/tasas  { moneda, tasa, fecha? } (admin) ───
function crearOActualizar(req, res) {
    const moneda = validarMoneda(req.body?.moneda);
    const tasa = validarTasa(req.body?.tasa);
    const fecha = validarFecha(req.body?.fecha);

    const fila = tasaModel.upsertTasa({ moneda, tasa, fecha });
    publicarTasasDeHoy();
    return res.status(201).json({ ok: true, tasa: fila });
}

// ─── PUT /api/v1/tasas/:moneda  { tasa, fecha? } (admin) ────
function actualizar(req, res) {
    const moneda = validarMoneda(req.params.moneda);
    const tasa = validarTasa(req.body?.tasa);
    const fecha = validarFecha(req.body?.fecha);

    const fila = tasaModel.upsertTasa({ moneda, tasa, fecha });
    publicarTasasDeHoy();
    return res.json({ ok: true, tasa: fila });
}

module.exports = { listarHoy, historial, crearOActualizar, actualizar };