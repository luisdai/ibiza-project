// ============================================================
//  test/publicacion-fotos.test.js — ¿las fotos que el menú pide
//  están REALMENTE dentro del sitio publicado?
//
//  Prueba de extremo a extremo del tramo que se rompe en silencio: el menú
//  apunta a `/uploads/…`, el navegador pide `/imagenes/…` (el mismo sitio) y
//  el archivo no viajó en el build → foto rota, y encima el menú intenta el
//  respaldo del túnel (que sin laptop encendida no existe).
//
//  Se auditan DOS catálogos contra el MISMO build, que es lo que publica
//  `firebase deploy` (`web-qr-client/dist/imagenes/…`):
//
//    · el PUBLICADO (Firestore, lectura pública) → es el que ve el cliente
//      en su teléfono, aunque este equipo no tenga las fotos;
//    · el LOCAL (SQLite, `backend/.env` → DB_PATH) → lo que se publicará
//      con la próxima sincronización.
//
//  Para cada uno: toda foto del catálogo tiene que estar DISPONIBLE, no estar
//  vieja (la foto se retocó después de compilar) y no ser compartida por dos
//  productos (el menú mostraría la misma foto en dos platos). «Disponible»
//  son dos caminos, y basta uno:
//
//    1. el archivo viajó en el build del sitio (`imagenes/…`), o
//    2. el producto tiene MINIATURA publicada (colección `fotos`), que es lo
//       que hace que una foto subida en el restaurante se vea en el menú de
//       internet sin volver a publicar el sitio (services/miniaturas.js).
//
//  Una foto sin ninguna de las dos es la que el comensal ve como ícono
//  genérico: eso sí es un fallo, y el informe dice cuáles son.
//  Para el catálogo local se comprueba además que la ruta siga existiendo en
//  el servidor de este equipo.
//
//  Se SALTA (en vez de fallar) cuando falta el build, el catálogo local o
//  internet: una copia recién clonada no tiene por qué tenerlos y un rojo
//  permanente esconde los fallos de verdad.
// ============================================================
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const RAIZ_BACKEND = path.resolve(__dirname, '..');
const RAIZ = path.resolve(RAIZ_BACKEND, '..');
const DIST = path.join(RAIZ, 'web-qr-client', 'dist');
const CARPETA_BUILD = path.join(DIST, 'imagenes');
const CONFIG_WEB = path.join(RAIZ, 'web-qr-client', 'src', 'firebase.js');

const hayBuild = fs.existsSync(path.join(DIST, 'index.html'));

const leer = (archivo) => {
    try {
        return fs.readFileSync(archivo, 'utf8');
    } catch {
        return '';
    }
};

// ─── De dónde sale cada catálogo ─────────────────────────────
// Proyecto y clave: los mismos valores públicos que viajan en el bundle web
// (no son secretos; la seguridad son las reglas de Firestore).
function configWeb() {
    const fuente = leer(CONFIG_WEB);
    const apiKey = /apiKey:\s*'([^']+)'/.exec(fuente)?.[1] || process.env.VITE_FIREBASE_API_KEY || '';
    const projectId = /projectId:\s*'([^']+)'/.exec(fuente)?.[1] || 'ibiza-menu';
    return { apiKey, projectId };
}

function pedirJson(url, { timeoutMs = 10000 } = {}) {
    return new Promise((resolve, reject) => {
        const peticion = https.get(url, (res) => {
            let datos = '';
            res.on('data', (c) => { datos += c; });
            res.on('end', () => {
                if (res.statusCode !== 200) {
                    reject(new Error(`HTTP ${res.statusCode}`));
                    return;
                }
                try {
                    resolve(JSON.parse(datos));
                } catch (e) {
                    reject(e);
                }
            });
        });
        peticion.on('error', reject);
        peticion.setTimeout(timeoutMs, () => peticion.destroy(new Error('sin respuesta')));
    });
}

