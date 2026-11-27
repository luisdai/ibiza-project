// ============================================================
//  services/serverDiscovery.js — auto-descubrimiento robusto del
//  backend (Node.js, puerto 4000) en CUALQUIER red Wi-Fi, hotspot
//  o subred a la que se conecte la tablet. 100% offline.
//
//  BLINDADO CONTRA PANTALLA EN BLANCO:
//  - NetInfo/AsyncStorage se importan de forma segura (netLib.js);
//    si no están disponibles, se usan eventos del navegador y
//    localStorage. Nunca lanzan al importar.
//  - Todo el descubrimiento está envuelto en try/catch: ante
//    cualquier fallo devuelve { encontrado: false } y la app usa
//    la URL por defecto (127.0.0.1), nunca se queda en blanco.
//
//  Estrategia (en orden):
//    0. HTTPS (túnel devtunnels.ms): si la página se sirve por HTTPS, la
//       API usa HTTPS derivando la URL del túnel en el puerto 4000.
//    1. localhost (127.0.0.1): si el backend corre en la propia tablet.
//    2. IPs guardadas (AsyncStorage/localStorage) + host actual.
//    3. Subred activa: obtiene la IPv4 real de la tablet y escanea
//       .1–.254 en lotes de 40 con timeout de 450 ms (y un tope de
//       25 s por intento). El orden de fuentes es:
//         3a. Plugin nativo RedLocal (APK): la IPv4 verdadera del
//             dispositivo (Wi-Fi / hotspot / Ethernet) y, si Android la
//             informa, cuál pertenece a la red ACTIVA. Es la única
//             fiable dentro del WebView, que reporta `localhost` y
//             recibe de WebRTC candidatos mDNS sin IP.
//         3b. WebRTC (web): útil en el navegador, no en la APK.
//         3c. Subred de las IPs guardadas y del host que sirve la app.
//    4. Subredes típicas de hotspot/Wi-Fi como respaldo.
//
//  OJO: si la tablet y el backend NO están en la misma red (p. ej. la
//  tablet en el hotspot del teléfono y el PC en el Wi-Fi de casa), no
//  existe ruta entre ambos y ningún escaneo puede encontrarlo. En ese
//  caso hay que poner los dos en la misma red o usar el túnel HTTPS.
// ============================================================
import { Capacitor, registerPlugin } from '@capacitor/core';
import { NetInfo, almacen } from './netLib';
import { apiDesdeHostQueSirve, getApiUrl } from '../config';

export const CLAVE_IP = 'ibizi_servidor_ip';
export const PUERTO_API = 4000;

// Plugin nativo de la APK (android/.../RedLocalPlugin.java). En web/Expo
// dev no existe; se ignora sin lanzar (Capacitor.isNativePlatform() = false).
const RedLocal = registerPlugin('RedLocal');

const TIEMPO_PROBE_MS = 450;          // timeout por IP probada (una LAN contesta en <50 ms)
const LOTE = 40;                      // IPs probadas en paralelo por lote
const TIEMPO_IP_LOCAL_MS = 2500;      // máx. espera para detectar la IP local
const PRESUPUESTO_ESCANEO_MS = 25000; // tope por intento: después se reintenta en 3 s

// ─── Protocolo dinámico (HTTP/HTTPS) ─────────────────────────
// Si la app se sirve por HTTPS (p. ej. un túnel devtunnels.ms), el
// navegador BLOQUEA las peticiones http:// (mixed content). Por eso la
// API debe usar el mismo protocolo que la página.

// Devuelve el protocolo SIN dos puntos ('http' | 'https'), para que los
// llamadores armen `${protocoloActual()}://host`. Antes devolvía 'http:'
// con dos puntos y el resultado era `http:://host`, una URL inválida que
// rompía todas las llamadas a la API.
export function protocoloActual() {
    try {
        if (typeof window !== 'undefined' && window.location?.protocol === 'https:') {
            return 'https';
        }
    } catch { /* noop */ }
    return 'http';
}

