// ============================================================
//  services/monedaService.js — cálculo multimoneda
//
//  La MONEDA BASE del negocio es el PESO (COP): el menú se define en
//  pesos y los importes de la cuenta se guardan en pesos, de modo que
//  el precio de un producto NO se mueve cuando cambia la tasa del día.
//  El dólar y el bolívar son vistas derivadas.
//
//  `tasas_cambio` sigue guardando la tasa de mercado como siempre:
//  unidades de "moneda" por 1 USD (USD → 1, COP → 4000, VES → 36.5).
// ============================================================
const { ApiError } = require('../middlewares/errorHandler');

const MONEDAS = ['USD', 'COP', 'VES'];

// Moneda en la que se define el menú y se guardan los importes de las cuentas
const MONEDA_BASE = 'COP';

function redondear(n, decimales = 2) {
    const f = 10 ** decimales;
    return Math.round((n + Number.EPSILON) * f) / f;
}

function validarMoneda(moneda) {
    const m = String(moneda ?? '').toUpperCase().trim();
    if (!MONEDAS.includes(m)) {
        throw ApiError.badRequest(`Moneda inválida. Válidas: ${MONEDAS.join(', ')}`);
    }
    return m;
}

function tasaDe(moneda, tasas) {
    const t = (tasas || []).find((x) => x.moneda === moneda);
    return t ? t.tasa : null;
}

// Convierte un monto en USD a otra moneda usando las tasas dadas
function usdAMoneda(montoUsd, moneda, tasas) {
    const t = tasaDe(moneda, tasas);
    if (t == null) throw ApiError.badRequest(`No hay tasa registrada para ${moneda}`);
    return redondear(montoUsd * t);
}

function monedaAUsd(monto, moneda, tasas) {
    const t = tasaDe(moneda, tasas);
    if (t == null) throw ApiError.badRequest(`No hay tasa registrada para ${moneda}`);
    return redondear(monto / t);
}

// ─── Base en pesos (COP) ────────────────────────────────────
// Tasa de la moneda base (pesos por 1 USD).
function tasaBase(tasas) {
    return tasaDe(MONEDA_BASE, tasas);
}

// Convierte un monto en `moneda` a la moneda base (pesos). Devuelve null
// (en vez de lanzar) si falta alguna tasa: los llamadores de la base
// prefieren caer a la vista en dólares antes que romper la respuesta.
function aCop(monto, moneda, tasas) {
    if (monto == null) return null;
    const m = String(moneda ?? '').toUpperCase();
    if (m === MONEDA_BASE) return redondear(monto);
    const t = tasaDe(m, tasas);
    const tb = tasaBase(tasas);
    if (t == null || tb == null) return null;
    return redondear((monto / t) * tb);
}

// Convierte un monto en la moneda base (pesos) a `moneda`.
function deCop(montoCop, moneda, tasas) {
    if (montoCop == null) return null;
    const m = String(moneda ?? '').toUpperCase();
    if (m === MONEDA_BASE) return redondear(montoCop);
    const t = tasaDe(m, tasas);
    const tb = tasaBase(tasas);
    if (t == null || tb == null || tb === 0) return null;
    return redondear((montoCop / tb) * t);
}

// Vista en dólares de un precio definido en pesos.
// A PROPÓSITO no se redondea: redondear aquí perdería los pesos al volver
// a convertir (26.000 COP con tasa 4.150 son 6,265060… USD, no 6,27).
function precioUsdDesdeCop(precioCop, tasas) {
    const tb = tasaBase(tasas);
    if (precioCop == null || tb == null || tb === 0) return null;
    return Number(precioCop) / tb;
}

// Totales de los tres monederos a partir del total en pesos (la verdad)
function totalesDesdeCop(totalCop, tasas) {
    const cop = Number(totalCop) || 0;
    return {
        total_usd: redondear(deCop(cop, 'USD', tasas) ?? 0),
        total_cop: redondear(cop),
        total_ves: redondear(deCop(cop, 'VES', tasas) ?? 0),
    };
}