// El catálogo que ve el cliente: docs de Firestore (lectura pública).
async function catalogoPublicado() {
    const { apiKey, projectId } = configWeb();
    if (!apiKey) throw new Error('no encontré la clave pública del proyecto');

    const url = `https://firestore.googleapis.com/v1/projects/${projectId}`
        + `/databases/(default)/documents/productos?pageSize=500&key=${apiKey}`;
    const json = await pedirJson(url);

    const valor = (campo) => {
        const v = campo?.stringValue ?? campo?.booleanValue ?? campo?.integerValue ?? campo?.doubleValue;
        return v === undefined || v === null ? null : v;
    };

    const productos = (json.documents || []).map((doc) => ({
        id: doc.name.split('/').pop(),
        nombre: valor(doc.fields?.nombre) ?? doc.name.split('/').pop(),
        imagen: valor(doc.fields?.imagen),
        // El menú sólo pinta los activos; los apagados no llegan al cliente.
        activo: doc.fields?.activo === undefined ? true : valor(doc.fields.activo) !== false && valor(doc.fields.activo) !== 0,
    }));

    // Miniaturas publicadas (colección `fotos`): la foto comprimida que el
    // menú muestra cuando la del sitio no está.
    const miniaturas = new Map();
    try {
        const { apiKey: clave, projectId: proyecto } = configWeb();
        const json2 = await pedirJson(`https://firestore.googleapis.com/v1/projects/${proyecto}`
            + `/databases/(default)/documents/fotos?pageSize=500&key=${clave}`);
        for (const doc of json2.documents || []) {
            miniaturas.set(doc.name.split('/').pop(), {
                miniatura: valor(doc.fields?.miniatura),
                miniatura_de: valor(doc.fields?.imagen),
            });
        }
    } catch {
        // Sin la colección (o sin internet para la segunda consulta) el
        // informe sale como antes: la foto tiene que estar en el build.
    }

    return productos.map((p) => ({ ...p, ...(miniaturas.get(p.id) ?? {}) }));
}

// El catálogo local: la misma base que publica la sincronización.
function catalogoLocal() {
    const env = require('../src/config/env');            // no crea la base
    const cfg = String(env.DB_PATH || '');
    const ruta = cfg === ':memory:' ? ':memory:'
        : (path.isAbsolute(cfg) ? cfg : path.resolve(RAIZ_BACKEND, cfg));

    return { env, ruta, existe: ruta !== ':memory:' && fs.existsSync(ruta) };
}

function productosDeLaBase() {
    const productoModel = require('../src/models/productoModel');   // acá recién se abre
    return productoModel.listarTodos().map((p) => ({
        nombre: p.nombre,
        imagen: p.imagen,
        // La miniatura local ya publicada (el servidor la manda a Firestore
        // junto al producto, así que tapa el mismo agujero que el build).
        miniatura: p.imagen_min,
        miniatura_de: p.imagen,
        activo: p.activo !== 0 && p.activo !== false,
    }));
}

// ─── La auditoría ────────────────────────────────────────────
const ABSOLUTA = /^(https?:)?\/\//i;

function mismoContenido(a, b) {
    try {
        const x = fs.readFileSync(a);
        const y = fs.readFileSync(b);
        return x.length === y.length && x.equals(y);
    } catch {
        return false;
    }
}

// `carpetasServidor`: dónde más puede vivir una foto aunque no sea la
// carpeta del build (uploads del proyecto, uploads del servidor instalado).
const MINIATURA = /^data:image\/(jpeg|png|webp);base64,/i;

// ¿La miniatura publicada corresponde a la foto que el producto usa hoy?
// (El menú hace esta misma comprobación antes de mostrarla.)
function miniaturaSirve(producto) {
    if (!MINIATURA.test(String(producto?.miniatura ?? ''))) return false;
    const guardada = String(producto?.miniatura_de ?? '').trim();
    return !guardada || guardada === String(producto?.imagen ?? '').trim();
}

