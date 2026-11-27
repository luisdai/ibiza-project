// ============================================================
//  services/api.js — cliente Axios con token JWT automático
//
//  La URL base es dinámica: `setApiUrl()` la cambia cuando el usuario
//  escribe la IP, cuando el auto-descubrimiento encuentra el backend o
//  cuando se vuelve de una red a otra, sin reiniciar la app.
//
//  SIN SERVIDOR la app no se detiene:
//   - las LECTURAS del catálogo (/menu, /mesas) se responden desde la
//     caché del dispositivo;
//   - las COMANDAS se guardan en una cola local y se envían solas al
//     volver la conexión (services/offline.js);
//   - los COBROS no se encolan: el dinero no se puede diferir a ciegas.
// ============================================================
import axios from 'axios';
import { getApiUrl, MODO_OFFLINE } from '../config';
import localDB, { abrirBaseLocal } from './localDatabase';
import { useAuthStore } from '../store/useAuthStore';
import { usarServidorGuardado } from './conexion';
import {
    RUTAS_CACHEABLES,
    guardarCache,
    leerCache,
    encolarComanda,
    encolarItems,
    encolarItemsDeOrden,
    comandaPendiente,
    quitarComanda,
    idRealDe,
    hayPendientesDeOrden,
    vaciarCola,
} from './offline';

// baseURL inicial: se ajusta con setApiUrl() cuando cambia la red.
export const api = axios.create({
    baseURL: getApiUrl(),
    timeout: 8000,
});

// ─── Modo offline ───────────────────────────────────────────
// Con MODO_OFFLINE la app no sale a la red: el adaptador de axios
// resuelve cada petición contra la base de datos local del dispositivo
// (services/localDatabase.js). Se cambia en src/config.js.
if (MODO_OFFLINE) {
    api.defaults.adapter = adaptadorOffline;
}

// Error con la misma forma que devuelve axios, para que `mensajeError`
// y las pantallas lo traten igual que un error del backend.
function errorLocal(config, status, mensaje) {
    const error = new Error(mensaje);
    error.config = config;
    error.response = { status, data: { ok: false, error: { code: `OFFLINE_${status}`, message: mensaje } } };
    return error;
}

function respuestaLocal(config, data, status = 200) {
    return { data, status, statusText: 'OK', headers: {}, config, request: {}, __offline: true };
}

