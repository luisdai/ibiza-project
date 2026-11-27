#!/usr/bin/env node
// ============================================================
//  scripts/build-apk.js — APK de la tablet (Capacitor)
//
//  Uso:
//    node scripts/build-apk.js            → APK de DEBUG ("normal")
//    node scripts/build-apk.js --release  → APK de RELEASE (firmada)
//
//  Pasos: export web → cap sync → versión del manifiesto → gradle.
//  Al terminar copia el APK a frontend-tablet/apk/ con un nombre
//  estable, para pasarlo a la tablet sin buscar en build/outputs.
//
//  La versión del manifiesto Android (versionName/versionCode) se toma de
//  `src/config.js → APP_VERSION` en CADA build: la carpeta android/ está en
//  .gitignore y se regenera con `npx cap add android`, así que anotarla a
//  mano se desincroniza solo (la app decía 1.0.5 y el APK 1.0.3).
//
//  OJO: debug y release se firman con claves distintas, así que
//  Android NO deja instalar uno encima del otro (INSTALL_FAILED_
//  UPDATE_INCOMPATIBLE). Hay que desinstalar antes de cambiar de tipo.
// ============================================================
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ES_WINDOWS = process.platform === 'win32';
const raiz = path.resolve(__dirname, '..');
const androidDir = path.join(raiz, 'android');
const esRelease = process.argv.includes('--release');
const tipo = esRelease ? 'release' : 'debug';
const tareaGradle = esRelease ? 'assembleRelease' : 'assembleDebug';

// ─── Versión de la app (fuente única: src/config.js) ─────────
function leerVersionApp() {
    const config = fs.readFileSync(path.join(raiz, 'src', 'config.js'), 'utf8');
    const m = /export const APP_VERSION\s*=\s*'([^']+)'/.exec(config);
    if (!m) {
        console.error('\n✗ No se encontró APP_VERSION en src/config.js');
        process.exit(1);
    }
    return m[1];
}

// 1.0.5 → 10005. Android exige un entero que SIEMPRE suba para aceptar una
// APK encima de la anterior (un código igual o menor se rechaza).
function aVersionCode(version) {
    const [mayor, menor, parche] = version.split('.').map((n) => Number.parseInt(n, 10));
    if (![mayor, menor, parche].every((n) => Number.isInteger(n) && n >= 0)) {
        console.error(`\n✗ APP_VERSION no tiene forma major.minor.patch: "${version}"`);
        process.exit(1);
    }
    return mayor * 10000 + menor * 100 + parche;
}

// Reescribe versionName/versionCode en android/app/build.gradle (idempotente).
function sincronizarVersionAndroid(version) {
    const archivo = path.join(androidDir, 'app', 'build.gradle');
    const contenido = fs.readFileSync(archivo, 'utf8');
    const code = aVersionCode(version);

    const nuevo = contenido
        .replace(/versionCode\s+\d+/, `versionCode ${code}`)
        .replace(/versionName\s+"[^"]*"/, `versionName "${version}"`);

    // Si el archivo no tenía esas claves (otra plantilla de Capacitor), mejor
    // abortar que entregar una APK con la versión equivocada.
    const ok = new RegExp(`versionCode\\s+${code}\\b`).test(nuevo)
        && nuevo.includes(`versionName "${version}"`);
    if (!ok) {
        console.error(`\n✗ No se pudo fijar la versión en ${archivo}`);
        console.error('  Revisa que existan versionCode/versionName en defaultConfig.');
        process.exit(1);
    }

    if (nuevo !== contenido) fs.writeFileSync(archivo, nuevo, 'utf8');
    return { version, code, cambio: nuevo !== contenido };
}

// ─── Plugin nativo del instalador de APK (android-plugins/) ─
// `android/` está en .gitignore y se regenera con `npx cap add android`,
// así que el plugin se perdería en cada regeneración. La fuente vive en
// android-plugins/ y se inyecta en CADA build; las tres inyecciones son
// idempotentes (si ya están, no tocan nada).
const PLUGINS_DIR = path.join(raiz, 'android-plugins');
const JAVA_DIR = path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'ibizi', 'tablet');
const XML_DIR = path.join(androidDir, 'app', 'src', 'main', 'res', 'xml');

function asegurarArchivo(origen, destino) {
    if (!fs.existsSync(origen)) {
        console.error(`\n✗ Falta el archivo del plugin: ${origen}`);
        process.exit(1);
    }
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    if (fs.existsSync(destino)) return false;
    fs.copyFileSync(origen, destino);
    return true;
}

// Inserta `snippet` justo antes de `marca`. Devuelve true si cambió algo.
function insertarAntesDe(archivo, marca, snippet) {
    const contenido = fs.readFileSync(archivo, 'utf8');
    if (contenido.includes(snippet.trim())) return false;

    const i = contenido.indexOf(marca);
    if (i < 0) {
        console.error(`\n✗ No se encontró "${marca}" en ${archivo}`);
        process.exit(1);
    }
    fs.writeFileSync(archivo, contenido.slice(0, i) + snippet + contenido.slice(i), 'utf8');
    return true;
}