// Si la página se sirve por HTTPS desde un túnel de desarrollo
// (devtunnels.ms, incluidos los dominios regionales como use./wus./
// etc.), deriva la base de la API del MISMO túnel en el puerto del
// backend (4000). Ej.: página https://abc-8090.use.devtunnels.ms → API
// https://abc-4000.use.devtunnels.ms/api/v1. Devuelve null si no aplica.
export function baseApiDesdeTunnel() {
    try {
        if (protocoloActual() !== 'https') return null;
        if (typeof window === 'undefined' || !window.location?.hostname) return null;
        const host = String(window.location.hostname);
        if (!/\.devtunnels\.ms$/i.test(host)) return null;
        const partes = host.split('.');
        const primer = partes[0];                        // ej: abc-8090 (id + puerto de la web)
        const id = String(primer).replace(/-\d+$/, '');  // ej: abc
        if (!id) return null;
        const dominio = partes.slice(1).join('.');       // ej: use.devtunnels.ms
        return `https://${id}-${PUERTO_API}.${dominio}/api/v1`;
    } catch {
        return null;
    }
}

// URL por defecto si algo falla (nunca dejar la app en blanco).
// Sigue el protocolo de la página: túnel HTTPS si aplica, si no local.
function calcularUrlFallback() {
    const tunnel = baseApiDesdeTunnel();
    if (tunnel) return tunnel;
    // Servida por HTTP en la red local: el backend está en el mismo host.
    const delHost = apiDesdeHostQueSirve();
    if (delHost) return delHost;
    try {
        if (
            protocoloActual() === 'https' &&
            typeof window !== 'undefined' &&
            window.location?.hostname
        ) {
            return `https://${window.location.hostname}:${PUERTO_API}/api/v1`;
        }
    } catch { /* noop */ }
    return `http://127.0.0.1:${PUERTO_API}/api/v1`;
}
export const URL_FALLBACK = calcularUrlFallback();

// Subredes típicas: Android hotspot (192.168.43.x), iPhone hotspot
// (172.20.10.x), Windows hotspot (192.168.137.x) y redes domésticas.
const SUBREDES_FIJO = [
    '173.10.33',
    '192.168.43',
    '172.20.10',
    '192.168.137',
    '192.168.1',
    '192.168.0',
    '10.0.0',
    '10.0.1',
    '192.168.2',
];

let cancelado = false;

export function cancelarDescubrimiento() {
    cancelado = true;
}

// ─── Persistencia segura (AsyncStorage con fallback a localStorage) ─
export function leerIpsGuardadas() {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const guardado = JSON.parse(window.localStorage.getItem(CLAVE_IP) || '[]');
            return Array.isArray(guardado) ? guardado.filter((x) => typeof x === 'string') : [];
        }
    } catch {
        /* sin almacenamiento */
    }
    return [];
}

export async function leerIpsGuardadasAsync() {
    try {
        const guardado = JSON.parse((await almacen.getItem(CLAVE_IP)) || '[]');
        return Array.isArray(guardado) ? guardado.filter((x) => typeof x === 'string') : [];
    } catch {
        return leerIpsGuardadas();
    }
}

// Escritura síncrona + asíncrona para mantener ambos backends al día.
// Borra las IPs memorizadas. Útil cuando la tablet arrastra la IP de una
// red vieja (p. ej. el Wi-Fi de casa) y estorba al escaneo del hotspot.
export function olvidarIpsGuardadas() {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem(CLAVE_IP);
        }
    } catch { /* sin almacenamiento */ }
    almacen.setItem(CLAVE_IP, '[]').catch(() => {});
}

// ¿Corre dentro de la APK (Capacitor nativo)?
async function esNativo() {
    try {
        return !!Capacitor?.isNativePlatform?.();
    } catch {
        return false;
    }
}

// URL base que la app está usando ahora mismo.
function urlActual() {
    try {
        return getApiUrl();
    } catch {
        return null;
    }
}

// ─── Estado del último intento de descubrimiento ───────────────
// Sirve para el diagnóstico en Configuración: saber qué subredes se
// probaron, cuántas IPs y por qué no se encontró nada.
let ultimoIntento = {
    cuando: null,
    encontrado: false,
    ip: null,
    metodo: null,
    subredes: [],
    probados: 0,
    motivo: null,
};