// Adaptador: traduce la petición a una operación de la base local.
async function adaptadorOffline(config) {
    await abrirBaseLocal();

    const metodo = String(config.method ?? 'get').toLowerCase();
    const url = String(config.url ?? '').replace(/^https?:\/\/[^/]+/i, '');
    const [ruta, query] = url.split('?');
    const params = new URLSearchParams(query ?? '');
    const cuerpo = (() => {
        try { return config.data ? JSON.parse(config.data) : {}; } catch { return {}; }
    })();

    const soloRuta = ruta.replace(/\/+$/, '');

    // Sesión
    if (metodo === 'post' && soloRuta === '/auth/pin') {
        const sesion = localDB.loginLocal(cuerpo.pin);
        if (!sesion) throw errorLocal(config, 401, 'PIN incorrecto');
        return respuestaLocal(config, { ok: true, ...sesion, expira_en: '12h' });
    }
    if (metodo === 'get' && soloRuta === '/auth/me') {
        return respuestaLocal(config, { ok: true, usuario: null });
    }
    // Autorización de supervisor: en local el admin es 8888
    if (metodo === 'post' && soloRuta === '/auth/autorizacion') {
        const admin = localDB.USUARIOS_DEMO.find((u) => u.rol === 'admin' && u.pin === String(cuerpo.pin));
        if (!admin) throw errorLocal(config, 403, 'PIN de administrador incorrecto');
        return respuestaLocal(config, {
            ok: true, autorizacion: `local-aut-${Date.now()}`, valida_minutos: 2,
            admin: { id: admin.id, nombre: admin.nombre, rol: admin.rol },
        });
    }

    // Salón y menú
    if (metodo === 'get' && soloRuta === '/areas') {
        return respuestaLocal(config, { ok: true, areas: localDB.listarAreas() });
    }
    if (metodo === 'get' && soloRuta === '/mesas') {
        const areaId = params.get('area_id') ?? (config.params?.area_id ?? null);
        return respuestaLocal(config, { ok: true, mesas: localDB.listarMesas(areaId) });
    }
    const mMesa = /^\/mesas\/(\d+)$/.exec(soloRuta);
    if (metodo === 'get' && mMesa) {
        const detalle = localDB.detalleMesa(mMesa[1]);
        if (!detalle) throw errorLocal(config, 404, 'Mesa no encontrada');
        return respuestaLocal(config, { ok: true, ...detalle });
    }
    if (metodo === 'get' && soloRuta === '/menu') {
        return respuestaLocal(config, localDB.menuLocal());
    }
    if (metodo === 'get' && soloRuta === '/tasas') {
        return respuestaLocal(config, localDB.tasasLocal());
    }
    if (metodo === 'post' && soloRuta === '/tasas') {
        return respuestaLocal(config, { ok: true, mensaje: 'Tasa actualizada (modo local)' });
    }

    // ─── Catálogo editable (pantalla de administración) ─────────
    const mProductoDel = /^\/productos\/(\d+)$/.exec(soloRuta);
    const mProductoDisp = /^\/productos\/(\d+)\/disponible$/.exec(soloRuta);

    if (metodo === 'get' && soloRuta === '/productos') {
        const menu = localDB.menuLocal();
        const todosLosProductos = menu.categorias.flatMap((c) => c.productos);
        return respuestaLocal(config, { ok: true, categorias: menu.categorias, productos: todosLosProductos });
    }
    if (metodo === 'post' && soloRuta === '/productos') {
        const r = localDB.guardarProducto(cuerpo);
        return respuestaLocal(config, { ok: true, ...r });
    }
    if ((metodo === 'delete' || metodo === 'post') && mProductoDel) {
        const r = localDB.eliminarProducto(mProductoDel[1]);
        return respuestaLocal(config, { ok: true, ...r });
    }
    if ((metodo === 'patch' || metodo === 'post') && mProductoDisp) {
        const r = localDB.toggleDisponibleProducto(mProductoDisp[1]);
        return respuestaLocal(config, { ok: true, ...r });
    }
    if (metodo === 'get' && soloRuta === '/productos/categorias') {
        return respuestaLocal(config, { ok: true, categorias: localDB.menuLocal().categorias });
    }
    if (metodo === 'post' && soloRuta === '/productos/categorias') {
        const r = localDB.guardarCategoria(cuerpo);
        return respuestaLocal(config, { ok: true, ...r });
    }
    // Renombrar o eliminar una categoría (mismo endpoint que el backend)
    const mCategoria = /^\/productos\/categorias\/(\d+)$/.exec(soloRuta);
    if (metodo === 'delete' && mCategoria) {
        const r = localDB.eliminarCategoria(mCategoria[1]);
        if (r.error) throw errorLocal(config, r.status ?? 400, r.error);
        return respuestaLocal(config, r);
    }
    if ((metodo === 'put' || metodo === 'post') && mCategoria) {
        const r = localDB.guardarCategoria({ ...cuerpo, id: Number(mCategoria[1]) });
        return respuestaLocal(config, { ok: true, ...r });
    }

    // Cuentas
    const mItems = /^\/ordenes\/([^/]+)\/items$/.exec(soloRuta);
    const mPagar = /^\/ordenes\/([^/]+)\/pagar$/.exec(soloRuta);
    const mCancelar = /^\/ordenes\/([^/]+)\/cancelar$/.exec(soloRuta);
    const mCancelarVacia = /^\/ordenes\/([^/]+)\/cancelar-vacia$/.exec(soloRuta);
    const mOrden = /^\/ordenes\/([^/]+)$/.exec(soloRuta);

    if (metodo === 'get' && soloRuta === '/ordenes/abiertas') {
        return respuestaLocal(config, { ok: true, ordenes: localDB.listarOrdenesAbiertas() });
    }
    if (metodo === 'get' && soloRuta === '/ordenes/reporte-dia') {
        return respuestaLocal(config, { ok: true, reporte: localDB.reporteDiaLocal() });
    }
    if (metodo === 'post' && soloRuta === '/ordenes') {
        const r = localDB.abrirOrden(cuerpo);
        if (r.error) throw errorLocal(config, r.status ?? 400, r.error);
        return respuestaLocal(config, { ok: true, orden: r.orden }, 201);
    }
    if (metodo === 'get' && mOrden) {
        const orden = localDB.detalleOrden(mOrden[1]);
        if (!orden) throw errorLocal(config, 404, 'Orden no encontrada');
        return respuestaLocal(config, { ok: true, orden });
    }
    if (metodo === 'post' && mItems) {
        const r = localDB.agregarItemsLocal(mItems[1], cuerpo.items, localDB.menuLocal());
        if (r.error) throw errorLocal(config, r.status ?? 400, r.error);
        return respuestaLocal(config, { ok: true, items: r.items }, 201);
    }
    if (metodo === 'post' && mPagar) {
        const r = localDB.pagarLocal(mPagar[1], cuerpo, localDB.tasasLocal().tasas);
        if (r.error) throw errorLocal(config, r.status ?? 400, r.error);
        return respuestaLocal(config, { ok: true, ...r });
    }
    if (metodo === 'post' && (mCancelar || mCancelarVacia)) {
        const id = (mCancelar ?? mCancelarVacia)[1];
        const r = localDB.cancelarOrdenLocal(id);
        if (r.error) throw errorLocal(config, r.status ?? 400, r.error);
        return respuestaLocal(config, { ok: true, ...r });
    }

    // Caja (no disponible en local) e impresión (se resuelve en la tablet)
    if (metodo === 'get' && soloRuta.startsWith('/caja')) {
        const vacio = soloRuta.includes('cierres')
            ? { cierres: [] }
            : { pendiente: { cobros: 0, ordenes: 0, total_usd: 0, total_por_moneda: { USD: 0, COP: 0, VES: 0 } }
        };
        return respuestaLocal(config, { ok: true, ...vacio });
    }
    if (metodo === 'post' && soloRuta.startsWith('/imprimir')) {
        const texto = `IBIZA RESTAURANTE\n${soloRuta.includes('prueba') ? 'TICKET DE PRUEBA' : 'COMANDA'}\n--------------------------------\nImpresora virtual (modo local)\n--------------------------------`;
        return respuestaLocal(config, { ok: true, impreso: false, modo: 'preview', texto });
    }
    if (metodo === 'get' && soloRuta.startsWith('/uploads')) {
        return respuestaLocal(config, { ok: true, imagenes: [], total: 0 });
    }

    throw errorLocal(config, 404, `Modo offline: ${metodo.toUpperCase()} ${soloRuta} no está implementado`);
}

