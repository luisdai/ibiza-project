// ============================================================
//  test/firestoreSync.test.js — publicación del menú en Firestore
//
//  No se toca la nube: se reemplaza `fetch` por un doble que anota las
//  llamadas y responde lo que la prueba necesite. Lo que se prueba es la
//  FORMA de lo que se envía (URLs, tipos REST, borrado de lo que sobra) y
//  que un fallo de red nunca se propague a quien guarda un producto.
// ============================================================
const os = require('node:os');
const path = require('node:path');

// Aislar el entorno ANTES de cargar módulos: logs a un temporal, BD en
// memoria y la sincronización apagada por defecto.
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.LOGS_DIR = path.join(os.tmpdir(), 'ibizi-test-logs');
process.env.JWT_SECRET = 'clave-de-test-no-secreta';

const test = require('node:test');
const assert = require('node:assert/strict');

const env = require('../src/config/env');
const firestoreSync = require('../src/services/firestoreSync');
const { __internos } = firestoreSync;

const { aValor, deValor, camposDeProducto, camposDeMiniatura, camposDeCategoria, reiniciarEstado, coincidenCatalogos } = __internos;

// ─── Doble de `fetch` ────────────────────────────────────────
const llamadas = [];
let proximaRespuesta = null;
const fetchOriginal = globalThis.fetch;

function respuesta(cuerpo = {}, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => cuerpo,
    };
}

// Cada prueba decide qué devuelve el servidor con `responderCon`.
function responderCon(manejador) {
    proximaRespuesta = manejador;
}

globalThis.fetch = async (url, opciones = {}) => {
    const llamada = { url, metodo: opciones.method ?? 'GET', cuerpo: opciones.body ? JSON.parse(opciones.body) : null };
    llamadas.push(llamada);
    if (typeof proximaRespuesta === 'function') return proximaRespuesta(llamada);
    if (proximaRespuesta) return proximaRespuesta;
    return respuesta({});
};

test.after(() => { globalThis.fetch = fetchOriginal; });

function limpiar() {
    llamadas.length = 0;
    responderCon(() => respuesta({})),   // ninguna lectura encuentra nada

    reiniciarEstado();
    env.FIRESTORE_SYNC = 'auto';
    env.FIRESTORE_PROJECT_ID = 'ibiza-menu';
    env.FIREBASE_API_KEY = 'clave-publica';
    env.FIRESTORE_SYNC_TOKEN = '';
    env.FIRESTORE_SYNC_EMAIL = '';
    env.FIRESTORE_EMULATOR_HOST = '';
}

// ─── Conversión de valores ───────────────────────────────────
test('aValor: tipos REST de Firestore (enteros como integerValue)', () => {
    assert.deepEqual(aValor('hola'), { stringValue: 'hola' });
    assert.deepEqual(aValor(true), { booleanValue: true });
    assert.deepEqual(aValor(26000), { integerValue: '26000' });      // sin decimales perdidos
    assert.deepEqual(aValor(6.2650), { doubleValue: 6.2650 });
    assert.deepEqual(aValor(null), { nullValue: null });
    assert.deepEqual(aValor(undefined), { nullValue: null });
    assert.deepEqual(aValor(['a']), { arrayValue: { values: [{ stringValue: 'a' }] } });
    assert.deepEqual(aValor({ moneda: 'COP', tasa: 4150 }), {
        mapValue: { fields: { moneda: { stringValue: 'COP' }, tasa: { integerValue: '4150' } } },
    });
});

test('deValor: vuelve del formato REST (para leer de Firestore)', () => {
    assert.equal(deValor({ integerValue: '4150' }), 4150);
    assert.equal(deValor({ booleanValue: false }), false);
    assert.deepEqual(deValor({ arrayValue: { values: [{ stringValue: 'x' }] } }), ['x']);
    assert.equal(deValor({ nullValue: null }), null);
});

// ─── Payloads ────────────────────────────────────────────────
test('camposDeProducto: precio en pesos entero y banderas booleanas', () => {
    const campos = camposDeProducto({
        id: 7, categoria_id: 2, nombre: 'Ceviche', descripcion: 'Fresco',
        precio_cop: 26000, precio_usd: 6.265060240963855,
        imagen: '/uploads/ceviche.jpg', opciones: [{ nombre: 'Punto', opciones: ['3/4'] }],
        disponible: 1, activo: 1,
    });
    assert.equal(campos.precio_cop, 26000);
    assert.equal(campos.categoria_id, 2);
    assert.equal(campos.disponible, true);
    assert.equal(campos.activo, true);
    assert.equal(campos.opciones.length, 1);
    assert.ok(campos.actualizado_en);
});