// Totales de una orden: manda el total en pesos guardado en la cuenta.
// Las órdenes viejas (anteriores a la base en pesos) se siguen mostrando
// con el cálculo en dólares de siempre.
function totalesDeOrden(orden) {
    const tasas = tasasDeOrden(orden);
    const cop = Number(orden?.total_cop);
    if (Number.isFinite(cop) && cop > 0 && tasaBase(tasas) != null) {
        return totalesDesdeCop(cop, tasas);
    }
    return totalesMultimoneda(orden?.total_usd ?? 0, tasas);
}

// Importe de la cuenta expresado en `moneda`. Cuando se paga en la moneda
// base y conocemos el importe exacto en pesos, se usa ese sin convertir
// (evita el redondeo de ida y vuelta que dejaba «faltan 20 COP»).
function montoEnMoneda(totalUsd, totalCop, moneda, tasas) {
    if (moneda === MONEDA_BASE && totalCop != null) return redondear(totalCop);
    return usdAMoneda(totalUsd, moneda, tasas);
}

// Totales de una orden en las 3 monedas
function totalesMultimoneda(totalUsd, tasas) {
    return {
        total_usd: redondear(totalUsd),
        total_cop: usdAMoneda(totalUsd, 'COP', tasas),
        total_ves: usdAMoneda(totalUsd, 'VES', tasas),
    };
}


// Construye la lista de tasas a partir del snapshot guardado en la orden
function tasasDeOrden(orden) {
    return [
        { moneda: 'USD', tasa: 1 },
        { moneda: 'COP', tasa: orden.tasa_usd_cop },
        { moneda: 'VES', tasa: orden.tasa_usd_ves },
    ].filter((t) => t.tasa != null);
}

// ─── Calculadora de vuelto/cambio ───────────────────────────
// totalUsd: total de la cuenta en USD
// totalCop: total exacto en pesos (opcional; manda si se paga en pesos)
// monedaPago: moneda con la que paga el cliente (USD/COP/VES)
// montoRecibido: dinero entregado en esa moneda
// Devuelve el vuelto en la moneda pagada y el equivalente en USD.
function calcularVuelto({ totalUsd, monedaPago, montoRecibido, tasas, totalCop = null }) {
    const moneda = validarMoneda(monedaPago);
    const recibido = redondear(montoRecibido);
    if (!Number.isFinite(recibido) || recibido <= 0) {
        throw ApiError.badRequest('monto_recibido debe ser un número mayor que 0');
    }

    const totalEnMoneda = montoEnMoneda(totalUsd, totalCop, moneda, tasas);
    const vuelto = redondear(recibido - totalEnMoneda);
    const suficiente = vuelto >= 0;
    const tasa = tasaDe(moneda, tasas);

    return {
        moneda,
        monto_recibido: recibido,
        total_a_pagar: totalEnMoneda,
        vuelto: suficiente ? vuelto : 0,
        suficiente,
        faltante: suficiente ? 0 : redondear(Math.abs(vuelto)),
        en_usd: {
            total: redondear(totalUsd),
            vuelto: suficiente ? redondear(vuelto / tasa) : 0,
        },
    };
}

