// ============================================================
//  test/db.test.js — esquema, seed, consultas preparadas, FKs
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer } = require('./helpers');
const db = require('../src/config/db');
const tasaModel = require('../src/models/tasaModel');

let server;

before(async () => {
    server = await startServer();
});

after(async () => {
    await server.close();
});

const TABLAS = [
    'usuarios', 'areas', 'mesas', 'categorias', 'productos',
    'ordenes', 'orden_detalles', 'tasas_cambio', 'pagos',
];

test('las 9 tablas del modelo de datos existen', () => {
    const stmt = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    );
    const nombres = stmt.all().map((r) => r.name);
    for (const t of TABLAS) {
        assert.ok(nombres.includes(t), `falta la tabla ${t}`);
    }
});

test('el seed carga datos iniciales', () => {
    const contar = (tabla) => db.prepare(`SELECT COUNT(*) AS c FROM ${tabla}`).get().c;
    assert.equal(contar('areas'), 3);
    assert.equal(contar('mesas'), 14); // 4 Interior + 4 Jardín + 6 taburetes de barra
    assert.equal(contar('categorias'), 5);
    assert.ok(contar('productos') >= 16, 'productos de ejemplo');
    assert.equal(contar('tasas_cambio'), 3);
    assert.ok(contar('usuarios') >= 1, 'admin inicial');
});

test('cada mesa tiene un token QR único', () => {
    const filas = db.prepare('SELECT token_qr FROM mesas').all();
    const tokens = filas.map((r) => r.token_qr);
    assert.ok(tokens.every((t) => t && t.length === 32), 'token hex de 32 chars');
    assert.equal(new Set(tokens).size, tokens.length, 'tokens únicos');
});

test('las consultas preparadas se reutilizan y parametrizan', () => {
    const insert = db.prepare(
        'INSERT INTO productos (categoria_id, nombre, precio_usd) VALUES (?, ?, ?)'
    );
    const cat = db.prepare('SELECT id FROM categorias WHERE nombre = ?').get('Parrillas');
    const info = insert.run(cat.id, 'Prueba Insert', 9.99);
    insert.run(cat.id, 'Prueba Insert 2', 1.5);

    const leidas = db.prepare('SELECT nombre, precio_usd FROM productos WHERE nombre LIKE ?')
        .all('Prueba Insert%');
    assert.equal(leidas.length, 2);
    assert.equal(leidas[0].precio_usd, 9.99);
    assert.ok(info.changes === 1);

    // limpieza del registro de prueba
    db.prepare('DELETE FROM productos WHERE nombre LIKE ?').run('Prueba Insert%');
});

test('inyección SQL con parámetros no es posible', () => {
    const malicioso = "'; DROP TABLE productos; --";
    const res = db.prepare('SELECT * FROM productos WHERE nombre = ?').get(malicioso);
    assert.equal(res, undefined); // sin filas, y la tabla sigue existiendo
    const existe = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='productos'"
    ).get();
    assert.ok(existe);
});

test('las claves foráneas se hacen cumplir', () => {
    assert.throws(
        () => db.prepare('INSERT INTO ordenes (mesa_id) VALUES (?)').run(9999),
        /FOREIGN KEY constraint failed/
    );
    assert.throws(
        () => db.prepare('INSERT INTO orden_detalles (orden_id, nombre_producto, cantidad, precio_unitario_usd, subtotal_usd) VALUES (?, ?, ?, ?, ?)')
            .run(9999, 'X', 1, 1, 1),
        /FOREIGN KEY constraint failed/
    );
});

test('check constraints: tasas positivas y precios no negativos', () => {
    assert.throws(() => tasaModel.upsertTasa({ moneda: 'USD', tasa: 0 }), /CHECK constraint failed/);
    assert.throws(
        () => db.prepare('INSERT INTO productos (categoria_id, nombre, precio_usd) VALUES (?, ?, ?)')
            .run(1, 'Negativo', -1),
        /CHECK constraint failed/
    );
});

test('upsert de tasas no duplica y actualiza el valor del día', () => {
    const antes = db.prepare('SELECT COUNT(*) AS c FROM tasas_cambio').get().c;
    tasaModel.upsertTasa({ moneda: 'COP', tasa: 4150, fecha: tasaModel.fechaLocal() });
    const despues = db.prepare('SELECT COUNT(*) AS c FROM tasas_cambio').get().c;
    assert.equal(antes, despues, 'misma cantidad de filas');
    const cop = db.prepare('SELECT tasa FROM tasas_cambio WHERE moneda = ? AND fecha = ?')
        .get('COP', tasaModel.fechaLocal());
    assert.equal(cop.tasa, 4150);
});

test('historial devuelve el más reciente primero', () => {
    tasaModel.upsertTasa({ moneda: 'VES', tasa: 35, fecha: '2020-01-01' });
    tasaModel.upsertTasa({ moneda: 'VES', tasa: 38, fecha: '2020-01-02' });
    const h = tasaModel.historial('VES', 30);
    assert.ok(h.length >= 2);
    const idx = (f) => h.findIndex((r) => r.fecha === f);
    assert.ok(idx('2020-01-02') >= 0 && idx('2020-01-01') >= 0, 'ambas fechas en el historial');
    assert.ok(idx('2020-01-02') < idx('2020-01-01'), 'la más reciente debe venir primero');
    // la tasa de hoy (sembrada por el seed) encabeza la lista
    assert.equal(h[0].fecha, tasaModel.fechaLocal());
});

test('healthcheck responde sin autenticación', async () => {
    const r = await fetch(`${server.baseUrl}/health`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
});