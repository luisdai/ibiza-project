// ============================================================
//  services/offline.js — seguir tomando pedidos sin servidor
//
//  Dos piezas:
//
//  1) CACHÉ del catálogo: la última respuesta buena de /menu y /mesas
//     se guarda en el dispositivo. Si el servidor no responde, la app
//     abre el menú y el mapa de mesas con esos datos en lugar de
//     quedarse vacía.
//
//  2) COLA DE COMANDAS: cada comanda que no se pudo enviar se guarda
//     localmente con su mesa y sus ítems. Cuando el servidor vuelve,
//     `vaciarCola()` las envía en orden (primero abre la cuenta real y
//     después mete los ítems), para que las cuentas y el cierre de caja
//     queden exactamente igual que si se hubieran enviado a tiempo.
//
//  Lo que NO se encola a propósito: los COBROS. El dinero no se puede
//  "enviar luego" a ciegas; si no hay servidor, el cobro espera a que
//  vuelva la conexión (la app lo avisa en pantalla).
// ============================================================
import { almacen } from './netLib';
import { getApiUrl } from '../config';
import { ESQUEMA_ALMACEN, avisar, escribirAlmacen, fechaMs, leerAlmacen, objeto } from '../bootstrap/seguro';
import { estadoDePrecios, normalizarMenu } from '../bootstrap/precios';
import { useAuthStore } from '../store/useAuthStore';
import { useOfflineStore } from '../store/useOfflineStore';

const CLAVE_CACHE = 'ibizi_cache_catalogo';
const CLAVE_COLA = 'ibizi_cola_comandas';
const CLAVE_MAPA = 'ibizi_mapa_ordenes'; // id local (L12) → id real del servidor

// Qué se cachea (rutas de la API). Son las lecturas que la tablet
// necesita para poder abrir el salón y tomar un pedido sin red:
// el mapa de mesas (con sus áreas) y el menú con las tasas del día.
export const RUTAS_CACHEABLES = ['/menu', '/mesas', '/areas', '/tasas'];

// ─── Persistencia (localStorage para lectura inmediata + AsyncStorage) ──
function leerLocal(clave, porDefecto) {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            return JSON.parse(window.localStorage.getItem(clave)) ?? porDefecto;
        }
    } catch { /* sin almacenamiento */ }
    return porDefecto;
}

function escribirLocal(clave, valor) {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(clave, JSON.stringify(valor));
        }
    } catch { /* sin almacenamiento */ }
    almacen.setItem(clave, JSON.stringify(valor)).catch(() => {});
}

// ─── Caché del catálogo ─────────────────────────────────────
// La caché vive dentro del sobre versionado de bootstrap/seguro
// ({ esquema, guardado, datos }). Una caché con formato anterior, sin
// fecha o ilegible se DESCARTA en vez de servir precios de hace un mes:
// ese era exactamente el fallo que se quiere evitar.
function leerEntradas() {
    const r = leerAlmacen(CLAVE_CACHE, {
        porDefecto: {},
        validar: (datos) => {
            const d = objeto(datos);
            return Object.keys(d).length > 0 ? d : null;
        },
    });
    return { entradas: objeto(r.valor), guardadoSobre: r.guardado };
}

function guardarEntradas(entradas) {
    escribirAlmacen(CLAVE_CACHE, entradas);
    // Espejo en AsyncStorage: la lectura de arranque usa localStorage, pero
    // el resto de la app espera el dato también ahí.
    try {
        almacen
            .setItem(CLAVE_CACHE, JSON.stringify({ esquema: ESQUEMA_ALMACEN, guardado: Date.now(), datos: entradas }))
            .catch(() => {});
    } catch { /* sin almacenamiento */ }
}

