#!/usr/bin/env node
// ============================================================
//  scripts/publicar-menu.js — un solo comando: las fotos de la
//  computadora quedan en el menú de internet (sin Cloud Storage)
//
//  El menú del cliente se publica en Firebase Hosting; las FOTOS viajan
//  DENTRO del sitio (el build las copia a `web-qr-client/dist/imagenes/…`),
//  así que no hacen falta ni Cloud Storage ni la laptop encendida.
//
//  Este script encadena los tres pasos, en orden:
//
//    1. `backend/scripts/asignar-fotos.js`
//       Empareja por nombre cada foto de `imagenes/` con su producto, la
//       copia al servidor y deja la ruta en el catálogo (SQLite + Firestore).
//    2. `npm run build` (en web-qr-client)
//       Copia TODAS las fotos del servidor al bundle y compila el sitio.
//    3. `firebase deploy --only hosting`
//       Publica el sitio con las fotos dentro: los QR ya las muestran.
//
//  Uso (desde la raíz del proyecto):
//    npm run publicar:menu                  ← asigna, compila y publica
//    npm run publicar:menu -- --dry         ← sólo muestra qué haría
//    npm run publicar:menu -- --sin-deploy  ← asigna y compila, sin publicar
//    npm run publicar:menu -- --sin-asignar ← no toca el catálogo (sólo fotos)
//
//  Requisitos: Node + `firebase login` hecho una vez en esta computadora.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
    RAIZ,
    ES_WINDOWS,
    ENV_BACKEND,
    leerArchivo,
    parseEnv,
    correr,
} = require('../backend/scripts/lib/comun');

const WEB_QR = path.join(RAIZ, 'web-qr-client');
const BUNDLE_FOTOS = path.join(WEB_QR, 'dist', 'imagenes');
const MENU_DEFECTO = 'https://ibiza-menu.web.app';

const log = (...a) => console.log(...a);

function ayuda() {
    log(`
📤 publicar:menu — fotos de la computadora → menú de internet

  npm run publicar:menu [-- opciones]

  --dry           Sólo muestra qué haría (no copia, no compila, no publica)
  --sin-deploy    Asigna y compila, pero NO publica en Firebase
  --sin-asignar   No toca el catálogo (sólo copia y publica el sitio)
  --datos <ruta>  Usar los datos del SERVIDOR instalado (su base y sus fotos)
                  en vez de los del proyecto. Ej.:
                  npm run publicar:menu -- --datos "C:\\ProgramData\\IbiziServer"
  -h, --help      Esta ayuda

  Antes: deja las fotos en imagenes/ nombradas como el producto
         (imagenes/cocteles/blue ocean.jpg → «Blue Ocean»).
`);
}

function parsearArgs(args) {
    const o = { dry: false, deploy: true, asignar: true, datos: '', ayuda: false };
    for (let i = 0; i < args.length; i += 1) {
        const a = args[i];
        if (a === '--dry' || a === '-n') o.dry = true;
        else if (a === '--sin-deploy') o.deploy = false;
        else if (a === '--sin-asignar') o.asignar = false;
        else if (a === '--datos') {
            const valor = args[i + 1];
            if (!valor) throw new Error('--datos necesita una ruta');
            o.datos = path.resolve(valor);
            i += 1;
        } else if (a === '--help' || a === '-h') o.ayuda = true;
        else throw new Error(`Opción desconocida: ${a}`);
    }
    return o;
}

// Apunta el pipeline a la instalación del cliente (su base y sus fotos).
// Se hace con variables de entorno porque es lo que leen el backend
// (`config/env.js`) y el script de copia, que corren como procesos hijos.
function usarDatosDelServidor(datos) {
    process.env.IBIZI_DATA_DIR = datos;
    process.env.UPLOADS_DIR = path.join(datos, 'uploads');

    // La base del cliente (si ya está creada) manda: así el catálogo y las
    // fotos son LOS MISMOS que ve el restaurante, no los del proyecto.
    const base = path.join(datos, 'database', 'restaurante.db');
    if (fs.existsSync(base)) process.env.DB_PATH = base;

    return { datos, uploads: fs.existsSync(process.env.UPLOADS_DIR), base: fs.existsSync(base) };
}

// ¿Está instalada la herramienta de Firebase? (si no, el error del deploy
// sería un «command not found» bastante críptico).
function hayFirebase() {
    const r = ES_WINDOWS
        ? spawnSync('firebase --version', { shell: true, stdio: 'ignore' })
        : spawnSync('firebase', ['--version'], { stdio: 'ignore' });
    return !r.error && r.status === 0;
}

