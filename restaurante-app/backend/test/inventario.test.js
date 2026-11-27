// ============================================================
//  test/inventario.test.js — inventario: CRUD, movimientos a mano
//  y el descuento automático al pedir (con su devolución).
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

const { startServer, request, idProducto } = require('./helpers');
const db = require('../src/config/db');
const userModel = require('../src/models/userModel');

let server, baseUrl, tokenAdmin, tokenMesero;
const MOJITO = () => idProducto('Mojito');

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;

    const loginAdmin = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    tokenAdmin = loginAdmin.json.token;

    userModel.crear({ nombre: 'Mesero Inventario', pinHash: bcrypt.hashSync('7788', 4), rol: 'mesero' });
    const loginMesero = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '7788' } });
    tokenMesero = loginMesero.json.token;
});

after(async () => {
    await server.close();
});

// Atajo: crear un artículo y devolverlo
async function crearArticulo(body) {
    const r = await request(baseUrl, '/api/v1/inventario', { method: 'POST', token: tokenAdmin, body });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.articulo;
}

const stockDe = (id) =>
    db.prepare('SELECT cantidad FROM inventario WHERE id = ?').get(id)?.cantidad;

const movimientosDe = (id) =>
    db.prepare('SELECT tipo, cantidad, orden_id, detalle_id FROM inventario_movimientos WHERE inventario_id = ? ORDER BY id').all(id);

test('el inventario empieza vacío y con resumen en cero', async () => {
    const r = await request(baseUrl, '/api/v1/inventario', { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.inventario, []);
    assert.deepEqual(r.json.resumen, { articulos: 0, en_alerta: 0, valor_cop: 0 });
});

test('crear un artículo: guarda la fecha de ingreso del día y deja la entrada inicial en el libro', async () => {
    const hoy = new Date().toLocaleDateString('en-CA');
    const art = await crearArticulo({ nombre: 'Ron blanco', medida: 'botella', cantidad: 6, minimo: 2, costo_cop: 45000, proveedor: 'Distribuidora X' });

    assert.equal(art.medida, 'botella');
    assert.equal(art.cantidad, 6);
    assert.equal(art.fecha_ingreso, hoy);
    assert.equal(art.descuento, 1);          // por defecto, uno por unidad
    assert.equal(art.bajo_minimo, false);

    assert.deepEqual(movimientosDe(art.id), [
        { tipo: 'entrada', cantidad: 6, orden_id: null, detalle_id: null },
    ]);

    const lista = await request(baseUrl, '/api/v1/inventario', { token: tokenAdmin });
    assert.equal(lista.json.resumen.articulos, 1);
    assert.equal(lista.json.resumen.valor_cop, 6 * 45000);
});

test('validaciones: nombre corto, repetido, medida larga y producto del menú inexistente', async () => {
    const corto = await request(baseUrl, '/api/v1/inventario', { method: 'POST', token: tokenAdmin, body: { nombre: 'R' } });
    assert.equal(corto.status, 400);

    const repetido = await request(baseUrl, '/api/v1/inventario', { method: 'POST', token: tokenAdmin, body: { nombre: 'ron BLANCO' } });
    assert.equal(repetido.status, 400);
    assert.match(repetido.json.error.message, /Ya hay un artículo/);

    const medida = await request(baseUrl, '/api/v1/inventario', { method: 'POST', token: tokenAdmin, body: { nombre: 'Caja', medida: 'una medida larguísima' } });
    assert.equal(medida.status, 400);

    const producto = await request(baseUrl, '/api/v1/inventario', { method: 'POST', token: tokenAdmin, body: { nombre: 'Hielo', producto_id: 999999 } });
    assert.equal(producto.status, 400);

    // La medida vacía cae en 'unidad' (nunca queda en blanco)
    const sinMedida = await crearArticulo({ nombre: 'Servilletas', cantidad: 100 });
    assert.equal(sinMedida.medida, 'unidad');
});

test('editar cambia los datos pero NO la existencia (el stock sólo se mueve con entradas y ajustes)', async () => {
    const art = await crearArticulo({ nombre: 'Hielo en bolsa', cantidad: 10, minimo: 3 });
    const r = await request(baseUrl, `/api/v1/inventario/${art.id}`, {
        method: 'PUT', token: tokenAdmin,
        body: { nombre: 'Hielo en bolsa 2kg', minimo: 4, cantidad: 999 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.articulo.nombre, 'Hielo en bolsa 2kg');
    assert.equal(r.json.articulo.minimo, 4);
    assert.equal(stockDe(art.id), 10);      // la cantidad del cuerpo se ignora
    assert.equal(r.json.articulo.cantidad, 10);
});

test('entrada suma mercancía; el ajuste fija el conteo contado y deja la diferencia en el libro', async () => {
    const art = await crearArticulo({ nombre: 'Cerveza lata', cantidad: 24, minimo: 6 });

    const entrada = await request(baseUrl, `/api/v1/inventario/${art.id}/entrada`, {
        method: 'POST', token: tokenAdmin, body: { cantidad: 12, motivo: 'Compra del martes' },
    });
    assert.equal(entrada.status, 200);
    assert.equal(entrada.json.articulo.cantidad, 36);

    // Conteo físico: quedaban 30 (se rompieron 6)
    const ajuste = await request(baseUrl, `/api/v1/inventario/${art.id}/ajuste`, {
        method: 'POST', token: tokenAdmin, body: { cantidad: 30 },
    });
    assert.equal(ajuste.json.articulo.cantidad, 30);

    assert.deepEqual(movimientosDe(art.id).map((m) => [m.tipo, m.cantidad]),
        [['entrada', 24], ['entrada', 12], ['ajuste', -6]]);

    // Una entrada de cero o negativa no tiene sentido
    const cero = await request(baseUrl, `/api/v1/inventario/${art.id}/entrada`, {
        method: 'POST', token: tokenAdmin, body: { cantidad: 0 },
    });
    assert.equal(cero.status, 400);
});

// ─── El descuento automático ────────────────────────────────
test('pedir un producto descuenta el artículo ligado y lo deja en el libro con su línea de comanda', async () => {
    const art = await crearArticulo({
        nombre: 'Botellas de ron para Mojito', cantidad: 10, medida: 'botella',
        descuento: 0.5, producto_id: MOJITO(),
    });

    const abrir = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenMesero, body: { mesa_id: 1 } });
    const ordenId = abrir.json.orden.id;

    const items = await request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', token: tokenMesero,
        body: { items: [{ producto_id: MOJITO(), cantidad: 2 }] },
    });
    assert.equal(items.status, 201);

    // 2 Mojitos × 0,5 botellas = 1 botella menos
    assert.equal(stockDe(art.id), 9);
    const mov = movimientosDe(art.id).at(-1);
    assert.equal(mov.tipo, 'comanda');
    assert.equal(mov.cantidad, -1);
    assert.equal(mov.orden_id, ordenId);
    assert.ok(mov.detalle_id > 0, 'el movimiento queda atado a la línea de la comanda');
});

