// ============================================================
//  utils/factura.js — los DOS papeles del cliente
//
//  Hay dos documentos y NO son el mismo papel (ver también
//  `utils/documentoTicket.mjs`, que pone las palabras):
//
//   · `armarCuenta`  → la CUENTA del cliente (pre-cuenta). Se pide desde
//     la mesa, antes de pagar, para que el cliente revise qué llevó y
//     cuánto va. Lleva ítems, total, lo abonado y el saldo, y avisa que
//     NO es comprobante de pago.
//   · `armarFactura` → la FACTURA, cuando el cobro ya se confirmó.
//
//  Ninguna de las dos copia la división entre comensales (ni
//  `cuenta.reparto`, ni las cuotas por persona, ni `orden.personas`):
//  eso sirve para cobrar en pantalla, no se imprime. Si mañana se quiere
//  otro dato, se agrega aquí. Lo único del reparto que SÍ sube al papel es
//  el NOMBRE del comensal: el grupo dice «MIGUEL» en vez de «PERSONA 1».
//
//  OJO: CANCELAR una cuenta no imprime NADA (el cliente no pagó, así que
//  no hay documento que darle). Por eso aquí no hay un `armarCancelacion`.
// ============================================================
import { LOGO_FACTURA } from '../assets/logoRaster';
import { MENSAJE_FACTURA, MENSAJE_CUENTA, LOGO_EN_FACTURA, NOMBRE_RESTAURANTE } from '../config';
import { TIPO_FACTURA, TIPO_CUENTA } from './documentoTicket.mjs';

// "2026-09-11 14:12:05" → "11/09/2026 14:12". Si la fecha no viene en
// ese formato (o no viene), se usa la del dispositivo: la factura
// siempre lleva fecha, aunque el backend no la haya mandado.
export function fechaLegible(valor) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(valor ?? ''));
    if (m) return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
    try {
        return new Date().toLocaleString('es-VE', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit',
        });
    } catch {
        return new Date().toISOString().slice(0, 16).replace('T', ' ');
    }
}

// `orden`: la orden completa del backend (id, mesa_numero, area_nombre,
//          creado_en, items, totales).
// `mesa`:  la mesa del mapa (numero, area_nombre) — respaldo por si la
//          orden no los trae.
// `usuario`: quien imprime (nombre del mesero/admin de la sesión).
// Devuelve el objeto que consumen escpos.js y el modal de vista previa.
export function armarFactura({ orden, mesa, usuario, mensaje } = {}) {
    // La factura se imprime en PESOS (la moneda del menú): cada línea lleva
    // su importe en pesos y, al lado, la vista en dólares por si se necesita.
    const items = (orden?.items ?? orden?.detalles ?? []).map((it) => ({
        cantidad: Number(it.cantidad) || 1,
        nombre: it.nombre_producto ?? it.nombre ?? 'Ítem',
        precio_unitario_cop: it.precio_unitario_cop ?? null,
        subtotal_cop: it.subtotal_cop ?? null,
        precio_unitario_usd: it.precio_unitario_usd ?? null,
        subtotal_usd: it.subtotal_usd ?? 0,
        // Comensal al que se le cargó el ítem: el papel agrupa por persona
        // cuando la cuenta se dividió (ver documentoTicket.mjs).
        persona: it.persona ?? null,
    }));

    const totales = orden?.totales ?? {};

    return {
        // 'factura' | 'cuenta': manda la cabecera, la etiqueta del total y
        // el pie del papel (ver utils/documentoTicket.mjs).
        tipo: TIPO_FACTURA,
        negocio: NOMBRE_RESTAURANTE,
        numero: orden?.id ?? null,
        mesa: orden?.mesa_numero ?? mesa?.numero ?? null,
        area: orden?.area_nombre ?? mesa?.area_nombre ?? null,
        mesero: usuario?.nombre ?? null,
        fecha: fechaLegible(orden?.creado_en),
        items,
        // Nombres de los comensales (índice 0 = persona 1): el papel rotula
        // cada grupo con el nombre en vez de «PERSONA N».
        nombres: orden?.nombres ?? null,
        totales: {
            total_usd: totales.total_usd ?? 0,
            total_cop: totales.total_cop ?? null,
            total_ves: totales.total_ves ?? null,
        },
        mensaje: mensaje ?? MENSAJE_FACTURA,
        // Logo en mapa de bits para la impresora térmica (si está activado)
        logo: LOGO_EN_FACTURA ? LOGO_FACTURA : null,
    };
}

// CUENTA del cliente (pre-cuenta): el mismo cuerpo que la factura —los
// ítems que pidió la mesa y su total— pero es un papel DISTINTO. Se pide
// desde el mapa de mesas, antes de cobrar, para que el cliente vea cuánto
// lleva; si ya hubo abonos, se imprimen también para que sepa cuánto le
// falta. NO dice «factura»: el pie avisa que no es comprobante de pago
// (la factura real sale cuando el cobro se confirma).
//
export function armarCuenta({ orden, mesa, usuario } = {}) {
    const base = armarFactura({ orden, mesa, usuario });
    const cuenta = orden?.cuenta ?? null;
    return {
        ...base,
        tipo: TIPO_CUENTA,
        mensaje: MENSAJE_CUENTA,
        // Abonos ya registrados (si los hay) y lo que queda por cubrir.
        // El papel los usa para poner «Abonado» y «SALDO A PAGAR».
        pagado_usd: cuenta?.pagado_usd ?? 0,
        pagado_cop: cuenta?.pagado_cop ?? null,
        saldo_usd: cuenta ? cuenta.saldo_usd : base.totales.total_usd,
        saldo_cop: cuenta ? cuenta.saldo_cop : base.totales.total_cop,
        cuenta: cuenta ? { pagado_usd: cuenta.pagado_usd, pagado_cop: cuenta.pagado_cop, saldo_usd: cuenta.saldo_usd, saldo_cop: cuenta.saldo_cop } : null,
    };
}

export default { armarFactura, armarCuenta, fechaLegible };
