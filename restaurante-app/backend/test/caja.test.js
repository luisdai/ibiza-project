// ============================================================
//  test/caja.test.js — cierre de caja, historial y reporte del día
//  - El cierre agrupa los cobros pendientes (nada se cuenta dos veces)
//  - Solo admin puede cerrar
//  - El reporte del día no muestra cuentas vacías (total 0)
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');
const db = require('../src/config/db');
const userModel = require('../src/models/userModel');
const bcrypt = require('bcryptjs');

let server, baseUrl, tokenAdmin, tokenMesero, tasas;

// Tasa del día (no se hardcodea: el seed puede cambiar los valores)

const precio = (nombre) => db.prepare('SELECT id, precio_usd FROM productos WHERE nombre = ?').get(nombre);

// Las mesas se resuelven por número: los ids cambian cuando el salón cambia
// de tamaño (Interior pasó a 4 mesas redondas).
const mesaId = (numero) => {
    const fila = db.prepare('SELECT id FROM mesas WHERE numero = ?').get(numero);
    if (!fila) throw new Error(`Mesa no encontrada en el seed: ${numero}`);
    return fila.id;
};

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;

    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    tokenAdmin = login.json.token;

    userModel.crear({ nombre: 'Mesero Caja', pinHash: bcrypt.hashSync('7788', 4), rol: 'mesero' });
    const loginMesero = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '7788' } });
    tokenMesero = loginMesero.json.token;

    const t = await request(baseUrl, '/api/v1/tasas', { token: tokenAdmin });
    tasas = Object.fromEntries(t.json.tasas.map((x) => [x.moneda, x.tasa]));
});

after(async () => {
    await server.close();
});

// Abre una cuenta, le agrega ítems y la cobra; devuelve la orden pagada
async function cobrarMesa(mesaId, items, pago) {
    const abierta = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin, body: { mesa_id: mesaId },
    });
    const ordenId = abierta.json.orden.id;
    await request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', token: tokenAdmin, body: { items },
    });
    const p = await request(baseUrl, `/api/v1/ordenes/${ordenId}/pagar`, {
        method: 'POST', token: tokenAdmin, body: pago,
    });
    assert.equal(p.status, 200, JSON.stringify(p.json));
    return p.json;
}

test('la caja arranca al día: sin cobros pendientes y sin poder cerrar', async () => {
    const pendiente = await request(baseUrl, '/api/v1/caja/pendiente', { token: tokenAdmin });
    assert.equal(pendiente.status, 200);
    assert.equal(pendiente.json.pendiente.cobros, 0);
    assert.equal(pendiente.json.pendiente.total_usd, 0);

    const cerrar = await request(baseUrl, '/api/v1/caja/cierre', {
        method: 'POST', token: tokenAdmin, body: {},
    });
    assert.equal(cerrar.status, 400);
    assert.match(cerrar.json.error.message, /No hay cobros sin cerrar/);
});

test('el cierre agrupa los cobros pendientes y no los vuelve a contar', async () => {
    const mojito = precio('Mojito'); // 6.00 USD
    const enCop = Math.round(mojito.precio_usd * tasas.COP);
    await cobrarMesa(1, [{ producto_id: mojito.id, cantidad: 1 }], {
        moneda: 'COP', monto_recibido: enCop, metodo: 'efectivo',
    });
    await cobrarMesa(2, [{ producto_id: mojito.id, cantidad: 1 }], {
        moneda: 'USD', monto_recibido: 6, metodo: 'tarjeta',
    });

    const pendiente = await request(baseUrl, '/api/v1/caja/pendiente', { token: tokenAdmin });
    assert.equal(pendiente.json.pendiente.cobros, 2);
    assert.equal(pendiente.json.pendiente.ordenes, 2);
    assert.equal(pendiente.json.pendiente.total_usd, 12);
    assert.equal(pendiente.json.pendiente.total_por_moneda.COP, enCop);
    assert.equal(pendiente.json.pendiente.total_por_moneda.USD, 6);
    assert.equal(pendiente.json.pendiente.por_metodo.efectivo.cantidad, 1);
    assert.equal(pendiente.json.pendiente.por_metodo.tarjeta.cantidad, 1);

    const cierre = await request(baseUrl, '/api/v1/caja/cierre', {
        method: 'POST', token: tokenAdmin, body: { notas: 'Cierre de prueba' },
    });
    assert.equal(cierre.status, 201);
    assert.equal(cierre.json.cierre.cobros, 2);
    assert.equal(cierre.json.cierre.ordenes, 2);
    assert.equal(cierre.json.cierre.total_usd, 12);
    assert.equal(cierre.json.cierre.total_cop, enCop);
    assert.equal(cierre.json.cierre.notas, 'Cierre de prueba');
    assert.ok(cierre.json.cierre.cerrado_en, 'guarda la fecha del cierre');
    assert.equal(cierre.json.cierre.detalle.por_metodo.efectivo.cantidad, 1);

    // Lo cerrado ya no está pendiente: no se cuenta dos veces
    const despues = await request(baseUrl, '/api/v1/caja/pendiente', { token: tokenAdmin });
    assert.equal(despues.json.pendiente.cobros, 0);

    // Los pagos quedaron asociados al cierre
    const asociados = db.prepare('SELECT COUNT(*) AS c FROM pagos WHERE cierre_id = ?')
        .get(cierre.json.cierre.id).c;
    assert.equal(asociados, 2);
});