// Entrada cruda de una ruta con su fecha REAL (la del último guardado de
// esa ruta, no la del sobre completo: /menu puede ser más viejo que /tasas).
function entradaDe(ruta) {
    const { entradas, guardadoSobre } = leerEntradas();
    const entrada = objeto(entradas[ruta]);
    if (entrada.datos === undefined || entrada.datos === null) {
        return { datos: null, guardado: guardadoSobre };
    }
    return { datos: entrada.datos, guardado: fechaMs(entrada.cuando) ?? guardadoSobre };
}

// Devuelve los datos cacheados o null. Para '/menu' además se normaliza:
// un producto sin id o sin nombre se descarta, y si los precios tienen más
// de 72 h quedan en null (no vendibles) en vez de cobrarse desactualizados.
export function leerCache(ruta) {
    const { datos, guardado } = entradaDe(ruta);
    if (!datos) return null;
    if (ruta !== '/menu') return datos;

    const normalizado = normalizarMenu(datos, { guardadoMs: guardado });
    if (!normalizado) {
        avisar('menú cacheado ilegible, se descarta', String(guardado ?? 'sin fecha'));
        descartarEntrada('/menu');
        return null;
    }
    if (normalizado.descartados > 0) {
        avisar('productos descartados del menú cacheado', String(normalizado.descartados));
    }
    return normalizado.menu;
}

export function guardarCache(ruta, datos) {
    if (!RUTAS_CACHEABLES.includes(ruta)) return;

    // Se valida ANTES de guardar: nunca se persiste algo que no es un menú.
    let contenido = datos;
    if (ruta === '/menu') {
        const normalizado = normalizarMenu(datos, { guardadoMs: Date.now() });
        if (!normalizado) return;
        contenido = normalizado.menu;
    }

    const { entradas } = leerEntradas();
    entradas[ruta] = { datos: contenido, cuando: new Date().toISOString() };
    guardarEntradas(entradas);
}

export function cuandoSeCacheo(ruta) {
    const { entradas } = leerEntradas();
    return objeto(entradas[ruta]).cuando ?? null;
}

// ¿Los precios de la caché siguen siendo confiables? Sirve para avisar en
// pantalla ("carta sin verificar desde hace X h") sin bloquear la venta.
export function estadoPrecios(ruta = '/menu') {
    const { guardado } = entradaDe(ruta);
    return estadoDePrecios(guardado);
}

export function preciosConfiables(ruta = '/menu') {
    return !estadoPrecios(ruta).vencido;
}

// Tirar una entrada concreta (menú ilegible, dato corrupto).
export function descartarEntrada(ruta) {
    const { entradas } = leerEntradas();
    if (!(ruta in entradas)) return false;
    delete entradas[ruta];
    guardarEntradas(entradas);
    return true;
}

// ─── Cola de comandas ───────────────────────────────────────
let contador = 0;

export function leerCola() {
    const cola = leerLocal(CLAVE_COLA, []);
    return Array.isArray(cola) ? cola : [];
}

function guardarCola(cola) {
    escribirLocal(CLAVE_COLA, cola);
    try {
        useOfflineStore.getState().setPendientes(cola.length);
    } catch { /* noop */ }
    return cola;
}

// Id local reconocible: las pantallas muestran "Cuenta #L1 abierta" y
// así queda claro que esa cuenta todavía no existe en el servidor.
function idLocal() {
    contador += 1;
    return `L${Date.now().toString().slice(-5)}${contador}`;
}

// Crea una comanda pendiente (mesa sin cuenta abierta todavía).
export function encolarComanda({ mesa_id, mesa_numero, items = [], personas = null }) {
    const comanda = {
        id: idLocal(),
        mesa_id,
        mesa_numero,
        personas,
        items,
        creado: new Date().toISOString(),
    };
    const cola = [...leerCola(), comanda];
    guardarCola(cola);
    return comanda;
}

// Suma ítems a una comanda pendiente ya creada.
export function encolarItems(idComanda, items) {
    const cola = leerCola();
    const i = cola.findIndex((c) => c.id === idComanda);
    if (i < 0) return null;
    cola[i] = { ...cola[i], items: [...cola[i].items, ...items] };
    guardarCola(cola);
    return cola[i];
}

