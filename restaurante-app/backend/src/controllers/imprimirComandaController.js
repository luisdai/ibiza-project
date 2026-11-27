// ============================================================
//  controllers/imprimirComandaController.js — impresión por red
//  POST /api/v1/imprimir-comanda
//    { orden_id }        → imprime la comanda de esa orden
//    { prueba: true }    → imprime un ticket de prueba (sin orden)
//  El ticket incluye encabezado (restaurante, mesa, mesero, hora),
//  ítems con notas y totales en USD / COP / VES. Si no hay
//  impresora de red configurada (PRINTER_HOST), devuelve el
//  ticket armado con `impreso: false` para vista previa.
// ============================================================
const ordenModel = require('../models/ordenModel');
const userModel = require('../models/userModel');
const monedaService = require('../services/monedaService');
const impresoraRed = require('../services/impresoraRedService');
const env = require('../config/env');
const { ApiError } = require('../middlewares/errorHandler');
const { registrarError, formatearError } = require('../services/logger');

// Arma el objeto ticket a partir de la orden + detalle (3 monedas).
function ordenParaTicket(orden, detalle) {
    const mesero = orden.usuario_id ? (userModel.findById(orden.usuario_id)?.nombre ?? null) : null;
    // Totales de la cuenta: el importe en pesos es el de la cuenta y los
    // otros dos se derivan de ese.
    const totales = monedaService.totalesDeOrden(orden);
    return {
        id: orden.id,
        mesa_numero: orden.mesa_numero,
        area_nombre: orden.area_nombre,
        mesero,
        creado_en: orden.creado_en,
        items: detalle.map((d) => ({
            nombre_producto: d.nombre_producto,
            cantidad: d.cantidad,
            notas: d.notas,
        })),
        totales: {
            USD: totales.total_usd,
            COP: totales.total_cop,
            VES: totales.total_ves,
        },
    };
}

// Ticket de prueba (botón "Probar Impresión" de la tablet)
function ordenPrueba() {
    return {
        id: 0,
        mesa_numero: '—',
        area_nombre: 'Prueba de impresión',
        mesero: 'Administrador',
        creado_en: new Date().toLocaleString(),
        items: [
            { nombre_producto: 'Ticket de prueba de impresión', cantidad: 1, notas: null },
            {
                nombre_producto: 'Si no imprimes, revisa PRINTER_HOST',
                cantidad: 1,
                notas: 'Configura la IP de la impresora',
            },
        ],
        totales: { USD: 0, COP: 0, VES: 0 },
    };
}

function responderError(res, error) {
    if (error instanceof ApiError) {
        return res.status(error.status).json({
            ok: false,
            error: { code: error.code, message: error.message },
        });
    }
    // La impresora de red es la causa habitual: se deja en el log la IP/puerto
    // configurados (nunca el contenido del ticket) para no depurar a ciegas.
    registrarError(
        'impresion:red',
        `impresora=${env.PRINTER_HOST || '(sin configurar)'}:${env.PRINTER_PORT} → ${formatearError(error)}`
    );
    return res.status(500).json({
        ok: false,
        error: { code: 'IMPRESION_ERROR', message: 'No se pudo imprimir. Revisa logs\\error.log' },
    });
}

async function imprimirComanda(req, res) {
    try {
        let orden;
        if (req.body?.prueba) {
            orden = ordenPrueba();
        } else {
            const ordenId = Number(req.body?.orden_id);
            if (!Number.isInteger(ordenId) || ordenId <= 0) {
                throw ApiError.badRequest('orden_id inválido (o usa { prueba: true })');
            }
            const dbOrden = ordenModel.porId(ordenId);
            if (!dbOrden) throw ApiError.notFound('Orden no encontrada');
            orden = ordenParaTicket(dbOrden, ordenModel.detalleConImpresora(ordenId));
        }

        const resultado = await impresoraRed.imprimirOrden(orden);
        return res.json({ ok: true, ...resultado, ticket: orden });
    } catch (error) {
        return responderError(res, error);
    }
}

module.exports = { imprimirComanda };