test('camposDeCategoria: usa `posicion` como orden y publica `activa`', () => {
    const campos = camposDeCategoria({ id: 1, nombre: 'Cocteles', impresora: 'bar', activo: 1, posicion: 3 });
    assert.deepEqual(
        { nombre: campos.nombre, impresora: campos.impresora, activa: campos.activa, orden: campos.orden },
        { nombre: 'Cocteles', impresora: 'bar', activa: true, orden: 3 }
    );
});

// ─── ¿Este menú publicado es de este servidor? ───────────────
// Publicar el catálogo entero reescribe los documentos y BORRA lo que no
// exista acá. Si el servidor que publica tiene otro catálogo (una copia de
// desarrollo, una instalación vieja), le cambia los precios al restaurante y
// le borra sus platos: exactamente lo que pasó una vez.
test('el mismo catálogo (ids y nombres) se reconoce como propio', () => {
    const r = coincidenCatalogos(
        [{ id: 12, nombre: 'Parrilla Mixta' }, { id: 13, nombre: 'Chuleta Ahumada' }],
        [{ id: '12', nombre: 'Parrilla Mixta' }, { id: '13', nombre: 'Chuleta Ahumada' }]
    );
    assert.equal(r.ok, true);
});

test('un catálogo de desarrollo con los MISMOS nombres pero otros ids no se acepta', () => {
    // Es el caso real: dos instalaciones del mismo restaurante comparten los
    // nombres del seed y no los ids.
    const r = coincidenCatalogos(
        [{ id: 155, nombre: 'Mojito tradicional' }, { id: 12, nombre: 'Parrilla Mixta' }],
        [{ id: '1', nombre: 'Mojito tradicional' }, { id: '2', nombre: 'Cerveza' }]
    );
    assert.equal(r.ok, false);
    assert.match(r.motivo, /otro servidor|ningún producto/);
});

test('un menú publicado vacío lo toma quien publique primero', () => {
    assert.equal(coincidenCatalogos([{ id: 1, nombre: 'X' }], []).ok, true);
    assert.equal(coincidenCatalogos([{ id: 1, nombre: 'X' }], null).ok, true);
});

test('mismo id con otro nombre cuenta como distinto', () => {
    // Mismo id y otro nombre = la ficha de ese id es de otro catálogo.
    const r = coincidenCatalogos(
        [{ id: 12, nombre: 'Coca-Cola 2L' }, { id: 13, nombre: 'Cerveza' }, { id: 14, nombre: 'Parrilla Mixta' }],
        [{ id: '12', nombre: 'Parrilla Mixta' }, { id: '13', nombre: 'Pollo' }, { id: '14', nombre: 'Parrilla Mixta' }]
    );
    assert.equal(r.coinciden, 1);
    assert.equal(r.comparables, 3);
    assert.equal(r.ok, false, '1 de 3 no alcanza el mínimo');
});

test('la mitad de coincidencias alcanza (el dueño va renombrando platos)', () => {
    const r = coincidenCatalogos(
        [{ id: 1, nombre: 'A' }, { id: 2, nombre: 'B' }],
        [{ id: '1', nombre: 'A' }, { id: '2', nombre: 'B viejo' }]
    );
    assert.equal(r.ok, true);
});

test('con la publicación bloqueada no se escribe nada', async () => {
    limpiar();
    // El menú publicado pertenece a otro catálogo.
    responderCon(() => respuesta({
        documents: [{ name: 'projects/ibiza-menu/databases/(default)/documents/productos/1', fields: { nombre: { stringValue: 'Otro plato' } } }],
    }));

    const r = await firestoreSync.publicarMenuCompleto({
        productos: [{ id: 999, categoria_id: 1, nombre: 'No soy de este menú', precio_cop: 1000 }],
        categorias: [{ id: 1, nombre: 'Cocteles' }],
    });

    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'otro-servidor');
    assert.equal(llamadas.filter((l) => l.url.includes(':commit')).length, 0, 'no se publica nada');
    // Y el estado lo dice, para que la tablet pueda avisar.
    assert.ok(firestoreSync.estadoSync().otro_servidor);
});

