#!/usr/bin/env node
// ============================================================
//  scripts/build-production.js — FASE 4: pipeline de producción
//
//  Un solo comando deja lista una versión completa del sistema:
//
//    1. Resuelve la versión objetivo (parámetro o siguiente patch).
//    2. Escribe la IP del servidor (Fase 2) dentro de
//       `frontend-tablet/src/config.js` para que la APK nazca apuntando
//       al servidor local.
//    3. Sube `APP_VERSION` de la tablet a la versión objetivo.
//    4. Compila el bundle web:  frontend-tablet → npm run build
//    5. Publica el OTA:  backend/scripts/empaquetar-ota.js <version>
//       (genera updates/bundle-<version>.zip + updates/version.json)
//    6. Genera la APK de RELEASE:  frontend-tablet → build-apk.js --release
//
//  Uso (desde la raíz del proyecto):
//    npm run build:prod              → usa la siguiente versión patch
//    npm run build:prod -- 1.0.4     → publica 1.0.4
//    npm run build:prod -- 1.0.4 --skip-apk   → sin recompilar la APK
//
//  Requisitos:
//    · Haber ejecutado antes  node scripts/setup-network.js  (Fase 2).
//    · Android SDK + JDK para el paso de la APK (los usa build-apk.js).
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const {
    RAIZ,
    ENV_BACKEND,
    CONFIG_TABLET,
    esIpv4Valida,
    leerArchivo,
    actualizarBloque,
    bloqueIpJs,
    leerConfigRed,
    correr,
} = require('../backend/scripts/lib/comun');

const FRONTEND = path.join(RAIZ, 'frontend-tablet');
const MANIFIESTO_OTA = path.join(RAIZ, 'backend', 'updates', 'version.json');
const RE_VERSION = /^[0-9]+\.[0-9]+\.[0-9]+$/;

// ─── Versión ─────────────────────────────────────────────────
function versionPublicada() {
    try {
        return String(JSON.parse(leerArchivo(MANIFIESTO_OTA)).version ?? '') || null;
    } catch {
        return null;
    }
}

function siguientePatch(version) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? ''));
    if (!m) return '1.0.1';
    return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

// Reescribe `export const APP_VERSION = '...'` en el config de la tablet.
function actualizarVersionTablet(version) {
    const contenido = leerArchivo(CONFIG_TABLET);
    if (!contenido) throw new Error(`No se pudo leer ${CONFIG_TABLET}`);

    const re = /export const APP_VERSION = '[^']*'/;
    if (!re.test(contenido)) {
        throw new Error('No se encontró «export const APP_VERSION» en frontend-tablet/src/config.js');
    }

    fs.writeFileSync(CONFIG_TABLET, contenido.replace(re, `export const APP_VERSION = '${version}'`), 'utf8');
}

// ─── Argumentos ──────────────────────────────────────────────
function parsearArgs(args) {
    const o = { version: null, skipApk: false, ayuda: false };
    for (const a of args) {
        if (a === '--skip-apk') o.skipApk = true;
        else if (a === '--help' || a === '-h') o.ayuda = true;
        else if (a.startsWith('-')) throw new Error(`Opción desconocida: ${a}`);
        else o.version = a;
    }
    return o;
}

function ayuda() {
    console.log(`
🚀  build:prod — pipeline de producción

  npm run build:prod [-- <version>] [opciones]

  <version>      Versión X.Y.Z a publicar (sin ella, sube el patch actual)
  --skip-apk     Hace todo menos la APK de release
  -h, --help     Esta ayuda

  Pasos: IP → APP_VERSION → build web → OTA → APK release.
`);
}

// ─── Flujo principal ─────────────────────────────────────────
function principal() {
    const op = parsearArgs(process.argv.slice(2));
    if (op.ayuda) return ayuda();

    const publicada = versionPublicada();
    const version = op.version || siguientePatch(publicada);
    if (!RE_VERSION.test(version)) {
        throw new Error(`Versión inválida: "${version}". Usa formato X.Y.Z (ej. 1.0.4).`);
    }

    // IP configurada en la Fase 2.
    const red = leerConfigRed();
    if (!esIpv4Valida(red.ip)) {
        throw new Error('No hay IP de servidor configurada. Ejecuta primero:\n' +
            '    node scripts/setup-network.js');
    }

    console.log('\n🚀 Build de producción IBIZA');
    console.log(`   Versión:        ${version}${publicada ? `   (publicada: ${publicada})` : ''}`);
    console.log(`   IP del servidor: ${red.ip}   (qr: ${red.qrHost}:${red.puertoQr})`);
    console.log(`   Backend:        http://${red.ip}:${red.puertoBackend}/api/v1`);

    // 1/5 · IP horneada en la tablet
    actualizarBloque(CONFIG_TABLET, bloqueIpJs(red.ip));
    console.log(`\n✓ [1/5] frontend-tablet/src/config.js → IP_SERVIDOR='${red.ip}'`);

    // 2/5 · APP_VERSION
    actualizarVersionTablet(version);
    console.log(`✓ [2/5] frontend-tablet/src/config.js → APP_VERSION='${version}'`);

    // 3/5 · Bundle web
    console.log('\n[3/5] Compilando el bundle web de la tablet…');
    correr('npm', ['run', 'build'], FRONTEND);

    // 4/5 · Publicación OTA
    console.log('\n[4/5] Publicando el bundle OTA…');
    correr('node', [
        path.join('backend', 'scripts', 'empaquetar-ota.js'),
        version,
        `build ${version} — ${new Date().toISOString().slice(0, 10)}`,
    ], RAIZ);

    // 5/5 · APK de release
    if (op.skipApk) {
        console.log('\n[5/5] APK omitida (--skip-apk).');
    } else {
        console.log('\n[5/5] Generando APK de release…');
        // Por el script de npm (no `node scripts build-apk.js`): así los
        // argumentos se resuelven con el cwd de frontend-tablet y no se parten
        // en dos rutas para Node.
        correr('npm', ['run', 'build:apk:release'], FRONTEND);
    }

    // ─── Resumen ─────────────────────────────────────────────
    console.log('\n✅ Producción lista.');
    console.log(`   · Bundle OTA:  backend/updates/bundle-${version}.zip`);
    console.log(`   · Manifiesto:  backend/updates/version.json`);
    if (!op.skipApk) {
        console.log(`   · APK release: ${path.join('frontend-tablet', 'apk', 'IBIZA-tablet-release.apk')}`);
    }
    console.log(`   · Servidor QR: http://${red.qrHost}:${red.puertoQr}/?mesa=1`);
    console.log('\n   Las tablets ya instaladas se actualizan solas (OTA) al abrir la app.');
}

try {
    principal();
} catch (e) {
    console.error(`\n✗ ${e.message}`);
    process.exit(1);
}