// ─── Calculadora de abonos / cobro sobre el saldo ────────────
// saldoUsd: lo que aún falta por cubrir de la cuenta (en USD).
// saldoCop: el mismo saldo pero en pesos (opcional y exacto). Cuando se
//           paga en pesos manda este: así el cajero teclea el importe que
//           ve y la cuenta cierra sin centavos colgando.
// A diferencia de calcularVuelto (que exige cubrir el total), aquí un
// monto menor se acepta como abono parcial: el cliente puede pagar una
// parte en bolívares y el resto en pesos o dólares.
function calcularPago({ saldoUsd, monedaPago, montoRecibido, tasas, saldoCop = null }) {
    const moneda = validarMoneda(monedaPago);
    const recibido = redondear(montoRecibido);
    if (!Number.isFinite(recibido) || recibido <= 0) {
        throw ApiError.badRequest('monto_recibido debe ser un número mayor que 0');
    }
    const tasa = tasaDe(moneda, tasas);
    if (tasa == null) throw ApiError.badRequest(`No hay tasa registrada para ${moneda}`);

    const saldo = redondear(saldoUsd);
    const saldoEnPesos = saldoCop == null ? null : redondear(saldoCop);
    const saldoEnMoneda = montoEnMoneda(saldo, saldoEnPesos, moneda, tasas);
    const montoUsdRecibido = redondear(recibido / tasa);

    // Tolerancia de medio centavo: el redondeo no debe obligar a pagar de más
    const cubre = recibido + 0.005 >= saldoEnMoneda;

    // Lo que realmente se abona a la cuenta (sin contar el vuelto)
    const montoAplicado = cubre ? saldoEnMoneda : recibido;
    const montoUsdAplicado = cubre ? saldo : montoUsdRecibido;
    const vuelto = cubre ? redondear(recibido - saldoEnMoneda) : 0;
    const faltante = cubre ? 0 : redondear(saldoEnMoneda - recibido);

    // Lo abonado expresado en pesos: si el pago cierra la cuenta, se abona
    // exactamente el saldo en pesos (nada de redondeos de ida y vuelta).
    const montoCopAplicado = cubre && saldoEnPesos != null
        ? saldoEnPesos
        : (aCop(montoAplicado, moneda, tasas) ?? redondear(montoAplicado));

    return {
        moneda,
        monto_recibido: recibido,
        saldo_a_cubrir: saldo,            // en USD
        saldo_a_cubrir_cop: saldoEnPesos, // en pesos (exacto)
        total_a_pagar: saldoEnMoneda,     // lo que resta, en la moneda pagada
        monto_aplicado: montoAplicado,
        monto_usd_aplicado: montoUsdAplicado,
        monto_cop_aplicado: montoCopAplicado,
        vuelto,
        saldo_restante_usd: cubre ? 0 : redondear(saldo - montoUsdAplicado),
        saldo_restante_cop: saldoEnPesos == null
            ? null
            : Math.max(redondear(saldoEnPesos - montoCopAplicado), 0),
        cubre,
        suficiente: cubre,                // compatibilidad con calcularVuelto
        faltante,
        en_usd: {
            total: saldo,
            monto_recibido: montoUsdRecibido,
            vuelto: cubre ? redondear(vuelto / tasa) : 0,
        },
    };
}

// ─── Reparto de la cuenta entre los comensales ──────────────
// La cuota se calcula sobre el TOTAL de la cuenta (no sobre el saldo), así
// la parte de cada persona no cambia porque otro haya pagado en otra moneda.
// La última que paga cubre lo que quede, para que el redondeo no deje
// centavos colgando. Los cobros sin persona asignada se reparten a las
// primeras personas que aún deben, de modo que el reparto cuadre igual.
// Lo que PIDIÓ cada comensal, a partir del detalle de la cuenta.
// `detalle`: filas de orden_detalles con `persona`, `subtotal_usd` y
// `subtotal_cop`. Los ítems SIN persona (de la mesa / compartidos) se
// reparten en partes iguales entre los comensales, para que la suma de
// cargos siga siendo el total de la cuenta.
// Devuelve [{ persona, cargo_usd, cargo_cop }] (1..comensales) o null si
// NINGÚN ítem tiene persona (entonces el reparto es el de siempre: partes
// iguales).
function cargosPorPersona(detalle, comensales) {
    const n = Number(comensales);
    if (!Number.isInteger(n) || n < 1) return null;

    const usd = new Array(n + 1).fill(0);
    const cop = new Array(n + 1).fill(0);
    let compartidoUsd = 0;
    let compartidoCop = 0;
    let algunoAsignado = false;

    for (const d of detalle ?? []) {
        const p = Number(d.persona);
        const su = Number(d.subtotal_usd) || 0;
        const sc = Number(d.subtotal_cop) || 0;
        if (Number.isInteger(p) && p >= 1 && p <= n) {
            usd[p] = redondear(usd[p] + su);
            cop[p] += sc;
            algunoAsignado = true;
        } else {
            compartidoUsd = redondear(compartidoUsd + su);
            compartidoCop += sc;
        }
    }
    if (!algunoAsignado) return null;

    return Array.from({ length: n }, (_, i) => {
        const p = i + 1;
        return {
            persona: p,
            cargo_usd: redondear(usd[p] + compartidoUsd / n),
            cargo_cop: Math.round(cop[p] + compartidoCop / n),
        };
    });
}

