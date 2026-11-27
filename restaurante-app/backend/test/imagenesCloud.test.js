// ============================================================
//  test/imagenesCloud.test.js — fotos de producto en Cloud Storage
//
//  No se toca la nube: se reemplaza `fetch` por un doble que anota las
//  llamadas. Lo que se prueba es la FORMA de lo que se envía (URL de la
//  API REST de Storage, cabeceras, nombre del objeto), que la URL pública
//  viaje con su token de descarga, que la cuenta de sincronización se cree
//  sola la primera vez y que un fallo de nube no rompa el guardado local.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Aislar el entorno ANTES de cargar módulos: logs y .env a un temporal,
// base en memoria y sin sincronización de Firestore.
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.LOGS_DIR = path.join(os.tmpdir(), 'ibizi-test-logs');
process.env.JWT_SECRET = 'clave-de-test-no-secreta';

const test = require('node:test');
const assert = require('node:assert/strict');

const env = require('../src/config/env');
const imagenesCloud = require('../src/services/imagenesCloud');

// ─── Doble de `fetch` ────────────────────────────────────────
const llamadas = [];
let proximaRespuesta = null;
const fetchOriginal = globalThis.fetch;

function respuesta(cuerpo = {}, status = 200) {
    return { ok: status >= 200 && status < 300, status, json: async () => cuerpo };
}

function responderCon(manejador) {
    proximaRespuesta = manejador;
}

globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push({ url, metodo: opciones.method ?? 'GET', cabeceras: opciones.headers ?? {}, cuerpo: opciones.body });
    if (typeof proximaRespuesta === 'function') return proximaRespuesta(llamadas[llamadas.length - 1]);
    if (proximaRespuesta) return proximaRespuesta;
    return respuesta({});
};

test.after(() => { globalThis.fetch = fetchOriginal; });

function limpiar() {
    llamadas.length = 0;
    responderCon(null);
    imagenesCloud.reiniciarEstado();
    env.FIREBASE_STORAGE = 'on';
    env.FIREBASE_STORAGE_BUCKET = 'ibiza-menu.firebasestorage.app';
    env.FIRESTORE_PROJECT_ID = 'ibiza-menu';
    env.FIREBASE_API_KEY = 'clave-publica';
    env.FIRESTORE_SYNC_TOKEN = 'token-de-prueba';
    env.FIRESTORE_SYNC_EMAIL = '';
    env.FIRESTORE_SYNC_PASSWORD = '';
}

// ─── Configuración ───────────────────────────────────────────
test('habilitado: off apaga la nube y sin bucket tampoco hay a dónde subir', () => {
    limpiar();
    assert.equal(imagenesCloud.habilitado(), true);

    env.FIREBASE_STORAGE = 'off';
    assert.equal(imagenesCloud.habilitado(), false);

    env.FIREBASE_STORAGE = 'auto';
    env.FIREBASE_STORAGE_BUCKET = '';
    assert.equal(imagenesCloud.habilitado(), false);
});

test('estadoFotos: refleja bucket, modo y credencial (sin exponer la clave)', () => {
    limpiar();
    env.FIRESTORE_SYNC_TOKEN = 'token-de-prueba';
    const e = imagenesCloud.estadoFotos();
    assert.equal(e.habilitado, true);
    assert.equal(e.bucket, 'ibiza-menu.firebasestorage.app');
    assert.equal(e.credencial, 'token');
    assert.equal(JSON.stringify(e).includes('token-de-prueba'), false);
});

// ─── URL pública ─────────────────────────────────────────────
test('urlPublica: codifica la ruta y añade el token de descarga', () => {
    limpiar();
    const url = imagenesCloud.urlPublica('productos/blue ocean.jpg', 'abc-123');
    assert.equal(
        url,
        'https://firebasestorage.googleapis.com/v0/b/ibiza-menu.firebasestorage.app/o/productos%2Fblue%20ocean.jpg?alt=media&token=abc-123'
    );
    // Sin token: la URL sigue siendo el objeto (sólo sirve si las reglas
    // dejan leerlo, o si el bucket es público).
    assert.ok(!imagenesCloud.urlPublica('productos/x.jpg', '').includes('token='));
});