function auditarCatalogo(productos, { carpetasServidor = [], soloActivos = true, verificarServidor = true } = {}) {
    const r = {
        productos: productos.length,
        conFoto: 0,
        sinBuild: [],          // no viajó en el build y tampoco tiene miniatura
        desactualizadas: [],   // está, pero con una versión vieja
        sinServidor: [],       // no está en ningún servidor de este equipo
        compartidas: [],
        enBuild: 0,
        porMiniatura: 0,       // no está en el build, pero el menú la muestra igual
        externas: 0,
    };

    const porArchivo = new Map();

    for (const p of productos) {
        if (soloActivos && p.activo === false) continue;
        const imagen = String(p.imagen ?? '').trim();
        if (!imagen) continue;
        r.conFoto += 1;

        // URL completa (otro servidor): la resuelve el navegador, no este equipo.
        if (ABSOLUTA.test(imagen)) {
            r.externas += 1;
            continue;
        }

        const rel = imagen.replace(/^\/uploads\/?/i, '');
        const partes = rel.split('/');
        const enBuild = path.join(CARPETA_BUILD, ...partes);
        const fuentes = carpetasServidor.map((c) => path.join(c, ...partes));
        const enServidor = fuentes.find((f) => fs.existsSync(f)) || '';

        if (!fs.existsSync(enBuild)) {
            // La miniatura publicada cubre la foto: el menú la pide a
            // Firestore y el comensal la ve, sin depender del sitio.
            if (miniaturaSirve(p)) r.porMiniatura += 1;
            else r.sinBuild.push({ nombre: p.nombre, rel, enServidor: Boolean(enServidor) });
        } else {
            r.enBuild += 1;
            if (enServidor && !mismoContenido(enServidor, enBuild)) {
                r.desactualizadas.push({ nombre: p.nombre, rel });
            }
        }
        // Para el catálogo publicado «no está en este equipo» ya lo dice
        // `sinBuild`: repetirlo sólo alarga el informe.
        if (verificarServidor && !enServidor) r.sinServidor.push({ nombre: p.nombre, rel });

        const clave = rel.toLowerCase();
        if (!porArchivo.has(clave)) porArchivo.set(clave, []);
        porArchivo.get(clave).push(p.nombre);
    }

    r.compartidas = [...porArchivo.entries()]
        .filter(([, nombres]) => nombres.length > 1)
        .map(([rel, nombres]) => ({ rel, nombres }));

    return r;
}

// ─── Informes ────────────────────────────────────────────────
const lista = (items, texto, limite = 12) => {
    const lineas = items.slice(0, limite).map((i) => `   · ${texto(i)}`);
    if (items.length > limite) lineas.push(`   … y ${items.length - limite} más`);
    return lineas.join('\n');
};

