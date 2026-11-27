// ============================================================
//  test/version.test.js — actualizaciones OTA (/api/version)
//
//  La tablet consulta este endpoint al arrancar para saber si hay un
//  bundle web nuevo. Es público (se llama antes de tener token) y su
//  peor caso nunca es un error: sin versiones publicadas responde
//  `version: null` y la app arranca normal.
//
//  Los tests NO modifican el manifiesto publicado: comprueban la forma
//  de la respuesta y, si hay un bundle en disco, lo descargan completo
//  y validan su tamaño y su checksum SHA-256.
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { startServer, request } = require('./helpers');
const { UPDATES_DIR } = require('../src/controllers/versionController');

let server, baseUrl;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
});

after(async () => {
    await server.close();
});

// Manifiesto publicado (si existe) — solo lectura
function manifiestoActual() {
    try {
        return JSON.parse(fs.readFileSync(path.join(UPDATES_DIR, 'version.json'), 'utf8'));
    } catch {
        return null;
    }
}

test('GET /api/version es público y responde 200 siempre', async () => {
    const r = await request(baseUrl, '/api/version');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    // Sin publicaciones, `version` va en null (la tablet lo entiende como "nada nuevo")
    assert.ok(r.json.version === null || typeof r.json.version === 'string');
});

test('sin versiones publicadas la respuesta no es un error', async () => {
    const m = manifiestoActual();
    if (m) return; // hay una publicada: este caso no aplica en este entorno

    const r = await request(baseUrl, '/api/version');
    assert.equal(r.status, 200);
    assert.equal(r.json.version, null);
    assert.equal(r.json.url, null);
});

test('el alias /api/v1/version responde igual que /api/version', async () => {
    const a = await request(baseUrl, '/api/version');
    const b = await request(baseUrl, '/api/v1/version');
    assert.equal(b.status, 200);
    assert.deepEqual(b.json, a.json);
});

test('con una versión publicada, la url es relativa y el checksum tiene forma de SHA-256', async () => {
    const m = manifiestoActual();
    if (!m) return; // sin publicaciones no hay nada que comprobar

    const r = await request(baseUrl, '/api/version');
    assert.equal(r.json.version, m.version);

    // Relativa a propósito: cada tablet la resuelve contra SU servidor
    // (hotspot, red local o túnel), así el mismo manifiesto sirve en todas.
    assert.match(r.json.url, /^\/api\/version\/bundle\/[A-Za-z0-9._-]+\.zip$/);
    assert.match(r.json.checksum, /^[0-9a-f]{64}$/);
});

test('el bundle publicado se descarga completo y su checksum coincide', async () => {
    const m = manifiestoActual();
    if (!m) return;

    // La url la arma el controlador (el manifiesto en disco guarda el
    // nombre del archivo, no la ruta completa).
    const publicado = await request(baseUrl, '/api/version');
    const res = await fetch(`${baseUrl}${publicado.json.url}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/zip');

    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.length, m.tamano, 'el tamaño descargado no coincide con el manifiesto');

    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha, m.checksum, 'el checksum del bundle descargado no coincide');
});

test('un nombre de archivo con ruta no se acepta (400)', async () => {
    const r = await request(baseUrl, '/api/version/bundle/..%2F..%2Fversion.json');
    assert.equal(r.status, 400);
});

test('un bundle inexistente responde 404', async () => {
    const r = await request(baseUrl, '/api/version/bundle/no-existe-9.9.9.zip');
    assert.equal(r.status, 404);
    assert.equal(r.json.ok, false);
});
