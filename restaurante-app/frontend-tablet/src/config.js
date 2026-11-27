// ============================================================
//  config.js — configuración de la app tablet
// ============================================================
import { Capacitor } from '@capacitor/core';

// >>> setup-network (autogenerado — no editar a mano) >>>
// IP del servidor local (backend + menú QR). La escribe
// `scripts/setup-network.js` (Fase 2) y `scripts/build-production.js` (Fase 4).
// Vacía ('') = detección automática (host que sirve la app, auto-descubrimiento
// o Config → IP del servidor).
export const IP_SERVIDOR = '172.10.33.43';
// <<< setup-network (autogenerado) <<<

// URL base por defecto: se usa cuando no hay IP guardada y el
// auto-descubrimiento no ha encontrado nada. En la APK (Android),
// window.location.hostname es "localhost" y no sirve para derivar
// la IP del servidor.
//
// Cuando la app corre por HTTP en un navegador (preview de dev),
// se deriva del host que sirve la app. En la APK, el usuario
// escribe la IP en ConfigIpScreen y se guarda en AsyncStorage.
const PUERTO_API = 4000;

// ¿Corre dentro de la APK (WebView de Capacitor)? Allí la app se sirve
// desde `http://localhost`, un host que NO dice dónde está el backend
// (el backend está en la laptop, no en la tablet), así que se ignora.
// En un navegador normal devuelve false y sí se puede derivar el host.
function esNativo() {
    try {
        return Boolean(Capacitor?.isNativePlatform?.());
    } catch {
        return false;
    }
}

// Deriva la URL del backend a partir del host que SIRVE la app.
// La interfaz se sirve desde el MISMO equipo que el backend (la laptop),
// así que `http://${window.location.hostname}:4000` es siempre correcto:
//   · laptop:  abre http://localhost:8090  → http://localhost:4000
//   · tablet:  abre http://192.168.x.x:8090 → http://192.168.x.x:4000
// Ese es el requisito: NADA de `localhost:4000` fijo (en la tablet,
// `localhost` sería la propia tablet y no habría backend ahí).
// Devuelve null en la APK (arriba) o si no hay `window` (SSR/tests).
export function apiDesdeHostQueSirve() {
    try {
        if (typeof window === 'undefined' || !window.location) return null;
        const { protocol, hostname } = window.location;
        if (protocol !== 'http:' || !hostname) return null;
        if (esNativo()) return null;
        return `http://${hostname}:${PUERTO_API}/api/v1`;
    } catch {
        return null;
    }
}

// Prioridad: override de build (EXPO_PUBLIC_API_URL) → host que sirve la
// app por HTTP en la red local → IP horneada por scripts/build-production.js
// (Fase 4) → null (el usuario debe escribir la IP).
// El auto-descubrimiento (services/serverDiscovery.js) o la ConfigIpScreen
// reemplazarán esta URL en caliente.
const URL_DESDE_IP = IP_SERVIDOR ? `http://${IP_SERVIDOR}:${PUERTO_API}/api/v1` : null;
const URL_INICIAL = process.env.EXPO_PUBLIC_API_URL || apiDesdeHostQueSirve() || URL_DESDE_IP;

// URL que se usa internamente mientras no hay IP guardada.
// Se intenta contra el gateway de la subred detectada por el plugin RedLocal.
let apiUrlActual = URL_INICIAL || `http://127.0.0.1:${PUERTO_API}/api/v1`;

// Quita '/api/v1' del final. Acepta null sin lanzar: en la APK no hay
// URL inicial (ver arriba), así que cualquier derivado tiene que poder
// calcularse desde la URL vigente, no desde `URL_INICIAL`.
const origenDe = (url) => String(url ?? '').replace(/\/api\/v1\/?$/, '');

// Obtener la URL base vigente (puede cambiar tras el auto-descubrimiento)
export function getApiUrl() {
    return apiUrlActual;
}

// Actualizar la URL base en caliente (la usa serverDiscovery / api.js)
export function setApiUrl(url) {
    if (url && url !== apiUrlActual) {
        apiUrlActual = url;
        // Refresca el origen derivado para las imágenes (/uploads)
        apiOrigenActual = origenDe(url);
    }
}

// Se deriva de `apiUrlActual` (que siempre tiene valor) y NO de
// `URL_INICIAL`: en la APK la app se sirve desde `localhost`, por lo que
// `apiDesdeHostQueSirve()` devuelve null y `URL_INICIAL.replace(...)`
// rompía el arranque entero con "Cannot read properties of null".
let apiOrigenActual = origenDe(apiUrlActual);