// ─── Escrituras ──────────────────────────────────────────────
test('sincronizarProductoFirestore: PATCH = setDoc en productos/{id}', async () => {
    limpiar();
    await firestoreSync.sincronizarProductoFirestore({ id: 7, categoria_id: 2, nombre: 'Ceviche', precio_cop: 26000 });

    assert.equal(llamadas.length, 1);
    assert.match(llamadas[0].url, /\/projects\/ibiza-menu\/databases\/\(default\)\/documents\/productos\/7\?key=clave-publica$/);
    assert.equal(llamadas[0].metodo, 'PATCH');
    // PATCH sin updateMask = el documento queda exactamente como se envía.
    assert.deepEqual(llamadas[0].cuerpo.fields.precio_cop, { integerValue: '26000' });
    assert.deepEqual(llamadas[0].cuerpo.fields.nombre, { stringValue: 'Ceviche' });
});

test('borrarProductoFirestore: DELETE del documento (y de su miniatura)', async () => {
    limpiar();
    await firestoreSync.borrarProductoFirestore(9);
    assert.equal(llamadas[0].metodo, 'DELETE');
    assert.match(llamadas[0].url, /\/documents\/productos\/9\?/);
    assert.match(llamadas[1].url, /\/documents\/fotos\/9\?/);
});

// ─── Miniatura de la foto (colección `fotos`) ────────────────
// Es lo que hace que una foto subida en el restaurante se vea en el menú de
// internet sin volver a publicar el sitio. Va en su propio documento para no
// engordar la lectura del catálogo (que el cliente baja completa).
const MINIATURA = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';

test('un producto con miniatura publica también su documento en `fotos`', async () => {
    limpiar();
    await firestoreSync.sincronizarProductoFirestore({
        id: 7, categoria_id: 2, nombre: 'Ceviche', precio_cop: 26000,
        imagen: '/uploads/productos/ceviche.jpg', imagen_min: MINIATURA,
    });

    assert.equal(llamadas.length, 2);
    assert.match(llamadas[0].url, /\/documents\/productos\/7\?/);
    assert.match(llamadas[1].url, /\/documents\/fotos\/7\?/);
    assert.equal(llamadas[1].metodo, 'PATCH');
    assert.deepEqual(llamadas[1].cuerpo.fields.miniatura, { stringValue: MINIATURA });
    // La ruta de la foto que se comprimió: el menú la compara con la del
    // producto y descarta una miniatura vieja.
    assert.deepEqual(llamadas[1].cuerpo.fields.imagen, { stringValue: '/uploads/productos/ceviche.jpg' });
});

test('sin miniatura sólo se publica el producto (sin peticiones de más)', async () => {
    limpiar();
    await firestoreSync.sincronizarProductoFirestore({ id: 7, categoria_id: 2, nombre: 'Ceviche', precio_cop: 26000 });
    assert.equal(llamadas.length, 1);
});

test('la publicación completa incluye las miniaturas ya listas', async () => {
    limpiar();
    await firestoreSync.publicarMenuCompleto({
        categorias: [{ id: 1, nombre: 'Cocteles', impresora: 'bar' }],
        productos: [
            { id: 5, categoria_id: 1, nombre: 'Mojito', precio_cop: 16000, imagen_min: MINIATURA },
            { id: 6, categoria_id: 1, nombre: 'Cerveza', precio_cop: 8000 },
        ],
    });

    const commit = llamadas.find((l) => l.url.includes(':commit'));
    const nombres = commit.cuerpo.writes.map((w) => w.update?.name ?? w.delete);
    assert.ok(nombres.some((n) => n.endsWith('/productos/5')));
    assert.ok(nombres.some((n) => n.endsWith('/fotos/5')), 'el producto con miniatura la publica');
    assert.ok(!nombres.some((n) => n.endsWith('/fotos/6')), 'el que no tiene miniatura no la inventa');
});

test('camposDeMiniatura: miniatura + la ruta de la foto que se comprimió', () => {
    const campos = camposDeMiniatura({ imagen: '/uploads/productos/x.jpg', imagen_min: MINIATURA });
    assert.equal(campos.miniatura, MINIATURA);
    assert.equal(campos.imagen, '/uploads/productos/x.jpg');
    assert.ok(campos.actualizado_en);
});

test('sincronizarTasasFirestore: publica config/tasas con la moneda base', async () => {
    limpiar();
    await firestoreSync.sincronizarTasasFirestore([{ moneda: 'COP', tasa: 4150 }], '2026-09-13');
    assert.match(llamadas[0].url, /\/documents\/config\/tasas\?/);
    assert.deepEqual(llamadas[0].cuerpo.fields.moneda_base, { stringValue: 'COP' });
    assert.deepEqual(llamadas[0].cuerpo.fields.fecha, { stringValue: '2026-09-13' });
});