test('quitar el ítem devuelve al inventario exactamente lo descontado', async () => {
    const art = db.prepare("SELECT * FROM inventario WHERE nombre = 'Botellas de ron para Mojito'").get();
    const orden = db.prepare("SELECT id FROM ordenes WHERE estado = 'abierta' ORDER BY id DESC LIMIT 1").get();
    const linea = db.prepare('SELECT id FROM orden_detalles WHERE orden_id = ? ORDER BY id DESC LIMIT 1').get(orden.id);

    const r = await request(baseUrl, `/api/v1/ordenes/${orden.id}/items/${linea.id}`, {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(r.status, 200);

    assert.equal(stockDe(art.id), 10);        // volvió a como estaba
    const mov = movimientosDe(art.id).at(-1);
    assert.equal(mov.tipo, 'devolucion');
    assert.equal(mov.cantidad, 1);
});

test('cancelar la cuenta devuelve lo que quedara descontado', async () => {
    const art = await crearArticulo({ nombre: 'Parrilla al inventario', cantidad: 5, producto_id: idProducto('Parrilla Mixta') });

    const abrir = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenMesero, body: { mesa_id: 2 } });
    const ordenId = abrir.json.orden.id;
    await request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', token: tokenMesero,
        body: { items: [{ producto_id: idProducto('Parrilla Mixta'), cantidad: 3 }] },
    });
    assert.equal(stockDe(art.id), 2);

    const cancelar = await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
    assert.equal(cancelar.status, 200);
    assert.equal(stockDe(art.id), 5);

    // Cancelar dos veces no infla el stock (la devolución mira el neto)
    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
    assert.equal(stockDe(art.id), 5);
});

test('sin existencia se puede pedir igual: la comanda entra y el stock queda en negativo y en alerta', async () => {
    const art = await crearArticulo({ nombre: 'Coca-Cola de lata', cantidad: 1, minimo: 6, producto_id: idProducto('Coca-Cola 350ml (Lata)') });

    const abrir = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenMesero, body: { mesa_id: 3 } });
    const r = await request(baseUrl, `/api/v1/ordenes/${abrir.json.orden.id}/items`, {
        method: 'POST', token: tokenMesero,
        body: { items: [{ producto_id: idProducto('Coca-Cola 350ml (Lata)'), cantidad: 3 }] },
    });
    assert.equal(r.status, 201, 'la venta nunca se bloquea por falta de existencia');

    const lista = await request(baseUrl, '/api/v1/inventario', { token: tokenAdmin });
    const fila = lista.json.inventario.find((a) => a.id === art.id);
    assert.equal(fila.cantidad, -2);
    assert.equal(fila.negativo, true);
    assert.equal(fila.bajo_minimo, true);
    assert.equal(lista.json.resumen.en_alerta >= 1, true);
});

