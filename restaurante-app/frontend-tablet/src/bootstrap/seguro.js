// ============================================================
//  bootstrap/seguro.js — lectura defensiva de todo lo persistido
//
//  Origen del bug que tumbó el arranque:
//
//      const url = localStorage.getItem('url');  // null en el primer inicio
//      url.replace(/\/+$/, '')                   // TypeError: null.replace
//
//  Regla del proyecto: NADA que venga de localStorage, de la caché o de la
//  red se usa sin pasar por aquí. Cada helper devuelve un valor del tipo
//  pedido o su fallback, y ninguno lanza. Si un dato no se puede validar se
//  descarta (y se avisa una sola vez), nunca se propaga a la interfaz.
// ============================================================

// Versión del sobre que envuelve cada dato persistido. Subirla invalida
// automáticamente las cachés antiguas: es la forma de no arrastrar precios
// grabados con un formato anterior.
export const ESQUEMA_ALMACEN = 2;

const yaAvisados = new Set();

// Log sin ruido: un mismo problema se reporta una sola vez por sesión.
export function avisar(etiqueta, detalle = '') {
    const clave = `${etiqueta}|${detalle}`;
    if (yaAvisados.has(clave)) return;
    yaAvisados.add(clave);
    console.warn(`[seguro] ${etiqueta}${detalle ? `: ${detalle}` : ''}`);
}

// ─── Tipos primitivos ───────────────────────────────────────
export function texto(valor, porDefecto = '') {
    if (typeof valor !== 'string') return porDefecto;
    const limpio = valor.trim();
    return limpio.length > 0 ? limpio : porDefecto;
}

export function numero(valor, porDefecto = 0) {
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : porDefecto;
    if (typeof valor === 'string') {
        const t = valor.trim();
        if (!t) return porDefecto;
        const n = Number(t.replace(',', '.'));
        return Number.isFinite(n) ? n : porDefecto;
    }
    return porDefecto;
}

export function entero(valor, porDefecto = 0) {
    const n = numero(valor, NaN);
    return Number.isFinite(n) ? Math.trunc(n) : porDefecto;
}

export function booleano(valor, porDefecto = false) {
    if (typeof valor === 'boolean') return valor;
    if (valor === 1 || valor === '1' || valor === 'true') return true;
    if (valor === 0 || valor === '0' || valor === 'false') return false;
    return porDefecto;
}

export function lista(valor) {
    return Array.isArray(valor) ? valor : [];
}

export function objeto(valor) {
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : {};
}

// ─── JSON y fechas ──────────────────────────────────────────
export function jsonSeguro(crudo, porDefecto = null) {
    if (typeof crudo !== 'string' || !crudo.trim()) return porDefecto;
    try {
        const valor = JSON.parse(crudo);
        return valor === null || valor === undefined ? porDefecto : valor;
    } catch {
        return porDefecto;
    }
}

// Cualquier cosa que pueda representar un instante → milisegundos, o null.
// Acepta número (epoch ms) y cadenas ISO ('2026-09-23T21:53:11.706Z').
export function fechaMs(valor) {
    if (typeof valor === 'number' && Number.isFinite(valor) && valor > 0) return valor;
    if (typeof valor === 'string' && valor.trim()) {
        const ms = Date.parse(valor);
        if (Number.isFinite(ms) && ms > 0) return ms;
    }
    return null;
}

// ─── Almacenamiento con sobre { esquema, guardado, datos } ──
// Devuelve SIEMPRE un objeto { valor, guardado, motivo }:
//   motivo: null (ok) | 'ausente' | 'json' | 'esquema' | 'validacion'
export function leerAlmacen(clave, { esquema = ESQUEMA_ALMACEN, validar = (x) => x, porDefecto = null } = {}) {
    let crudo = null;
    try {
        crudo = globalThis.localStorage?.getItem(clave) ?? null;
    } catch {
        return { valor: porDefecto, guardado: null, motivo: 'sin_almacen' };
    }
    if (crudo == null) return { valor: porDefecto, guardado: null, motivo: 'ausente' };

    const sobre = jsonSeguro(crudo, null);
    if (!sobre || typeof sobre !== 'object') {
        avisar('dato ilegible, se descarta', clave);
        return { valor: porDefecto, guardado: null, motivo: 'json' };
    }

    if (entero(sobre.esquema, -1) !== esquema) {
        // Formato viejo o desconocido: mejor empezar de cero que interpretar
        // campos que ya no significan lo mismo (precios, sobre todo).
        avisar('esquema obsoleto, se descarta', clave);
        return { valor: porDefecto, guardado: fechaMs(sobre.guardado), motivo: 'esquema' };
    }

    let valor;
    try {
        valor = validar(sobre.datos);
    } catch (e) {
        avisar('validación falló, se descarta', `${clave} (${e?.message ?? e})`);
        return { valor: porDefecto, guardado: null, motivo: 'validacion' };
    }
    if (valor === null || valor === undefined) {
        return { valor: porDefecto, guardado: fechaMs(sobre.guardado), motivo: 'validacion' };
    }
    return { valor, guardado: fechaMs(sobre.guardado), motivo: null };
}

export function escribirAlmacen(clave, datos, { esquema = ESQUEMA_ALMACEN } = {}) {
    try {
        const sobre = { esquema, guardado: Date.now(), datos };
        globalThis.localStorage?.setItem(clave, JSON.stringify(sobre));
        return true;
    } catch (e) {
        avisar('no se pudo guardar', `${clave} (${e?.message ?? e})`);
        return false;
    }
}

export function borrarAlmacen(clave) {
    try {
        globalThis.localStorage?.removeItem(clave);
        return true;
    } catch {
        return false;
    }
}

// Botón «Reintentar»: limpia las claves que pueden estar corruptas para que
// el siguiente arranque parta de cero en vez de volver a fallar igual.
export function repararAlmacen(claves = []) {
    const borradas = [];
    for (const clave of claves) {
        if (borrarAlmacen(clave)) borradas.push(clave);
    }
    return borradas;
}
