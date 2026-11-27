// ============================================================
//  test/config-menu.test.js — URL pública del menú (QR)
//
//  El dueño publica el menú en Firebase Hosting y la API se alcanza por el
//  túnel de Cloudflare. Los QR de las mesas tienen que apuntar al menú
//  público; esa URL es UNA sola para todas las tablets y vive en el .env
//  del servidor, así que se lee/escribe por /api/v1/config/menu.
//
//  El test corre con IBIZI_DATA_DIR en una carpeta temporal: el .env que
//  escribe es desechable y NO toca el del repositorio.
// ============================================================
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-config-test-'));
process.env.IBIZI_DATA_DIR = RAIZ_DATOS;
// PIN fijo del mesero inicial: el .env de desarrollo puede traer otro, y
// esta prueba necesita los dos roles con PIN conocido.
process.env.DEFAULT_MESERO_PIN = '5678';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');

let server, baseUrl, tokenAdmin, tokenMesero;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;

    tokenAdmin = (await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } }))
        .json.token;
    tokenMesero = (await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '5678' } }))
        .json.token;
});

after(async () => {
    await server.close();
    fs.rmSync(RAIZ_DATOS, { recursive: true, force: true });
});

test('GET /api/v1/config/menu es público y explica dónde están los QR', async () => {
    const r = await request(baseUrl, '/api/v1/config/menu');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(typeof r.json.menu_url, 'string');
    // Sin la clave en el .env, el servidor arranca con el menú publicado de
    // IBIZA: los QR salen `https://ibiza-menu.web.app/?mesa=N` sin configurar
    // nada. El vacío explícito (`PUBLIC_MENU_URL=`) sí se respeta.
    assert.equal(r.json.menu_url, 'https://ibiza-menu.web.app');
    // Se ofrece además la sugerida (el host por el que acaba de entrar quien
    // pregunta), para la instalación que quiera los QR en la red local.
    assert.match(r.json.sugerida, /^http:\/\/127\.0\.0\.1:\d+$/);
});

test('sólo el administrador puede publicar la URL del menú', async () => {
    const sinToken = await request(baseUrl, '/api/v1/config/menu', {
        method: 'PUT', body: { menu_url: 'https://ibizi.web.app' },
    });
    assert.equal(sinToken.status, 401);

    const mesero = await request(baseUrl, '/api/v1/config/menu', {
        method: 'PUT', body: { menu_url: 'https://ibizi.web.app' }, token: tokenMesero,
    });
    assert.equal(mesero.status, 403);
});

test('una URL inválida se rechaza y no se guarda nada', async () => {
    const r = await request(baseUrl, '/api/v1/config/menu', {
        method: 'PUT', body: { menu_url: 'http://' }, token: tokenAdmin,
    });
    assert.equal(r.status, 400);

    // Un fallo de validación tampoco toca lo guardado: sigue el valor por
    // defecto (menú público de IBIZA), no un vacío que apague los QR.
    const despues = await request(baseUrl, '/api/v1/config/menu');
    assert.equal(despues.json.menu_url, 'https://ibiza-menu.web.app');
});

test('se admite el dominio pelado y se guarda como https (Firebase)', async () => {
    // «ibiza-menu.web.app» es lo que el dueño escribe: el menú público vive en
    // Firebase Hosting, así que se asume https.
    const r = await request(baseUrl, '/api/v1/config/menu', {
        method: 'PUT', body: { menu_url: 'ibiza-menu.web.app' }, token: tokenAdmin,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.menu_url, 'https://ibiza-menu.web.app');

    // Y el puerto local pegado se limpia: a una URL web no se le pone puerto.
    const conPuerto = await request(baseUrl, '/api/v1/config/menu', {
        method: 'PUT', body: { menu_url: 'ibiza-menu.web.app:8092' }, token: tokenAdmin,
    });
    assert.equal(conPuerto.status, 200);
    assert.equal(conPuerto.json.menu_url, 'https://ibiza-menu.web.app');

    const lectura = await request(baseUrl, '/api/v1/config/menu');
    assert.equal(lectura.json.menu_url, 'https://ibiza-menu.web.app');
});

test('el admin publica el menú: se guarda en el .env y se lee al instante', async () => {
    const r = await request(baseUrl, '/api/v1/config/menu', {
        method: 'PUT', body: { menu_url: 'https://ibizi.web.app/' }, token: tokenAdmin,
    });
    assert.equal(r.status, 200);
    // La barra final se normaliza: el enlace del QR se arma con '/' + query
    assert.equal(r.json.menu_url, 'https://ibizi.web.app'); // y NUNCA con :8092

    const env = fs.readFileSync(path.join(RAIZ_DATOS, '.env'), 'utf8');
    assert.match(env, /^PUBLIC_MENU_URL=https:\/\/ibizi\.web\.app$/m);

    const lectura = await request(baseUrl, '/api/v1/config/menu');
    assert.equal(lectura.json.menu_url, 'https://ibizi.web.app');
});

test('GET /api/v1/config/estado es del admin y resume el acceso remoto', async () => {
    const mesero = await request(baseUrl, '/api/v1/config/estado', { token: tokenMesero });
    assert.equal(mesero.status, 403);

    const admin = await request(baseUrl, '/api/v1/config/estado', { token: tokenAdmin });
    assert.equal(admin.status, 200);
    assert.deepEqual(admin.json.puertos, { api: 4000, tablet: 8090, qr: 8092 });
    assert.equal(admin.json.menu_url, 'https://ibizi.web.app');
    assert.equal(typeof admin.json.tunel.configurado, 'boolean');
});

test('se puede vaciar la URL pública para volver al menú por IP local', async () => {
    const r = await request(baseUrl, '/api/v1/config/menu', {
        method: 'PUT', body: { menu_url: '' }, token: tokenAdmin,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.menu_url, '');

    const lectura = await request(baseUrl, '/api/v1/config/menu');
    assert.equal(lectura.json.menu_url, '');
});

// ─── Credencial de escritura del menú público ────────────────
//  El fallo que deja el menú del cliente congelado: el servidor escribe en
//  Firestore sin cuenta y las reglas lo rechazan. Estos tres casos fijan el
//  contrato del botón «Conectar el menú público» de Configuración.
test('el estado del menú público dice con qué cuenta escribe el servidor', async () => {
    const r = await request(baseUrl, '/api/v1/config/firestore', { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.json.credencial, 'anonima');
    assert.equal(r.json.credencial_detalle.tipo, 'anonima');
    assert.equal(r.json.credencial_detalle.email, null);
    // Con la publicación apagada (como en las pruebas) no se ofrece conectar.
    assert.equal(r.json.puede_conectar, false);
});

test('sólo el administrador puede conectar el menú público', async () => {
    const sinToken = await request(baseUrl, '/api/v1/config/firestore/conectar', { method: 'POST', body: {} });
    assert.equal(sinToken.status, 401);

    const mesero = await request(baseUrl, '/api/v1/config/firestore/conectar', {
        method: 'POST', body: {}, token: tokenMesero,
    });
    assert.equal(mesero.status, 403);
});

test('con la publicación apagada no se crean cuentas al conectar', async () => {
    const r = await request(baseUrl, '/api/v1/config/firestore/conectar', {
        method: 'POST', body: {}, token: tokenAdmin,
    });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /apagada/i);
});