// Adjunta el token JWT y la URL base vigente a cada petición.
// Antes de cancelar una cuenta como "vacía" se vuelca la cola: si hay
// ítems esperando para esa cuenta, el servidor todavía la ve sin ítems y
// la cerraría justo antes de recibir el pedido.
api.interceptors.request.use(async (config) => {
    const token = useAuthStore.getState().token;
    if (token) config.headers.Authorization = `Bearer ${token}`;
    config.baseURL = getApiUrl();

    try {
        const ruta = rutaDe(config);
        const mCancelar = RE_CANCELAR.exec(ruta);
        if (String(config.method ?? 'get').toLowerCase() === 'post' && mCancelar) {
            const id = mCancelar[1];
            const real = id.startsWith('L') ? idRealDe(id) : id;
            if (hayPendientesDeOrden(real ?? id)) {
                await vaciarCola().catch(() => {});
            }
        }
    } catch { /* noop */ }

    return config;
});

// Ruta limpia de una petición (sin la base, sin querystring)
function rutaDe(config) {
    const url = String(config?.url ?? '');
    return url.replace(/^https?:\/\/[^/]+/i, '').replace(/\?.*$/, '').replace(/\/+$/, '') || '/';
}

// /ordenes/<id>/items y /ordenes/<id>/cancelar-vacia: el id puede ser el
// local (la cuenta nació sin servidor) o el real del backend.
const RE_ITEMS = /^\/ordenes\/([^/]+)\/items$/;
const RE_CANCELAR = /^\/ordenes\/([^/]+)\/cancelar-vacia$/;

// Cuentas abiertas solo en la tablet (id local). Así se sabe si un id
// es local sin consultar la cola en cada petición.
const comandaPendienteIds = new Set();

// Respuesta sintética con la misma forma que devuelve el backend, para
// que las pantallas sigan funcionando igual sin conexión.
function respuestaSintetica(config, data, status = 200) {
    return { data, status, statusText: 'OK', headers: {}, config, request: {}, __offline: true };
}