test('publicarMenuCompleto: sube el catálogo y borra lo que sobra', async () => {
    limpiar();
    responderCon((llamada) => {
        // Listado de Firestore: el menú publicado es el de este equipo (el
        // producto 7 con su nombre) y además queda un producto viejo (99) que
        // ya no está en SQLite, y una categoría vieja (8).
        if (llamada.metodo === 'GET' && llamada.url.includes('/productos')) {
            return respuesta({
                documents: [
                    { name: 'projects/ibiza-menu/databases/(default)/documents/productos/99', fields: { nombre: { stringValue: 'Plato que ya no existe' } } },
                    { name: 'projects/ibiza-menu/databases/(default)/documents/productos/7', fields: { nombre: { stringValue: 'Mojito' } } },
                ],
            });
        }
        if (llamada.metodo === 'GET' && llamada.url.includes('/categorias')) {
            return respuesta({ documents: [{ name: 'projects/ibiza-menu/databases/(default)/documents/categorias/1' }, { name: 'projects/ibiza-menu/databases/(default)/documents/categorias/8' }] });
        }
        return respuesta({});
    });

    const r = await firestoreSync.publicarMenuCompleto({
        categorias: [{ id: 1, nombre: 'Cocteles', impresora: 'bar', activo: 1, posicion: 1 }],
        productos: [{ id: 7, categoria_id: 1, nombre: 'Mojito', precio_cop: 24000, disponible: 1, activo: 1 }],
        tasas: [{ moneda: 'COP', tasa: 4150 }],
        fecha: '2026-09-13',
    });

    assert.equal(r.ok, true);

    const commit = llamadas.find((l) => l.url.includes(':commit'));
    assert.ok(commit, 'debe hacer el commit por lotes');
    const urls = commit.cuerpo.writes.map((w) => w.update?.name ?? w.delete);
    assert.ok(urls.includes('projects/ibiza-menu/databases/(default)/documents/categorias/1'));
    assert.ok(urls.includes('projects/ibiza-menu/databases/(default)/documents/productos/7'));
    assert.ok(urls.includes('projects/ibiza-menu/databases/(default)/documents/config/tasas'));
    // Lo que ya no existe en SQLite se borra del menú público.
    assert.ok(commit.cuerpo.writes.some((w) => w.delete === 'projects/ibiza-menu/databases/(default)/documents/productos/99'));
    assert.ok(commit.cuerpo.writes.some((w) => w.delete === 'projects/ibiza-menu/databases/(default)/documents/categorias/8'));
    // La categoría 1 sí existe: no se borra (se sobreescribe).
    assert.ok(!commit.cuerpo.writes.some((w) => w.delete === 'projects/ibiza-menu/databases/(default)/documents/categorias/1'));
});

// ─── Resiliencia ─────────────────────────────────────────────
test('un fallo de red NO llega a quien guarda el producto', async () => {
    limpiar();
    responderCon(() => respuesta({ error: { message: 'PERMISSION_DENIED' } }, 403));

    // En segundo plano: nunca lanza, sólo registra.
    const r = await firestoreSync.sincronizarProductoEnSegundoPlano({ id: 5, categoria_id: 1, nombre: 'X', precio_cop: 1000 });
    assert.equal(r, null);
    assert.match(firestoreSync.estadoSync().ultimo_error.mensaje, /PERMISSION_DENIED/);
});

test('estadoSync: refleja la desactivación y la credencial', () => {
    limpiar();
    env.FIRESTORE_SYNC = 'off';
    assert.equal(firestoreSync.habilitado(), false);
    assert.equal(firestoreSync.estadoSync().habilitado, false);

    env.FIRESTORE_SYNC = 'on';
    env.FIRESTORE_SYNC_EMAIL = 'sync@ibiza.app';
    const estado = firestoreSync.estadoSync();
    assert.equal(estado.habilitado, true);
    assert.equal(estado.credencial, 'usuario');
    assert.equal(estado.proyecto, 'ibiza-menu');
});

test('sin proyecto ni clave, "auto" no publica nada', async () => {
    limpiar();
    env.FIRESTORE_PROJECT_ID = '';
    env.FIREBASE_API_KEY = '';
    assert.equal(firestoreSync.habilitado(), false);
    await firestoreSync.sincronizarProductoEnSegundoPlano({ id: 1 });
    assert.equal(llamadas.length, 0);   // ni una petición de red
    assert.deepEqual(await firestoreSync.publicarMenuCompleto({ productos: [{ id: 1 }] }), { ok: false, motivo: 'deshabilitado' });
});

