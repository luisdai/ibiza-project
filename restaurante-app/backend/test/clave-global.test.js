// ============================================================
//  test/clave-global.test.js — clave única del sistema (APP_PASSWORD)
//
//  El servidor local del restaurante usa UN PIN para todos: el dueño
//  (admin) y el mesero entran con la misma llave configurada en el .env.
//  Cada archivo de test corre en su propio proceso, así que aquí se puede
//  fijar APP_PASSWORD antes de cargar la app.
// ============================================================
process.env.APP_PASSWORD = '2468';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

const { startServer, request } = require('./helpers');
const userModel = require('../src/models/userModel');

const CLAVE = '2468';
const PIN_ADMIN_BD = '1234';  // el que siembra helpers.js
const PIN_MESERO = '1111';

let server, baseUrl;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;

    // Un mesero con su propio PIN, para comprobar que la clave global no
    // rompe el login clásico de la BD.
    if (!userModel.findByNombre('Mesero de Prueba')) {
        userModel.crear({
            nombre: 'Mesero de Prueba',
            pinHash: bcrypt.hashSync(PIN_MESERO, 10),
            rol: 'mesero',
        });
    }
});

after(async () => {
    await server.close();
});

test('la clave global entra sin existir en la BD', async () => {
    const r = await request(baseUrl, '/api/v1/auth/pin', {
        method: 'POST',
        body: { pin: CLAVE },
    });

    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.ok(r.json.token, 'devuelve token');
    assert.equal(r.json.usuario.rol, 'admin', 'la sesión se firma como administrador');
    assert.ok(!('pin_hash' in r.json.usuario), 'nunca expone el hash');
});

test('el mesero entra con la MISMA clave global', async () => {
    // Es el mismo endpoint y la misma clave: el mesero no necesita un PIN
    // distinto para acceder a la tablet.
    const r = await request(baseUrl, '/api/v1/auth/pin', {
        method: 'POST',
        body: { pin: CLAVE },
    });
    assert.equal(r.status, 200);
    assert.ok(r.json.token);
});

test('los PINes de la BD siguen funcionando (admin y mesero)', async () => {
    const admin = await request(baseUrl, '/api/v1/auth/pin', {
        method: 'POST',
        body: { pin: PIN_ADMIN_BD },
    });
    assert.equal(admin.status, 200);

    const mesero = await request(baseUrl, '/api/v1/auth/pin', {
        method: 'POST',
        body: { pin: PIN_MESERO },
    });
    assert.equal(mesero.status, 200);
    assert.equal(mesero.json.usuario.rol, 'mesero');
});

test('un PIN que no es la clave global ni de la BD se rechaza (401)', async () => {
    const r = await request(baseUrl, '/api/v1/auth/pin', {
        method: 'POST',
        body: { pin: '9999' },
    });
    assert.equal(r.status, 401);
});

test('la autorización de supervisor acepta la clave global', async () => {
    // Cancelar una cuenta pide el PIN del administrador: con la clave global
    // configurada, esa misma llave autoriza la acción. La ruta exige sesión.
    const sesion = await request(baseUrl, '/api/v1/auth/pin', {
        method: 'POST',
        body: { pin: PIN_MESERO },
    });

    const r = await request(baseUrl, '/api/v1/auth/autorizacion', {
        method: 'POST',
        token: sesion.json.token,
        body: { pin: CLAVE },
    });
    assert.equal(r.status, 200);
    assert.ok(r.json.autorizacion, 'devuelve la autorización de vida corta');
});