api.interceptors.response.use(
    (res) => {
        // Guarda la última lectura buena del catálogo: es lo que permite
        // abrir el menú y el mapa de mesas sin servidor.
        try {
            const ruta = rutaDe(res.config);
            if (String(res.config?.method ?? 'get').toLowerCase() === 'get' && RUTAS_CACHEABLES.includes(ruta)) {
                guardarCache(ruta, res.data);
            }
        } catch { /* noop */ }
        return res;
    },
    async (error) => {
        // 401 (token inválido/expirado) → cerrar sesión
        if (error.response?.status === 401) {
            useAuthStore.getState().logout();
            return Promise.reject(error);
        }

        // Solo se maneja el fallo de RED (sin respuesta del servidor).
        if (error.response) return Promise.reject(error);

        const config = error.config ?? {};
        const metodo = String(config.method ?? 'get').toLowerCase();
        const ruta = rutaDe(config);

        // 1) ¿El backend está en una de las direcciones conocidas? Se
        //    prueba antes de encolar: cambiar de Wi-Fi/hotspot es el caso
        //    más común y no conviene diferir un pedido por eso.
        if (!config._reintentado) {
            try {
                const volvio = await usarServidorGuardado({ tiempoMs: 1500 });
                if (volvio) {
                    return api.request({ ...config, _reintentado: true, baseURL: getApiUrl() });
                }
            } catch { /* se sigue con la caché / la cola */ }
        }

        // 2) Lectura del catálogo: se responde desde la caché.
        if (metodo === 'get' && RUTAS_CACHEABLES.includes(ruta)) {
            const datos = leerCache(ruta);
            if (datos) return respuestaSintetica(config, datos);
        }

        // 3) Abrir cuenta de una mesa → comanda en cola.
        if (metodo === 'post' && ruta === '/ordenes') {
            try {
                const cuerpo = JSON.parse(config.data ?? '{}');
                const comanda = encolarComanda({
                    mesa_id: cuerpo.mesa_id,
                    personas: cuerpo.personas ?? null,
                    items: [],
                });
                comandaPendienteIds.add(comanda.id);
                return respuestaSintetica(config, {
                    ok: true,
                    offline: true,
                    orden: {
                        id: comanda.id,
                        mesa_id: cuerpo.mesa_id,
                        estado: 'abierta',
                        pendiente_envio: true,
                    },
                }, 201);
            } catch (e) {
                console.warn('[api] No se pudo encolar la apertura de cuenta:', e?.message ?? e);
            }
        }

        // 4) Enviar ítems → se suman a la comanda en cola. Si la cuenta ya
        //    se sincronizó (mapa id local → real), se reintenta contra el
        //    id real antes de volver a encolar.
        const mItems = RE_ITEMS.exec(ruta);
        if (metodo === 'post' && mItems) {
            const id = mItems[1];
            const real = id.startsWith('L') ? idRealDe(id) : id;
            if (real && !config._reintentadoReal) {
                return api.request({
                    ...config,
                    url: `/ordenes/${real}/items`,
                    _reintentadoReal: true,
                    baseURL: getApiUrl(),
                });
            }
            try {
                const cuerpo = JSON.parse(config.data ?? '{}');
                if (id.startsWith('L') && comandaPendiente(id)) encolarItems(id, cuerpo.items ?? []);
                else encolarItemsDeOrden(real ?? id, cuerpo.items ?? []);
                return respuestaSintetica(config, { ok: true, offline: true, items: cuerpo.items ?? [] }, 201);
            } catch (e) {
                console.warn('[api] No se pudieron encolar los ítems:', e?.message ?? e);
            }
        }

        // 5) Cancelar una cuenta vacía (al salir del menú sin pedir). Si ya
        //    existe en el servidor, se cancela allí; si no, se quita de la cola.
        const mCancelar = RE_CANCELAR.exec(ruta);
        if (metodo === 'post' && mCancelar) {
            const id = mCancelar[1];
            const real = id.startsWith('L') ? idRealDe(id) : id;
            // Con ítems en cola la cuenta NO está vacía: cancelarla ahora
            // dejaría el pedido sin cuenta donde entrar al sincronizar.
            if (hayPendientesDeOrden(real ?? id)) {
                return respuestaSintetica(config, { ok: true, offline: true, cancelada: false, pendiente: true });
            }
            if (real && !config._reintentadoReal) {
                return api.request({
                    ...config,
                    url: `/ordenes/${real}/cancelar-vacia`,
                    _reintentadoReal: true,
                    baseURL: getApiUrl(),
                });
            }
            if (comandaPendiente(id)) {
                quitarComanda(id);
                return respuestaSintetica(config, { ok: true, offline: true, cancelada: true });
            }
        }

        return Promise.reject(error);
    }
);

export function esComandaLocal(id) {
    return String(id ?? '').startsWith('L') && comandaPendienteIds.has(String(id));
}

// Extrae el mensaje de error del backend (o uno genérico).
// Nunca expone errores técnicos de red (p. ej. "timeout of 8000ms exceeded"):
// si no hay respuesta del servidor se usa un mensaje amigable.
export function mensajeError(error, fallback = 'No se pudo conectar con el servidor') {
    if (error?.response?.data?.error?.message) return error.response.data.error.message;
    if (!error?.response) return fallback;
    return error?.message || fallback;
}

// ¿El error fue por falta de conexión (no por datos)?
export function esErrorDeRed(error) {
    return !error?.response;
}