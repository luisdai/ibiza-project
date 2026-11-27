// ============================================================
//  services/urlApi.js — ¿a qué API llama el menú del cliente?
//
//  Lógica PURA (sin window, sin Vite): recibe los datos y devuelve la URL
//  y de dónde salió. Así se puede probar sin navegador — `npm test` en
//  web-qr-client — porque este cálculo es justo el que dejó los QR muertos
//  cuando una IP quedó horneada en el bundle.
//
//  REGLA DE ORO
//  ------------
//  Una página servida por HTTPS (Firebase Hosting) SÓLO puede llamar a una
//  API HTTPS. El navegador bloquea cualquier `http://` desde una página
//  `https://` («Mixed Content»). Por eso:
//
//    · página HTTPS → la URL sale de la configuración (public/config.js,
//      API_URL_TUNEL o VITE_API_URL) y tiene que ser https. NUNCA se
//      construye `http://<hostname>:4000` a partir del host del navegador:
//      eso producía exactamente
//      `http://ibiza-menu.web.app:4000/api/v1/autopedido/mesa` → bloqueado.
//    · página HTTP servida por la red local (la laptop del local en el
//      8092, o su IP privada) → la API es ese mismo host en el 4000; ahí
//      sí tiene sentido y es lo que permite pedir sin internet.
//
//  Si el menú está publicado y no hay URL configurada, se devuelve '' con
//  fuente 'sin-configurar' en vez de inventar una dirección rota: la app
//  muestra un error claro en lugar de un fallo de red sin explicación.
// ============================================================

const RUTA_API = '/api/v1';

// ¿Parece un host (dominio o IP) sin esquema? «mi-tunel.trycloudflare.com»
// sí; «esto no es una url» no.
function pareceHost(valor) {
    const v = String(valor ?? '').trim();
    if (!v || /\s/.test(v)) return false;
    if (/^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(v)) return true;
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(v);
}

// Normaliza una URL base: sin espacios ni barra final, con `/api/v1` si
// sólo trae el origen. Devuelve '' si no sirve.
//   · un host pelado («x.trycloudflare.com») se asume HTTPS
//   · con `exigirHttps` se RECHAZA todo lo que no sea https
export function normalizarApiUrl(valor, { exigirHttps = false } = {}) {
    let url = String(valor ?? '').trim();
    if (!url) return '';
    if (!/^[a-z]+:\/\//i.test(url)) {
        if (!pareceHost(url)) return '';
        url = `https://${url}`;
    }
    url = url.replace(/\/+$/, '');
    const https = /^https:\/\//i.test(url);
    if (!https && !/^http:\/\//i.test(url)) return '';
    if (exigirHttps && !https) return '';
    if (!/\/api\/v\d+$/i.test(url)) url += RUTA_API;
    return url;
}

// ¿El menú se está sirviendo desde la red local (la propia laptop o su IP
// privada)? Entonces la API se deduce del host; si no (Firebase), hay que
// tenerla configurada.
export function hostEsLocal(host) {
    const h = String(host ?? '').toLowerCase();
    if (!h) return false;
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0') return true;
    if (h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home')) return true;
    if (/^10\./.test(h)) return true;
    if (/^192\.168\./.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
    if (/^169\.254\./.test(h)) return true;
    if (/^\[?(fe80|fc|fd)/i.test(h)) return true;
    // Un nombre sin puntos (p. ej. `servidor`) se considera de la red local.
    if (!h.includes('.') && !/^\d+\.\d+\.\d+\.\d+$/.test(h)) return true;
    return false;
}

// Resuelve la URL de la API y explica de dónde salió.
//   { hostname, protocolo, inyectada, constante, compilada, ipServidor, puerto }
//   → { url, fuente, hostLocal, https, motivo, rechazadas }
//
//   fuente: 'host' | 'config.js' | 'API_URL_TUNEL' | 'VITE_API_URL'
//           | 'IP_SERVIDOR' | 'defecto' | 'sin-configurar'
export function resolverApiUrl({
    hostname = '',
    protocolo = 'http:',
    inyectada = '',
    constante = '',
    compilada = '',
    ipServidor = '',
    puerto = 4000,
} = {}) {
    const hostLocal = hostEsLocal(hostname);
    const paginaSegura = String(protocolo).toLowerCase() === 'https:';

    // 1) Menú servido por HTTP desde la red local (la laptop del local o su
    //    IP privada): la API es ese MISMO host en el 4000 y nada del build
    //    puede cambiarlo. Es el modo «sin internet», por eso va primero.
    //    OJO: si la página es https este paso NO se ejecuta nunca: es la
    //    corrección del contenido mixto.
    if (!paginaSegura && hostLocal) {
        const url = normalizarApiUrl(`${protocolo}//${hostname}:${puerto}${RUTA_API}`);
        if (url) return { url, fuente: 'host', hostLocal, https: false, rechazadas: [] };
    }

    // 2) URLs configuradas, en orden. En una página https se exige https.
    const rechazadas = [];
    const candidatas = [
        ['config.js', inyectada],          // public/config.js (Firebase Hosting)
        ['API_URL_TUNEL', constante],      // constante del proyecto (túnel fijo)
        ['VITE_API_URL', compilada],       // variable de compilación
    ];
    for (const [fuente, valor] of candidatas) {
        const url = normalizarApiUrl(valor, { exigirHttps: paginaSegura });
        if (url) {
            return { url, fuente, hostLocal, https: url.startsWith('https://'), rechazadas };
        }
        if (String(valor ?? '').trim()) {
            rechazadas.push({
                fuente,
                motivo: paginaSegura && /^http:\/\//i.test(String(valor).trim()) ? 'insegura' : 'invalida',
            });
        }
    }

    // 3) Respaldos que sólo pueden ser http: válidos únicamente si el propio
    //    menú se sirve por http (si fuera https, el navegador los bloquearía).
    if (!paginaSegura) {
        const deIp = normalizarApiUrl(ipServidor ? `http://${ipServidor}:${puerto}${RUTA_API}` : '');
        if (deIp) return { url: deIp, fuente: 'IP_SERVIDOR', hostLocal, https: false, rechazadas };
        return {
            url: `http://localhost:${puerto}${RUTA_API}`,
            fuente: 'defecto',
            hostLocal,
            https: false,
            rechazadas,
        };
    }

    // 4) Página https sin URL configurada: NO se inventa un http:// (sería
    //    contenido mixto). Se devuelve vacío y el motivo, para que la app
    //    diga qué falta configurar.
    const motivo = rechazadas.some((r) => r.motivo === 'insegura')
        ? 'insegura'
        : 'sin-configurar';
    return { url: '', fuente: 'sin-configurar', hostLocal, https: false, motivo, rechazadas };
}

// Quita '/api/v1' (y su barra final) para obtener el ORIGEN del backend:
// se usa para armar las URLs absolutas de las fotos de /uploads.
export function origenDeApi(url) {
    return String(url ?? '').replace(/\/api\/v\d+\/?$/, '');
}
