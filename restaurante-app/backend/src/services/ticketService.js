// ============================================================
//  services/ticketService.js — separación de comanda por impresora
//  Cada categoría define su impresora ('bar' | 'parrilla' | 'ambas'):
//    - bar      → Impresora BAR (cocteles, bebidas, aguas)
//    - parrilla → Impresora PARRILLA (comidas, parrillas)
//    - ambas    → el ítem sale en los DOS tickets
// ============================================================
const { redondear } = require('./monedaService');
const { limpiarComanda } = require('../utils/textoTicket');

const DESTINOS = ['bar', 'parrilla'];
// Sin guión largo: la térmica no lo imprime bien (ver utils/textoTicket.js).
const TITULOS = { bar: 'COMANDA - BAR', parrilla: 'COMANDA - PARRILLA' };

function destinoDe(impresora) {
    return ['bar', 'parrilla', 'ambas'].includes(impresora) ? impresora : 'bar';
}

// Separa los ítems de una comanda en tickets por impresora.
// `detalle`: filas con { producto_id, nombre_producto, cantidad, notas, subtotal_usd, impresora }
// Devuelve un array con los tickets que tienen al menos un ítem
// (si la comanda es solo bebidas, no se genera ticket de parrilla).
function separarComanda({ orden, detalle }) {
    const porDestino = { bar: [], parrilla: [] };

    for (const it of detalle) {
        const imp = destinoDe(it.impresora);
        const destinos = imp === 'ambas' ? DESTINOS : [imp];
        for (const d of destinos) {
            porDestino[d].push({
                producto_id: it.producto_id,
                nombre: it.nombre_producto,
                cantidad: it.cantidad,
                notas: it.notas ?? null,
                subtotal_cop: redondear(it.subtotal_cop ?? 0, 0),
                subtotal_usd: redondear(it.subtotal_usd ?? 0),
            });
        }
    }

    return DESTINOS
        .map((destino) => construirTicket(destino, orden, porDestino[destino]))
        .filter(Boolean);
}

function construirTicket(destino, orden, items) {
    if (items.length === 0) return null;
    const subtotal = redondear(items.reduce((acc, i) => acc + i.subtotal_usd, 0));
    const subtotalCop = redondear(items.reduce((acc, i) => acc + i.subtotal_cop, 0), 0);
    const ticket = limpiarComanda({
        destino,
        titulo: TITULOS[destino],
        orden_id: orden.id,
        mesa_numero: orden.mesa_numero ?? null,
        area_nombre: orden.area_nombre ?? null,
        creado_en: orden.creado_en ?? null,
        items,
        subtotal_cop: subtotalCop,
        subtotal_usd: subtotal,
        total_usd: redondear(orden.total_usd ?? subtotal),
        total_cop: redondear(orden.total_cop ?? subtotalCop, 0),
    });
    // El texto va DESPUÉS de limpiar: el papel y la vista previa dicen lo
    // mismo (y la tablet imprime estos mismos campos por Bluetooth).
    ticket.texto = textoPlano(ticket);
    return ticket;
}

// Vista previa en texto plano (ASCII) — útil para pantalla, preview y tests.
function textoPlano(ticket) {
    const sep = '='.repeat(32);
    const lineas = [
        sep,
        ticket.titulo,
        sep,
        `Mesa: ${ticket.mesa_numero}${ticket.area_nombre ? ` (${ticket.area_nombre})` : ''}`,
        `Cuenta: #${ticket.orden_id}`,
        `Fecha: ${ticket.creado_en}`,
        '-'.repeat(32),
    ];
    for (const i of ticket.items) {
        const fila = `${i.cantidad}x ${i.nombre}`;
        // Importe en pesos (moneda del menú) y su equivalente en dólares
        lineas.push(`${fila.padEnd(24, '.')} ${Math.round(i.subtotal_cop)} COP (${i.subtotal_usd.toFixed(2)} USD)`);
        if (i.notas) lineas.push(`   NOTA: ${i.notas}`);
    }
    lineas.push('-'.repeat(32));
    lineas.push(`Subtotal: ${Math.round(ticket.subtotal_cop)} COP (${ticket.subtotal_usd.toFixed(2)} USD)`);
    return lineas.join('\n');
}

module.exports = { separarComanda, textoPlano, DESTINOS };