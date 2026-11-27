// ============================================================
//  controllers/uploadsController.js — fotos de productos (admin)
//
//  La tablet manda la foto que el admin eligió en la galería/cámara como
//  base64; aquí se guarda en el servidor y se devuelve la ruta que se guarda
//  en `productos.imagen`.
//
//  DÓNDE SE GUARDA (la regla que evita los duplicados): en la MISMA carpeta y
//  con el MISMO nombre de archivo que la foto que el producto ya usa. Si el
//  producto no tiene foto todavía, va a `uploads/productos/<producto>.<ext>`.
//
//  Antes cada subida creaba `<producto>-<milisegundos>.jpg`, así que el
//  servidor acumulaba una copia por intento y el producto terminaba
//  apuntando a la última: un archivo que sólo existía en la máquina que
//  recibió la subida y que el sitio publicado nunca tenía. Ahora subir otra
//  vez REEMPLAZA la foto: un producto, un archivo.
//
//  SIEMPRE se guarda en el servidor (el local manda si no hay internet) y,
//  si la nube está configurada, la foto se copia además a Cloud Storage y
//  se devuelve su URL pública.
//
//  `GET /uploads/imagenes` lista lo que ya hay en el servidor para poder
//  reutilizar una foto existente sin volver a subirla.
// ============================================================
const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const imagenesCloud = require('../services/imagenesCloud');
const { ApiError } = require('../middlewares/errorHandler');

// Carpeta escribible de imágenes (en desarrollo backend/uploads; empaquetado,
// la carpeta de datos del cliente). La resuelve config/env.js.
const UPLOADS_DIR = env.UPLOADS_DIR;
const MAX_BYTES = 6 * 1024 * 1024;   // 6 MB por imagen
const CARPETA_SIN_FOTO = 'productos';   // productos que nunca tuvieron foto
const EXTENSIONES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.ico']);

// Firmas de archivo: así una imagen "de verdad" no puede colar código.
const TIPOS = [
    { ext: 'jpg', mime: 'image/jpeg', firma: [0xff, 0xd8, 0xff] },
    { ext: 'png', mime: 'image/png', firma: [0x89, 0x50, 0x4e, 0x47] },
    { ext: 'webp', mime: 'image/webp', firma: null, nombre: 'webp' },
];

