// ============================================================
//  utils/moneda.js — conversión y formato USD/COP/VES
// ============================================================

export const MONEDAS = ['USD', 'COP', 'VES'];

const SIMBOLOS = { USD: '$', COP: '$', VES: 'Bs.S ' };

export function convertir(montoUsd, moneda, tasas) {
    const tasa = tasas.find((t) => t.moneda === moneda)?.tasa;
    if (tasa == null) return montoUsd;
    return redondear(montoUsd * tasa);
}

export function redondear(n, decimales = 2) {
    const f = 10 ** decimales;
    return Math.round((n + Number.EPSILON) * f) / f;
}

export function formatear(monto, moneda) {
    const n = Number(monto) || 0;
    const simbolo = SIMBOLOS[moneda] || '';
    const dec = moneda === 'COP' ? 0 : 2;
    const texto = n.toLocaleString('es-VE', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec,
    });
    return moneda === 'VES' ? `${simbolo}${texto}` : `${simbolo}${texto}`;
}