export function estadoUltimoIntento() {
    return { ...ultimoIntento };
}

function registrarIntento(parcial) {
    ultimoIntento = {
        ...ultimoIntento,
        cuando: new Date().toISOString(),
        ...parcial,
    };
}

export function guardarIp(ip) {
    const ips = [ip, ...leerIpsGuardadas().filter((x) => x !== ip)].slice(0, 5);
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(CLAVE_IP, JSON.stringify(ips));
        }
    } catch {
        /* sin almacenamiento */
    }
    almacen.setItem(CLAVE_IP, JSON.stringify(ips)).catch(() => {});
    return ips;
}

export function urlApiDesdeIp(ip) {
    if (!ip) return URL_FALLBACK;
    // Si ya es una URL completa (túnel HTTPS), se usa tal cual
    if (/^https?:\/\//i.test(ip)) return ip;
    return `${protocoloActual()}://${ip}:${PUERTO_API}/api/v1`;
}

// Host actual: en web es el hostname del navegador (en el WebView de
// Capacitor es "localhost", así que ahí se deduce de la subred escaneada).
export function hostActual() {
    try {
        return typeof window !== 'undefined' && window.location?.hostname
            ? window.location.hostname
            : null;
    } catch {
        return null;
    }
}

function esIp(host) {
    if (!host || host === 'localhost' || host === '127.0.0.1') return false;
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function subredDe(ip) {
    const p = String(ip).split('.');
    return p.length === 4 ? p.slice(0, 3).join('.') : null;
}

// Agrega al conjunto la subred /24 de una IP, ignorando loopback (127.x):
// escanearla solo gasta 254 sondeos sin posibilidad de encontrar el backend.
function agregarSubred(subredes, ip) {
    if (!esIp(ip)) return;
    const s = subredDe(ip);
    if (s && !s.startsWith('127.')) subredes.add(s);
}

// Construye la URL de health a partir de una IP o de una URL base.
// Garantiza que SIEMPRE se sondea /api/v1/health (nunca la raíz
// .../api/v1, que responde 404): normaliza barras y evita duplicar
// '/api/v1' o '/health'.
function urlHealth(hostOBase) {
    // 1) Base absoluta: IP → http(s)://ip:4000; URL → tal cual.
    let base = /^https?:\/\//i.test(hostOBase)
        ? String(hostOBase)
        : `${protocoloActual()}://${hostOBase}:${PUERTO_API}`;
    base = base.replace(/\/+$/, '');       // sin barra final
    base = base.replace(/\/health$/i, '');  // sin /health duplicado
    if (!/\/api\/v1$/i.test(base)) base = `${base}/api/v1`;
    return `${base}/health`;
}

// Prueba si un host responde en /api/v1/health. Acepta una IP
// (usa el protocolo de la página), una IP con puerto o una URL base
// completa (túnel HTTPS). `tiempoMs` permite darle más margen cuando el
// usuario escribe la dirección a mano y está esperando el resultado.
// NUNCA lanza: si algo falla devuelve false.
export async function probarServidor(hostOBase, tiempoMs = TIEMPO_PROBE_MS) {
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), tiempoMs);
        const res = await fetch(urlHealth(hostOBase), { signal: ctrl.signal });
        clearTimeout(t);
        if (!res.ok) return false;
        const tipo = res.headers.get('content-type') ?? '';
        if (!tipo.includes('application/json')) return false;
        const data = await res.json().catch(() => null);
        return !!(data && (data.ok === true || data.status === 'ok'));
    } catch {
        return false;
    }
}

// Sondeo del escaneo: igual que probarServidor, pero respeta la
// cancelación del barrido en curso.
async function probarIp(ip) {
    if (cancelado) return false;
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), TIEMPO_PROBE_MS);
        const res = await fetch(urlHealth(ip), { signal: ctrl.signal });
        clearTimeout(t);
        if (!res.ok) return false;
        // Debe ser JSON y declarar la salud EXPLÍCITAMENTE. Antes bastaba
        // un 200 sin cuerpo válido, así que el fallback del servidor
        // estático (que responde index.html a cualquier ruta) se tomaba
        // como "servidor encontrado" y la app quedaba apuntando a una URL
        // inservible.
        const tipo = res.headers.get('content-type') ?? '';
        if (!tipo.includes('application/json')) return false;
        const data = await res.json().catch(() => null);
        if (!data) return false;
        return data.ok === true || data.status === 'ok';
    } catch {
        return false;
    }
}

