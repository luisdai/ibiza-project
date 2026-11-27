// ============================================================
//  test/autopedido.test.js — comanda desde la Web QR
//  Endpoint público: la mesa se identifica por id o número y el token
//  del QR ya NO se valida (sólo sirve como vía alterna de identificación).
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request, idProducto } = require('./helpers');
const db = require('../src/config/db');

let server, baseUrl;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
});

after(async () => {
    await server.close();
});

const tokenMesa1 = () => db.prepare('SELECT token_qr FROM mesas WHERE id = 1').get().token_qr;

test('GET /menu es público y trae categorías con productos y tasas', async () => {
    const r = await request(baseUrl, '/api/v1/menu');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    const nombres = r.json.categorias.map((c) => c.nombre);
    assert.deepEqual(nombres, [
        'Cócteles de la casa', 'Mojitos', 'Cócteles clásicos', 'Bebidas', 'Parrillas',
    ]);
    const parrillas = r.json.categorias.find((c) => c.nombre === 'Parrillas');
    assert.ok(parrillas.productos.length > 0);
    assert.ok(parrillas.productos[0].precio_usd > 0);
    assert.ok(r.json.tasas.some((t) => t.moneda === 'VES'));
});

test('POST /autopedido/comanda recibe la comanda del cliente (sin token JWT)', async () => {
    const r = await request(baseUrl, '/api/v1/autopedido/comanda', {
        method: 'POST',
        body: {
            mesa_token: tokenMesa1(),
            items: [
                { producto_id: idProducto('Mojito'), cantidad: 2 },          // 6.00
                { producto_id: idProducto('Parrilla Mixta'), cantidad: 1 },  // 12.00
            ],
        },
    });
    assert.equal(r.status, 201);
    const orden = r.json.orden;
    assert.equal(orden.mesa_id, 1);
    assert.equal(orden.mesa_numero, '1');
    assert.equal(orden.estado, 'abierta');
    assert.equal(orden.totales.total_usd, 24.0);        // 2×6 + 12
    assert.equal(orden.totales.total_ves, 876);         // 24 × 36.5
    assert.equal(orden.items.length, 2);
});

test('una segunda comanda del mismo QR suma a la misma cuenta', async () => {
    const r = await request(baseUrl, '/api/v1/autopedido/comanda', {
        method: 'POST',
        body: {
            mesa_token: tokenMesa1(),
            items: [{ producto_id: idProducto('Coca-Cola 350ml (Lata)'), cantidad: 2 }], // 2×1.50
        },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.orden.id, 1, 'misma orden abierta');
    assert.equal(r.json.orden.totales.total_usd, 27.0);
});

test('la mesa queda ocupada tras la comanda QR', async () => {
    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    const mesa = (await request(baseUrl, '/api/v1/mesas/1', { token: login.json.token })).json;
    assert.equal(mesa.mesa.estado, 'ocupada');
    assert.equal(mesa.orden_abierta.totales.total_usd, 27.0);
});

test('un token solo (sin mesa_id ni número) que no existe → 404, pero no rompe nada', async () => {
    // Sin mesa_id/numero, el token es la única forma de resolver la mesa:
    // si no existe, no hay a qué mesa asignar la comanda.
    const inexistente = await request(baseUrl, '/api/v1/autopedido/comanda', {
        method: 'POST',
        body: { mesa_token: 'a'.repeat(32), items: [{ producto_id: idProducto('Mojito'), cantidad: 1 }] },
    });
    assert.equal(inexistente.status, 404);

    const basura = await request(baseUrl, '/api/v1/autopedido/comanda', {
        method: 'POST',
        body: { mesa_token: 'xyz', items: [{ producto_id: idProducto('Mojito'), cantidad: 1 }] },
    });
    assert.equal(basura.status, 404);
});

test('mesa_id manda sobre el token: un token viejo ya no bloquea la mesa', async () => {
    // El token del QR dejó de validarse: aunque no corresponda a la mesa
    // indicada, la mesa se resuelve por su id (es el caso del QR impreso
    // con un token regenerado después).
    const r = await request(baseUrl, `/api/v1/autopedido/mesa?token=${'b'.repeat(32)}&mesa_id=2`);
    assert.equal(r.status, 200);
    assert.equal(r.json.mesa.id, 2);
    assert.equal(r.json.mesa.numero, '2');
});

test('GET /autopedido/mesa acepta mesa_id y número de mesa (QR sin token)', async () => {
    const porId = await request(baseUrl, '/api/v1/autopedido/mesa?mesa_id=2');
    assert.equal(porId.status, 200);
    assert.equal(porId.json.mesa.numero, '2');

    const porNumero = await request(baseUrl, '/api/v1/autopedido/mesa?mesa=2');
    assert.equal(porNumero.status, 200);
    assert.equal(porNumero.json.mesa.id, 2);

    const sinParams = await request(baseUrl, '/api/v1/autopedido/mesa');
    assert.equal(sinParams.status, 400);
});

test('POST /autopedido/comanda sin token identifica la mesa por mesa_id y guarda el nombre del cliente', async () => {
    const r = await request(baseUrl, '/api/v1/autopedido/comanda', {
        method: 'POST',
        body: { mesa_id: 2, cliente: 'Ana', items: [{ producto_id: idProducto('Mojito'), cantidad: 1 }] },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.orden.mesa_numero, '2');
    assert.equal(r.json.cliente, 'Ana');
    assert.match(r.json.orden.items[0].notas, /Cliente: Ana/);
});

test('producto no disponible en el menú público no pasa por el QR', async () => {
    db.prepare('UPDATE productos SET disponible = 0 WHERE nombre = ?').run('Caipirinha');
    const caipirinha = db.prepare('SELECT id FROM productos WHERE nombre = ?').get('Caipirinha');

    const r = await request(baseUrl, '/api/v1/autopedido/comanda', {
        method: 'POST',
        body: { mesa_token: tokenMesa1(), items: [{ producto_id: caipirinha.id, cantidad: 1 }] },
    });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /no encontrado o no disponible/);
});