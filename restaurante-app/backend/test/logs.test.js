// ============================================================
//  test/logs.test.js — reporte de errores del cliente (tablet) y
//  alias /validar-token del QR.
//
//  El log real vive en <LOGS_DIR>/error.log; en los tests LOGS_DIR
//  apunta a un temporal (se fija ANTES de cargar la app para no
//  ensuciar backend/logs del proyecto).
// ============================================================
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const DIR_LOG = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-logs-test-'));
process.env.LOGS_DIR = DIR_LOG;

const { startServer, request } = require('./helpers');
const db = require('../src/config/db');
const { errorHandler } = require('../src/middlewares/errorHandler');

const ARCHIVO_LOG = path.join(DIR_LOG, 'error.log');
const leerLog = () => (fs.existsSync(ARCHIVO_LOG) ? fs.readFileSync(ARCHIVO_LOG, 'utf8') : '');

// Token real de la primera mesa del seed (el QR impreso lo lleva).
function tokenDeMesa() {
    return db.prepare('SELECT id, token_qr FROM mesas ORDER BY id LIMIT 1').get();
}

test('POST /api/v1/logs/cliente escribe el error en logs/error.log', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const antes = leerLog().length;
        const r = await request(baseUrl, '/api/v1/logs/cliente', {
            method: 'POST',
            body: {
                origen: 'factura:bluetooth',
                mensaje: 'la impresora no respondió (test)',
                contexto: { cuenta: 104, mesa: 4 },
                version: '1.0.5',
            },
        });

        assert.equal(r.status, 200);
        assert.equal(r.json.ok, true);

        const escrito = leerLog().slice(antes);
        assert.match(escrito, /factura:bluetooth/);
        assert.match(escrito, /la impresora no respondió \(test\)/);
        assert.match(escrito, /"cuenta":104/);
        assert.match(escrito, /v1\.0\.5/);
    } finally {
        await close();
    }
});

test('POST /api/v1/logs/cliente sin mensaje responde 400 y no escribe nada', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const antes = leerLog();
        const r = await request(baseUrl, '/api/v1/logs/cliente', {
            method: 'POST',
            body: { origen: 'factura:modal' },
        });

        assert.equal(r.status, 400);
        assert.equal(r.json.ok, false);
        assert.equal(leerLog(), antes);
    } finally {
        await close();
    }
});

test('el manejador de errores registra los 500 con método, ruta y traza', () => {
    const antes = leerLog().length;

    const res = { status: () => res, json: () => res };
    errorHandler(new Error('fallo simulado de la factura'), { method: 'POST', originalUrl: '/api/v1/ordenes/5/cancelar' }, res, () => {});

    const escrito = leerLog().slice(antes);
    assert.match(escrito, /http:500/);
    assert.match(escrito, /POST \/api\/v1\/ordenes\/5\/cancelar/);
    assert.match(escrito, /fallo simulado de la factura/);
});

test('GET /api/v1/validar-token decodifica el token_qr de la mesa', async () => {
    const mesa = tokenDeMesa();
    assert.ok(mesa?.token_qr, 'la primera mesa debe tener token_qr');

    const { baseUrl, close } = await startServer();
    try {
        const r = await request(baseUrl, `/api/v1/validar-token?token=${mesa.token_qr}`);
        assert.equal(r.status, 200);
        assert.equal(r.json.valido, true);
        assert.equal(r.json.mesa.id, mesa.id);

        // La ruta larga se comporta exactamente igual
        const alias = await request(baseUrl, `/api/v1/autopedido/validar-token?token=${mesa.token_qr}`);
        assert.equal(alias.status, 200);
        assert.equal(alias.json.mesa.id, mesa.id);
    } finally {
        await close();
    }
});

test('sin mesa_id ni número, un token que no existe responde 404', async () => {
    const { baseUrl, close } = await startServer();
    try {
        // El token ya no se "valida": sólo sirve para localizar la mesa
        // cuando la URL no trae id ni número. Si no la encuentra, no hay
        // forma de saber de qué mesa es el menú → 404.
        const basura = await request(baseUrl, '/api/v1/validar-token?token=NO-ES-UN-TOKEN');
        assert.equal(basura.status, 404);
        assert.equal(basura.json.ok, false);

        const inexistente = await request(baseUrl, `/api/v1/validar-token?token=${'a'.repeat(32)}`);
        assert.equal(inexistente.status, 404);
    } finally {
        await close();
    }
});

test('la mesa se resuelve por mesa_id aunque el token sea inválido o no exista', async () => {
    const mesa = tokenDeMesa();
    assert.ok(mesa?.id, 'la primera mesa debe existir');

    const { baseUrl, close } = await startServer();
    try {
        const r = await request(baseUrl, `/api/v1/validar-token?token=${'b'.repeat(32)}&mesa_id=${mesa.id}`);
        assert.equal(r.status, 200);
        assert.equal(r.json.valido, true);
        assert.equal(r.json.mesa.id, mesa.id);
    } finally {
        await close();
    }
});

test('también se puede validar por número de mesa (?mesa=1)', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const r = await request(baseUrl, '/api/v1/validar-token?mesa=1');
        assert.equal(r.status, 200);
        assert.equal(r.json.valido, true);
        assert.equal(r.json.mesa.numero, '1');
    } finally {
        await close();
    }
});
