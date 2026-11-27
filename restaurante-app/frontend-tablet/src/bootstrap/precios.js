// ============================================================
//  bootstrap/precios.js — el único lugar donde un precio se valida
//
//  Problema que resuelve:
//   · `precio_cop` llegaba como null/'' y la app lo usaba igual: la comanda
//     mostraba «$NaN» o, peor, cobraba 0.
//   · La caché del menú se guardaba sin fecha útil y se servía para siempre:
//     una tablet sin red podía cobrar con la carta de hace un mes.
//
//  Política (ajustable arriba):
//   · EDAD_AVISO_PRECIOS_MS  → pasado este tiempo los precios se marcan como
//     «sin verificar». Se pueden seguir mostrando, pero la app avisa.
//   · EDAD_DESCARTE_PRECIOS_MS → pasado este tiempo los precios NO se usan:
//     `precio_cop` queda en null, el producto se lista como «sin precio» y
//     `precioValido()` devuelve false, así que no se puede agregar a la
//     comanda. Es preferible no vender a vender al precio equivocado.
// ============================================================
import { texto, numero, entero, booleano, lista, jsonSeguro, fechaMs } from './seguro';

export const ESQUEMA_CATALOGO = 2;

// Misma referencia que usa el backend y la base local (4.000 COP = 1 USD).
// Solo sirve para la vista en dólares; la verdad es `precio_cop`.
export const TASA_COP_REFERENCIA = 4000;

export const EDAD_AVISO_PRECIOS_MS = 12 * 60 * 60 * 1000;    // 12 h
export const EDAD_DESCARTE_PRECIOS_MS = 72 * 60 * 60 * 1000;  // 72 h

// ─── Precio en pesos ───────────────────────────────────────
// Acepta número (26000) y las formas en que el menú se escribe a mano:
// '26000', '26.000' (miles) y '26.000,50'. Devuelve enteros o null: nunca
// NaN, nunca cadena.
export function normalizarPrecioPesos(valor) {
    if (typeof valor === 'number') {
        return Number.isFinite(valor) && valor >= 0 ? Math.round(valor) : null;
    }
    if (typeof valor !== 'string') return null;

    const t = valor.trim();
    if (!t) return null;

    // '26.000' → 26000 (punto de miles). '26.000,50' → 26000.50
    const sinMiles = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t;
    const n = Number(sinMiles.replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

// ¿Este producto se puede cobrar? Un precio 0 o ausente NO lo es: en un POS
// vender a cero es un error de dinero, no un caso borde.
export function precioValido(producto) {
    return entero(producto?.precio_cop, 0) > 0;
}

// ─── Frescura ──────────────────────────────────────────────
export function estadoDePrecios(guardadoMs, ahora = Date.now()) {
    const ms = fechaMs(guardadoMs);
    if (ms == null) {
        return { edadMs: null, horas: null, vencido: true, obsoleto: true, guardado: null };
    }
    const edad = Math.max(0, ahora - ms);
    return {
        edadMs: edad,
        horas: Number((edad / 3600000).toFixed(1)),
        vencido: edad > EDAD_AVISO_PRECIOS_MS,
        obsoleto: edad > EDAD_DESCARTE_PRECIOS_MS,
        guardado: ms,
    };
}

// ─── Producto ──────────────────────────────────────────────
function normalizarOpciones(valor) {
    const crudo = typeof valor === 'string' ? jsonSeguro(valor, []) : valor;
    if (!Array.isArray(crudo)) return [];
    return crudo
        .map((grupo) => {
            if (!grupo || typeof grupo !== 'object') return null;
            const nombre = texto(grupo.nombre);
            if (!nombre) return null;
            return {
                nombre,
                multiple: booleano(grupo.multiple, false),
                opciones: lista(grupo.opciones).map((o) => texto(o)).filter(Boolean),
            };
        })
        .filter(Boolean);
}

// Devuelve { ok: true, producto } o { ok: false, motivo }.
export function normalizarProducto(crudo, { guardadoMs, ahora = Date.now() } = {}) {
    if (!crudo || typeof crudo !== 'object' || Array.isArray(crudo)) {
        return { ok: false, motivo: 'no_objeto' };
    }

    const id = entero(crudo.id, null);
    if (id === null || id <= 0) return { ok: false, motivo: 'sin_id' };

    const nombre = texto(crudo.nombre);
    if (!nombre) return { ok: false, motivo: 'sin_nombre' };

    const estado = estadoDePrecios(guardadoMs, ahora);
    const precioCrudo = normalizarPrecioPesos(crudo.precio_cop);

    // Precios demasiado viejos: se descartan a propósito.
    const descartado = estado.obsoleto;
    const precio = descartado ? null : precioCrudo;

    const usdCrudo = numero(crudo.precio_usd, NaN);
    const precioUsd = Number.isFinite(usdCrudo) && usdCrudo >= 0
        ? usdCrudo
        : (precio != null ? precio / TASA_COP_REFERENCIA : null);

    return {
        ok: true,
        producto: {
            ...crudo,
            id,
            nombre,
            precio_cop: precio,
            precio_usd: precioUsd,
            precio_valido: Number.isInteger(precio) && precio > 0,
            precio_descartado: descartado,
            opciones: normalizarOpciones(crudo.opciones),
            disponible: booleano(crudo.disponible, true),
            activo: booleano(crudo.activo, true),
            categoria_id: entero(crudo.categoria_id, null),
            descripcion: texto(crudo.descripcion, ''),
        },
    };
}

// ─── Menú completo ─────────────────────────────────────────
// Devuelve { menu, estado, descartados, sinPrecio } o null si el menú no
// tiene forma de menú (en ese caso la caché se descarta).
export function normalizarMenu(crudo, { guardadoMs, ahora = Date.now() } = {}) {
    const base = crudo && typeof crudo === 'object' ? crudo : null;
    if (!base) return null;

    const fuente = base.categorias ?? base.menu?.categorias;
    if (!Array.isArray(fuente)) return null;

    const estado = estadoDePrecios(guardadoMs, ahora);
    let descartados = 0;
    let sinPrecio = 0;

    const categorias = [];
    for (const categoriaCruda of fuente) {
        if (!categoriaCruda || typeof categoriaCruda !== 'object') {
            descartados += 1;
            continue;
        }
        const id = entero(categoriaCruda.id, null);
        if (id === null || id <= 0) {
            descartados += 1;
            continue;
        }

        const productos = [];
        for (const productoCrudo of lista(categoriaCruda.productos)) {
            const r = normalizarProducto(productoCrudo, { guardadoMs, ahora });
            if (!r.ok) {
                descartados += 1;
                continue;
            }
            if (!r.producto.precio_valido) sinPrecio += 1;
            productos.push(r.producto);
        }

        categorias.push({
            ...categoriaCruda,
            id,
            nombre: texto(categoriaCruda.nombre, `Categoría ${id}`),
            productos,
        });
    }

    if (categorias.length === 0 && descartados > 0) return null;

    return {
        menu: { ...base, categorias },
        estado,
        descartados,
        sinPrecio,
    };
}
