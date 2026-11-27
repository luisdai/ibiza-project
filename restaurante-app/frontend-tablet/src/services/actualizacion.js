// ============================================================
//  services/actualizacion.js — actualización OTA del bundle web
//
//  Al abrir la app:
//
//   1. `avisarAppLista()` avisa al plugin nativo que el bundle arrancó
//      bien (si no se llama, un bundle nuevo se revierte solo).
//   2. `buscarActualizacion()` pregunta a `GET /api/version`:
//        · no hay servidor / timeout / error  → se ignora y listo;
//        · la versión publicada es la misma   → nada que hacer;
//        · hay una más nueva → descarga el .zip, lo deja como bundle
//          siguiente y recarga (en silencio, sin tocar la APK).
//
//  REGLAS DE ORO
//   - Nada de esto puede romper el arranque: todo va en try/catch y
//     ninguna promesa se espera desde la interfaz.
//   - Sin internet o sin servidor el modo offline sigue intacto: si
//     falla, la app arranca con lo que tiene en el dispositivo.
//   - Solo corre en la APK (nativo). En navegador no aplica.
// ============================================================
import { Capacitor } from '@capacitor/core';
import { getApiOrigen, APP_VERSION, TIEMPO_CHEQUEO_OTA_MS } from '../config';
import { useActualizacionStore } from '../store/useActualizacionStore';
import { useAuthStore } from '../store/useAuthStore';
import { useOfflineStore } from '../store/useOfflineStore';

// El plugin es nativo: se importa solo cuando se va a usar, así el
// bundle web no carga código que no puede ejecutar.
let _plugin = null;
async function plugin() {
    if (_plugin) return _plugin;
    const mod = await import('@capgo/capacitor-updater');
    _plugin = mod.CapacitorUpdater;
    return _plugin;
}

export const esNativo = () => {
    try {
        return Capacitor.isNativePlatform();
    } catch {
        return false;
    }
};

// ─── Comparar versiones "1.2.3" ──────────────────────────────
// Devuelve >0 si `a` es más nueva que `b`, <0 si es más vieja, 0 si igual.
export function compararVersiones(a, b) {
    const partes = (v) =>
        String(v ?? '')
            .trim()
            .replace(/^v/i, '')
            .split(/[.+-]/)
            .map((p) => (/^\d+$/.test(p) ? Number(p) : 0));

    const x = partes(a);
    const y = partes(b);
    const largo = Math.max(x.length, y.length, 3);

    for (let i = 0; i < largo; i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d !== 0) return d > 0 ? 1 : -1;
    }
    return 0;
}

// ─── 1. Aviso de que el bundle actual arrancó bien ───────────
// Es lo que evita que Capacitor revierta una actualización recién
// aplicada. Nunca lanza.
export async function avisarAppLista() {
    if (!esNativo()) return null;
    try {
        const Cupdater = await plugin();
        const res = await Cupdater.notifyAppReady();
        return res ?? null;
    } catch (e) {
        console.warn('[OTA] notifyAppReady falló:', e?.message ?? e);
        return null;
    }
}

// ─── Versión que está corriendo ahora ────────────────────────
// `APP_VERSION` es la que trae la APK; si ya se aplicó un bundle OTA
// por encima, la verdad la tiene el plugin. Se usa la mayor de las dos.
async function versionInstalada() {
    if (!esNativo()) return APP_VERSION;
    try {
        const Cupdater = await plugin();
        const { bundle, native } = await Cupdater.current();
        const descargada = String(bundle?.version ?? '');
        if (descargada && compararVersiones(descargada, APP_VERSION) > 0) return descargada;
        return native || APP_VERSION;
    } catch {
        return APP_VERSION;
    }
}