test('el historial guarda cada cierre con su detalle, del más nuevo al más viejo', async () => {
    const mojito = precio('Mojito');
    await cobrarMesa(3, [{ producto_id: mojito.id, cantidad: 1 }], {
        moneda: 'USD', monto_recibido: 6, metodo: 'transferencia',
    });

    const segundo = await request(baseUrl, '/api/v1/caja/cierre', {
        method: 'POST', token: tokenAdmin, body: {},
    });
    assert.equal(segundo.status, 201);
    assert.equal(segundo.json.cierre.cobros, 1);
    assert.equal(segundo.json.cierre.total_usd, 6);

    const lista = await request(baseUrl, '/api/v1/caja/cierres', { token: tokenAdmin });
    assert.equal(lista.status, 200);
    assert.equal(lista.json.cierres.length, 2);
    assert.equal(lista.json.cierres[0].id, segundo.json.cierre.id, 'el más reciente va primero');
    assert.equal(lista.json.cierres[0].total_usd, 6);
    assert.equal(lista.json.cierres[1].total_usd, 12);

    const detalle = await request(baseUrl, `/api/v1/caja/cierres/${segundo.json.cierre.id}`, { token: tokenAdmin });
    assert.equal(detalle.status, 200);
    assert.equal(detalle.json.cierre.pagos.length, 1);
    assert.equal(detalle.json.cierre.pagos[0].metodo, 'transferencia');
    assert.equal(detalle.json.cierre.pagos[0].mesa_numero, '3');

    const inexistente = await request(baseUrl, '/api/v1/caja/cierres/9999', { token: tokenAdmin });
    assert.equal(inexistente.status, 404);
});

test('un mesero no puede cerrar la caja', async () => {
    const r = await request(baseUrl, '/api/v1/caja/cierre', {
        method: 'POST', token: tokenMesero, body: {},
    });
    assert.equal(r.status, 403);

    const p = await request(baseUrl, '/api/v1/caja/pendiente', { token: tokenMesero });
    assert.equal(p.status, 403);
});

test('el reporte del día no muestra cuentas vacías', async () => {
    // Una cuenta que nunca recibió ítems (queda en 0) y otra igual, cancelada
    const vacia = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin, body: { mesa_id: 4 },
    });
    assert.equal(vacia.status, 201);
    const vaciaId = vacia.json.orden.id;

    const otra = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin, body: { mesa_id: 5 },
    });
    await request(baseUrl, `/api/v1/ordenes/${otra.json.orden.id}/cancelar`, {
        method: 'POST', token: tokenAdmin,
    });

    const reporte = (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: tokenAdmin })).json.reporte;
    assert.equal(reporte.ordenes.filter((o) => o.total_usd === 0).length, 0, 'sin cuentas en 0');
    assert.ok(!reporte.ordenes.some((o) => o.id === vaciaId), 'la cuenta vacía no aparece');
    assert.equal(reporte.total_ordenes, reporte.ordenes.length);
    assert.equal(reporte.total_ordenes, 0, 'el periodo arranca limpio tras el último cierre');

    // Una venta real sí aparece
    const mojito = precio('Mojito');
    await cobrarMesa(6, [{ producto_id: mojito.id, cantidad: 1 }], {
        moneda: 'USD', monto_recibido: 6, metodo: 'efectivo',
    });
    const conVenta = (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: tokenAdmin })).json.reporte;
    assert.equal(conVenta.total_ordenes, 1);
    assert.equal(conVenta.ordenes_pagadas, 1);
    assert.equal(conVenta.ventas.length, 1);

    // Se limpia la cuenta vacía que quedó abierta
    await request(baseUrl, `/api/v1/ordenes/${vaciaId}/cancelar-vacia`, {
        method: 'POST', token: tokenAdmin,
    });
});

