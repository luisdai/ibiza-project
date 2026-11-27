#!/usr/bin/env node
// ============================================================
//  scripts/copiar-imagenes-menu.js — las fotos viajan CON el menú
//
//  El menú del cliente se publica en Firebase Hosting y también se sirve
//  desde la laptop del local (puerto 8092). Sus fotos vivían en el backend
//  (`/uploads/...`), así que con la laptop apagada TODAS salían rotas.
//
//  Este script copia las imágenes del proyecto a la carpeta pública del
//  menú conservando el subcamino de la categoría:
//
//      /uploads/cocteles/blue-ocean.jpg  →  public/imagenes/cocteles/blue-ocean.jpg
//
//  Con eso el menú pide las fotos a su PROPIO origen (el mismo sitio que
//  sirve el HTML) y se ven sin depender del servidor del local.
//
//  FUENTES (en orden; el destino nunca se sobreescribe)
//    1. backend/uploads/…     → lo que el menú muestra HOY (nombres ya
//                               normalizados: son las rutas que guarda SQLite)
//    2. el servidor instalado → las fotos que la TABLET subió a la instalación
//                               del local (%PROGRAMDATA%\IbiziServer\uploads,
//                               o UPLOADS_DIR / IBIZI_DATA_DIR con otra ruta).
//                               Sin esto, una foto subida desde la tablet
//                               nunca entraba al sitio publicado: vive en la
//                               máquina del restaurante y el build miraba
//                               sólo la carpeta del proyecto.
//    3. <proyecto>/imagenes/… → la carpeta donde se dejan las fotos nuevas.
//                               Los nombres con espacios o tildes se
//                               normalizan igual que los del backend
//                               («piña colada.JPG» → «pina-colada.jpg»).
//                               Sólo se miran sus SUBCARPETAS: los archivos
//                               sueltos de la raíz son capturas, no productos.
//
//  Sólo se copian imágenes. Cualquier otro archivo se omite y se avisa: en
//  `imagenes/cocteles/` hay un `AnyDesk.exe`, un `gcapi.dll` y un par de
//  `.lock` que no tienen nada que hacer en un sitio web.
//
//  Uso:  node scripts/copiar-imagenes-menu.js
// ============================================================
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');                    // restaurante-app
const PROYECTO = path.resolve(RAIZ, '..');                     // raíz del repo

const WEB_QR = path.join(RAIZ, 'web-qr-client');
const PUBLIC_DIR = path.join(WEB_QR, 'public', 'imagenes');
const DIST_DIR = path.join(WEB_QR, 'dist', 'imagenes');

const EXTENSIONES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.avif', '.bmp', '.ico']);

// Carpeta de fotos del servidor INSTALADO (donde caen las fotos de la
// tablet). Se puede apuntar a otra instalación con UPLOADS_DIR (una carpeta
// de fotos) o IBIZI_DATA_DIR (la carpeta de datos del cliente).
function carpetaDelServidor() {
    if (process.env.UPLOADS_DIR) return path.resolve(process.env.UPLOADS_DIR);
    if (process.env.IBIZI_DATA_DIR) return path.join(path.resolve(process.env.IBIZI_DATA_DIR), 'uploads');
    if (process.platform === 'win32') {
        return path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'IbiziServer', 'uploads');
    }
    return '';
}

const UPLOADS_PROYECTO = path.join(RAIZ, 'backend', 'uploads');
const UPLOADS_SERVIDOR = carpetaDelServidor();

const FUENTES = [
    { dir: UPLOADS_PROYECTO, etiqueta: 'backend/uploads', soloSubcarpetas: false },
];

if (UPLOADS_SERVIDOR
    && path.resolve(UPLOADS_SERVIDOR) !== path.resolve(UPLOADS_PROYECTO)
    && fs.existsSync(UPLOADS_SERVIDOR)) {
    FUENTES.push({ dir: UPLOADS_SERVIDOR, etiqueta: 'servidor instalado', soloSubcarpetas: false });
}

FUENTES.push({ dir: path.join(PROYECTO, 'imagenes'), etiqueta: 'imagenes', soloSubcarpetas: true });

const log = (...a) => console.log(...a);