function informe(rotulo, r, { arreglo }) {
    const bloques = [
        `${rotulo}: ${r.productos} producto(s), ${r.conFoto} con foto → `
        + `${r.enBuild} en el sitio, ${r.porMiniatura} por miniatura, ${r.sinBuild.length} sin llegar al cliente.`,
    ];

    if (r.porMiniatura) {
        bloques.push('', `${r.porMiniatura} foto(s) se ven por su miniatura publicada (colección fotos), no por el sitio.`);
    }

    if (r.sinBuild.length) {
        const pendientes = r.sinBuild.filter((x) => x.enServidor);
        const ausentes = r.sinBuild.filter((x) => !x.enServidor);
        bloques.push('', `${r.sinBuild.length} foto(s) NO están en el sitio publicado:`);
        if (pendientes.length) {
            bloques.push(`  ${pendientes.length} sí están en este equipo (faltó publicar):`,
                lista(pendientes, (x) => `${x.nombre} → imagenes/${x.rel}`));
        }
        if (ausentes.length) {
            bloques.push(`  ${ausentes.length} no están en este equipo (se subieron en otra máquina):`,
                lista(ausentes, (x) => `${x.nombre} → /uploads/${x.rel}`));
            bloques.push(
                '',
                'Para esas, la salida sin volver a publicar el sitio es publicar sus',
                'miniaturas desde la tablet (Configuración → Menú y Precios →',
                '«Publicar las fotos del menú»).'
            );
        }
    }
    if (r.desactualizadas.length) {
        bloques.push('', `${r.desactualizadas.length} foto(s) están en el build con una versión vieja:`,
            lista(r.desactualizadas, (x) => `${x.nombre} → imagenes/${x.rel}`));
    }
    if (r.sinServidor.length) {
        bloques.push('', `${r.sinServidor.length} producto(s) apuntan a una foto que ya no existe en ningún servidor de este equipo:`,
            lista(r.sinServidor, (x) => `${x.nombre} → /uploads/${x.rel}`));
    }
    if (r.compartidas.length) {
        bloques.push('', `${r.compartidas.length} foto(s) las usan dos o más productos:`,
            lista(r.compartidas, (x) => `${x.nombres.join(' + ')} → /uploads/${x.rel}`));
    }
    if (arreglo) bloques.push('', arreglo);
    return `\n\n${bloques.join('\n')}\n`;
}

const ARREGLO_PUBLICADO = [
    'Las fotos que sí están en este equipo entran al sitio con:',
    '',
    '    npm run publicar:menu',
    '',
    'Si el servidor del local es OTRA máquina (donde la tablet sube las fotos),',
    'publica desde ahí, o trae su carpeta de fotos antes de publicar:',
    '',
    '    npm run publicar:menu -- --datos "C:\\ProgramData\\IbiziServer"',
].join('\n');

// ─── 1. El catálogo publicado (Firestore) ────────────────────
test('el menú publicado en internet pide fotos que existen en el build', async (t) => {
    if (!hayBuild) {
        t.skip('no hay build del menú: corre «npm run publicar:menu»');
        return;
    }

    let productos;
    try {
        productos = await catalogoPublicado();
    } catch (e) {
        t.skip(`no se pudo leer el catálogo publicado (${e.message})`);
        return;
    }

    // Las fotos pueden estar en el build del proyecto o en el servidor
    // instalado de este equipo.
    const local = catalogoLocal();
    const carpetasServidor = [local.env.UPLOADS_DIR].filter(Boolean);
    const r = auditarCatalogo(productos, { carpetasServidor, verificarServidor: false });

    const fallos = r.sinBuild.length + r.desactualizadas.length + r.compartidas.length;
    assert.equal(fallos, 0, informe('Menú de internet (Firestore)', r, { arreglo: ARREGLO_PUBLICADO }));
});

// ─── 2. El catálogo local (SQLite) ───────────────────────────
test('el catálogo local pide fotos que existen en el build y en el servidor', (t) => {
    if (!hayBuild) {
        t.skip('no hay build del menú: corre «npm run publicar:menu»');
        return;
    }

    const local = catalogoLocal();
    if (!local.existe) {
        t.skip(`no hay catálogo local en ${path.relative(RAIZ, local.ruta)}: nada que auditar`);
        return;
    }

    const r = auditarCatalogo(productosDeLaBase(), { carpetasServidor: [local.env.UPLOADS_DIR] });
    const fallos = r.sinBuild.length + r.desactualizadas.length + r.sinServidor.length + r.compartidas.length;

    assert.equal(fallos, 0, informe('Catálogo local (SQLite)', r, {
        arreglo: [
            'Se arregla publicando el menú otra vez (copia las fotos al sitio y lo sube):',
            '',
            '    npm run publicar:menu',
            '',
            'Y una foto que ya no existe en el servidor se vuelve a elegir desde la',
            'tablet (Menú y Precios → producto → foto).',
        ].join('\n'),
    }));
});
