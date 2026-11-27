// ============================================================
//  services/api.js — cliente fetch mínimo para el autopedido
//
//  Los errores llevan `codigo` para que la interfaz distinga un
//  problema de RED ("no llego al servidor") de un problema de DATOS
//  ("esa mesa no existe"): antes ambos salían como «Código QR no
//  válido» y mandaba a revisar el QR cuando el fallo era la red.
//
//  Todas las peticiones llevan su propio corte de tiempo: si el menú
//  vive en Firebase y la API detrás del túnel de Cloudflare, una laptop
//  apagada o sin internet deja la petición colgada. El AbortController
//  la convierte en un «Sin conexión con el servidor» en 12 s, que es un
//  mensaje que el cliente entiende, en vez de una rueda infinita.
//
//  Peticiones SIEMPRE por HTTPS cuando el menú se sirve por HTTPS (el
//  túnel de Cloudflare termina TLS): así el navegador no bloquea la
//  llamada por contenido mixto. Aquí se vuelve a comprobar en el último
//  momento: aunque la configuración venga mal, NUNCA se manda un http://
//  desde una página https:// (el navegador lo bloquearía).
// ============================================================
import {
    API_URL, API_FUENTE, API_CONFIGURADA, API_ERROR_CONFIGURACION, API_MOTIVO,
} from '../config';

const TIMEOUT_MS = 12000;

// ¿La página se sirve por HTTPS? Entonces la API tiene que ser https.
function paginaSegura() {
    return typeof window !== 'undefined' && window.location?.protocol === 'https:';
}

// Error de configuración: el menú está publicado pero no dice a qué API
// llamar (o trae una dirección que el navegador bloquearía).
function errorDeConfiguracion(detalle) {
    const err = new Error(`${API_ERROR_CONFIGURACION}${detalle ? ` (${detalle})` : ''}`);
    err.codigo = 'CONFIG';
    err.fuente = API_FUENTE;
    return err;
}

async function peticion(path, { metodo = 'GET', body } = {}) {
    // 1) Sin URL configurada no hay nada que intentar: mejor un mensaje
    //    claro que una petición a una dirección inventada.
    if (!API_CONFIGURADA || !API_URL) {
        throw errorDeConfiguracion(
            API_MOTIVO === 'insegura'
                ? 'la dirección configurada no es https'
                : 'falta configurar public/config.js'
        );
    }
    // 2) Página https + API http = contenido mixto bloqueado por el
    //    navegador. Se corta aquí, con explicación, en vez de dejar que
    //    falle de forma opaca en la pestaña de red.
    if (paginaSegura() && !/^https:\/\//i.test(API_URL)) {
        throw errorDeConfiguracion(`la API configurada es http (${API_URL}) y este menú se sirve por https`);
    }

    const url = API_URL + path;
    const corte = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const temporizador = corte ? setTimeout(() => corte.abort(), TIMEOUT_MS) : null;

    let res;
    try {
        res = await fetch(url, {
            method: metodo,
            headers: {
                Accept: 'application/json',
                ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: corte?.signal,
        });
    } catch (e) {
        const abortado = e?.name === 'AbortError';
        const err = new Error(
            abortado
                ? 'El servidor del restaurante tardó demasiado en responder.'
                : 'No se pudo conectar con el servidor del restaurante.'
        );
        err.codigo = 'CONEXION';
        // La URL intentada y de dónde salió van en el error: es el dato que
        // resuelve el 90 % de los «no conecta» (IP o túnel equivocado).
        err.urlIntentada = url;
        err.fuente = API_FUENTE;
        throw err;
    } finally {
        if (temporizador) clearTimeout(temporizador);
    }

    // Un 5xx (502/503/504 del túnel con la laptop apagada, o un error del
    // propio backend) NO es un problema de datos: el servidor no está. Se
    // marca como CONEXION para que la app pueda seguir con el menú de
    // Firestore en vez de culpar al código QR.
    if (res.status >= 500) {
        const e = new Error('El servidor del restaurante no está disponible en este momento.');
        e.codigo = 'CONEXION';
        e.status = res.status;
        e.urlIntentada = url;
        e.fuente = API_FUENTE;
        throw e;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const e = new Error(data.error?.message || `Error ${res.status}`);
        e.codigo = res.status === 404 ? 'MESA' : 'API';
        e.status = res.status;
        throw e;
    }
    return data;
}

export const api = {
    get: (path) => peticion(path),
    post: (path, body) => peticion(path, { metodo: 'POST', body }),
};