// ─── Consulta del manifiesto (/api/version) ──────────────────
// `fetch` directo (no axios): es una llamada de arranque, fuera de la
// API con token, y necesita su propio corte de tiempo.
async function pedirManifiesto() {
    const controlador = new AbortController();
    const corte = setTimeout(() => controlador.abort(), TIEMPO_CHEQUEO_OTA_MS);

    try {
        const base = getApiOrigen() || '';
        const url = base ? `${base}/api/version` : '/api/version';
        const res = await fetch(url, {
            signal: controlador.signal,
            headers: { Accept: 'application/json' },
            cache: 'no-store',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const datos = await res.json();
        if (!datos?.ok || !datos.version) return null;
        return datos;
    } finally {
        clearTimeout(corte);
    }
}

// La URL del manifiesto viene relativa ('/api/version/bundle/x.zip')
// para que cada tablet la resuelva contra SU servidor (hotspot, LAN o
// túnel). Si viene absoluta, se respeta tal cual.
function urlAbsoluta(url) {
    const texto = String(url ?? '');
    if (/^https?:\/\//i.test(texto)) return texto;
    const base = getApiOrigen() || '';
    return `${base}${texto.startsWith('/') ? '' : '/'}${texto}`;
}

// ─── ¿Se puede recargar la app ahora mismo? ──────────────────
// Recargar el bundle BORRA el contexto de JavaScript: se perdería un
// pedido a medio tomar que todavía no se ha enviado. Por eso solo se
// recarga en el login, donde no hay nada que perder.
//
// Con la sesión iniciada la actualización NO se cancela: queda
// programada con `next()` y se aplica sola cuando la tablet pasa a
// segundo plano o se reinicia la app. Ese es el comportamiento
// discreto que se quiere en plena operación.
function sePuedeRecargarAhora() {
    try {
        const { token } = useAuthStore.getState();
        if (token) return false; // hay sesión: mejor esperar al reinicio
        const { pendientes } = useOfflineStore.getState();
        return Number(pendientes) === 0;
    } catch {
        return false; // ante la duda, no recargar
    }
}

// ─── 2. Chequeo completo ─────────────────────────────────────
let enCurso = false;

/**
 * Consulta el backend y aplica la actualización si corresponde.
 * Nunca lanza: ante cualquier problema la app sigue funcionando.
 *
 * @returns {Promise<{estado: string, version?: string}>}
 */
export async function buscarActualizacion({ forzar = false } = {}) {
    const store = useActualizacionStore.getState();

    if (!esNativo()) {
        store.setChequeo({ estado: 'no_aplica', mensaje: 'Solo aplica en la APK' });
        return { estado: 'no_aplica' };
    }
    if (enCurso && !forzar) return { estado: 'en_curso' };

    enCurso = true;
    store.setChequeo({ estado: 'chequeando', mensaje: null });

    try {
        const instalada = await versionInstalada();
        store.setChequeo({ versionActual: instalada });

        // Sin servidor → se ignora y la app arranca normal
        const manifiesto = await pedirManifiesto();
        if (!manifiesto) {
            store.setChequeo({ estado: 'al_dia', versionRemota: null, mensaje: 'Sin versiones publicadas' });
            return { estado: 'al_dia' };
        }

        const remota = String(manifiesto.version);
        store.setChequeo({ versionRemota: remota });

        if (compararVersiones(remota, instalada) <= 0) {
            store.setChequeo({ estado: 'al_dia', mensaje: `Ya estás en ${instalada}` });
            return { estado: 'al_dia', version: instalada };
        }

        // ─── Hay una versión nueva: descargar ─────────────────
        store.setChequeo({ estado: 'descargando', mensaje: `Descargando ${remota}` });
        const Cupdater = await plugin();

        const bundle = await Cupdater.download({
            url: urlAbsoluta(manifiesto.url),
            version: remota,
            checksum: manifiesto.checksum,
        });

        // Queda programado: se activa al reiniciar o pasar a segundo plano
        await Cupdater.next({ id: bundle.id });

        // En el login (nadie trabajando) se aplica y recarga al instante;
        // con sesión abierta queda programada y entra sola al reiniciar.
        if (sePuedeRecargarAhora()) {
            store.setChequeo({
                estado: 'aplicada',
                mensaje: `${instalada} → ${remota} · recargando`,
            });
            await Cupdater.reload();
            // No se llega aquí: reload destruye el contexto de JavaScript
        }

        store.setChequeo({
            estado: 'aplicada',
            mensaje: `${remota} se aplicará al reiniciar la app`,
        });
        return { estado: 'aplicada', version: remota };
    } catch (e) {
        // Sin red, timeout, servidor apagado o bundle inválido:
        // la app continúa con lo que tiene (modo offline intacto).
        const motivo = e?.name === 'AbortError' ? 'servidor sin respuesta' : e?.message ?? String(e);
        console.warn('[OTA] chequeo ignorado:', motivo);
        store.setChequeo({ estado: 'error', mensaje: motivo });
        return { estado: 'error', mensaje: motivo };
    } finally {
        enCurso = false;
    }
}

// ─── 3. Bundle OTA servido por la nube ───────────────────────
// Lo usa `services/actualizacionNube.js` cuando Supabase publica un
// bundle (tipo 'ota') en vez de una APK. Es el mismo camino que el OTA
// local —descargar, dejar como siguiente, recargar si no hay nada que
// perder— pero con la URL y el checksum que vienen de la tabla.
//
// Nunca lanza: quien llama decide qué hacer con el resultado.
export async function aplicarBundleOta({ url, version, checksum } = {}) {
    if (!esNativo() || !url) return { estado: 'no_aplica' };

    const store = useActualizacionStore.getState();
    const remota = String(version ?? '');

    try {
        store.setChequeo({
            estado: 'descargando',
            mensaje: remota ? `Descargando ${remota}` : 'Descargando actualización',
        });

        const Cupdater = await plugin();
        const bundle = await Cupdater.download({
            url: urlAbsoluta(url),
            version: remota,
            ...(checksum ? { checksum } : {}),
        });

        // Queda programado: entra al reiniciar o al pasar a segundo plano.
        await Cupdater.next({ id: bundle.id });

        if (sePuedeRecargarAhora()) {
            store.setChequeo({ estado: 'aplicada', mensaje: `${remota} · recargando` });
            await Cupdater.reload();
            // No se llega aquí: reload destruye el contexto de JavaScript.
        }

        store.setChequeo({
            estado: 'aplicada',
            mensaje: `${remota || 'La actualización'} se aplicará al reiniciar la app`,
        });
        return { estado: 'aplicada', version: remota };
    } catch (e) {
        const motivo = e?.message ?? String(e);
        console.warn('[OTA] bundle de la nube ignorado:', motivo);
        store.setChequeo({ estado: 'error', mensaje: motivo });
        return { estado: 'error', mensaje: motivo };
    }
}