// Reparto de la cuenta entre los comensales.
// - Sin `cargos`: en PARTES IGUALES (como siempre).
// - Con `cargos` (lo que pidió cada uno): a cada persona se le cobra lo
//   suyo, así la división respeta el pedido de cada una.
// La última que paga cubre lo que quede, para que el redondeo no deje
// centavos colgando. Los pagos sin persona se reparten a las primeras que
// aún deben, de modo que el reparto cuadre igual.
function repartoPorPersona({ total, saldoUsd, pagos, comensales, tasas, cargos = null }) {
    const cuotaUsd = redondear(total / comensales);
    const cargoDe = (n) => {
        const c = cargos?.find((x) => Number(x.persona) === n);
        return c ? redondear(c.cargo_usd ?? 0) : cuotaUsd;
    };
    const cargoCopDe = (n) => {
        const c = cargos?.find((x) => Number(x.persona) === n);
        return c && c.cargo_cop != null ? Math.round(c.cargo_cop) : null;
    };

    const pagadoPorPersona = new Map();
    let creditoSinAsignar = 0;

    for (const p of pagos) {
        const usd = Number(p.monto_usd) || 0;
        const n = Number(p.persona);
        if (Number.isInteger(n) && n > 0) {
            pagadoPorPersona.set(n, redondear((pagadoPorPersona.get(n) || 0) + usd));
        } else {
            creditoSinAsignar = redondear(creditoSinAsignar + usd);
        }
    }

    // Quién sigue debiendo y cuánto
    const porPersona = [];
    for (let n = 1; n <= comensales; n++) {
        const cargo = cargoDe(n);
        const cargoCop = cargoCopDe(n);
        let pagado = pagadoPorPersona.get(n) || 0;
        if (pagado + 0.005 < cargo && creditoSinAsignar > 0) {
            const cubre = Math.min(redondear(cargo - pagado), creditoSinAsignar);
            creditoSinAsignar = redondear(creditoSinAsignar - cubre);
            pagado = redondear(pagado + cubre);
        }
        porPersona.push({
            persona: n,
            // `cuota_usd` se conserva por compatibilidad: ahora es lo que
            // le toca a esa persona (su cargo si hay cargos, o la cuota).
            cuota_usd: cargo,
            cuota_cop: cargoCop,
            cargo_usd: cargo,
            cargo_cop: cargoCop,
            pagado_usd: pagado,
            pendiente_usd: 0,
            pendiente_cop: null,
            pagada: pagado + 0.005 >= cargo,
        });
    }

    // Lo que se le cobra a cada una: su cargo/cuota, salvo la última que debe,
    // que se lleva lo que quede (así el redondeo no deja centavos colgando).
    const deben = porPersona.filter((x) => !x.pagada);
    let restante = saldoUsd;
    deben.forEach((x, i) => {
        const esUltima = i === deben.length - 1;
        const falta = redondear(x.cuota_usd - x.pagado_usd);
        x.pendiente_usd = esUltima
            ? redondear(Math.max(restante, 0))
            : redondear(Math.min(falta, Math.max(restante, 0)));
        restante = redondear(Math.max(restante - x.pendiente_usd, 0));
    });
    // Pendiente en pesos (para mostrarlo exacto): proporción de su cargo.
    for (const x of porPersona) {
        if (x.pendiente_usd <= 0) { x.pendiente_cop = 0; continue; }
        x.pendiente_cop = x.cuota_cop != null && x.cuota_usd > 0
            ? Math.round(x.cuota_cop * (x.pendiente_usd / x.cuota_usd))
            : null;
    }

    const pagadas = porPersona.filter((x) => x.pagada).length;
    return {
        personas: comensales,
        // `cuota_usd` es la parte igualitaria (referencia). Con `por_cargo`
        // la verdad está en `por_persona[].cuota_usd`.
        cuota_usd: cuotaUsd,
        por_cargo: Boolean(cargos),
        cuota_por_moneda: Object.fromEntries(
            MONEDAS.map((m) => [m, tasaDe(m, tasas) == null ? null : usdAMoneda(cuotaUsd, m, tasas)])
        ),
        pagadas,
        pendientes: comensales - pagadas,
        por_persona: porPersona,
    };
}

