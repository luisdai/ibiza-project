// ============================================================
//  services/conexion.js — dirección del servidor, de punta a punta
//
//  Reúne en un solo sitio lo que antes estaba repartido entre la
//  pantalla de Configuración y el auto-descubrimiento:
//
//  - `normalizarServidor()`: acepta lo que el usuario escriba
//    (192.168.43.50, 192.168.43.50:4000, http://ip:4000,
//    https://xxx-4000.use.devtunnels.ms) y lo convierte en la URL base
//    de la API + el origen de las imágenes.
//  - `probarServidor()`: comprueba que el backend responda en /health.
//  - `conectarCon()`: prueba, guarda, aplica en caliente y deja el
//    estado en el store. Todo queda persistido: en el siguiente
//    arranque la app entra directo, sin escanear.
//  - `usarServidorGuardado()`: camino rápido de arranque (IPs guardadas).
//  - `modoLocal()`: seguir trabajando sin servidor (pedidos en cola).
// ============================================================
import { PUERTO_API, guardarIp, leerIpsGuardadasAsync, probarServidor } from './serverDiscovery';
import { setApiUrl } from '../config';
import { useServerStore } from '../store/useServerStore';

export const TIEMPO_PRUEBA_MANUAL_MS = 3500;

const esOctetoValido = (parte) => /^\d{1,3}$/.test(parte) && Number(parte) >= 0 && Number(parte) <= 255;

function esIpv4(host) {
    const partes = String(host ?? '').split('.');
    return partes.length === 4 && partes.every(esOctetoValido);
}

// Host "bonito" para mostrar en pantalla (sin protocolo ni /api/v1)
export function hostDe(url) {
    try {
        return String(url)
            .replace(/^https?:\/\//i, '')
            .replace(/\/api\/v1\/?$/i, '')
            .replace(/\/+$/, '');
    } catch {
        return String(url ?? '');
    }
}

// Convierte lo escrito por el usuario en { ok, url, host, error }.
// Acepta IP, IP:puerto, dominio y URL completa (con o sin /api/v1).
export function normalizarServidor(texto) {
    const t = String(texto ?? '').trim().replace(/\s+/g, '').replace(/\/+$/, '');
    if (!t) return { ok: false, error: 'Escribe la IP del servidor, por ejemplo 192.168.43.50' };

    let url;
    if (/^https?:\/\//i.test(t)) {
        url = t;
    } else if (/^[^/:]+:\d{1,5}$/.test(t) && !esIpv4(t.split(':')[0]) && !/^\d/.test(t)) {
        // dominio:puerto
        url = `http://${t}`;
    } else if (esIpv4(t)) {
        url = `http://${t}:${PUERTO_API}`;
    } else if (/^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$/.test(t)) {
        const [host, puerto] = t.split(':');
        if (!esIpv4(host)) return { ok: false, error: 'Esa IP no es válida: cada número debe ir de 0 a 255.' };
        url = `http://${host}:${puerto}`;
    } else if (/^[\w.-]+\.\w{2,}(:\d{1,5})?$/.test(t)) {
        url = `http://${t}`;
    } else {
        return { ok: false, error: 'Formato no reconocido. Escribe una IP como 192.168.43.50' };
    }

    // La API siempre cuelga de /api/v1
    if (!/\/api\/v1$/i.test(url)) url = `${url}/api/v1`;
    return { ok: true, url, host: hostDe(url) };
}

// Prueba + guarda + aplica. Devuelve { ok } o { ok:false, error }.
// `metodo` queda registrado en el store (manual / guardada / escaneo…).
export async function conectarCon(valor, { metodo = 'manual', tiempoMs = TIEMPO_PRUEBA_MANUAL_MS } = {}) {
    const n = normalizarServidor(valor);
    if (!n.ok) return { ok: false, error: n.error };

    const vivo = await probarServidor(n.url, tiempoMs);
    if (!vivo) {
        return {
            ok: false,
            url: n.url,
            error: `No respondió ${n.host}. Revisa que el servidor esté encendido y que esta tablet esté en la misma red.`,
        };
    }

    guardarIp(n.url);       // persistido (AsyncStorage + localStorage)
    setApiUrl(n.url);
    useServerStore.getState().setServidor(n.host, n.url, metodo);
    return { ok: true, url: n.url, host: n.host };
}

// Arranque: prueba las direcciones guardadas en orden. Devuelve true si
// alguna respondió (la app entra directo, sin escanear la red).
export async function usarServidorGuardado({ tiempoMs = 1800 } = {}) {
    let guardadas = [];
    try {
        guardadas = await leerIpsGuardadasAsync();
    } catch {
        guardadas = [];
    }
    for (const valor of guardadas) {
        const n = normalizarServidor(valor);
        if (!n.ok) continue;
        // eslint-disable-next-line no-await-in-loop
        if (await probarServidor(n.url, tiempoMs)) {
            setApiUrl(n.url);
            useServerStore.getState().setServidor(n.host, n.url, 'guardada');
            return true;
        }
    }
    return false;
}

// Última dirección conocida, sin probarla (para precargar el formulario)
export async function ultimaDireccionConocida() {
    try {
        const guardadas = await leerIpsGuardadasAsync();
        return guardadas[0] ? hostDe(guardadas[0]) : '';
    } catch {
        return '';
    }
}

// Seguir trabajando sin servidor: la app no se queda en la pantalla de
// búsqueda. Si hay una dirección conocida se usa su URL (para reintentar
// en segundo plano) y se marca el modo local para mostrar el aviso.
export function modoLocal(motivo = 'sin_conexion') {
    const store = useServerStore.getState();
    if (!store.urlBase) {
        // Sin URL previa: se deja la que tenga Axios y se marca el aviso.
        store.setModoLocal(true);
        store.setEstado('sin_conexion');
        store.setMotivo(motivo);
        return;
    }
    setApiUrl(store.urlBase);
    store.setModoLocal(true);
    store.setEstado('sin_conexion');
    store.setMotivo(motivo);
}
