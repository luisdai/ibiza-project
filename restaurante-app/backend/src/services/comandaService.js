// ============================================================
//  services/comandaService.js — validación de comandas y
//  presentación de órdenes (compartido entre mesero y QR web)
// ============================================================
const productoModel = require('../models/productoModel');
const { ApiError } = require('../middlewares/errorHandler');
const { redondear, totalesDeOrden } = require('./monedaService');
const { leerNombres } = require('../utils/personas');

// Valida la estructura de `items` enviada por mesero o cliente QR
function validarItems(items) {
    if (!Array.isArray(items) || items.length === 0) {
        throw ApiError.badRequest('Debe enviar al menos un ítem en "items"');
    }
    for (const it of items) {
        const pid = Number(it?.producto_id);
        const cant = Number(it?.cantidad);
        if (!Number.isInteger(pid) || pid <= 0) {
            throw ApiError.badRequest(`producto_id inválido en la comanda (${it?.producto_id})`);
        }
        if (!Number.isInteger(cant) || cant <= 0 || cant > 999) {
            throw ApiError.badRequest('cantidad debe ser un entero entre 1 y 999');
        }
        if (it?.notas !== undefined && typeof it.notas !== 'string') {
            throw ApiError.badRequest('"notas" debe ser texto');
        }
        // `persona` (opcional): a qué comensal se le carga el ítem. Sirve
        // para dividir la cuenta por lo pedido. null = de la mesa.
        if (it?.persona !== undefined && it?.persona !== null) {
            const persona = Number(it.persona);
            if (!Number.isInteger(persona) || persona < 1 || persona > 99) {
                throw ApiError.badRequest('"persona" debe ser un entero entre 1 y 99');
            }
        }
    }
    return items;
}

// Construye las filas de orden_detalles con snapshot del producto.
// El precio se congela en PESOS (la moneda del menú): el importe de la
// cuenta no se mueve aunque después cambie la tasa. El equivalente en
// dólares se guarda al lado, solo como vista.
function construirFilas(items, productosMap) {
    return items.map((it) => {
        const p = productosMap.get(Number(it.producto_id));
        if (!p) {
            throw ApiError.badRequest(`Producto ${it.producto_id} no encontrado o no disponible`);
        }
        const cantidad = Number(it.cantidad);
        const precioCop = redondear(p.precio_cop ?? 0, 0);
        return {
            producto_id: p.id,
            nombre_producto: p.nombre,          // snapshot (histórico)
            cantidad,
            precio_unitario_cop: precioCop,               // snapshot en pesos
            subtotal_cop: redondear(precioCop * cantidad, 0),
            precio_unitario_usd: redondear(p.precio_usd ?? 0), // vista en USD
            subtotal_usd: redondear((p.precio_usd ?? 0) * cantidad),
            notas: it.notas ?? null,
            // Comensal al que se le carga el ítem (null = ítem de la mesa)
            persona: it.persona == null ? null : Number(it.persona),
        };
    });
}

// Presentación estándar de una orden (con totales en 3 monedas).
// El total en pesos es el de la cuenta; los otros dos se derivan de ese.
function formatearOrden(orden, detalle = null) {
    return {
        id: orden.id,
        mesa_id: orden.mesa_id,
        mesa_numero: orden.mesa_numero ?? null,
        area_nombre: orden.area_nombre ?? null,
        estado: orden.estado,
        personas: orden.personas ?? null,
        // Nombres de los comensales (índice 0 = persona 1), o null si
        // nadie tiene nombre en esta cuenta.
        nombres: leerNombres(orden.nombres),
        creado_en: orden.creado_en,
        cerrado_en: orden.cerrado_en ?? null,
        totales: totalesDeOrden(orden),
        items: detalle
            ? detalle.map((d) => ({
                  id: d.id,
                  producto_id: d.producto_id,
                  nombre: d.nombre_producto,
                  cantidad: d.cantidad,
                  // En pesos (lo que se imprime) y su vista en dólares
                  precio_unitario_cop: d.precio_unitario_cop ?? null,
                  subtotal_cop: d.subtotal_cop ?? null,
                  precio_unitario_usd: d.precio_unitario_usd,
                  subtotal_usd: d.subtotal_usd,
                  notas: d.notas,
                  persona: d.persona ?? null,
              }))
            : null,
    };
}

module.exports = { validarItems, construirFilas, formatearOrden };