function sincronizarActualizadorAndroid() {
    const java = asegurarArchivo(
        path.join(PLUGINS_DIR, 'java', 'com', 'ibizi', 'tablet', 'ApkInstallerPlugin.java'),
        path.join(JAVA_DIR, 'ApkInstallerPlugin.java'),
    );

    // La plantilla YA trae res/xml/file_paths.xml, así que casi nunca se
    // copia: lo que falta siempre es la ruta de la carpeta de descargas.
    const rutas = path.join(XML_DIR, 'file_paths.xml');
    if (!fs.existsSync(rutas)) {
        asegurarArchivo(path.join(PLUGINS_DIR, 'res', 'xml', 'file_paths.xml'), rutas);
    }
    const rutaCambiada = insertarAntesDe(
        rutas,
        '</paths>',
        '    <!-- APK descargado por ApkInstaller: getExternalFilesDir()/updates -->\n' +
        '    <external-files-path name="updates" path="updates/" />\n',
    );

    // Android 8+ exige este permiso para abrir el instalador desde la app.
    const permisoCambiado = insertarAntesDe(
        path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml'),
        '</manifest>',
        '    <!-- Instalar una APK nueva desde la propia app (ApkInstallerPlugin) -->\n' +
        '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n',
    );

    // El plugin se registra ANTES de super.onCreate(), como los demás.
    // El ancla es la LLAMADA completa: el archivo menciona «super.onCreate()»
    // en un comentario, y cortar por ahí metería código dentro del comentario.
    const registroCambiado = insertarAntesDe(
        path.join(JAVA_DIR, 'MainActivity.java'),
        '\n        super.onCreate(savedInstanceState);',
        '\n        // Plugin local ApkInstaller: descarga una APK publicada en Supabase\n' +
        '        // y abre el instalador del sistema. Antes de super.onCreate().\n' +
        '        registerPlugin(ApkInstallerPlugin.class);\n',
    );

    const cambios = [java, rutaCambiada, permisoCambiado, registroCambiado].filter(Boolean).length;
    console.log(cambios
        ? `   ApkInstaller listo (${cambios} cambio${cambios === 1 ? '' : 's'})`
        : '   ApkInstaller ya estaba en su sitio');
}

function correr(comando, args, cwd = raiz) {
    // En Windows `npx` y `gradlew` son scripts de cmd: van por shell y
    // como una sola cadena (sin array de argumentos, para no disparar
    // el aviso de deprecación de Node). En Linux/macOS se ejecutan directo.
    const r = ES_WINDOWS
        ? spawnSync([comando, ...args].join(' '), { cwd, stdio: 'inherit', shell: true })
        : spawnSync(comando, args, { cwd, stdio: 'inherit' });
    // (`comando` puede venir ya entre comillas cuando la ruta lo necesita.)

    if (r.error || r.status !== 0) {
        console.error(`\n✗ Falló: ${comando} ${args.join(' ')}`);
        console.error(r.error ? r.error.message : `código de salida ${r.status}`);
        process.exit(r.status ?? 1);
    }
}

function paso(titulo) {
    console.log(`\n▶ ${titulo}`);
}

paso('1/4 Exportando el bundle web (expo export --platform web)');
correr('npx', ['expo', 'export', '--platform', 'web']);

paso('2/4 Sincronizando los assets con el proyecto Android (cap sync)');
correr('npx', ['cap', 'sync', 'android']);
// Tras el sync, pero antes de compilar: sin el plugin y su permiso, el
// instalador de APKs descargadas no existiría en esta build.
sincronizarActualizadorAndroid();

paso('3/4 Igualando la versión del manifiesto Android con APP_VERSION');
const version = leerVersionApp();
const v = sincronizarVersionAndroid(version);
console.log(`   APP_VERSION ${v.version} → versionName "${v.version}" / versionCode ${v.code}` +
    (v.cambio ? '' : '  (ya estaba)'));

paso(`4/4 Compilando el APK (gradlew ${tareaGradle})`);
const gradlew = path.join(androidDir, ES_WINDOWS ? 'gradlew.bat' : 'gradlew');
correr(ES_WINDOWS ? `"${gradlew}"` : gradlew, [tareaGradle], androidDir);

// ─── Copia a un nombre estable y legible ─────────────────────
const origen = path.join(androidDir, 'app', 'build', 'outputs', 'apk', tipo, `app-${tipo}.apk`);
if (!fs.existsSync(origen)) {
    console.error(`\n✗ No se encontró el APK esperado en ${origen}`);
    process.exit(1);
}

const destinoDir = path.join(raiz, 'apk');
fs.mkdirSync(destinoDir, { recursive: true });
const destino = path.join(destinoDir, `IBIZA-tablet-${tipo}.apk`);
fs.copyFileSync(origen, destino);
const mb = (fs.statSync(destino).size / (1024 * 1024)).toFixed(1);

console.log(`\n✓ APK ${tipo} listo: ${destino} (${mb} MB)  ·  v${v.version} (code ${v.code})`);
if (esRelease) {
    console.log('  Si la tablet tiene instalada una APK de debug, desinstálala antes de instalar esta.');
} else {
    console.log('  Instalación: copia el archivo a la tablet y ábrelo (o `adb install -r "<ruta>"`).');
}