// IPv4 reales de la tablet a través del plugin nativo (solo APK).
// Devuelve { ips, activas, error }: `activas` son las de la red que
// Android marca como activa (la que realmente tiene ruta), y es la
// subred que conviene escanear PRIMERO cuando hay varias interfaces.
// En web (o sin plugin) devuelve listas vacías. NUNCA lanza.
export async function redNativa() {
    try {
        if (!Capacitor?.isNativePlatform?.()) return { ips: [], activas: [], error: null };
        const res = await RedLocal.ipLocal();
        const ips = (Array.isArray(res?.ips) ? res.ips : []).filter((ip) => esIp(ip));
        const activas = (Array.isArray(res?.activas) ? res.activas : []).filter((ip) => esIp(ip));
        return { ips, activas, error: null };
    } catch (e) {
        console.warn('[serverDiscovery] Plugin RedLocal no disponible:', e?.message ?? e);
        return { ips: [], activas: [], error: e?.message ?? String(e) };
    }
}

// Diagnóstico de red para la pantalla de Configuración: reúne —sin
// lanzar nunca— lo que el descubrimiento conoce (plugin nativo, WebRTC,
// host que sirve la app e IPs guardadas) y la subred que se escaneará.
// Sirve para ver desde la propia tablet por qué encuentra o no el backend.
export async function diagnosticoRed() {
    const nativo = await esNativo();
    const { ips, activas, error } = await redNativa();

    const ipWebRtc = await obtenerIpLocal();
    const host = hostActual();
    const guardadas = leerIpsGuardadas();

    // Subredes que el escaneo recorrerá, en el mismo orden que autoDescubrir:
    // primero la red activa, luego el resto de interfaces.
    const subredes = new Set();
    for (const ip of activas) agregarSubred(subredes, ip);
    for (const ip of ips) agregarSubred(subredes, ip);
    agregarSubred(subredes, ipWebRtc);
    for (const ip of guardadas) agregarSubred(subredes, ip);
    agregarSubred(subredes, host);
    // Igual que autoDescubrir: al final se prueban las subredes típicas.
    for (const s of SUBREDES_FIJO) subredes.add(s);

    const activasSet = new Set();
    for (const ip of activas) agregarSubred(activasSet, ip);
    const nativas = new Set();
    for (const ip of ips) agregarSubred(nativas, ip);

    return {
        nativo,
        error: error ?? null,
        ips,
        ipsActivas: activas,            // las de la red activa (Wi-Fi/hotspot en uso)
        subredesActivas: [...activasSet],
        subredesNativas: [...nativas],   // las que aporta el plugin
        subredes: [...subredes],         // todas las que se escanearán
        ipWebRtc: ipWebRtc ?? null,
        host: host ?? null,
        guardadas,
        apiActual: urlActual(),
        ultimoIntento: estadoUltimoIntento(),
    };
}

// Detecta la IPv4 local de la tablet vía WebRTC (funciona en el WebView
// de Capacitor / Chromium, sin permisos nativos). Devuelve null si no
// puede (p. ej. mDNS activo), y el escaneo cae a subredes conocidas.
async function obtenerIpLocal() {
    return new Promise((resolve) => {
        let pc = null;
        let hecho = false;
        const terminar = (ip) => {
            if (hecho) return;
            hecho = true;
            try { pc?.close(); } catch { /* noop */ }
            resolve(ip);
        };

        try {
            if (typeof RTCPeerConnection !== 'function') {
                resolve(null);
                return;
            }
            pc = new RTCPeerConnection({ iceServers: [] });
            pc.createDataChannel('probe');
            pc.onicecandidate = (e) => {
                if (!e.candidate) {
                    // Sin candidatos IP: probar con el SDP por si acaso
                    try {
                        const sdp = String(pc?.localDescription?.sdp ?? '');
                        const m = /a=candidate:[^\r\n]*?(\d{1,3}(?:\.\d{1,3}){3})[^\r\n]*\r\n/.exec(sdp);
                        if (m) return terminar(m[1]);
                    } catch { /* noop */ }
                    return terminar(null);
                }
                const m = /([0-9]{1,3}(\.[0-9]{1,3}){3})/.exec(e.candidate.candidate);
                if (m && m[1] && !m[1].startsWith('0.')) terminar(m[1]);
            };
            pc.createOffer()
                .then((o) => pc.setLocalDescription(o))
                .catch(() => terminar(null));
            setTimeout(() => terminar(null), TIEMPO_IP_LOCAL_MS);
        } catch {
            terminar(null);
        }
    });
}

