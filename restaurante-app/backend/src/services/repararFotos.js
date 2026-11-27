// ============================================================
//  services/repararFotos.js — una foto que ya no está se arregla
//  sola con la copia que sí existe
// ============================================================
//
//  El problema que resuelve: un producto puede quedar apuntando a una foto
//  que no está en ninguna parte del equipo. Pasa cuando la tablet sube la
//  foto al servidor de OTRA máquina (o a una instalación que después se
//  borró): el catálogo publicado en Firestore guarda
//
//      /uploads/productos/mojito-de-naranja-1789341426522.jpg
//
//  y ese archivo no viaja en el sitio → el cliente ve el ícono y el menú
//  intenta un respaldo inútil contra el túnel del local.
//
//  En cambio la MISMA foto suele seguir ahí con su nombre bueno:
//
//      /uploads/cocteles/mojito-naranja.jpg      ← esta sí existe
//
//  Este módulo empareja las dos. El nombre del producto se compara con el
//  nombre del archivo quitando los conectores («Mojito DE Naranja» →
//  «mojito-naranja») y también con el nombre del archivo roto, que muchas
//  veces es el del producto en formato slug pero con la marca de tiempo que
//  le puso la subida (`<slug>-1789341426522.jpg`).
//
//  Módulo PURO (fs + path): no toca la base ni Firestore. Devuelve un PLAN
//  con lo que cambiaría; quien lo ejecuta es `backend/scripts/reparar-fotos.js`.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

const { slug, esLocal, PREFERENCIA } = require('./fotosLocales');

const EXTENSIONES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.ico']);

// Palabras que no distinguen una foto de otra: «Mojito DE Naranja» es el
// mismo producto que «Mojito Naranja», y el archivo así se llama.
const CONECTORES = new Set([
    'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas',
    'y', 'o', 'al', 'a', 'para', 'con', 'en', 'por', 'x',
]);

// Quita la marca de tiempo que agrega la subida: 'mojito-1789341426522' →
// 'mojito'. Son 10 dígitos o más (milisegundos desde 1970).
function sinMarcaDeTiempo(texto) {
    return String(texto ?? '').replace(/[-_]\d{10,}$/, '');
}

// «Blue Ocean» → 'blue-ocean' · «Mojito de Naranja» → 'mojito-naranja'
// («de» no cuenta). Es la clave con la que se reconocen los dos nombres.
function slugEsencial(texto) {
    return slug(texto)
        .split('-')
        .filter((parte) => parte && !CONECTORES.has(parte))
        .join('-');
}

// Todas las fotos que el servidor tiene AHORA, con la ruta que se guardaría
// en el producto ('/uploads/cocteles/blue-ocean.jpg').
function listarDisponibles(uploadsDir) {
    const disponibles = [];
    if (!uploadsDir || !fs.existsSync(uploadsDir)) return disponibles;

    const recorrer = (dir, relativo) => {
        let entradas = [];
        try {
            entradas = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;   // carpeta sin permiso: se ignora, no rompe el proceso
        }
        for (const entrada of entradas.sort((a, b) => a.name.localeCompare(b.name))) {
            if (entrada.name.startsWith('.')) continue;
            const completo = path.join(dir, entrada.name);
            const rel = relativo ? `${relativo}/${entrada.name}` : entrada.name;

            if (entrada.isDirectory()) {
                recorrer(completo, rel);
                continue;
            }
            const ext = path.extname(entrada.name).toLowerCase();
            if (!EXTENSIONES.has(ext)) continue;

            const base = path.basename(entrada.name, ext);
            disponibles.push({
                rel,
                imagen: `/uploads/${rel}`,
                archivo: completo,
                ext,
                slug: slug(sinMarcaDeTiempo(base)),
                esencial: slugEsencial(sinMarcaDeTiempo(base)),
                bytes: (() => {
                    try {
                        return fs.statSync(completo).size;
                    } catch {
                        return 0;
                    }
                })(),
            });
        }
    };

    recorrer(uploadsDir, '');
    return disponibles;
}

// Orden de preferencia entre archivos que se llaman igual (el mismo producto
// suele tener versión .jpg y .png, o una copia vieja del mismo nombre):
//
//   1. la que algún producto YA usa (nunca se elige una copia rara por
//      encima de la que el menú está mostrando hoy);
//   2. el formato más liviano de abrir (jpg antes que png);
//   3. el nombre, para que el resultado no dependa del orden del disco.
function elegirDe(grupo, conocidas) {
    const peso = (d) => (conocidas.has(d.rel.toLowerCase()) ? 0 : 1);
    return [...grupo].sort((a, b) =>
        peso(a) - peso(b)
        || PREFERENCIA.indexOf(a.ext.replace(/^\./, '')) - PREFERENCIA.indexOf(b.ext.replace(/^\./, ''))
        || a.rel.localeCompare(b.rel))[0];
}

