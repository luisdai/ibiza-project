// ============================================================
//  test/auth.test.js — login PIN, JWT y anti fuerza bruta
//  Los tests corren en orden; comparten el store de intentos
//  por IP del proceso (es deliberado).
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');
const db = require('../src/config/db');
const userModel = require('../src/models/userModel');
const attempts = require('../src/services/loginAttempts');
const bcrypt = require('bcryptjs');

const IP = '127.0.0.1';
let server, baseUrl;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
});

after(async () => {
    await server.close();
});

test('login con PIN correcto devuelve token y usuario', async () => {
    const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.ok(r.json.token, 'token presente');
    assert.equal(r.json.usuario.rol, 'admin');
    assert.equal(r.json.usuario.nombre, 'Administrador');
    assert.ok(!('pin_hash' in r.json.usuario), 'nunca expone el hash');
});

test('PIN con formato inválido se rechaza (400)', async () => {
    // Ahora el PIN es de 4 dígitos exactos: ni más corto ni más largo.
    for (const pin of ['123', '12345', '123456', '12345 7', 'abcd', '12e45']) {
        const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin } });
        assert.equal(r.status, 400, `PIN "${pin}" debe ser rechazado`);
    }
});

test('GET /auth/me exige token válido', async () => {
    const sinToken = await request(baseUrl, '/api/v1/auth/me');
    assert.equal(sinToken.status, 401);

    const conToken = await request(baseUrl, '/api/v1/auth/me', { token: 'token-basura' });
    assert.equal(conToken.status, 401);
});

test('GET /auth/me con token devuelve el usuario', async () => {
    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    const me = await request(baseUrl, '/api/v1/auth/me', { token: login.json.token });
    assert.equal(me.status, 200);
    assert.equal(me.json.usuario.nombre, 'Administrador');
});

test('usuario bloqueado en BD no entra aunque el PIN sea correcto', async () => {
    attempts.limpiar(IP); // estado limpio para esta prueba

    db.prepare("UPDATE usuarios SET intentos_fallidos = 4, bloqueado_hasta = datetime('now','localtime','+15 minutes') WHERE rol = 'admin'").run();

    const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    assert.equal(r.status, 423);
    assert.equal(r.json.error.code, 'ACCOUNT_LOCKED');

    // restaurar para no afectar al resto de pruebas
    db.prepare('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE rol = ?').run('admin');
});

test('un bloqueo vencido en BD no impide el ingreso', async () => {
    db.prepare("UPDATE usuarios SET bloqueado_hasta = datetime('now','localtime','-1 minute') WHERE rol = 'admin'").run();
    const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    assert.equal(r.status, 200);
});

test('tras 4 intentos fallidos se bloquea por 15 minutos (429)', async () => {
    attempts.limpiar(IP); // contador desde cero

    // 4 fallos consecutivos
    for (let i = 0; i < 4; i++) {
        const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '9999' } });
        assert.equal(r.status, 401, `intento ${i + 1} → 401`);
    }

    // el 5º intento (aunque sea con el PIN correcto) está bloqueado
    const bloqueado = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    assert.equal(bloqueado.status, 429);
    assert.equal(bloqueado.json.error.code, 'RATE_LIMITED');
    assert.ok(Number(bloqueado.retryAfter) > 0, 'cabecera Retry-After presente');
});

test('los intentos fallidos atribuidos a un usuario lo bloquean en BD', () => {
    attempts.limpiar(IP);
    const usuario = userModel.crear({ nombre: 'Mesero Test', pinHash: bcrypt.hashSync('5678', 4), rol: 'mesero' });

    for (let i = 0; i < 4; i++) {
        const resultado = userModel.registrarIntentoFallido(usuario.id);
        if (i < 3) assert.equal(resultado.bloqueado, false);
    }
    const ultimo = userModel.registrarIntentoFallido(usuario.id);
    assert.equal(ultimo.bloqueado, true);

    const enBD = userModel.findById(usuario.id);
    assert.equal(enBD.intentos_fallidos, 5);
    assert.ok(enBD.bloqueado_hasta, 'bloqueado_hasta queda fijado');
    assert.ok(userModel.estaBloqueado(enBD));

    // el login correcto limpia el bloqueo
    userModel.registrarIntentoExitoso(usuario.id);
    const limpio = userModel.findById(usuario.id);
    assert.equal(limpio.intentos_fallidos, 0);
    assert.equal(limpio.bloqueado_hasta, null);
});

test('un mesero puede iniciar sesión con su PIN', async () => {
    attempts.limpiar(IP);
    const usuario = userModel.crear({ nombre: 'Mesero Dos', pinHash: bcrypt.hashSync('2468', 4), rol: 'mesero' });

    const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '2468' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.usuario.rol, 'mesero');
    assert.equal(r.json.usuario.nombre, 'Mesero Dos');
});

// ─── Autorización de supervisor (PIN del administrador) ─────
// El mesero no puede "modificar la orden" (cancelar una cuenta) sin el
// PIN del admin; ese PIN se cambia por una autorización de vida corta.
test('autorización: el PIN del administrador devuelve un token de supervisor', async () => {
    attempts.limpiar(IP);
    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });

    const r = await request(baseUrl, '/api/v1/auth/autorizacion', {
        method: 'POST', token: login.json.token, body: { pin: '1234' },
    });
    assert.equal(r.status, 200);
    assert.ok(r.json.autorizacion, 'devuelve el token de autorización');
    assert.equal(r.json.admin.rol, 'admin');
    assert.ok(r.json.valida_minutos > 0, 'la autorización caduca');
    assert.ok(!('pin' in r.json), 'nunca devuelve el PIN');
});

test('autorización: el PIN de un mesero NO autoriza (403)', async () => {
    attempts.limpiar(IP);
    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '2468' } });

    const r = await request(baseUrl, '/api/v1/auth/autorizacion', {
        method: 'POST', token: login.json.token, body: { pin: '2468' },
    });
    assert.equal(r.status, 403);
    assert.match(r.json.error.message, /administrador/i);
});

test('autorización: sin sesión no se puede pedir (401)', async () => {
    attempts.limpiar(IP);
    const r = await request(baseUrl, '/api/v1/auth/autorizacion', {
        method: 'POST', body: { pin: '1234' },
    });
    assert.equal(r.status, 401);
});