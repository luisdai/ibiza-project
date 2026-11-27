// ============================================================
//  controllers/mesaController.js — mesas, áreas y token QR
// ============================================================
const QRCode = require('qrcode');
const mesaModel = require('../models/mesaModel');
const ordenModel = require('../models/ordenModel');
const { totalesDeOrden } = require('../services/monedaService');
const { ApiError } = require('../middlewares/errorHandler');

// GET /api/v1/areas — áreas del salón (pestañas de la tablet)
function listarAreas(req, res) {
    return res.json({ ok: true, areas: mesaModel.listarAreas() });
}

// GET /api/v1/mesas?area_id=1 — mesas con estado y total acumulado
function listar(req, res) {
    const areaId = req.query.area_id === undefined ? null : Number(req.query.area_id);
    if (areaId !== null && (!Number.isInteger(areaId) || areaId <= 0)) {
        throw ApiError.badRequest('area_id inválido');
    }
    return res.json({ ok: true, mesas: mesaModel.listar(areaId) });
}

// GET /api/v1/mesas/:id — mesa + cuenta abierta (si existe)
function detalle(req, res) {
    const id = Number(req.params.id);
    const mesa = mesaModel.porId(id);
    if (!mesa) throw ApiError.notFound('Mesa no encontrada');

    const abierta = ordenModel.abiertaDeMesa(mesa.id);
    if (abierta) {
        return res.json({
            ok: true,
            mesa,
            orden_abierta: {
                id: abierta.id,
                estado: abierta.estado,
                creado_en: abierta.creado_en,
                totales: totalesDeOrden(abierta),
            },
        });
    }
    return res.json({ ok: true, mesa, orden_abierta: null });
}

// POST /api/v1/mesas/:id/token-qr — regenera el QR único de la mesa
function regenerarToken(req, res) {
    const id = Number(req.params.id);
    const mesa = mesaModel.porId(id);
    if (!mesa) throw ApiError.notFound('Mesa no encontrada');

    const tokenQr = mesaModel.regenerarToken(id);
    return res.json({ ok: true, mesa_id: mesa.id, token_qr: tokenQr });
}

// GET /api/v1/mesas/:id/qr?url=... — genera la imagen PNG (data URI) del QR
// que apunta al menú cliente de la mesa (URL construida por la tablet Admin).
function qrDeMesa(req, res) {
    const id = Number(req.params.id);
    const mesa = mesaModel.porId(id);
    if (!mesa) throw ApiError.notFound('Mesa no encontrada');

    const url = String(req.query.url ?? '').trim();
    if (!url || url.length > 800 || !/^https?:\/\//i.test(url)) {
        throw ApiError.badRequest('Parámetro url inválido (debe ser una URL http(s))');
    }

    QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 480 })
        .then((qr) => res.json({ ok: true, mesa_id: mesa.id, qr }))
        .catch((e) => {
            console.error('[mesas] Error generando el código QR:', e);
            res.status(500).json({
                ok: false,
                error: { code: 'QR_ERROR', message: 'No se pudo generar el código QR' },
            });
        });
}

module.exports = { listarAreas, listar, detalle, regenerarToken, qrDeMesa };