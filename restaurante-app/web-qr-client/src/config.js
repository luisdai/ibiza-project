// ============================================================
//  config.js — URL de la API para el menú del cliente
//
//  El menú publicado en Firebase Hosting es HTTPS, así que su API TIENE
//  que ser HTTPS (el navegador bloquea `http://…` desde una página https:
//  «Mixed Content»). Esta es la lista, en orden:
//
//    1. window.__IBIZI_CONFIG__.apiUrl   ← public/config.js (se cambia sin recompilar)
//    2. API_URL_TUNEL                    ← constante de aquí abajo (túnel fijo)
//    3. VITE_API_URL                     ← variable de compilación
//    4. el host que sirve el menú        ← SÓLO si la página es http y local
//                                          (la laptop del local en el 8092)
//    5. http://<IP_SERVIDOR>:4000        ← respaldo, sólo en página http
//
//  ► En una página HTTPS las opciones 4 y 5 NO existen: nunca se construye
//    `http://<hostname-del-navegador>:4000`. Ese cálculo es exactamente el
//    que producía `http://ibiza-menu.web.app:4000/...` y rompía el menú.
//  ► Si no hay nada configurado, API_URL queda vacío y la app avisa que
//    falta configurar el servidor (en vez de intentar una dirección rota).
// ============================================================
import { resolverApiUrl, origenDeApi } from './services/urlApi';

// ══════════════════════════════════════════════════════════════
//  API_URL_TUNEL — la dirección HTTPS del túnel de Cloudflare.
//
//  Es la «constante global» del menú del cliente. Pega aquí la URL del
//  túnel (con token es fija; la imprime `ibizi-runner.exe --tunel-estado`):
//
//      export const API_URL_TUNEL = 'https://mi-tunel.trycloudflare.com';
//
//  Se le puede añadir `/api/v1` o no; el resto se completa solo. Déjala
//  vacía si publicas `public/config.js` con `apiUrl` (esa manda).
//  NUNCA pongas una IP privada (192.168.x.x) aquí.
// ══════════════════════════════════════════════════════════════
export const API_URL_TUNEL = 'https://semiconductor-flows-coastal-banners.trycloudflare.com';

// >>> setup-network (autogenerado — no editar a mano) >>>
// IP del servidor local (backend + menú QR). La escribe
// `scripts/setup-network.js` (Fase 2) y `scripts/build-production.js` (Fase 4).
// Vacía ('') = detección automática (el host que sirve la app).
// Sólo se usa si el menú se abre por HTTP dentro de la red del local.
export const IP_SERVIDOR = '';
// <<< setup-network (autogenerado) <<<

const PUERTO_API = 4000;

// Configuración inyectada al vuelo por `public/config.js` (el archivo que
// viaja junto al index.html en Firebase Hosting). Permite cambiar la URL
// del túnel sin recompilar el bundle.
function apiInyectada() {
    if (typeof window === 'undefined') return '';
    const cfg = window.__IBIZI_CONFIG__;
    return cfg?.apiUrl ?? cfg?.API_URL ?? '';
}

const UBICACION = typeof window !== 'undefined' && window.location ? window.location : {};

const {
    url: API_URL,
    fuente: API_FUENTE,
    hostLocal: MENU_SERVIDO_EN_LOCAL,
    https: API_HTTPS,
    motivo: API_MOTIVO,
    rechazadas: API_RECHAZADAS,
} = resolverApiUrl({
    hostname: UBICACION.hostname || '',
    protocolo: UBICACION.protocol || 'http:',
    inyectada: apiInyectada(),
    constante: API_URL_TUNEL,
    compilada: import.meta.env.VITE_API_URL,
    ipServidor: IP_SERVIDOR,
    puerto: PUERTO_API,
});

export { API_URL, API_FUENTE, MENU_SERVIDO_EN_LOCAL, API_HTTPS, API_MOTIVO, API_RECHAZADAS };

// true cuando hay una API a la que llamar. Si es false, el menú está
// publicado pero le falta la dirección del servidor.
export const API_CONFIGURADA = !!API_URL;

// Mensaje para el cliente cuando el menú no está configurado.
export const API_ERROR_CONFIGURACION = 'Este menú todavía no tiene configurada la dirección del servidor. Avisa al personal del restaurante.';

// Origen del backend (sin '/api/v1'): se usa para armar URLs absolutas
// de imágenes locales servidas por /uploads (offline, sin CDN).
export const API_ORIGEN = origenDeApi(API_URL);

// ══════════════════════════════════════════════════════════════
//  FUENTE DEL MENÚ (categorías y productos)
//
//    'auto'      (por defecto) Cloud Firestore primero; si está vacío, sin
//                permiso o sin internet, se cae al backend local. Es la
//                red de seguridad durante la migración.
//    'firestore' El menú SÓLO se lee de Firestore. Si falla, el cliente ve
//                el error (útil para detectar reglas mal puestas).
//    'api'       Comportamiento antiguo: `GET /api/v1/menu` del backend.
//
//  Se elige con `VITE_MENU_FUENTE` o, en caliente y sin recompilar, con
//  `mediaBase`/`menuFuente` en `public/config.js`.
export const MENU_FUENTE = String(import.meta.env.VITE_MENU_FUENTE || 'auto').toLowerCase().trim();

// ══════════════════════════════════════════════════════════════
//  BASE DE LAS FOTOS DE PRODUCTO
//
//  Las fotos YA NO dependen del servidor: el build las copia al propio
//  sitio (`scripts/copiar-imagenes-menu.js` → `public/imagenes/…`) y el
//  menú las pide a su mismo origen. Es lo que hace que se vean con la
//  laptop del local apagada.
//
//  MEDIA_BASE es sólo para un CDN propio: si lo defines aquí (o en
//  `public/config.js` con `mediaBase`), esa URL se intenta PRIMERO.
//      mediaBase: 'https://menu.mirestaurante.com'
//  Si un producto trae una URL completa (`https://…`), se usa tal cual
//  (p. ej. subida a Firebase Storage) y esto se ignora.
export const MEDIA_BASE = (
    (typeof window !== 'undefined' && window.__IBIZI_CONFIG__?.mediaBase) ||
    import.meta.env.VITE_MEDIA_BASE ||
    ''
).replace(/\/+$/, '');

// Respaldo para las fotos que se suben DESPUÉS de publicar (esas sólo
// existen en la laptop del local). Se intenta al final, así que nunca
// retrasa a las imágenes que ya viajan en el bundle.
//
// SÓLO se usa cuando el menú lo sirve la propia red local: ahí el respaldo
// es el servidor de al lado y una foto recién subida se ve al instante. En
// el menú de internet ese respaldo es el túnel de Cloudflare, que vive en
// otra red: cada foto que no viajó en el sitio llenaba la consola del
// cliente de `ERR_NAME_NOT_RESOLVED` sin mostrar nada. Ahí una foto que no
// está se convierte directo en el ícono del producto.
export const MEDIA_RESPALDO = MENU_SERVIDO_EN_LOCAL ? (API_ORIGEN || '') : '';

// true cuando la API está fuera de la red local (túnel de Cloudflare): el
// menú depende de que la laptop del local esté encendida y con internet.
export const API_REMOTA = !MENU_SERVIDO_EN_LOCAL && API_FUENTE !== 'defecto' && API_CONFIGURADA;

export const NOMBRE_RESTAURANTE = 'IBIZA Restaurante';
