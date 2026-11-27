// ============================================================
//  test/mesas.test.js — áreas, mesas por área y token QR
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');

let server, baseUrl, token;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    token = login.json.token;
});

after(async () => {
    await server.close();
});

test('GET /areas lista Interior, Jardín y Barra en el orden de la pantalla', async () => {
    const r = await request(baseUrl, '/api/v1/areas', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.areas.length, 3);
    // Primero el área de adentro (columna izquierda), luego el jardín
    // (derecha) y al final la barra, que la tablet dibuja abajo.
    assert.deepEqual(r.json.areas.map((a) => a.nombre), ['Interior', 'Jardín', 'Barra']);
    assert.deepEqual(r.json.areas.map((a) => a.posicion), [1, 2, 3]);
});

test('GET /mesas lista las 14 mesas (4 Interior + 4 Jardín + 6 taburetes)', async () => {
    const r = await request(baseUrl, '/api/v1/mesas', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.mesas.length, 14);
    const mesa1 = r.json.mesas[0];
    assert.ok(mesa1.area_nombre, 'área presente');
    assert.equal(mesa1.estado, 'libre');
    assert.equal(mesa1.total_acumulado_usd, 0);
    assert.ok(mesa1.token_qr, 'token QR presente');
});

test('GET /mesas?area_id=1 filtra por Jardín (4 mesas)', async () => {
    const r = await request(baseUrl, '/api/v1/mesas?area_id=1', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.mesas.length, 4);
    assert.ok(r.json.mesas.every((m) => m.area_nombre === 'Jardín'));
});

test('GET /mesas?area_id=999 filtra sin resultados', async () => {
    const r = await request(baseUrl, '/api/v1/mesas?area_id=999', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.mesas.length, 0);
});

test('GET /mesas/:id devuelve la mesa sin orden abierta al inicio', async () => {
    const r = await request(baseUrl, '/api/v1/mesas/1', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.mesa.numero, '1');
    assert.equal(r.json.orden_abierta, null);
});

test('POST /mesas/:id/token-qr regenera el token QR', async () => {
    const antes = (await request(baseUrl, '/api/v1/mesas/2', { token })).json.mesa.token_qr;
    const r = await request(baseUrl, '/api/v1/mesas/2/token-qr', { method: 'POST', token });
    assert.equal(r.status, 200);
    assert.match(r.json.token_qr, /^[0-9a-f]{32}$/);
    assert.notEqual(r.json.token_qr, antes, 'el token debe cambiar');
});

test('GET /mesas/:id/qr genera el PNG del menú cliente de la mesa', async () => {
    const url = `http://localhost:8092/?mesa_id=3&token=${'a'.repeat(32)}`;
    const r = await request(baseUrl, `/api/v1/mesas/3/qr?url=${encodeURIComponent(url)}`, { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.mesa_id, 3);
    assert.match(r.json.qr, /^data:image\/png;base64,/);
    assert.ok(Buffer.from(r.json.qr.split(',')[1], 'base64').length > 1000, 'imagen QR con contenido');
});

test('GET /mesas/:id/qr con url inválida → 400', async () => {
    const r = await request(baseUrl, '/api/v1/mesas/3/qr?url=no-es-una-url', { token });
    assert.equal(r.status, 400);
});

test('GET /mesas/:id/qr con mesa inexistente → 404', async () => {
    const r = await request(baseUrl, '/api/v1/mesas/999/qr?url=http%3A%2F%2Flocalhost%3A8092%2F', { token });
    assert.equal(r.status, 404);
});

test('POST /mesas/:id/token-qr con mesa inexistente → 404', async () => {
    const r = await request(baseUrl, '/api/v1/mesas/999/token-qr', { method: 'POST', token });
    assert.equal(r.status, 404);
});

test('rutas de mesas exigen token (401)', async () => {
    const r = await request(baseUrl, '/api/v1/mesas');
    assert.equal(r.status, 401);
});