// ─── Autorrecuperación ───────────────────────────────────────
// Un fallo de red se quedaba para siempre: el menú público conservaba el
// precio viejo y el dueño no tenía forma de saberlo. Ahora queda marcado
// como pendiente y la vigilancia vuelve a publicar el catálogo completo.

// Responde a un listado de Firestore con el catálogo local (para que la
// reconciliación no borre nada y el commit se pueda inspeccionar).
function catalogoActual(llamada) {
    if (llamada.metodo === 'GET' && llamada.url.includes('/productos')) {
        return respuesta({ documents: [] });
    }
    if (llamada.metodo === 'GET' && llamada.url.includes('/categorias')) {
        return respuesta({ documents: [] });
    }
    return respuesta({});
}

test('un fallo deja la sincronización PENDIENTE (y se ve en el diagnóstico)', async () => {
    limpiar();
    assert.equal(firestoreSync.estadoSync().pendiente, false);

    responderCon(() => respuesta({ error: { message: 'unavailable' } }, 503));
    await firestoreSync.sincronizarProductoEnSegundoPlano({ id: 5, nombre: 'X', precio_cop: 1000 });

    assert.equal(firestoreSync.estadoSync().pendiente, true);

    // Un guardado posterior que sí funciona limpia la marca.
    responderCon(() => respuesta({}));
    await firestoreSync.sincronizarProductoEnSegundoPlano({ id: 5, nombre: 'X', precio_cop: 1200 });
    assert.equal(firestoreSync.estadoSync().pendiente, false);
});

test('reconciliarSiHaceFalta: sin nada pendiente no llama a Google', async () => {
    limpiar();
    const r = await firestoreSync.reconciliarSiHaceFalta();
    assert.deepEqual(r, { ok: false, motivo: 'nada-pendiente' });
    assert.equal(llamadas.length, 0);
});

test('reconciliarSiHaceFalta: con algo pendiente republica el catálogo y limpia la marca', async () => {
    limpiar();
    // Primero un fallo, que es lo que enciende la marca.
    responderCon(() => respuesta({ error: { message: 'unavailable' } }, 503));
    await firestoreSync.sincronizarProductoEnSegundoPlano({ id: 7, nombre: 'Mojito', precio_cop: 24000 });
    assert.equal(firestoreSync.estadoSync().pendiente, true);

    // Después la red vuelve: la reconciliación sube TODO el catálogo local.
    llamadas.length = 0;
    responderCon(catalogoActual);
    const r = await firestoreSync.reconciliarSiHaceFalta();

    assert.equal(r.ok, true);
    assert.equal(r.productos, 37);          // el catálogo sembrado en memoria
    assert.equal(firestoreSync.estadoSync().pendiente, false);

    const commit = llamadas.find((l) => l.url.includes(':commit'));
    assert.ok(commit, 'debe publicar por lotes');
    assert.ok(commit.cuerpo.writes.some((w) => w.update?.name?.endsWith('/productos/7')));
});

test('reconciliarSiHaceFalta: si vuelve a fallar, sigue pendiente y cuenta el reintento', async () => {
    limpiar();
    responderCon(() => respuesta({ error: { message: 'unavailable' } }, 503));
    await firestoreSync.sincronizarProductoEnSegundoPlano({ id: 7 });

    const r = await firestoreSync.reconciliarSiHaceFalta();
    assert.equal(r.ok, false);
    assert.equal(firestoreSync.estadoSync().pendiente, true);
    assert.equal(firestoreSync.estadoSync().reintentos, 1);
});

test('reconciliarSiHaceFalta: con forzar publica aunque no haya nada pendiente', async () => {
    limpiar();
    responderCon(catalogoActual);
    const r = await firestoreSync.reconciliarSiHaceFalta({ forzar: true });
    assert.equal(r.ok, true);
    assert.equal(r.productos, 37);
});

test('iniciarVigilancia: sin configurar no arranca nada', () => {
    limpiar();
    env.FIRESTORE_SYNC = 'off';
    const detener = firestoreSync.iniciarVigilancia({ retrasoMs: 5, intervaloMs: 5 });
    assert.equal(typeof detener, 'function');
    detener();
    assert.equal(llamadas.length, 0);
});
