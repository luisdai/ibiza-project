// ============================================================
//  services/supabaseClient.js — Supabase por REST, SIN SDK
//
//  ¿Por qué no `@supabase/supabase-js`?
//  El SDK arrastra polyfills de Node (ws, node-fetch, crypto) que dan
//  problemas dentro del WebView de la APK y obligan a tocar el bundler.
//  Solo se necesitan dos operaciones — leer una tabla y armar la URL de
//  un archivo público — y las dos son HTTP plano contra PostgREST.
//
//  Reglas de oro (las mismas del resto del arranque):
//   · sin variables de entorno configuradas, `supabaseConfigurado` es
//     false y NADA se intenta: la app sigue en modo local;
//   · toda consulta tiene su propio corte de tiempo: la nube es un
//     extra, nunca puede colgar la operación del restaurante;
//   · `consultar()` lanza únicamente con un error con `.status` para que
//     quien llama distinga «no hay nube» de «la nube respondió mal».
// ============================================================
import { texto, numero, entero, lista, objeto } from '../bootstrap/seguro';

// Se leen una sola vez: `process.env.EXPO_PUBLIC_*` lo sustituye el
// bundler en tiempo de build (no existe en la tablet).
const URL_BASE = texto(process.env.EXPO_PUBLIC_SUPABASE_URL, '').replace(/\/+$/, '');
const CLAVE = texto(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY, '');

export const supabaseConfigurado = URL_BASE.length > 0 && CLAVE.length > 0;

export function supabaseUrl() {
    return URL_BASE;
}

// Solo minúsculas, números y guion bajo: un nombre de tabla entra en la
// ruta de la URL, y no puede venir nunca de datos del usuario.
const RE_TABLA = /^[a-z_][a-z0-9_]*$/;

// URL pública de un objeto del bucket. Se usa para los binarios de
// `lanzamientos` (el bucket es público a propósito: la tablet los baja
// sin firmar ni pedir credenciales).
export function urlStorage(bucket, ruta = '') {
    const b = texto(bucket, '');
    if (!b || !URL_BASE) return '';
    const camino = texto(ruta, '')
        .replace(/^\/+/, '')
        .split('/')
        .filter(Boolean)
        .map(encodeURIComponent)
        .join('/');
    return `${URL_BASE}/storage/v1/object/public/${encodeURIComponent(b)}${camino ? `/${camino}` : ''}`;
}

/**
 * Lee filas de una tabla.
 *
 * @param {string} tabla            nombre de la tabla (snake_case)
 * @param {object} opciones
 * @param {string} opciones.select  columnas, por defecto '*'
 * @param {object} opciones.filtros { columna: valor } (eq) o
 *                                  { columna: { op, valor } } con
 *                                  eq/neq/gt/gte/lt/lte/like/ilike/in/is
 * @param {string} opciones.orden   'build.desc'
 * @param {number} opciones.limite  filas máximas
 * @param {number} opciones.timeoutMs
 * @returns {Promise<object[]>} filas (array vacío si no hay ninguna)
 */
export async function consultar(tabla, {
    select = '*',
    filtros = {},
    orden = null,
    limite = null,
    timeoutMs = 4000,
} = {}) {
    if (!supabaseConfigurado) {
        throw new Error('Supabase no está configurado (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY)');
    }
    if (!RE_TABLA.test(String(tabla ?? ''))) {
        throw new Error(`Nombre de tabla inválido: ${tabla}`);
    }

    const params = new URLSearchParams();
    params.set('select', texto(select, '*'));

    for (const [columna, condicion] of Object.entries(objeto(filtros))) {
        if (!RE_TABLA.test(columna)) continue;

        if (condicion == null) {
            params.append(columna, 'is.null');
            continue;
        }
        if (typeof condicion === 'object') {
            const op = texto(condicion.op, 'eq');
            if (!/^(eq|neq|gt|gte|lt|lte|like|ilike|in|is)$/.test(op)) continue;
            const valor = op === 'in'
                ? `(${lista(condicion.valor).map((v) => String(v)).join(',')})`
                : String(condicion.valor ?? '');
            params.append(columna, `${op}.${valor}`);
            continue;
        }
        params.append(columna, `eq.${condicion}`);
    }

    if (orden) params.set('order', texto(orden, ''));
    if (limite != null) params.set('limit', String(entero(limite, 1)));

    const controlador = new AbortController();
    const corte = setTimeout(() => controlador.abort(), Math.max(500, numero(timeoutMs, 4000)));

    try {
        const res = await fetch(`${URL_BASE}/rest/v1/${tabla}?${params.toString()}`, {
            signal: controlador.signal,
            headers: {
                apikey: CLAVE,
                Authorization: `Bearer ${CLAVE}`,
                Accept: 'application/json',
            },
            // Un manifiesto de versiones cacheado es peor que no tenerlo.
            cache: 'no-store',
        });

        if (!res.ok) {
            const detalle = await res.text().catch(() => '');
            const error = new Error(`Supabase ${res.status}${detalle ? `: ${detalle.slice(0, 200)}` : ''}`);
            error.status = res.status;
            throw error;
        }

        const filas = await res.json().catch(() => null);
        return lista(filas);
    } finally {
        clearTimeout(corte);
    }
}