// ─── Subida ──────────────────────────────────────────────────
test('subirBuffer: POST a la API REST de Storage con token y devuelve URL pública', async () => {
    limpiar();
    responderCon(() => respuesta({ name: 'productos/x.jpg', downloadTokens: 'tok-descarga' }));

    const r = await imagenesCloud.subirBuffer(Buffer.from('foto'), {
        mime: 'image/jpeg',
        nombre: 'productos/x.jpg',
    });

    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].metodo, 'POST');
    assert.match(llamadas[0].url, /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/ibiza-menu\.firebasestorage\.app\/o\?uploadType=media&name=productos%2Fx\.jpg$/);
    assert.equal(llamadas[0].cabeceras.Authorization, 'Bearer token-de-prueba');
    assert.equal(llamadas[0].cabeceras['Content-Type'], 'image/jpeg');
    assert.match(r.url, /productos%2Fx\.jpg\?alt=media&token=tok-descarga$/);
    assert.equal(r.bytes, 4);
});

test('subirBuffer: sin bucket configurado lanza (y el controlador usa la ruta local)', async () => {
    limpiar();
    env.FIREBASE_STORAGE_BUCKET = '';
    await assert.rejects(
        imagenesCloud.subirBuffer(Buffer.from('x'), { nombre: 'productos/x.jpg' }),
        /deshabilitado/
    );
    assert.equal(llamadas.length, 0);
});

test('subirBuffer: un 403 olvida el token y reintenta una vez', async () => {
    limpiar();
    let primera = true;
    responderCon(() => {
        if (primera) {
            primera = false;
            return respuesta({ error: { message: 'unauthorized' } }, 403);
        }
        return respuesta({ downloadTokens: 'tok-nuevo' });
    });

    const r = await imagenesCloud.subirBuffer(Buffer.from('foto'), { nombre: 'productos/y.jpg' });
    assert.equal(llamadas.length, 2);
    assert.match(r.url, /tok-nuevo/);
});

// ─── Cuenta de sincronización automática ─────────────────────
test('sin credencial, la primera subida crea la cuenta de sincronización y la guarda', async () => {
    limpiar();
    // Sin credencial configurada y en modo automático: el módulo debe
    // crearla con la API de Auth en la primera subida.
    env.FIREBASE_STORAGE = 'auto';
    env.FIRESTORE_SYNC_TOKEN = '';
    env.FIRESTORE_SYNC_EMAIL = '';
    env.FIRESTORE_SYNC_PASSWORD = '';
    // El .env se escribe en un temporal, no en el del proyecto.
    const envPath = path.join(os.tmpdir(), `ibizi-test-${Date.now()}.env`);
    env.ENV_PATH = envPath;
    test.after(() => fs.rmSync(envPath, { force: true }));

    responderCon((llamada) => {
        if (llamada.url.includes('accounts:signUp')) {
            return respuesta({ idToken: 'tok-usuario', expiresIn: '3600' });
        }
        return respuesta({ downloadTokens: 'tok-descarga' });
    });

    const r = await imagenesCloud.subirBuffer(Buffer.from('foto'), { nombre: 'productos/z.jpg' });

    const alta = llamadas.find((l) => l.url.includes('accounts:signUp'));
    assert.ok(alta, 'debe dar de alta el usuario de sincronización');
    assert.match(alta.url, /accounts:signUp\?key=clave-publica$/);

    const subida = llamadas.find((l) => l.url.includes('uploadType=media'));
    assert.equal(subida.cabeceras.Authorization, 'Bearer tok-usuario');
    assert.match(r.url, /token=tok-descarga/);

    // La credencial queda persistida para los próximos arranques.
    const guardado = fs.readFileSync(envPath, 'utf8');
    assert.match(guardado, /FIRESTORE_SYNC_EMAIL=sync@ibiza-menu\.local/);
    assert.match(guardado, /FIRESTORE_SYNC_PASSWORD=.+/);

    // Y no se crea una cuenta nueva en cada subida.
    const antes = llamadas.filter((l) => l.url.includes('accounts:signUp')).length;
    await imagenesCloud.subirBuffer(Buffer.from('foto'), { nombre: 'productos/w.jpg' });
    const despues = llamadas.filter((l) => l.url.includes('accounts:signUp')).length;
    assert.equal(despues, antes);
});