// Índice clave ('dragon-paradise') → la foto elegida entre las que se llaman
// así. Se guardan TODAS las claves, no sólo las únicas: el desempate de
// `elegirDe` hace el trabajo.
function indexar(disponibles, clave, conocidas) {
    const grupos = new Map();
    for (const d of disponibles) {
        const k = d[clave];
        if (!k) continue;
        if (!grupos.has(k)) grupos.set(k, []);
        grupos.get(k).push(d);
    }
    const indice = new Map();
    for (const [k, fotos] of grupos) indice.set(k, elegirDe(fotos, conocidas));
    return indice;
}

// Slug del archivo que el producto usa hoy, sin la marca de tiempo:
// '/uploads/productos/mojito-de-naranja-1789…jpg' → 'mojito-de-naranja'
function slugDeLaRuta(imagen) {
    if (!esLocal(imagen)) return '';
    const rel = String(imagen).trim().replace(/^\/uploads\/?/i, '');
    const base = path.posix.basename(rel).replace(/\.[^.]+$/, '');
    return slug(sinMarcaDeTiempo(base));
}

// ─── El plan ─────────────────────────────────────────────────
//   productos    → [{ nombre, imagen, … }] (catálogo local o el publicado)
//   disponibles  → listarDisponibles(<carpeta de uploads>)
//   existe       → (imagen) => boolean  · ¿la foto está en el build/equipo?
//   conocidas    → Set de rutas relativas que algún catálogo YA usa (para el
//                  desempate; opcional)
//
// Devuelve:
//   arreglos   → [{ producto, de, a, motivo }]  lo que sí se puede arreglar
//   sinArreglo → [{ producto, de }]             no hay ninguna foto parecida
//   yaBien     → productos cuya foto existe
//   sinFoto    → productos sin foto (no es un error: el menú muestra el ícono)
function planDeReparacion({ productos = [], disponibles = [], existe = null, conocidas = new Set() } = {}) {
    const hayArchivo = typeof existe === 'function' ? existe : () => true;

    const porSlug = indexar(disponibles, 'slug', conocidas);
    const porEsencial = indexar(disponibles, 'esencial', conocidas);

    const plan = { arreglos: [], sinArreglo: [], yaBien: [], sinFoto: [], disponibles: disponibles.length };
    const usadas = new Set();

    for (const producto of productos) {
        const actual = String(producto?.imagen ?? '').trim();
        // Una URL externa (otro sitio) no se toca nunca: la puso el dueño.
        if (!actual) {
            plan.sinFoto.push(producto);
            continue;
        }
        if (!esLocal(actual)) {
            plan.yaBien.push({ producto, imagen: actual });
            continue;
        }
        if (hayArchivo(actual)) {
            plan.yaBien.push({ producto, imagen: actual });
            continue;
        }

        const nombreSlug = slug(producto?.nombre);
        const nombreEsencial = slugEsencial(producto?.nombre);
        const rotoSlug = slugDeLaRuta(actual);
        const rotoEsencial = rotoSlug.split('-').filter((p) => p && !CONECTORES.has(p)).join('-');

        const intentos = [
            ['el archivo se llama como el producto', porSlug.get(nombreSlug)],
            ['el archivo se llama como el que falta', porSlug.get(rotoSlug)],
            ['el archivo se llama como el producto (sin conectores)', porEsencial.get(nombreEsencial)],
            ['el archivo se llama como el que falta (sin conectores)', porEsencial.get(rotoEsencial)],
        ];

        const encontrado = intentos.find(([, foto]) => foto && !usadas.has(foto.imagen));
        if (!encontrado) {
            plan.sinArreglo.push({ producto, de: actual });
            continue;
        }

        const [motivo, foto] = encontrado;
        usadas.add(foto.imagen);
        plan.arreglos.push({ producto, de: actual, a: foto.imagen, foto, motivo });
    }

    return plan;
}

module.exports = {
    EXTENSIONES,
    CONECTORES,
    sinMarcaDeTiempo,
    slugEsencial,
    slugDeLaRuta,
    listarDisponibles,
    planDeReparacion,
};