function slug(texto) {
    return String(texto ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')       // sin acentos
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'producto';
}

// El nombre que le puso la subida anterior: 'dragon-paradise-1789336424909'
// → 'dragon-paradise' (diez dígitos o más son milisegundos desde 1970).
function sinMarcaDeTiempo(texto) {
    return String(texto ?? '').replace(/[-_]\d{10,}$/, '');
}

// Carpeta (dentro de uploads) donde vive la foto actual del producto:
// '/uploads/cocteles/blue-ocean.jpg' → 'cocteles'. '' si no tiene foto o la
// que tiene es de otro sitio (una URL completa).
function carpetaDeLaFoto(imagen) {
    const limpia = String(imagen ?? '').trim();
    if (!/^\/uploads\//i.test(limpia)) return '';
    const rel = limpia.replace(/^\/uploads\/?/i, '');
    if (!rel.includes('/')) return '';
    return path.posix.dirname(rel);
}

// Dónde se guarda una foto que llega desde la tablet: reemplaza la que el
// producto ya usa (misma carpeta, mismo nombre, sin marca de tiempo).
function destinoDeLaFoto({ nombreProducto = '', imagenActual = '', ext }) {
    const carpeta = carpetaDeLaFoto(imagenActual) || CARPETA_SIN_FOTO;
    const archivoActual = path.posix.basename(String(imagenActual ?? '').replace(/^\/uploads\/?/i, ''));
    const base = sinMarcaDeTiempo(archivoActual.replace(/\.[^.]+$/, '')).trim();
    // Se conserva el nombre del archivo que el producto ya usa (así su ruta
    // publicada no cambia al subir otra vez) o, si no tenía, el del producto.
    const nombre = base ? slug(base) : slug(nombreProducto);
    const rel = `${carpeta}/${nombre}.${ext}`;
    return { rel, imagen: `/uploads/${rel}` };
}

// Rutas ('cocteles/dragon-paradise.jpg') que usan los productos de ESTE
// servidor. Es la lista de lo que no se puede borrar. Devuelve null si no se
// pudo leer la base: entonces no se borra nada.
function rutasEnUso() {
    try {
        // Se carga acá y no arriba para no arrastrar la base a los tests del
        // controlador que no la necesitan.
        const productoModel = require('../models/productoModel');
        return new Set(productoModel.listarTodos()
            .map((p) => String(p.imagen ?? '').trim().replace(/^\/uploads\/?/i, '').toLowerCase())
            .filter(Boolean));
    } catch {
        return null;
    }
}

// Borra las copias viejas de la foto que se acaba de guardar: la versión con
// marca de tiempo y el mismo nombre en otro formato, siempre que ningún
// producto las esté usando. Sin esto, el servidor y el sitio publicado
// acumulan el mismo plato dos y tres veces.
function borrarCopiasViejas(destino) {
    const usadas = rutasEnUso();
    if (!usadas) return [];   // sin base no se adivina: mejor dejar de más

    const carpeta = path.posix.dirname(destino.rel);
    const dir = path.join(UPLOADS_DIR, ...(carpeta === '.' ? [] : carpeta.split('/')));
    if (!fs.existsSync(dir)) return [];

    const nombre = slug(path.posix.basename(destino.rel, path.extname(destino.rel)));
    const borradas = [];
    for (const entrada of fs.readdirSync(dir)) {
        const ext = path.extname(entrada).toLowerCase();
        if (!EXTENSIONES.has(ext)) continue;
        if (entrada.toLowerCase() === path.posix.basename(destino.rel).toLowerCase()) continue;
        if (slug(sinMarcaDeTiempo(entrada.replace(/\.[^.]+$/, ''))) !== nombre) continue;

        const rel = carpeta === '.' ? entrada : `${carpeta}/${entrada}`;
        if (usadas.has(rel.toLowerCase())) continue;   // otra ficha la usa
        try {
            fs.unlinkSync(path.join(dir, entrada));
            borradas.push(rel);
        } catch { /* sin permiso: se deja, la reparación lo reporta */ }
    }
    return borradas;
}

// Detecta el tipo real por los primeros bytes del archivo
function detectarTipo(buffer) {
    for (const t of TIPOS) {
        if (!t.firma) {
            if (buffer.slice(8, 12).toString('ascii') === 'WEBP') return t;
            continue;
        }
        if (t.firma.every((b, i) => buffer[i] === b)) return t;
    }
    return null;
}

// POST /api/v1/uploads/imagen  { nombre?, datos }
// `datos` acepta una data URL («data:image/png;base64,…») o base64 puro.
// Es `async` porque después de guardar la foto en el servidor la publica en
// la nube del menú (y eso espera a Google).
async function subirImagen(req, res) {
    const body = req.body ?? {};
    const datos = typeof body.datos === 'string' ? body.datos : '';
    const base64 = datos.includes(',') ? datos.slice(datos.indexOf(',') + 1) : datos;
    if (!base64) throw ApiError.badRequest('No llegó la imagen');

    let buffer;
    try {
        buffer = Buffer.from(base64, 'base64');
    } catch {
        throw ApiError.badRequest('La imagen no se pudo leer');
    }
    if (!buffer.length) throw ApiError.badRequest('La imagen está vacía');
    if (buffer.length > MAX_BYTES) {
        throw ApiError.badRequest(`La imagen es muy grande (máximo ${Math.round(MAX_BYTES / 1024 / 1024)} MB)`);
    }

    const tipo = detectarTipo(buffer);
    if (!tipo) throw ApiError.badRequest('Formato no soportado: usa JPG, PNG o WEBP');

    // El nombre sale de slug(): sin rutas, así un nombre con «../» no puede
    // escribir fuera de la carpeta de fotos.
    const destino = destinoDeLaFoto({
        nombreProducto: body.nombre,
        imagenActual: body.imagen,
        ext: tipo.ext,
    });
    const rutaAbs = path.join(UPLOADS_DIR, ...destino.rel.split('/'));
    if (!rutaAbs.startsWith(path.join(UPLOADS_DIR, path.sep)) && path.dirname(rutaAbs) !== UPLOADS_DIR) {
        throw ApiError.badRequest('Nombre de archivo inválido');
    }

    fs.mkdirSync(path.dirname(rutaAbs), { recursive: true });
    fs.writeFileSync(rutaAbs, buffer);
    borrarCopiasViejas(destino);

    const rutaLocal = destino.imagen;

    // La copia en la nube es lo que hace que el menú del cliente (Firebase)
    // la muestre sin depender del servidor del local. Si falla (sin
    // internet, bucket apagado, reglas), NO se pierde nada: el producto se
    // guarda con la ruta local y se avisa en el log.
    let enNube = null;
    let aviso = null;
    if (imagenesCloud.habilitado()) {
        try {
            const subida = await imagenesCloud.publicarArchivoLocal(rutaLocal);
            enNube = subida.url;
        } catch (e) {
            aviso = `La foto quedó en el servidor (no se pudo publicar en la nube): ${e.message}`;
        }
    }

    return res.status(201).json({
        ok: true,
        mensaje: enNube ? 'Imagen guardada y publicada en el menú del cliente' : 'Imagen guardada',
        // URL que se guarda en el producto: la de la nube manda cuando existe.
        imagen: enNube || rutaLocal,
        imagen_local: rutaLocal,
        en_nube: Boolean(enNube),
        ...(aviso ? { aviso } : {}),
        bytes: buffer.length,
    });
}

// POST /api/v1/uploads/publicar  (admin)
// Sube al menú del cliente las fotos que sigan guardadas sólo en el
// servidor del local (las de antes de configurar la nube). No toca las que
// ya tienen URL de nube ni las URL externas.
async function publicarPendientes(req, res) {
    if (!imagenesCloud.habilitado()) {
        throw ApiError.badRequest(
            'La publicación de fotos en la nube está desactivada (revisa FIREBASE_STORAGE y FIREBASE_STORAGE_BUCKET)'
        );
    }

    const r = await imagenesCloud.publicarPendientes();
    if (!r.total) {
        return res.json({ ok: true, mensaje: 'Todas las fotos ya estaban publicadas', ...r });
    }
    return res.json({
        ok: r.publicadas > 0,
        mensaje: `${r.publicadas} foto(s) publicada(s) en el menú del cliente`
            + (r.fallidas ? ` · ${r.fallidas} fallaron` : ''),
        ...r,
    });
}

// GET /api/v1/uploads/imagenes  → fotos disponibles para reutilizar
function listarImagenes(req, res) {
    const imagenes = [];
    const recorrer = (dir, prefijo) => {
        let entradas = [];
        try {
            entradas = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const e of entradas) {
            if (e.name.startsWith('_') || e.name.startsWith('.')) continue; // sin archivos de trabajo
            const abs = path.join(dir, e.name);
            if (e.isDirectory()) {
                recorrer(abs, `${prefijo}/${e.name}`);
            } else if (/\.(jpe?g|png|webp)$/i.test(e.name)) {
                imagenes.push({
                    imagen: `/uploads${prefijo}/${e.name}`,
                    nombre: e.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
                    carpeta: prefijo.replace(/^\//, '') || 'raíz',
                });
            }
        }
    };
    recorrer(UPLOADS_DIR, '');
    imagenes.sort((a, b) => a.imagen.localeCompare(b.imagen));
    return res.json({ ok: true, imagenes, total: imagenes.length });
}

// Express 4 NO captura los errores de una función `async`: un `throw`
// (datos inválidos, imagen corrupta) quedaría en una promesa rechazada y la
// petición se colgaría sin respuesta. Este envoltorio manda el error al
// manejador global, igual que en los controladores síncronos.
const asincrono = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = {
    subirImagen: asincrono(subirImagen),
    listarImagenes,
    publicarPendientes: asincrono(publicarPendientes),
};