// ─── Archivos locales ────────────────────────────────────────
test('publicarArchivoLocal: lee el archivo del servidor y sube el objeto correcto', async () => {
    limpiar();
    responderCon(() => respuesta({ downloadTokens: 'tok-local' }));

    const r = await imagenesCloud.publicarArchivoLocal('/uploads/cocteles/pina-colada.jpg');

    assert.equal(llamadas.length, 1);
    assert.match(llamadas[0].url, /name=productos%2Fpina-colada\.jpg/);
    assert.equal(llamadas[0].cabeceras['Content-Type'], 'image/jpeg');
    assert.match(r.url, /productos%2Fpina-colada\.jpg\?alt=media&token=tok-local/);
});

test('publicarArchivoLocal: una ruta fuera de uploads no se lee', async () => {
    limpiar();
    await assert.rejects(
        imagenesCloud.publicarArchivoLocal('/uploads/../../secretos.jpg'),
        /fuera de uploads/
    );
    assert.equal(llamadas.length, 0);
});

test('publicarArchivoLocal: una foto que no está en el servidor avisa', async () => {
    limpiar();
    await assert.rejects(
        imagenesCloud.publicarArchivoLocal('/uploads/cocteles/no-existe-1234.jpg'),
        /no está en el servidor/
    );
});

// ─── Publicar lo que ya estaba ───────────────────────────────
test('publicarPendientes: sube las fotos locales y deja la URL en el producto', async () => {
    limpiar();
    const productoModel = require('../src/models/productoModel');

    // Las fotos del seed viven en backend/uploads, así que existen de verdad.
    responderCon(() => respuesta({ downloadTokens: 'tok-pendiente' }));

    const r = await imagenesCloud.publicarPendientes();

    assert.equal(r.ok, true);
    assert.ok(r.total > 0, 'el seed trae productos con foto local');
    assert.ok(r.publicadas > 0);
    assert.equal(r.publicadas + r.fallidas, r.total);

    // El producto que se publicó quedó con la URL de la nube en la base.
    const conNube = productoModel.listarTodos().filter((p) => /^https:\/\/firebasestorage\./.test(p.imagen ?? ''));
    assert.equal(conNube.length, r.publicadas);
});

test('publicarProductoEnSegundoPlano: una foto de la galería también llega al menú', async () => {
    limpiar();
    const productoModel = require('../src/models/productoModel');
    const producto = productoModel.listarTodos()[0];
    // La galería del servidor guarda rutas locales: ese camino tiene que
    // terminar igual en la nube, sin que el dueño vuelva a subir la foto.
    productoModel.actualizar(producto.id, { imagen: '/uploads/cocteles/pina-colada.jpg' });
    responderCon(() => respuesta({ downloadTokens: 'tok-galeria' }));

    const url = await imagenesCloud.publicarProductoEnSegundoPlano({
        id: producto.id,
        imagen: '/uploads/cocteles/pina-colada.jpg',
    });

    assert.match(url, /token=tok-galeria/);
    assert.equal(productoModel.porId(producto.id).imagen, url, 'la URL queda guardada en el producto');
});

test('publicarProductoEnSegundoPlano: una URL ya publicada no se toca', async () => {
    limpiar();
    const r = await imagenesCloud.publicarProductoEnSegundoPlano({ id: 1, imagen: 'https://ejemplo.com/foto.jpg' });
    assert.equal(r, null);
    assert.equal(llamadas.length, 0);
});

test('publicarPendientes: deshabilitado no toca la red', async () => {
    limpiar();
    env.FIREBASE_STORAGE = 'off';
    const r = await imagenesCloud.publicarPendientes();
    assert.deepEqual(r, { ok: false, motivo: 'deshabilitado' });
    assert.equal(llamadas.length, 0);
});
