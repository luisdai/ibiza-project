// ============================================================
//  services/fotosLocales.js — qué foto de la computadora le toca a qué producto
//
//  El dueño trabaja en su computadora: deja las fotos en `imagenes/`
//  (normalmente una subcarpeta por categoría) y espera verlas en el menú.
//  Este módulo es el que decide el emparejamiento:
//
//      imagenes/cocteles/blue ocean.JPG   →  producto «Blue Ocean»
//                                          →  /uploads/cocteles/blue-ocean.jpg
//
//  El emparejamiento es por NOMBRE: el archivo se llama como el producto.
//  `slug()` aplica la MISMA regla con la que
//  `scripts/copiar-imagenes-menu.js` normaliza los nombres que viajan con el
//  menú («piña colada.JPG» → «pina-colada.jpg»), así que la ruta que se
//  guarda en el producto coincide siempre con el archivo publicado.
//
//  La CARPETA de destino, en orden: donde YA vive la foto del producto (no
//  se muda de carpeta ni se duplica el archivo en el sitio), la carpeta donde
//  el dueño archivó la foto dentro de `imagenes/` y, si la dejó suelta en la
//  raíz, una carpeta con el nombre de su categoría.
//
//  Si hay varias fotos con el mismo nombre (p. ej. `bob-marley.jpg` y
//  `bob-marley.png`, o la misma en dos carpetas) gana la que está en la
//  carpeta de la categoría del producto y, si empatan, el formato más
//  liviano; el plan avisa cuántas candidatas había.
//
//  Módulo PURO (fs + path): no toca la base de datos, no copia archivos y no
//  habla con Firestore. Sólo devuelve un PLAN; quien lo ejecuta es
//  `backend/scripts/asignar-fotos.js`. Así se prueba con `node --test`.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

// Imágenes que el navegador del cliente muestra sin dramas.
const EXTENSIONES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.ico']);

// Desempate entre la misma foto en distintos formatos (menos es mejor).
const PREFERENCIA = ['jpg', 'jpeg', 'webp', 'png', 'avif', 'gif', 'bmp', 'ico'];
const preferencia = (ext) => {
    const i = PREFERENCIA.indexOf(String(ext).replace(/^\./, '').toLowerCase());
    return i === -1 ? PREFERENCIA.length : i;
};