// Escanea los 254 hosts de una subred (.1–.254) en lotes de 40 IPs con
// timeout de 450 ms cada una. Devuelve la primera IP que responda.
// `fin` es el tope de tiempo absoluto (Date.now() + presupuesto): si se
// agota, se corta el escaneo para volver a intentarlo en unos segundos
// en vez de quedarse barriendo subredes durante minutos.
let probadosUltimoIntento = 0;

async function escanearSubred(subred, onProgreso, fin) {
    try {
        // Orden natural .1 → .254: el router es .1 y los hotspots asignan
        // los clientes desde el rango bajo, así que el backend suele salir
        // en los primeros lotes.
        const hosts = [];
        for (let i = 1; i <= 254; i++) hosts.push(`${subred}.${i}`);
        const total = hosts.length;
        let probados = 0;

        for (let idx = 0; idx < total; idx += LOTE) {
            if (cancelado) return null;
            if (fin && Date.now() > fin) {
                probadosUltimoIntento += probados;
                return null;
            }
            const lote = hosts.slice(idx, idx + LOTE);
            probados += lote.length;
            onProgreso?.(Math.min(probados, total), total);
            const resultados = await Promise.all(lote.map(probarIp));
            const ganador = lote.find((ip, i) => resultados[i]);
            if (ganador) {
                probadosUltimoIntento += probados;
                return ganador;
            }
        }
        probadosUltimoIntento += probados;
        return null;
    } catch {
        return null;
    }
}

