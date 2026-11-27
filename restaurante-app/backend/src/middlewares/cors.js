// ============================================================
//  middlewares/cors.js — política de orígenes de la API
//
//  La API ya no vive sólo en la red del local: con Cloudflare Tunnel el
//  menú del cliente puede servirse desde Firebase Hosting (o desde un
//  dominio propio) y llamar a `http://<laptop>:4000` a través del túnel.
//  Eso obliga a decidir QUÉ orígenes pueden llamar a la API.
//
//  Antes se reflejaba cualquier origen (`origin: true`): servía para una
//  LAN cerrada, pero con la API publicada en internet eso equivale a
//  aceptar peticiones de cualquier web del mundo (un sitio cualquiera
//  podría lanzar peticiones con las credenciales del navegador del POS).
//
//  Se permite, en este orden:
//    · peticiones SIN origen (curl, la app nativa, el propio servidor),
//    · orígenes de la RED LOCAL (localhost, 192.168.x, 10.x, *.local),
//      que es como funciona hoy la tablet y el menú servido en el local,
//    · los dominios de Firebase Hosting (*.web.app, *.firebaseapp.com),
//    · los túneles de Cloudflare (*.trycloudflare.com, *.cfargotunnel.com),
//    · los orígenes extra de CORS_ORIGINS (dominio propio del menú).
//
//  Cualquier otro origen se rechaza.
// ============================================================
const cors = require('cors');

const env = require('../config/env');

// Dominios públicos que se aceptan siempre (menú del cliente).
const DOMINIOS_PERMITIDOS = [
    '.web.app',          // Firebase Hosting
    '.firebaseapp.com',  // Firebase Hosting (alias)
    '.trycloudflare.com', // túnel rápido / con token de Cloudflare
    '.cfargotunnel.com',  // hostname del túnel con nombre
];

// ¿Es un host de la red local (o la propia laptop)?
function hostEsLocal(host) {
    const h = String(host || '').toLowerCase();
    if (!h) return false;
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0') return true;
    if (h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home')) return true;
    if (/^10\./.test(h)) return true;
    if (/^192\.168\./.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
    if (/^169\.254\./.test(h)) return true;
    // IPv6 local (fe80::/10) y rangos ULA (fc00::/7)
    if (/^\[?(fe80|fc|fd)/i.test(h)) return true;
    return false;
}

// Normaliza la lista CORS_ORIGINS («https://a, https://b») a un Set de
// orígenes sin barra final.
function origenesExtra(valor = env.CORS_ORIGINS) {
    return new Set(
        String(valor || '')
            .split(',')
            .map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
            .filter(Boolean)
    );
}

// Decide si un origen puede llamar a la API. Exportada para poder probarla
// sin levantar un servidor.
function origenPermitido(origen, extra = origenesExtra()) {
    if (!origen) return true; // sin cabecera Origin: curl, app nativa, same-origin

    let url;
    try {
        url = new URL(origen);
    } catch {
        return false;
    }

    const host = url.hostname.toLowerCase();
    if (hostEsLocal(host)) return true;
    if (DOMINIOS_PERMITIDOS.some((d) => host.endsWith(d))) return true;
    if (extra.has(origen.replace(/\/+$/, '').toLowerCase())) return true;

    // Dominio propio del menú declarado en el .env (PUBLIC_MENU_URL)
    if (env.PUBLIC_MENU_URL) {
        try {
            if (new URL(env.PUBLIC_MENU_URL).hostname.toLowerCase() === host) return true;
        } catch { /* URL inválida en el .env: se ignora */ }
    }

    return false;
}

// Opciones listas para `app.use(cors(...))`.
function corsPolicy() {
    return {
        origin(origin, callback) {
            if (origenPermitido(origin)) return callback(null, true);
            // Se responde con `false` (sin cabeceras CORS) en vez de con un
            // error: la petición sigue siendo atendida si no es de navegador
            // (los clientes nativos no aplican CORS). Queda en consola para
            // poder diagnosticar un «blocked by CORS policy».
            console.warn(`[cors] origen rechazado: ${origin}`);
            return callback(null, false);
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Autorizacion'],
        credentials: false,
    };
}

module.exports = {
    corsPolicy,
    origenPermitido,
    hostEsLocal,
    origenesExtra,
    DOMINIOS_PERMITIDOS,
};