// Origen del backend (sin '/api/v1'): para armar URLs absolutas de
// imágenes locales servidas por /uploads.
export function getApiOrigen() {
    return apiOrigenActual;
}

// ============================================================
//  MODO OFFLINE (demo / respaldo sin servidor)
//
//  Con `true`, la app NO hace NINGUNA petición HTTP: todas las
//  llamadas las responde `services/localDatabase.js` desde el propio
//  dispositivo (login por PIN, mesas, menú, comandas, cobros).
//  Los usuarios de ese modo son los de prueba:
//      admin → 8888        mesero → 1234
//
//  Va en `false` a propósito: el sistema real trabaja contra el
//  backend y sus PIN (admin 3438 · mesero 7471). Enciéndelo solo para
//  demostrar la app sin servidor.
// ============================================================
export const MODO_OFFLINE = false;

// ============================================================
//  MODO DESARROLLADOR (verificaciones técnicas)
//
//  La sección «Servidor / Conexión» de Configuración (estado del
//  servidor, cola de pedidos, tarjeta «Red detectada en la tablet»,
//  IP manual y búsqueda automática) está OCULTA: es información de
//  diagnóstico, no de operación, y confunde en el día a día.
//
//  Se revela escribiendo este PIN en Configuración → «Modo
//  desarrollador». Cambia el valor por uno tuyo antes de compilar.
// ============================================================
export const PIN_DESARROLLADOR = '482913';

// Refresco automático del mapa de mesas (ms)
export const TIEMPO_REFRESCO_MESAS_MS = 10000;

// Nombre mostrado en la app (también encabeza la factura)
export const NOMBRE_RESTAURANTE = 'IBIZA Restaurante';

// ============================================================
//  PAPELES DEL CLIENTE (factura y cuenta)
//
//  ► MENSAJE_FACTURA: despedida al pie de la FACTURA (se imprime
//    cuando el cobro se confirma). Cada '\n' es un salto de línea en
//    la impresora; procura que cada línea quepa en 32 caracteres.
//  ► MENSAJE_CUENTA: pie de la CUENTA del cliente (la pre-cuenta que
//    se pide desde la mesa para revisar antes de pagar). Deja claro
//    que ese papel NO es comprobante de pago.
//  ► LOGO_EN_FACTURA: imprime el logo en la cabecera de los dos. Ponlo
//    en `false` si tu impresora no soporta mapas de bits (GS v 0): el
//    resto del papel se imprime igual.
// ============================================================
export const MENSAJE_FACTURA =
    '¡Gracias por elegirnos!\nEsperamos que haya disfrutado\nsu experiencia en IBIZA.';
export const MENSAJE_CUENTA =
    'CUENTA PARA REVISIÓN\nNO ES COMPROBANTE DE PAGO';
export const LOGO_EN_FACTURA = true;

// ============================================================
//  Actualización OTA del bundle web (sin reinstalar la APK)
//
//  La tablet consulta /api/version al arrancar. Si el backend tiene
//  una versión más nueva, descarga el .zip y recarga el bundle.
//
//  ► Al publicar con `node backend/scripts/empaquetar-ota.js <version>`,
//    sube esta constante a la MISMA versión para que futuras builds
//    nativas no vuelvan a bajar lo que ya traen dentro.
// ============================================================
export const APP_VERSION = '1.0.24';

// Corte del chequeo de versión: si el servidor no responde en este
// tiempo, se ignora y la app arranca normal (sin bloquear el arranque).
export const TIEMPO_CHEQUEO_OTA_MS = 4000;

// ============================================================
//  Actualizaciones servidas desde Supabase
//
//  Además del OTA local, la app pregunta a la tabla `app_lanzamientos`
//  cuál es la última versión publicada de su plataforma. Así una tablet
//  fuera de la red del restaurante (otra ciudad, otro Wi-Fi) también se
//  entera de que hay una APK nueva.
//
//  ► CANAL_ACTUALIZACION: 'stable' (producción) o 'beta' (pruebas). Cada
//    canal tiene sus propias filas: publicar en beta no toca a nadie.
//  ► TIEMPO_CHEQUEO_NUBE_MS: corte de esa consulta. La nube es un extra:
//    si no contesta a tiempo, se omite y la app sigue igual.
// ============================================================
export const CANAL_ACTUALIZACION = process.env.EXPO_PUBLIC_CANAL_ACTUALIZACION || 'stable';

export const TIEMPO_CHEQUEO_NUBE_MS = 4000;