// ─── Resumen de cuenta: total, abonado y saldo pendiente ────
// `pagos` son las filas de la tabla pagos (una por abono).
// `totalCop` es el total de la cuenta en pesos (la verdad del negocio).
// `personas` es la cantidad de comensales declarada al abrir la mesa; si es
// mayor que 1 se agrega el reparto en partes iguales (`por_persona`).
//
// El saldo en pesos se calcula en pesos (total en pesos − abonos en pesos),
// así que no arrastra el redondeo del equivalente en dólares: es el importe
// que el cajero ve y teclea al cobrar.
function resumenCuenta(totalUsd, pagos = [], tasas = [], personas = null, totalCop = null, cargos = null) {
    const total = redondear(totalUsd ?? 0);
    const totalPesos = totalCop == null ? null : redondear(totalCop);
    const pagadoUsd = redondear(
        pagos.reduce((acc, p) => acc + (Number(p.monto_usd) || 0), 0)
    );
    const saldoUsd = Math.max(redondear(total - Math.min(pagadoUsd, total)), 0);
    const pagadoCop = redondear(
        pagos.reduce((acc, p) => acc + (Number(p.monto_cop) || 0), 0)
    );
    const saldoCop = totalPesos == null
        ? null
        : Math.max(redondear(totalPesos - Math.min(pagadoCop, totalPesos)), 0);
    const comensales = Number.isInteger(personas) && personas > 0 ? personas : null;

    const reparto = comensales && comensales > 1
        ? repartoPorPersona({ total, saldoUsd, pagos, comensales, tasas, cargos })
        : null;

    const pagadoPorMoneda = { USD: 0, COP: 0, VES: 0 };
    for (const p of pagos) {
        if (p.moneda_pagada in pagadoPorMoneda) {
            pagadoPorMoneda[p.moneda_pagada] = redondear(
                pagadoPorMoneda[p.moneda_pagada] + (Number(p.monto_total) || 0)
            );
        }
    }

    const saldoPorMoneda = {};
    for (const m of MONEDAS) {
        if (saldoUsd === 0 && !(saldoCop > 0)) {
            saldoPorMoneda[m] = 0;
        } else if (m === MONEDA_BASE && saldoCop != null) {
            saldoPorMoneda[m] = saldoCop; // exacto, sin conversión
        } else if (tasaDe(m, tasas) == null) {
            saldoPorMoneda[m] = null; // sin tasa registrada
        } else {
            saldoPorMoneda[m] = usdAMoneda(saldoUsd, m, tasas);
        }
    }

    return {
        total_usd: total,
        total_cop: totalPesos,
        pagado_usd: pagadoUsd,
        pagado_cop: totalPesos == null ? null : pagadoCop,
        saldo_usd: saldoUsd,
        saldo_cop: saldoCop,
        personas: comensales,
        reparto,
        pagado_por_moneda: pagadoPorMoneda,
        saldo_por_moneda: saldoPorMoneda,
        abonos: pagos.map((p) => ({
            id: p.id,
            moneda: p.moneda_pagada,
            monto: redondear(p.monto_total),
            monto_recibido: redondear(p.monto_recibido),
            monto_usd: redondear(p.monto_usd ?? 0),
            monto_cop: p.monto_cop == null ? null : redondear(p.monto_cop),
            metodo: p.metodo,
            persona: p.persona ?? null,
            vuelto: redondear(p.vuelto ?? 0),
            creado_en: p.creado_en,
        })),
    };
}

module.exports = {
    MONEDAS,
    MONEDA_BASE,
    redondear,
    validarMoneda,
    tasaDe,
    tasaBase,
    aCop,
    deCop,
    precioUsdDesdeCop,
    totalesDesdeCop,
    totalesDeOrden,
    usdAMoneda,
    monedaAUsd,
    totalesMultimoneda,
    tasasDeOrden,
    calcularVuelto,
    calcularPago,
    resumenCuenta,
    repartoPorPersona,
    cargosPorPersona,
};