// Tamaño de lo que se va a publicar (las fotos son casi todo el peso).
function medirFotos(dir) {
    let n = 0;
    let bytes = 0;
    const recorrer = (actual) => {
        let entradas = [];
        try {
            entradas = fs.readdirSync(actual, { withFileTypes: true });
        } catch {
            return;
        }
        for (const e of entradas) {
            const completo = path.join(actual, e.name);
            if (e.isDirectory()) recorrer(completo);
            else {
                n += 1;
                try {
                    bytes += fs.statSync(completo).size;
                } catch { /* archivo borrado en el medio */ }
            }
        }
    };
    recorrer(dir);
    return { n, bytes: bytes / 1024 / 1024 };
}

function urlDelMenu() {
    const env = parseEnv(leerArchivo(ENV_BACKEND));
    return String(env.PUBLIC_MENU_URL || MENU_DEFECTO).replace(/\/+$/, '');
}

function principal() {
    const op = parsearArgs(process.argv.slice(2));
    if (op.ayuda) return ayuda();

    log('\n📤 Publicar el menú del cliente');
    log(`   Proyecto: ${path.relative(path.resolve(RAIZ, '..'), RAIZ).split(path.sep).join('/')}`);
    if (op.dry) log('   🔎 Simulación: no se copia, ni se compila, ni se publica');

    if (op.datos) {
        const d = usarDatosDelServidor(op.datos);
        log(`   Datos del servidor: ${d.datos}`);
        log(`      base: ${d.base ? 'sí' : 'no (se usa la del proyecto)'} · fotos: ${d.uploads ? 'sí' : 'no'}`);
    }

    // ─── 1/3 · Fotos de la computadora → catálogo local + Firestore ───
    if (op.asignar) {
        log('\n[1/3] Asignando las fotos de la carpeta «imagenes»…');
        correr('node', ['backend/scripts/asignar-fotos.js', ...(op.dry ? ['--dry'] : [])], RAIZ);
    } else {
        log('\n[1/3] Fotos: se omite la asignación (--sin-asignar).');
    }

    if (op.dry) {
        log('\n[2/3] Compilaría el sitio con las fotos del servidor (npm run build).');
        log('[3/3] Publicaría en Firebase Hosting (firebase deploy --only hosting).');
        log(`\n   Ejecuta sin --dry para hacerlo de verdad.`);
        return 0;
    }

    // ─── 2/3 · Copia al bundle + compilación ─────────────────────────
    log('\n[2/3] Compilando el sitio con las fotos dentro…');
    correr('npm', ['run', 'build'], WEB_QR);

    const { n, bytes } = medirFotos(BUNDLE_FOTOS);
    log(`   ✓ ${n} foto(s) dentro del sitio (${bytes.toFixed(1)} MB)`);

    // ─── 3/3 · Publicación en Firebase Hosting ───────────────────────
    if (!op.deploy) {
        log('\n[3/3] Publicación omitida (--sin-deploy).');
        log('\n✅ Sitio compilado con las fotos. Para verlo aquí mismo:');
        log('   npm run preview:qr');
        return 0;
    }

    log('\n[3/3] Publicando en Firebase Hosting…');
    if (!hayFirebase()) {
        log('\n⚠ No encontré la herramienta `firebase` en esta computadora.');
        log('   Instálala una vez:   npm install -g firebase-tools');
        log('   Inicia sesión:       firebase login');
        log('   Vuelve a intentar:   npm run publicar:menu');
        log('\n   (Las fotos y el catálogo ya quedaron actualizados en este equipo.)');
        return 1;
    }

    try {
        correr('firebase', ['deploy', '--only', 'hosting'], WEB_QR);
    } catch (e) {
        log(`\n⚠ No se pudo publicar: ${e.message}`);
        log('   Si el error es de sesión, ejecuta:  firebase login');
        return 1;
    }

    log('\n✅ Menú publicado.');
    log(`   · Fotos dentro del sitio: ${n} (${bytes.toFixed(1)} MB)`);
    log(`   · Menú del cliente: ${urlDelMenu()}/?mesa=1`);
    log('   · El pedido sigue saliendo por la API del local (túnel/HTTPS).');
    return 0;
}

try {
    process.exit(principal() || 0);
} catch (e) {
    console.error(`\n✗ ${e.message}`);
    process.exit(1);
}