// Ítems para una cuenta que YA existe en el servidor: no hay que abrir
// nada, solo enviar los ítems cuando vuelva la conexión.
export function encolarItemsDeOrden(ordenId, items) {
    const comanda = {
        id: idLocal(),
        orden_real: Number(ordenId) || ordenId,
        mesa_id: null,
        items,
        creado: new Date().toISOString(),
    };
    guardarCola([...leerCola(), comanda]);
    return comanda;
}

// ─── Mapa id local → id real ────────────────────────────────
// Al vaciar la cola la cuenta pasa a existir en el servidor con otro id.
// Sin este mapa, la tablet seguiría mandando ítems a "L12" y el mesero
// no podría cancelar ni cobrar esa cuenta.
export function leerMapaOrdenes() {
    return leerLocal(CLAVE_MAPA, {});
}

export function recordarOrden(localId, realId) {
    const mapa = leerMapaOrdenes();
    mapa[localId] = Number(realId) || realId;
    escribirLocal(CLAVE_MAPA, mapa);
    return mapa;
}

export function idRealDe(localId) {
    return leerMapaOrdenes()[localId] ?? null;
}

export function olvidarOrden(localId) {
    const mapa = leerMapaOrdenes();
    delete mapa[localId];
    escribirLocal(CLAVE_MAPA, mapa);
}

// ¿Esta cuenta tiene ítems esperando en la cola? Sirve para NO cancelarla
// como "cuenta vacía": el servidor todavía la ve sin ítems y la cerraría
// justo antes de recibir el pedido.
export function hayPendientesDeOrden(ordenId) {
    const id = Number(ordenId) || ordenId;
    return leerCola().some((c) => c.orden_real === id || c.id === ordenId || idRealDe(c.id) === id);
}

export function comandaPendiente(idComanda) {
    return leerCola().find((c) => c.id === idComanda) ?? null;
}

export function quitarComanda(idComanda) {
    return guardarCola(leerCola().filter((c) => c.id !== idComanda));
}

export function totalPendientes() {
    return leerCola().length;
}

export function actualizarPendientes() {
    try {
        useOfflineStore.getState().setPendientes(leerCola().length);
    } catch { /* noop */ }
}