test('el reporte del día incluye personas y no rompe con cuentas divididas', async () => {
    const mojito = precio('Mojito');
    const abierta = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin, body: { mesa_id: 6, personas: 2 },
    });
    const ordenId = abierta.json.orden.id;
    await request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', token: tokenAdmin, body: { items: [{ producto_id: mojito.id, cantidad: 1 }] },
    });
    await request(baseUrl, `/api/v1/ordenes/${ordenId}/pagar`, {
        method: 'POST', token: tokenAdmin, body: { moneda: 'USD', monto_recibido: 3, parcial: true, persona: 1 },
    });
    const cierre = await request(baseUrl, `/api/v1/ordenes/${ordenId}/pagar`, {
        method: 'POST', token: tokenAdmin, body: { moneda: 'USD', monto_recibido: 3, persona: 2 },
    });
    assert.equal(cierre.status, 200);
    assert.equal(cierre.json.orden_estado, 'pagada');

    const reporte = (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: tokenAdmin })).json.reporte;
    const fila = reporte.ordenes.find((o) => o.id === ordenId);
    assert.ok(fila, 'la cuenta dividida aparece en el reporte');
    assert.equal(fila.personas, 2);

    // Los dos abonos de esta cuenta quedaron sin cerrar (para el siguiente
    // corte) y suman el total de la cuenta.
    const detalle = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(detalle.cuenta.abonos.length, 2, 'los dos abonos quedaron registrados');
    assert.equal(detalle.cuenta.pagado_usd, 6);
    assert.equal(detalle.cuenta.saldo_usd, 0);

    const pendiente = (await request(baseUrl, '/api/v1/caja/pendiente', { token: tokenAdmin })).json.pendiente;
    assert.ok(pendiente.cobros >= 2, 'la caja tiene los cobros pendientes del periodo');
});

// ─── Cierre + reporte: la clave es que al cerrar la caja la cuenta
//     empiece de nuevo en 0, y que la lista muestre las ventas del
//     periodo con lo que se vendió en cada mesa.
test('las ventas del día listan lo cobrado, con su mesa y su hora', async () => {
    // Se parte de una caja cerrada: el periodo arranca limpio.
    const previo = (await request(baseUrl, '/api/v1/caja/pendiente', { token: tokenAdmin })).json.pendiente;
    if (previo.cobros > 0) {
        await request(baseUrl, '/api/v1/caja/cierre', { method: 'POST', token: tokenAdmin, body: {} });
    }

    const mojito = precio('Mojito'); // 6.00 USD
    await cobrarMesa(mesaId('7'), [{ producto_id: mojito.id, cantidad: 1 }], {
        moneda: 'USD', monto_recibido: 6, metodo: 'efectivo',
    });
    await cobrarMesa(mesaId('8'), [{ producto_id: mojito.id, cantidad: 2 }], {
        moneda: 'USD', monto_recibido: 12, metodo: 'efectivo',
    });

    const reporte = (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: tokenAdmin })).json.reporte;
    assert.equal(reporte.ventas.length, 2, 'una fila por cuenta cobrada');
    assert.deepEqual(reporte.ventas.map((v) => v.numero).sort(), ['7', '8']);
    assert.deepEqual(reporte.ventas.map((v) => v.pagado_usd).sort((a, b) => a - b), [6, 12]);
    assert.ok(reporte.ventas.every((v) => v.cobros === 1), 'cuenta los cobros de cada venta');
    assert.ok(reporte.ventas.every((v) => v.ultimo_cobro_en), 'trae la hora del último cobro');
    assert.equal(reporte.total_vendido_usd, 18);
    assert.equal(reporte.total_vendido_por_moneda.USD, 18);

    // El detalle de lo vendido se consulta por cuenta (lo que abre la fila)
    const detalle = (await request(baseUrl, `/api/v1/ordenes/${reporte.ventas[0].id}`, { token: tokenAdmin })).json.orden;
    assert.equal(detalle.items.length, 1);
    assert.equal(detalle.items[0].nombre, 'Mojito');
    assert.ok(detalle.cuenta.abonos.length >= 1, 'y los cobros recibidos');
});

