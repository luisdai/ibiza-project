// ============================================================
//  services/inventarioService.js — el stock baja solo
//
//  Regla del local: el inventario es de lo que el administrador carga a
//  mano, y se descuenta solo. Cuando entra una comanda se resta
//  (`descuento` × cantidad) de cada artículo ligado a ese producto del
//  menú; si después el ítem se quita de la cuenta (entero o sólo unas
//  unidades) o la cuenta se cancela, se devuelve exactamente lo que se
//  había restado.
//
//  El libro de movimientos es la fuente de verdad de esa cuenta: la
//  devolución mira el NETO de la línea (o de la orden) y sólo devuelve lo
//  que siga descontado. Así llamar dos veces a la devolución no infla el
//  stock, y una línea que nunca descontó nada no devuelve nada.
//
//  Nunca se bloquea un pedido por falta de existencia: el mesero no puede
//  discutir con el cliente. El stock baja a negativo y la pantalla lo
//  marca en rojo (ver `inventarioModel.conAlerta`).
// ============================================================
const inventarioModel = require('../models/inventarioModel');
const { ApiError } = require('../middlewares/errorHandler');

// Las cantidades del inventario no son dinero: 0,06 botellas, 1,5 kg…
// Tres decimales es de sobra y evita el ruido de los flotantes.
const cantidad = (n) => Math.round(Number(n) * 1000) / 1000;

// Artículos que un producto del menú descuenta al venderse. Se leen en
// cada comanda (y no se cachean) porque el administrador puede ligar o
// desligar un artículo en cualquier momento.
function articulosDe(productoId) {
    return inventarioModel.porProducto(productoId);
}

// ─── Descuento al entrar la comanda ─────────────────────────
// `detalles` = [{ id, producto_id, cantidad }] (el id es la línea de
// orden_detalles recién creada). Devuelve el resumen para el log.
//
// Se llama DENTRO de la transacción que inserta los ítems (ver
// models/ordenModel.agregarItems): o queda el pedido con su descuento, o
// no queda ni una cosa ni la otra.
function descontarPorComanda(ordenId, detalles, usuarioId = null) {
    const tocados = [];
    for (const d of detalles) {
        const usados = articulosDe(d.producto_id);
        if (usados.length === 0) continue;
        for (const art of usados) {
            const baja = cantidad(Number(d.cantidad) * Number(art.descuento ?? 1));
            if (baja === 0) continue;
            inventarioModel.aplicarMovimiento({
                inventarioId: art.id,
                tipo: 'comanda',
                cantidad: -baja,
                motivo: `Pedido (cuenta #${ordenId})`,
                ordenId,
                detalleId: d.id,
                usuarioId,
            });
            tocados.push({ inventario_id: art.id, nombre: art.nombre, cantidad: -baja });
        }
    }
    return { descuentos: tocados.length, articulos: tocados };
}

// ─── Devolución ─────────────────────────────────────────────
// Devuelve lo que siga descontado de esas filas del libro (neto negativo).
// Es idempotente: repetir la llamada no vuelve a sumar.
function devolver(netos, { ordenId, detalleId = null, motivo, usuarioId = null }) {
    const devueltos = [];
    for (const fila of netos) {
        const neto = Number(fila.neto ?? 0);
        if (neto >= 0) continue;                 // sin consumo pendiente
        inventarioModel.aplicarMovimiento({
            inventarioId: fila.inventario_id,
            tipo: 'devolucion',
            cantidad: cantidad(-neto),           // positivo: vuelve al stock
            motivo,
            ordenId,
            detalleId,
            usuarioId,
        });
        devueltos.push({ inventario_id: fila.inventario_id, cantidad: cantidad(-neto) });
    }
    return { devueltos: devueltos.length, articulos: devueltos };
}

// Se quita UNA línea de la cuenta: sólo vuelve lo de esa línea.
function devolverPorDetalle(ordenId, detalleId, usuarioId = null) {
    return devolver(inventarioModel.netoDeDetalle(detalleId), {
        ordenId,
        detalleId,
        motivo: `Ítem quitado (cuenta #${ordenId})`,
        usuarioId,
    });
}

// Se le bajan unidades a UNA línea (x2 → x1): vuelve al stock la parte de
// esas unidades. La receta manda (el `descuento` por unidad del artículo) y
// nunca se devuelve más de lo que siga descontado por esa línea, así la
// línea que después se quite entera no infla el stock con lo ya devuelto.
function devolverUnidadesPorDetalle(ordenId, detalleId, unidades, usuarioId = null) {
    const quitar = cantidad(unidades);
    if (!(quitar > 0)) return { devueltos: 0, articulos: [] };

    const netos = [];
    for (const fila of inventarioModel.netoDeDetalle(detalleId)) {
        const pendiente = cantidad(-Number(fila.neto ?? 0));
        if (!(pendiente > 0)) continue;                 // esa línea no descontó nada
        const art = inventarioModel.porId(fila.inventario_id);
        const vuelve = Math.min(cantidad(Number(art?.descuento ?? 1) * quitar), pendiente);
        if (!(vuelve > 0)) continue;
        netos.push({ inventario_id: fila.inventario_id, neto: -vuelve });
    }

    return devolver(netos, {
        ordenId,
        detalleId,
        motivo: `Unidades quitadas (cuenta #${ordenId})`,
        usuarioId,
    });
}

// Se cancela la cuenta entera: vuelve todo lo que quedara descontado.
function devolverPorOrden(ordenId, usuarioId = null) {
    return devolver(inventarioModel.netoDeOrden(ordenId), {
        ordenId,
        motivo: `Cuenta #${ordenId} cancelada`,
        usuarioId,
    });
}

// ─── Movimientos a mano (panel de administración) ───────────
// Llegó mercancía: suma existencia.
function registrarEntrada(id, cantidadEntrada, { motivo = null, usuarioId = null } = {}) {
    const art = exigirArticulo(id);
    const suma = cantidad(cantidadEntrada);
    if (!(suma > 0)) throw ApiError.badRequest('La entrada debe ser mayor que cero');
    return inventarioModel.aplicarMovimiento({
        inventarioId: art.id,
        tipo: 'entrada',
        cantidad: suma,
        motivo: motivo || 'Entrada de mercancía',
        usuarioId,
    });
}

// Conteo físico: el conteo que se cuenta en el local manda, y la
// diferencia queda registrada como ajuste (sirve para ver mermas).
function ajustarConteo(id, conteo, { motivo = null, usuarioId = null } = {}) {
    const art = exigirArticulo(id);
    const destino = cantidad(conteo);
    if (!Number.isFinite(destino)) throw ApiError.badRequest('El conteo debe ser un número');
    const delta = cantidad(destino - Number(art.cantidad ?? 0));
    if (delta === 0) return art;
    return inventarioModel.aplicarMovimiento({
        inventarioId: art.id,
        tipo: 'ajuste',
        cantidad: delta,
        motivo: motivo || 'Ajuste por conteo',
        usuarioId,
    });
}

function exigirArticulo(id) {
    const art = inventarioModel.porId(id);
    if (!art) throw ApiError.notFound('Artículo de inventario no encontrado');
    return art;
}

module.exports = {
    descontarPorComanda,
    devolverPorDetalle,
    devolverUnidadesPorDetalle,
    devolverPorOrden,
    registrarEntrada,
    ajustarConteo,
};