test('pedir un producto sin artículos ligados no toca el inventario', async () => {
    const abrir = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenMesero, body: { mesa_id: 4 } });
    const r = await request(baseUrl, `/api/v1/ordenes/${abrir.json.orden.id}/items`, {
        method: 'POST', token: tokenMesero,
        body: { items: [{ producto_id: idProducto('Margarita'), cantidad: 2 }] },
    });
    assert.equal(r.status, 201);
    const ron = db.prepare("SELECT id FROM inventario WHERE nombre = 'Ron blanco'").get();
    assert.equal(movimientosDe(ron.id).filter((m) => m.tipo === 'comanda').length, 0);
    assert.equal(movimientosDe(ron.id).length, 1, 'el libro del Ron sólo tiene su entrada inicial');
});

test('los movimientos del artículo se pueden consultar y quedan del más nuevo al más viejo', async () => {
    const art = db.prepare("SELECT id FROM inventario WHERE nombre = 'Coca-Cola de lata'").get();
    const r = await request(baseUrl, `/api/v1/inventario/${art.id}/movimientos`, { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.ok(r.json.movimientos.length >= 2);
    assert.equal(r.json.movimientos[0].tipo, 'comanda');
    assert.equal(r.json.movimientos[0].cantidad, -3);

    const noExiste = await request(baseUrl, '/api/v1/inventario/999999/movimientos', { token: tokenAdmin });
    assert.equal(noExiste.status, 404);
});

test('eliminar quita el artículo, su libro y deja de descontar', async () => {
    const art = await crearArticulo({ nombre: 'Tequila sobrante', cantidad: 4, producto_id: idProducto('Tequila Sunrise') });
    const borrar = await request(baseUrl, `/api/v1/inventario/${art.id}`, { method: 'DELETE', token: tokenAdmin });
    assert.equal(borrar.status, 200);
    assert.equal(borrar.json.borrados, 1);

    const lista = await request(baseUrl, '/api/v1/inventario', { token: tokenAdmin });
    assert.equal(lista.json.inventario.some((a) => a.id === art.id), false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inventario_movimientos WHERE inventario_id = ?').get(art.id).n, 0);

    // Y su producto del menú ya se puede pedir sin descuentos fantasma
    const abrir = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenMesero, body: { mesa_id: 5 } });
    const r = await request(baseUrl, `/api/v1/ordenes/${abrir.json.orden.id}/items`, {
        method: 'POST', token: tokenMesero,
        body: { items: [{ producto_id: idProducto('Tequila Sunrise'), cantidad: 1 }] },
    });
    assert.equal(r.status, 201);
});

// ─── Restar unidades de una línea («x2» → «x1») ─────────────
// El cliente que se arrepiente de una unidad: vuelve al stock la parte de
// esa unidad, no todo el descuento de la línea.
test('restar unidades devuelve al inventario sólo la parte de esas unidades', async () => {
    const piña = idProducto('Piña Colada');
    const art = await crearArticulo({
        nombre: 'Ron de la piña colada', cantidad: 10, medida: 'botella',
        descuento: 0.5, producto_id: piña,
    });

    const abrir = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenMesero, body: { mesa_id: 6 } });
    const ordenId = abrir.json.orden.id;
    const items = await request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', token: tokenMesero,
        body: { items: [{ producto_id: piña, cantidad: 4 }] },
    });
    const linea = items.json.orden.items[0];
    assert.equal(stockDe(art.id), 8);            // 4 × 0,5 botellas

    // x4 → x3: vuelve media botella
    const una = await request(baseUrl, `/api/v1/ordenes/${ordenId}/items/${linea.id}?cantidad=1`, {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(una.status, 200);
    assert.equal(stockDe(art.id), 8.5);
    assert.deepEqual(movimientosDe(art.id).at(-1), {
        tipo: 'devolucion', cantidad: 0.5, orden_id: ordenId, detalle_id: linea.id,
    });

    // Las tres que quedan salen de la cuenta y devuelven el resto (1,5)
    const resto = await request(baseUrl, `/api/v1/ordenes/${ordenId}/items/${linea.id}?cantidad=3`, {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(resto.status, 200);
    assert.equal(resto.json.quitado.restante, 0);
    assert.equal(stockDe(art.id), 10);           // volvió a como estaba

    // Repetir la resta no infla el stock: la línea ya no está en la cuenta
    const otra = await request(baseUrl, `/api/v1/ordenes/${ordenId}/items/${linea.id}?cantidad=1`, {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(otra.status, 404);
    assert.equal(stockDe(art.id), 10);

    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
});

test('el inventario es sólo del administrador: el mesero recibe 403', async () => {
    const leer = await request(baseUrl, '/api/v1/inventario', { token: tokenMesero });
    assert.equal(leer.status, 403);

    const crear = await request(baseUrl, '/api/v1/inventario', { method: 'POST', token: tokenMesero, body: { nombre: 'Algo' } });
    assert.equal(crear.status, 403);

    const sinToken = await request(baseUrl, '/api/v1/inventario');
    assert.equal(sinToken.status, 401);
});