test('al cerrar la caja el reporte vuelve a 0 y las ventas arrancan de nuevo', async () => {
    const antes = (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: tokenAdmin })).json.reporte;
    assert.equal(antes.total_vendido_usd, 18);
    assert.equal(antes.ventas.length, 2);
    assert.ok(Object.keys(antes.por_metodo).length > 0);

    const cierre = await request(baseUrl, '/api/v1/caja/cierre', {
        method: 'POST', token: tokenAdmin, body: {},
    });
    assert.equal(cierre.status, 201);
    assert.equal(cierre.json.cierre.total_usd, 18);

    const despues = (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: tokenAdmin })).json.reporte;
    assert.equal(despues.total_vendido_usd, 0, 'el total vendido vuelve a 0');
    assert.deepEqual(despues.total_vendido_por_moneda, { USD: 0, COP: 0, VES: 0 });
    assert.equal(despues.ventas.length, 0, 'la lista de ventas queda vacía');
    assert.deepEqual(despues.por_metodo, {});
    assert.equal(despues.total_ordenes, 0, 'los contadores vuelven a 0');
    assert.equal(despues.ordenes_pagadas, 0);
    assert.equal(despues.ultimo_cierre_en, cierre.json.cierre.cerrado_en, 'queda marcado el último cierre');
    assert.equal(despues.desde, cierre.json.cierre.cerrado_en, 'y el periodo arranca en ese cierre');

    // La primera venta después del cierre vuelve a llenar el reporte
    const mojito = precio('Mojito');
    await cobrarMesa(mesaId('9'), [{ producto_id: mojito.id, cantidad: 1 }], {
        moneda: 'USD', monto_recibido: 6, metodo: 'efectivo',
    });
    const nuevo = (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: tokenAdmin })).json.reporte;
    assert.equal(nuevo.total_vendido_usd, 6);
    assert.equal(nuevo.ventas.length, 1);
    assert.equal(nuevo.ventas[0].numero, '9');
    assert.equal(nuevo.ventas[0].pagado_usd, 6);
    assert.equal(nuevo.total_ordenes, 1);
});

// ─── El papel del cierre del día ────────────────────────────
// El detalle del cierre tiene que traer lo que se imprime: las cuentas
// cobradas, los productos vendidos y lo recibido en cada moneda. Y el POST
// ya devuelve ese detalle para que la tablet imprima sin una segunda llamada.
test('el cierre del día trae cuentas cobradas, productos y totales por moneda', async () => {
    // Se parte de un periodo limpio para que el conteo sea exacto.
    const previo = (await request(baseUrl, '/api/v1/caja/pendiente', { token: tokenAdmin })).json.pendiente;
    if (previo.cobros > 0) {
        await request(baseUrl, '/api/v1/caja/cierre', { method: 'POST', token: tokenAdmin, body: {} });
    }

    const mojito = precio('Mojito');
    const totalDos = Math.round(mojito.precio_usd * 2 * 100) / 100;
    const totalUno = mojito.precio_usd;
    const enCop = Math.round(totalUno * tasas.COP);

    await cobrarMesa(mesaId('7'), [{ producto_id: mojito.id, cantidad: 2 }], {
        moneda: 'USD', monto_recibido: totalDos, metodo: 'efectivo',
    });
    await cobrarMesa(mesaId('8'), [{ producto_id: mojito.id, cantidad: 1 }], {
        moneda: 'COP', monto_recibido: enCop, metodo: 'tarjeta',
    });

    const cierre = await request(baseUrl, '/api/v1/caja/cierre', {
        method: 'POST', token: tokenAdmin, body: {},
    });
    assert.equal(cierre.status, 201);
    const c = cierre.json.cierre;

    // Cuentas cobradas: una fila por cuenta, con su mesa y su mesero
    assert.equal(c.cuentas.length, 2, 'una fila por cuenta cobrada');
    assert.deepEqual(c.cuentas.map((x) => String(x.mesa_numero)).sort(), ['7', '8']);
    assert.ok(c.cuentas.every((x) => x.total_usd > 0), 'cada cuenta trae su total');
    assert.ok(c.cuentas.every((x) => x.ultimo_cobro_en), 'y la hora del último cobro');

    // Productos vendidos: se suman las cantidades del periodo
    const moj = c.productos.find((p) => p.nombre === 'Mojito');
    assert.ok(moj, 'el cierre lista el producto vendido');
    assert.equal(moj.cantidad, 3, '2 + 1 unidades');
    assert.equal(moj.total_usd, Math.round((totalDos + totalUno) * 100) / 100);

    // Totales recibidos por moneda (lo que físicamente entró en cada una)
    assert.equal(c.total_por_moneda.USD, totalDos);
    assert.equal(c.total_por_moneda.COP, enCop);

    // El POST ya trae el detalle: la tablet imprime sin pedirlo otra vez
    const detalle = await request(baseUrl, `/api/v1/caja/cierres/${c.id}`, { token: tokenAdmin });
    assert.equal(detalle.status, 200);
    assert.equal(detalle.json.cierre.cuentas.length, 2);
    assert.deepEqual(detalle.json.cierre.productos, c.productos);
    assert.deepEqual(detalle.json.cierre.total_por_moneda, c.total_por_moneda);
    assert.ok(detalle.json.cierre.usuario, 'guarda quién cerró la caja');
});