// «Blue Ocean» → «blue-ocean» (sin tildes, minúsculas, guiones).
// Tiene que dar EXACTAMENTE lo mismo que `normalizarNombre()` del script de
// copia: de eso depende que el producto y el archivo publicado se encuentren.
function slug(texto) {
    return String(texto ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')   // quita tildes y diéresis
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

// Todas las imágenes de una carpeta, a cualquier profundidad.
// `carpeta` es la subcarpeta de primer nivel en forma de slug ('cocteles') o
// '' para los archivos sueltos de la raíz: se usa para preferir la foto que
// ya está ordenada en la carpeta de su categoría.
function listarFotos(carpeta) {
    const encontradas = [];
    if (!carpeta || !fs.existsSync(carpeta)) return encontradas;

    const recorrer = (actual, relativo, primerNivel) => {
        let entradas = [];
        try {
            entradas = fs.readdirSync(actual, { withFileTypes: true });
        } catch {
            return;   // carpeta sin permiso: se ignora, no rompe el proceso
        }

        for (const entrada of entradas.sort((a, b) => a.name.localeCompare(b.name))) {
            if (entrada.name.startsWith('.')) continue;
            const completo = path.join(actual, entrada.name);
            const rel = relativo ? `${relativo}/${entrada.name}` : entrada.name;

            if (entrada.isDirectory()) {
                recorrer(completo, rel, primerNivel || entrada.name);
                continue;
            }
            const ext = path.extname(entrada.name).toLowerCase();
            if (!EXTENSIONES.has(ext)) continue;   // AnyDesk.exe, gcapi.dll, …

            const base = path.basename(entrada.name, path.extname(entrada.name));
            encontradas.push({
                ruta: completo,
                relativo: rel,
                carpeta: slug(primerNivel),
                archivo: entrada.name,
                ext,
                slug: slug(base),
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

    recorrer(carpeta, '', '');
    return encontradas;
}

// Índice: nombre normalizado → fotos con ese nombre.
function indexar(fotos) {
    const indice = new Map();
    for (const foto of fotos) {
        if (!foto.slug) continue;
        if (!indice.has(foto.slug)) indice.set(foto.slug, []);
        indice.get(foto.slug).push(foto);
    }
    return indice;
}

// ¿La ruta guardada en el producto es del servidor del local?
const esLocal = (imagen) => typeof imagen === 'string' && /^\/uploads\//i.test(imagen.trim());
const esExterna = (imagen) => /^(https?:)?\/\//i.test(String(imagen ?? '').trim());

// Nombre normalizado del archivo que ya usa el producto: «Mojito de Fresa»
// guarda `/uploads/cocteles/mojito-fresa.jpg`, y ese nombre NO es el del
// producto: mirarlo también evita perder esas fotos.
function slugDeArchivo(imagen) {
    if (!esLocal(imagen)) return '';
    const base = path.posix.basename(String(imagen).trim().replace(/^\/uploads\/?/i, ''));
    return slug(base.replace(/\.[^.]+$/, ''));
}

// Carpeta (dentro de uploads) donde vive la ruta actual: '/uploads/cocteles/x.jpg'
// → 'cocteles'. '' si la ruta no es local o está en la raíz.
function carpetaDeRuta(imagen) {
    if (!esLocal(imagen)) return '';
    const rel = String(imagen).trim().replace(/^\/uploads\/?/i, '');
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    return dir === '.' ? '' : dir;
}

// Elige la mejor candidata para un producto (ver la cabecera).
function elegir(candidatas, categoriaSlug) {
    if (candidatas.length === 1) return { foto: candidatas[0], candidatas: 1 };

    const deCategoria = candidatas.filter((f) => f.carpeta && f.carpeta === categoriaSlug);
    const grupo = deCategoria.length ? deCategoria : candidatas;
    const orden = [...grupo].sort((a, b) =>
        preferencia(a.ext) - preferencia(b.ext) || a.relativo.localeCompare(b.relativo));

    return { foto: orden[0], candidatas: candidatas.length };
}

// ─── El plan ─────────────────────────────────────────────────
//   productos   → los del catálogo local (models/productoModel.listarTodos())
//   categorias  → models/categoriaModel.listar()
//   fotos       → listarFotos(<carpeta>)
//   reemplazar  → true también cambia la foto de productos que ya tenían OTRA
//                 foto local (por defecto sólo se rellena lo vacío y se
//                 actualiza la MISMA ruta cuando el archivo cambió).
//
// Devuelve:
//   asignaciones → [{ producto, categoria, foto, destinoRel, imagen, reemplaza, candidatas }]
//   conFoto      → productos que ya tenían otra foto (y no se tocaron)
//   intocables   → productos con una URL externa (nunca se pisan)
//   sinProducto  → fotos que no le tocan a ningún producto
//   sinFoto      → productos que se quedan sin foto
function planDeAsignacion({ productos = [], categorias = [], fotos = [], reemplazar = false } = {}) {
    const indice = indexar(fotos);
    const porId = new Map(categorias.map((c) => [c.id, c]));
    const usadas = new Set();

    const plan = { asignaciones: [], conFoto: [], intocables: [], sinProducto: [], sinFoto: [] };

    for (const producto of productos) {
        const categoria = porId.get(producto.categoria_id);
        const categoriaSlug = slug(categoria?.nombre) || 'productos';
        const productoSlug = slug(producto.nombre);
        const actual = String(producto.imagen ?? '').trim();

        // Candidatas: las fotos con el nombre del producto y, además, las que
        // se llaman como el archivo que el producto ya usa (retocar la foto
        // de «Mojito de Fresa» subiendo `mojito-fresa.jpg`).
        const porNombre = indice.get(productoSlug) ?? [];
        const porArchivo = indice.get(slugDeArchivo(actual)) ?? [];
        const candidatas = porArchivo.length && porNombre.length
            ? [...porNombre, ...porArchivo.filter((f) => !porNombre.includes(f))]
            : (porNombre.length ? porNombre : porArchivo);

        if (!candidatas.length) {
            if (!actual) plan.sinFoto.push(producto);
            continue;
        }

        // Una URL externa (otro servidor, un CDN) no se pisa nunca: si el
        // dueño la puso a mano, manda ella.
        if (esExterna(actual)) {
            plan.intocables.push({ producto, imagen: actual });
            continue;
        }

        const { foto, candidatas: cuantas } = elegir(candidatas, categoriaSlug);
        usadas.add(foto.ruta);

        // Dónde se publica la foto, en orden: donde YA vive la del producto
        // (no se muda de carpeta ni se duplica el archivo), la carpeta donde
        // el dueño archivó la foto (`imagenes/cocteles/…`) y, si la dejó
        // suelta en la raíz, una carpeta con el nombre de su categoría.
        // El nombre publicado es el del ARCHIVO normalizado: así «Mojito de
        // Fresa» conserva `mojito-fresa.jpg` (que es como ya se llama en el
        // menú) aunque el producto se llame distinto.
        const carpeta = carpetaDeRuta(actual) || foto.carpeta || categoriaSlug;
        const destinoRel = `${carpeta}/${foto.slug}${foto.ext}`;
        const imagen = `/uploads/${destinoRel}`;
        const cambiaDeArchivo = esLocal(actual) && actual !== imagen;

        if (cambiaDeArchivo && !reemplazar) {
            // Ya tiene otra foto (por ejemplo la que se tomó desde la tablet):
            // se respeta hasta que pidan el cambio con --reemplazar.
            plan.conFoto.push({ producto, imagen: actual, foto, propuesta: imagen });
            continue;
        }

        plan.asignaciones.push({
            producto,
            categoria: categoria?.nombre ?? null,
            foto,
            destinoRel,
            imagen,
            reemplaza: cambiaDeArchivo,
            candidatas: cuantas,
        });
    }

    plan.sinProducto = fotos.filter((f) => !usadas.has(f.ruta));
    return plan;
}

module.exports = {
    EXTENSIONES,
    PREFERENCIA,
    slug,
    listarFotos,
    indexar,
    planDeAsignacion,
    carpetaDeRuta,
    slugDeArchivo,
    esLocal,
    esExterna,
};