// Nombre de archivo seguro para una URL: «blue ocean.JPG» → «blue-ocean.jpg»
// (la misma regla con la que se normalizaron los nombres del backend).
function normalizarNombre(archivo) {
    const ext = path.extname(archivo).toLowerCase();
    const base = path.basename(archivo, path.extname(archivo))
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')   // quita tildes y diéresis
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')       // espacios y símbolos → guion
        .replace(/^-+|-+$/g, '');
    return `${base || 'imagen'}${ext}`;
}

// Todos los archivos de una fuente, con su ruta relativa.
function listar(dir, { soloSubcarpetas }) {
    const encontrados = [];
    if (!fs.existsSync(dir)) return encontrados;

    const recorrer = (actual, relativo, profundidad) => {
        for (const entrada of fs.readdirSync(actual, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (entrada.name.startsWith('.')) continue;
            const completo = path.join(actual, entrada.name);
            const rel = relativo ? `${relativo}/${entrada.name}` : entrada.name;

            if (entrada.isDirectory()) {
                recorrer(completo, rel, profundidad + 1);
                continue;
            }
            if (soloSubcarpetas && profundidad === 0) continue; // archivo suelto de la raíz
            if (!EXTENSIONES.has(path.extname(entrada.name).toLowerCase())) continue;

            encontrados.push({ origen: completo, relativo: rel, nombre: entrada.name });
        }
    };

    recorrer(dir, '', 0);
    return encontrados;
}

// ─── 1. Lista final (destino relativo → archivo de origen) ───
const plan = new Map();   // 'cocteles/blue-ocean.jpg' → { origen, fuente }
const aportes = new Map(); // etiqueta → cuántas imágenes aportó

for (const fuente of FUENTES) {
    let aportadas = 0;

    for (const archivo of listar(fuente.dir, fuente)) {
        const carpeta = path.dirname(archivo.relativo);
        const rel = carpeta === '.' ? normalizarNombre(archivo.nombre) : `${carpeta}/${normalizarNombre(archivo.nombre)}`;

        // El destino ya está tomado: gana la primera fuente (lo que el menú
        // muestra hoy). La carpeta `imagenes/` sólo rellena lo que falta.
        if (plan.has(rel)) continue;

        plan.set(rel, { origen: archivo.origen, fuente: fuente.etiqueta });
        aportadas += 1;
    }

    aportes.set(fuente.etiqueta, aportadas);
}

// ─── 2. Copia a public/ (regenerada entera: nada queda «reviviendo») ───
function vaciar(dir) {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

function escribirTodo(destinoRaiz) {
    vaciar(destinoRaiz);
    let bytes = 0;
    for (const [rel, { origen }] of plan) {
        const destino = path.join(destinoRaiz, rel);
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.copyFileSync(origen, destino);
        bytes += fs.statSync(destino).size;
    }
    return bytes;
}

log('🖼️  Fotos del menú → se copian al bundle del cliente');
for (const [etiqueta, n] of aportes) log(`   · ${etiqueta}: ${n} imagen(es)`);

const bytes = escribirTodo(PUBLIC_DIR);
const mb = (bytes / 1024 / 1024).toFixed(1);
log(`   ✓ ${plan.size} imagen(es) · ${mb} MB → web-qr-client/public/imagenes/`);

// El bundle ya compilado (el instalador con --skip-web) también las recibe,
// así el menú local del 8092 no se queda sin fotos.
if (fs.existsSync(path.join(WEB_QR, 'dist', 'index.html'))) {
    escribirTodo(DIST_DIR);
    log('   ✓ copiadas también a web-qr-client/dist/imagenes/');
}

// ─── 3. Avisos ───────────────────────────────────────────────
const sospechosos = [];
for (const fuente of FUENTES) {
    if (!fs.existsSync(fuente.dir)) continue;
    const recorrer = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const completo = path.join(dir, e.name);
            if (e.isDirectory()) { recorrer(completo); continue; }
            if (EXTENSIONES.has(path.extname(e.name).toLowerCase())) continue;
            sospechosos.push(path.relative(PROYECTO, completo).split(path.sep).join('/'));
        }
    };
    recorrer(fuente.dir);
}

if (sospechosos.length) {
    console.warn(`   ⚠ se omitieron ${sospechosos.length} archivo(s) que no son imágenes:`);
    for (const s of sospechosos.slice(0, 8)) console.warn(`       ${s}`);
    if (sospechosos.length > 8) console.warn(`       … y ${sospechosos.length - 8} más`);
}
