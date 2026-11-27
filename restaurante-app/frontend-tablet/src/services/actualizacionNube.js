// ============================================================
//  services/actualizacionNube.js — actualizaciones publicadas en Supabase
//
//  Es el segundo camino de actualización, en paralelo al OTA del backend
//  local (`services/actualizacion.js`):
//
//    · tabla `app_lanzamientos`  → qué versión existe y dónde está;
//    · bucket `lanzamientos`     → el binario (.apk / .exe) o el bundle OTA.
//
//  Qué hace según la plataforma:
//    android → descarga el .apk con el plugin ApkInstaller y abre el
//              instalador del sistema (pide el permiso una sola vez).
//    windows → descarga el instalador .exe con el navegador; el usuario lo
//              ejecuta. No hay forma de instalarlo en silencio: el
//              `ibizi-runner.exe` es un servidor, no una app Electron, así
//              que fingir una instalación automática sería mentirle al
//              usuario.
//    web/ios → se omite (el bundle lo sirve el propio servidor).
//
//  Reglas de oro (idénticas al OTA):
//   · nunca lanza y nunca bloquea el arranque;
//   · sin Supabase configurado no se intenta nada;
//   · si no hay versión nueva, termina en silencio.
// ============================================================
import { Capacitor } from '@capacitor/core';
import { APP_VERSION, CANAL_ACTUALIZACION, TIEMPO_CHEQUEO_NUBE_MS } from '../config';
import { supabaseConfigurado, consultar } from './supabaseClient';
import { useActualizacionStore } from '../store/useActualizacionStore';
import { aplicarBundleOta, compararVersiones } from './actualizacion';

// ─── Plataforma ────────────────────────────────────────────
export function plataformaActual() {
    try {
        const nativa = Capacitor?.getPlatform?.();
        if (nativa === 'android' || nativa === 'ios') return nativa;
    } catch { /* sin Capacitor */ }

    const ua = String(globalThis.navigator?.userAgent ?? '');
    if (/android/i.test(ua)) return 'android';
    if (/windows/i.test(ua)) return 'windows';
    return 'web';
}

// Misma fórmula que usa scripts/build-apk.js para versionCode: dos builds
// del mismo "1.0.24" se ordenan por este entero, no por el texto.
export function buildDeVersion(version) {
    const [mayor, menor, parche] = String(version ?? '')
        .trim()
        .replace(/^v/i, '')
        .split('.')
        .map((n) => Number.parseInt(n, 10));

    if (![mayor, menor, parche].every((n) => Number.isInteger(n) && n >= 0)) return 0;
    return mayor * 10000 + menor * 100 + parche;
}

// ¿La fila publicada es más nueva que lo que está corriendo?
export function hayVersionNueva(remota, buildLocal) {
    const buildRemoto = Number.parseInt(remota?.build, 10);
    if (Number.isInteger(buildRemoto) && buildRemoto > 0 && buildLocal > 0) {
        return buildRemoto > buildLocal;
    }
    // Sin build utilizable, se compara el texto de la versión.
    return compararVersiones(remota?.version, APP_VERSION) > 0;
}

// ─── Instalación por plataforma ────────────────────────────
async function instalarApk(lanzamiento, url) {
    const store = useActualizacionStore.getState();
    const instalador = Capacitor?.Plugins?.ApkInstaller;

    if (!instalador) {
        // APK compilada antes de este plugin: no hay forma de instalarla
        // sola. Se avisa en vez de fallar en silencio.
        store.setChequeo({
            estado: 'manual',
            mensaje: `Hay una versión ${lanzamiento.version}: instálala desde el equipo.`,
        });
        return { estado: 'manual', version: lanzamiento.version, url };
    }

    const permiso = await instalador.canInstall().catch(() => ({ permitido: false }));
    if (!permiso?.permitido) {
        await instalador.openInstallSettings().catch(() => {});
        store.setChequeo({
            estado: 'pendiente_permiso',
            mensaje: 'Autoriza «instalar apps desconocidas» para IBIZA y vuelve a intentarlo.',
        });
        return { estado: 'permiso', version: lanzamiento.version };
    }

    store.setChequeo({ estado: 'descargando', mensaje: `Descargando ${lanzamiento.version}` });

    const res = await instalador.downloadAndInstall({
        url,
        sha256: lanzamiento.sha256,
        nombre: `ibiza-${lanzamiento.version}.apk`,
    }).catch((e) => ({ estado: 'error', mensaje: e?.message ?? String(e) }));

    if (res?.estado === 'checksum') {
        store.setChequeo({
            estado: 'error',
            mensaje: 'El APK descargado no coincide con el publicado: se descartó.',
        });
        return { estado: 'checksum', version: lanzamiento.version };
    }
    if (res?.estado === 'error') {
        store.setChequeo({ estado: 'error', mensaje: res.mensaje });
        return { estado: 'error', mensaje: res.mensaje };
    }
    if (res?.estado === 'permiso') {
        store.setChequeo({
            estado: 'pendiente_permiso',
            mensaje: 'Autoriza «instalar apps desconocidas» para IBIZA y vuelve a intentarlo.',
        });
        return { estado: 'permiso', version: lanzamiento.version };
    }

    store.setChequeo({
        estado: 'aplicada',
        mensaje: `APK ${lanzamiento.version} descargada: confirma la instalación en pantalla.`,
    });
    return { estado: 'instalando', version: lanzamiento.version };
}

