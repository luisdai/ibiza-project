// ============================================================
//  utils/moneda.js — formateadores y conversión USD/COP/VES
//  Espejo de services/monedaService.js del backend (misma lógica).
// ============================================================

export const MONEDAS = ['USD', 'COP', 'VES'];

// Moneda base del negocio: el menú y las cuentas se definen en PESOS, y el
// dólar y el bolívar se muestran derivados de ese importe.
export const MONEDA_BASE = 'COP';

export function redondear(n, decimales = 2) {
    const f = 10 ** decimales;
    return Math.round((n + Number.EPSILON) * f) / f;
}

// tasas: objeto { USD: 1, COP: 4000, VES: 36.5 }
export function tasaDe(moneda, tasas = {}) {
    const t = tasas ? tasas[moneda] : null;
    return typeof t === 'number' ? t : null;
}

// Convierte un monto USD a la moneda indicada (null si no hay tasa)
export function convertir(usd, moneda, tasas = {}) {
    const t = tasaDe(moneda, tasas);
    if (t == null || usd == null) return null;
    return redondear(usd * t);
}

// Convierte un monto en la moneda indicada a USD (null si no hay tasa)
export function aUsd(monto, moneda, tasas = {}) {
    const t = tasaDe(moneda, tasas);
    if (t == null || monto == null || t === 0) return null;
    return redondear(monto / t);
}

// Tasa de la moneda base (pesos por 1 USD)
export function tasaBase(tasas = {}) {
    return tasaDe(MONEDA_BASE, tasas);
}

// Convierte un monto a la moneda base (pesos)
export function aBase(monto, moneda, tasas = {}) {
    if (monto == null) return null;
    if (String(moneda).toUpperCase() === MONEDA_BASE) return redondear(monto);
    const t = tasaDe(moneda, tasas);
    const tb = tasaBase(tasas);
    if (t == null || tb == null || t === 0) return null;
    return redondear((monto / t) * tb);
}

// Convierte un monto en pesos (la base) a la moneda indicada
export function deBase(montoBase, moneda, tasas = {}) {
    if (montoBase == null) return null;
    if (String(moneda).toUpperCase() === MONEDA_BASE) return redondear(montoBase);
    const t = tasaDe(moneda, tasas);
    const tb = tasaBase(tasas);
    if (t == null || tb == null || tb === 0) return null;
    return redondear((montoBase / tb) * t);
}

// Formatea un monto en la moneda indicada
export function formatear(monto, moneda = MONEDA_BASE) {
    if (monto == null || Number.isNaN(monto)) return '—';
    const config = {
        USD: { style: 'currency', currency: 'USD' },
        COP: { style: 'currency', currency: 'COP', maximumFractionDigits: 0 },
        VES: { style: 'currency', currency: 'VES' },
    };
    try {
        return new Intl.NumberFormat('es-VE', config[moneda] || config.USD).format(monto);
    } catch {
        return `${monto} ${moneda}`;
    }
}

// Tasas [ {moneda, tasa} ] → { USD: 1, COP: 4000, VES: 36.5 }
export function tasasArrayAMapa(tasasArray = []) {
    const mapa = { USD: 1 };
    for (const t of tasasArray) mapa[t.moneda] = t.tasa;
    return mapa;
}