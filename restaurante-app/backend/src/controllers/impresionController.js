// ============================================================
//  controllers/impresionController.js — tickets ESC/POS
//  Genera los tickets separados por impresora (BAR / PARRILLA).
//  - Con `items`: imprime SOLO los ítems nuevos de la comanda.
//  - Sin `items`: imprime la cuenta completa (factura).
// ============================================================
const ordenModel = require('../models/ordenModel');
const productoModel = require('../models/productoModel');
const comandaService = require('../services/comandaService');
const ticketService = require('../services/ticketService');
const { ApiError } = require('../middlewares/errorHandler');
const { registrarError, formatearError } = require('../services/logger');

// POST /api/v1/impresion/comanda  { orden_id, items? }
// Sin `items` es el camino de la FACTURA/REIMPRESIÓN de la cuenta completa.
// Todo el flujo va dentro de un try/catch que deja la traza en
// logs\error.log: si la factura no sale, se sabe si falló el detalle de la
// orden, el armado de los tickets o la separación por impresora — en vez de
// un 500 genérico imposible de diagnosticar desde la tablet.
function comanda(req, res) {
    const ordenId = Number(req.body?.orden_id);
    const esFactura = req.body?.items === undefined;

    try {
        if (!Number.isInteger(ordenId) || ordenId <= 0) {
            throw ApiError.badRequest('orden_id inválido');
        }
        const orden = ordenModel.porId(ordenId);
        if (!orden) throw ApiError.notFound('Orden no encontrada');

        let detalle;
        if (!esFactura) {
            // Comanda recién enviada: se imprimen solo estos ítems
            const items = comandaService.validarItems(req.body.items);
            const productos = productoModel.porIds(items.map((it) => Number(it.producto_id)));
            const map = new Map(productos.map((p) => [p.id, p]));
            detalle = items.map((it) => {
                const p = map.get(Number(it.producto_id));
                if (!p) throw ApiError.badRequest(`Producto ${it.producto_id} no disponible`);
                const cantidad = Number(it.cantidad);
                return {
                    producto_id: p.id,
                    nombre_producto: p.nombre,
                    cantidad,
                    notas: it.notas ?? null,
                    // Importe en pesos (lo que se imprime) y su vista en USD
                    subtotal_cop: (p.precio_cop ?? 0) * cantidad,
                    subtotal_usd: p.precio_usd * cantidad,
                    impresora: p.impresora || 'bar',
                };
            });
        } else {
            // Factura / reimpresión: toda la cuenta con su impresora guardada
            detalle = ordenModel.detalleConImpresora(orden.id);
        }

        const tickets = ticketService.separarComanda({ orden, detalle });
        return res.json({ ok: true, tickets });
    } catch (error) {
        // Los errores de validación (400/404) son del cliente, no de la
        // impresión: se responden tal cual. Todo lo demás se registra.
        if (!(error instanceof ApiError)) {
            registrarError(
                esFactura ? 'factura:backend' : 'comanda:backend',
                `orden=${ordenId || '?'} → ${formatearError(error)}`
            );
            return res.status(500).json({
                ok: false,
                error: {
                    code: 'IMPRESION_ERROR',
                    message: 'No se pudo generar el ticket. Revisa logs\\error.log',
                },
            });
        }
        throw error;
    }
}

module.exports = { comanda };