function descargarInstalador(lanzamiento, url) {
    const store = useActualizacionStore.getState();
    try {
        const doc = globalThis.document;
        if (!doc?.createElement) return { estado: 'manual', version: lanzamiento.version, url };

        const enlace = doc.createElement('a');
        enlace.href = url;
        enlace.download = `IBIZA-${lanzamiento.version}.exe`;
        enlace.rel = 'noopener';
        doc.body.appendChild(enlace);
        enlace.click();
        enlace.remove();

        store.setChequeo({
            estado: 'aplicada',
            mensaje: `Instalador ${lanzamiento.version} descargado. Ejecútalo para actualizar el equipo.`,
        });
        return { estado: 'descargada', version: lanzamiento.version, url };
    } catch (e) {
        console.warn('[nube] No se pudo iniciar la descarga:', e?.message ?? e);
        return { estado: 'manual', version: lanzamiento.version, url };
    }
}

async function aplicarLanzamiento(lanzamiento) {
    const url = String(lanzamiento.url ?? '');

    if (lanzamiento.tipo === 'ota') {
        return aplicarBundleOta({
            url,
            version: lanzamiento.version,
            checksum: lanzamiento.sha256,
        });
    }

    const plataforma = plataformaActual();
    if (plataforma === 'android') return instalarApk(lanzamiento, url);
    if (plataforma === 'windows') return descargarInstalador(lanzamiento, url);

    // web / ios: el binario no aplica; el bundle lo sirve el servidor.
    useActualizacionStore.getState().setChequeo({
        estado: 'no_aplica',
        mensaje: `La versión ${lanzamiento.version} no se instala en esta plataforma.`,
    });
    return { estado: 'no_aplica', version: lanzamiento.version };
}

// ─── Chequeo ───────────────────────────────────────────────
let enCurso = false;

/**
 * Pregunta a Supabase si hay una versión más nueva y la instala.
 * Nunca lanza: ante cualquier problema la app sigue operando.
 *
 * @returns {Promise<{estado: string, version?: string}>}
 */
export async function buscarActualizacionNube({ forzar = false } = {}) {
    // Sin nube configurada no es un error: el OTA del backend local sigue.
    if (!supabaseConfigurado) return { estado: 'no_configurada' };
    if (enCurso && !forzar) return { estado: 'en_curso' };

    enCurso = true;
    const store = useActualizacionStore.getState();
    store.setChequeo({ estado: 'chequeando', versionActual: APP_VERSION, mensaje: null });

    try {
        const plataforma = plataformaActual();
        const buildLocal = buildDeVersion(APP_VERSION);

        const filas = await consultar('app_lanzamientos', {
            select: 'plataforma,canal,version,build,tipo,url,sha256,tamano_bytes,notas,' +
                'obligatoria,minimo_soportado,publicado_en',
            filtros: { plataforma, canal: CANAL_ACTUALIZACION },
            orden: 'build.desc',
            limite: 1,
            timeoutMs: TIEMPO_CHEQUEO_NUBE_MS,
        });

        const remota = filas[0];
        if (!remota) {
            store.setChequeo({ estado: 'al_dia', versionRemota: null, mensaje: 'Sin versiones publicadas' });
            return { estado: 'al_dia' };
        }

        store.setChequeo({ versionRemota: String(remota.version) });

        if (!hayVersionNueva(remota, buildLocal)) {
            store.setChequeo({ estado: 'al_dia', mensaje: `Ya estás en ${APP_VERSION}` });
            return { estado: 'al_dia', version: APP_VERSION };
        }

        const minimo = Number.parseInt(remota.minimo_soportado, 10);
        const obligada = remota.obligatoria === true || (Number.isInteger(minimo) && buildLocal < minimo);
        store.setChequeo({
            obligatoria: obligada,
            mensaje: obligada ? `Actualización obligatoria a ${remota.version}` : null,
        });

        return await aplicarLanzamiento(remota);
    } catch (e) {
        // Sin red, tabla ausente, clave inválida o timeout: se ignora.
        const motivo = e?.name === 'AbortError' ? 'sin respuesta de la nube' : e?.message ?? String(e);
        console.warn('[nube] chequeo ignorado:', motivo);
        store.setChequeo({ estado: 'error', mensaje: motivo });
        return { estado: 'error', mensaje: motivo };
    } finally {
        enCurso = false;
    }
}