// Busca el backend y devuelve { encontrado, ip, metodo, subred }.
// NUNCA lanza: ante cualquier fallo devuelve { encontrado: false }.
export async function autoDescubrir({ onProgreso, onSubred, escanear = true } = {}) {
    try {
        cancelado = false;
        probadosUltimoIntento = 0;

        // 0) Página servida por HTTPS (túnel devtunnels.ms, etc.): la API
        //    debe ir por HTTPS también (mixed content). Se deriva la base
        //    del túnel y se prueba primero, antes del escaneo local.
        const baseTunnel = baseApiDesdeTunnel();
        if (baseTunnel) {
            onSubred?.('túnel devtunnels');
            if (await probarIp(baseTunnel)) {
                guardarIp(baseTunnel);
                registrarIntento({ encontrado: true, ip: baseTunnel, metodo: 'tunnel', motivo: null });
                return { encontrado: true, ip: baseTunnel, metodo: 'tunnel' };
            }
        }

        // 1) localhost: el backend podría correr en la propia tablet
        onSubred?.('127.0.0.1');
        if (await probarIp('127.0.0.1')) {
            guardarIp('127.0.0.1');
            registrarIntento({ encontrado: true, ip: '127.0.0.1', metodo: 'localhost', motivo: null });
            return { encontrado: true, ip: '127.0.0.1', metodo: 'localhost' };
        }

        // 2) IPs conocidas (guardadas o la IP que sirve la app web)
        const candidatas = new Set(leerIpsGuardadas());
        const host = hostActual();
        if (esIp(host)) candidatas.add(host);
        for (const ip of candidatas) {
            if (cancelado) break;
            onSubred?.(ip);
            if (await probarIp(ip)) {
                guardarIp(ip);
                registrarIntento({ encontrado: true, ip, metodo: 'guardada', motivo: null });
                return { encontrado: true, ip, metodo: 'guardada' };
            }
        }

        if (!escanear) {
            registrarIntento({ encontrado: false, motivo: 'sin_escaneo' });
            return { encontrado: false };
        }

        // 3) Subredes candidatas, en orden de probabilidad:
        //    3a. la red ACTIVA según Android (la que tiene ruta de verdad),
        //    3b. el resto de IPv4 del dispositivo (Wi-Fi, hotspot, Ethernet),
        //    3c. WebRTC (útil en navegador; en la APK suele venir vacío),
        //    3d. IPs guardadas, host que sirve la app y subredes típicas.
        const subredes = new Set();
        const { ips: ipsNativas, activas: ipsActivas } = await redNativa();
        for (const ip of ipsActivas) agregarSubred(subredes, ip);
        for (const ip of ipsNativas) agregarSubred(subredes, ip);
        agregarSubred(subredes, await obtenerIpLocal());
        for (const ip of leerIpsGuardadas()) agregarSubred(subredes, ip);
        agregarSubred(subredes, host);
        for (const s of SUBREDES_FIJO) subredes.add(s);

        // 4) Escaneo con presupuesto de tiempo: si se agota, se reintenta en
        //    unos segundos (con la red ya asentada) en lugar de quedarse
        //    barriendo subredes durante minutos.
        const fin = Date.now() + PRESUPUESTO_ESCANEO_MS;
        for (const subred of subredes) {
            if (cancelado) break;
            if (Date.now() > fin) break;
            onSubred?.(`${subred}.x`);
            onProgreso?.(0, 254);
            const ip = await escanearSubred(subred, onProgreso, fin);
            if (ip) {
                guardarIp(ip);
                registrarIntento({
                    encontrado: true,
                    ip,
                    metodo: 'escaneo',
                    subred,
                    subredes: [...subredes],
                    probados: probadosUltimoIntento,
                    motivo: null,
                });
                return { encontrado: true, ip, metodo: 'escaneo', subred };
            }
        }

        registrarIntento({
            encontrado: false,
            ip: null,
            metodo: null,
            subredes: [...subredes],
            probados: probadosUltimoIntento,
            motivo: cancelado ? 'cancelado' : 'sin_respuesta',
        });
        return { encontrado: false };
    } catch (e) {
        console.warn('[serverDiscovery] Error en autoDescubrir:', e?.message ?? e);
        registrarIntento({ encontrado: false, motivo: 'error' });
        return { encontrado: false };
    }
}

// ─── Listener de cambios de red ───────────────────────────────
// NetInfo (si está disponible) más refuerzo con eventos del navegador
// (online + navigator.connection) para detectar el cambio de
// Wi-Fi/hotspot. Nunca lanza.
// A propósito NO se escucha 'offline': un hotspot sin internet dispara
// offline/online en bucle y cada evento cancelaba el escaneo en curso,
// que entonces nunca llegaba a terminar ("se queda buscando" y no
// encuentra). Un cambio de red real sí emite 'online' o un cambio en
// navigator.connection.
export function suscribirCambiosRed(onCambio) {
    const alEvento = () => {
        try { onCambio(); } catch { /* noop */ }
    };

    // Suscripción a NetInfo (opcional y segura)
    let desuscribirNetInfo = null;
    try {
        if (NetInfo?.addEventListener) {
            desuscribirNetInfo = NetInfo.addEventListener((estado) => {
                if (estado?.isConnected === false) return;
                alEvento();
            });
        }
    } catch (e) {
        console.warn('[serverDiscovery] NetInfo no disponible:', e?.message ?? e);
    }

    // Refuerzo: eventos del navegador (siempre disponibles en el WebView)
    if (typeof window !== 'undefined') {
        window.addEventListener('online', alEvento);
        try {
            window.navigator.connection?.addEventListener?.('change', alEvento);
        } catch { /* noop */ }
    }

    return () => {
        try { desuscribirNetInfo?.(); } catch { /* noop */ }
        if (typeof window !== 'undefined') {
            window.removeEventListener('online', alEvento);
            try {
                window.navigator.connection?.removeEventListener?.('change', alEvento);
            } catch { /* noop */ }
        }
    };
}