// ─── Envío directo (sin interceptores: evitar re-encolar) ───
async function pedir(ruta, { metodo = 'POST', cuerpo } = {}) {
    const token = useAuthStore.getState().token;
    const res = await fetch(`${getApiUrl()}${ruta}`, {
        method: metodo,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
        const error = new Error(json?.error?.message || `El servidor respondió ${res.status}`);
        error.status = res.status;      // error "de datos" → la comanda se descarta
        error.datos = json;
        throw error;
    }
    return json;
}

// Envía UNA comanda pendiente: si la cuenta ya existe en el servidor
// solo mete los ítems; si no, primero abre la cuenta y guarda el mapa
// del id local al id real.
async function enviarComanda(comanda) {
    let ordenId = comanda.orden_real ?? idRealDe(comanda.id);
    if (!ordenId) {
        const abrir = await pedir('/ordenes', {
            cuerpo: {
                mesa_id: comanda.mesa_id,
                ...(comanda.personas ? { personas: comanda.personas } : {}),
            },
        });
        ordenId = abrir?.orden?.id;
        if (ordenId) recordarOrden(comanda.id, ordenId);
    }
    if (ordenId && comanda.items.length) {
        await pedir(`/ordenes/${ordenId}/items`, { cuerpo: { items: comanda.items } });
    }
    return ordenId;
}

// Vuelca la cola contra el servidor. Devuelve un resumen. Se detiene en
// el primer fallo de RED (se reintenta luego); los rechazos de datos
// (400/401/404) se descartan para que no bloqueen la cola para siempre.
export async function vaciarCola() {
    const cola = leerCola();
    if (!cola.length) {
        actualizarPendientes();
        return { enviados: 0, pendientes: 0, descartadas: 0 };
    }

    const store = useOfflineStore.getState();
    store.setSincronizando(true);
    let enviados = 0;
    let descartadas = 0;
    const restantes = [];

    for (let i = 0; i < cola.length; i++) {
        const comanda = cola[i];
        try {
            // eslint-disable-next-line no-await-in-loop
            await enviarComanda(comanda);
            enviados += 1;
        } catch (e) {
            const esRed = !e?.status;
            restantes.push(comanda, ...cola.slice(i + 1));
            if (!esRed) {
                descartadas += 1;
                restantes.shift();
                console.warn('[offline] Comanda rechazada por el servidor:', e?.message);
            }
            break;
        }
    }

    guardarCola(restantes);
    store.setSincronizando(false);
    store.setDescartadas(descartadas);
    if (enviados > 0) {
        store.setUltimaSync(new Date().toISOString());
        store.setAviso(`${enviados} ${enviados === 1 ? 'pedido enviado' : 'pedidos enviados'} al servidor.`);
    }
    return { enviados, pendientes: restantes.length, descartadas };
}

// Resumen corto para la pantalla (Config / aviso de la cabecera)
export function resumenCola() {
    const cola = leerCola();
    const items = cola.reduce((acc, c) => acc + c.items.length, 0);
    return { comandas: cola.length, items };
}

// ─── Tickets locales (impresora Bluetooth, sin servidor) ─────
// El backend arma los tickets separando BAR / PARRILLA según la
// impresora de cada categoría. Sin conexión se hace lo mismo en la
// tablet con el menú cacheado, para que la cocina reciba el papel igual.
const DESTINOS = ['bar', 'parrilla'];
const TITULOS = { bar: 'Comanda · Barra', parrilla: 'Comanda · Parrilla' };

export function destinoImpresora(productoId, menu) {
    try {
        for (const cat of menu?.categorias ?? []) {
            if ((cat.productos ?? []).some((p) => p.id === productoId)) {
                return ['bar', 'parrilla', 'ambas'].includes(cat.impresora) ? cat.impresora : 'bar';
            }
        }
    } catch { /* sin menú cacheado */ }
    return 'bar';
}

function dos(n) {
    return String(n).padStart(2, '0');
}

function fechaCorta(iso) {
    const d = iso ? new Date(iso) : new Date();
    return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

// Construye los tickets (bar / parrilla) de una comanda sin servidor.
// `lineas`: [{ nombre, cantidad, notas, impresora }]
export function ticketsLocales({ mesaNumero, lineas, pendiente = true }) {
    const porDestino = {};
    for (const l of lineas ?? []) {
        const imp = ['bar', 'parrilla', 'ambas'].includes(l.impresora) ? l.impresora : 'bar';
        for (const destino of (imp === 'ambas' ? DESTINOS : [imp])) {
            porDestino[destino] = porDestino[destino] ?? [];
            porDestino[destino].push(l);
        }
    }
    const ahora = fechaCorta();
    return DESTINOS.filter((d) => porDestino[d]?.length).map((destino) => {
        const filas = porDestino[destino]
            .map((l) => `${l.cantidad}x ${l.nombre}${l.notas ? `\n   NOTA: ${l.notas}` : ''}`)
            .join('\n');
        return {
            destino,
            titulo: TITULOS[destino],
            items: porDestino[destino],
            texto: [
                'IBIZA RESTAURANTE',
                TITULOS[destino],
                `MESA ${mesaNumero ?? ''}   ${ahora}`,
                '--------------------------------',
                filas,
                '--------------------------------',
                pendiente ? 'PEDIDO EN COLA (sin conexión)' : '',
            ].filter(Boolean).join('\n'),
        };
    });
}
