// ============================================================
//  test/tasas.test.js — endpoints de tasas de cambio
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');
const userModel = require('../src/models/userModel');
const bcrypt = require('bcryptjs');

let server, baseUrl, tokenAdmin;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;

    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    tokenAdmin = login.json.token;
});

after(async () => {
    await server.close();
});

test('GET /tasas sin token → 401', async () => {
    const r = await request(baseUrl, '/api/v1/tasas');
    assert.equal(r.status, 401);
});

test('GET /tasas devuelve las 3 monedas del día', async () => {
    const r = await request(baseUrl, '/api/v1/tasas', { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.ok(r.json.fecha, 'fecha presente');
    const monedas = r.json.tasas.map((t) => t.moneda);
    assert.deepEqual([...monedas].sort(), ['COP', 'USD', 'VES']);
    const usd = r.json.tasas.find((t) => t.moneda === 'USD');
    assert.equal(usd.tasa, 1);
});

test('POST /tasas actualiza la tasa del día (admin)', async () => {
    const r = await request(baseUrl, '/api/v1/tasas', {
        method: 'POST',
        token: tokenAdmin,
        body: { moneda: 'VES', tasa: 50 },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.tasa.tasa, 50);

    const consulta = await request(baseUrl, '/api/v1/tasas', { token: tokenAdmin });
    const ves = consulta.json.tasas.find((t) => t.moneda === 'VES');
    assert.equal(ves.tasa, 50);
});

test('PUT /tasas/:moneda actualiza (admin)', async () => {
    const r = await request(baseUrl, '/api/v1/tasas/COP', {
        method: 'PUT',
        token: tokenAdmin,
        body: { tasa: 4200 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.tasa.tasa, 4200);

    const consulta = await request(baseUrl, '/api/v1/tasas', { token: tokenAdmin });
    assert.equal(consulta.json.tasas.find((t) => t.moneda === 'COP').tasa, 4200);
});

test('validación: moneda inválida, tasa <= 0 y fecha mala → 400', async () => {
    const casos = [
        { body: { moneda: 'EUR', tasa: 10 }, espera: /Moneda inválida/ },
        { body: { moneda: 'VES', tasa: 0 }, espera: /mayor que 0/ },
        { body: { moneda: 'VES', tasa: -3 }, espera: /mayor que 0/ },
        { body: { moneda: 'VES', tasa: 'abc' }, espera: /mayor que 0/ },
        { body: { moneda: 'VES', tasa: 10, fecha: '10/10/2026' }, espera: /YYYY-MM-DD/ },
    ];
    for (const caso of casos) {
        const r = await request(baseUrl, '/api/v1/tasas', { method: 'POST', token: tokenAdmin, body: caso.body });
        assert.equal(r.status, 400, JSON.stringify(caso.body));
        assert.match(r.json.error.message, caso.espera);
    }
});

test('historial: GET /tasas/historial?moneda=VES&dias=5', async () => {
    const r = await request(baseUrl, '/api/v1/tasas/historial?moneda=VES&dias=5', { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.moneda, 'VES');
    assert.ok(Array.isArray(r.json.historial));
});

test('un mesero NO puede modificar tasas (403) pero sí consultar', async () => {
    userModel.crear({ nombre: 'Mesero Tasas', pinHash: bcrypt.hashSync('1122', 4), rol: 'mesero' });
    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1122' } });
    const tokenMesero = login.json.token;

    const post = await request(baseUrl, '/api/v1/tasas', {
        method: 'POST',
        token: tokenMesero,
        body: { moneda: 'COP', tasa: 9999 },
    });
    assert.equal(post.status, 403);

    const get = await request(baseUrl, '/api/v1/tasas', { token: tokenMesero });
    assert.equal(get.status, 200);
});

test('una ruta inexistente responde 404 con JSON', async () => {
    const r = await request(baseUrl, '/api/v1/no-existe', { token: tokenAdmin });
    assert.equal(r.status, 404);
    assert.equal(r.json.error.code, 'NOT_FOUND');
});