// ============================================================
//  test/ordenes.test.js — ciclo completo: abrir cuenta, agregar
//  ítems, totales multimoneda, cobro con vuelto y cancelación.
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');
const db = require('../src/config/db');
const userModel = require('../src/models/userModel');
const bcrypt = require('bcryptjs');

let server, baseUrl, tokenAdmin, tokenMesero, tasas;

const precio = (nombre) =>
    db.prepare('SELECT id, precio_usd FROM productos WHERE nombre = ?').get(nombre);

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;

    const loginAdmin = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    tokenAdmin = loginAdmin.json.token;

    userModel.crear({ nombre: 'Mesero Órdenes', pinHash: bcrypt.hashSync('5566', 4), rol: 'mesero' });
    const loginMesero = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '5566' } });
    tokenMesero = loginMesero.json.token;

    // Tasas del día (las del seed; no se hardcodean)
    const t = await request(baseUrl, '/api/v1/tasas', { token: tokenAdmin });
    tasas = Object.fromEntries(t.json.tasas.map((x) => [x.moneda, x.tasa]));
});

after(async () => {
    await server.close();
});

test('abrir cuenta: la mesa sigue libre hasta que se agregue el primer ítem', async () => {
    const r = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenMesero, body: { mesa_id: 1 } });
    assert.equal(r.status, 201);
    assert.equal(r.json.creada, true);
    assert.equal(r.json.orden.estado, 'abierta');
    assert.equal(r.json.orden.totales.total_usd, 0);

    // Comportamiento intencional de ordenController.abrir: la cuenta se crea
    // pero la mesa se marca ocupada recién al agregar el primer ítem (así una
    // cuenta vacía no bloquea la mesa si el mesero se arrepiente).
    const mesa = (await request(baseUrl, '/api/v1/mesas/1', { token: tokenMesero })).json;
    assert.equal(mesa.mesa.estado, 'libre');
    assert.equal(mesa.orden_abierta.id, r.json.orden.id);
});

test('abrir cuenta repetida en la misma mesa devuelve la misma orden (200)', async () => {
    const r = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenAdmin, body: { mesa_id: 1 } });
    assert.equal(r.status, 200);
    assert.equal(r.json.creada, false);
    assert.equal(r.json.orden.id, 1);
});

test('abrir cuenta en mesa inexistente → 404 y mesa inválida → 400', async () => {
    const inexistente = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenAdmin, body: { mesa_id: 999 } });
    assert.equal(inexistente.status, 404);

    const invalida = await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenAdmin, body: { mesa_id: 'abc' } });
    assert.equal(invalida.status, 400);
});

test('agregar ítems calcula total USD y los totales en COP y VES', async () => {
    const mojito = precio('Mojito');   // 6.00
    const margarita = precio('Margarita'); // 7.00

    const r = await request(baseUrl, '/api/v1/ordenes/1/items', {
        method: 'POST',
        token: tokenMesero,
        body: { items: [
            { producto_id: mojito.id, cantidad: 2 },
            { producto_id: margarita.id, cantidad: 1, notas: 'Con hielo' },
        ] },
    });
    assert.equal(r.status, 201);
    const orden = r.json.orden;
    assert.equal(orden.items.length, 2);
    assert.equal(orden.totales.total_usd, 19.0);           // 2×6 + 7
    assert.equal(orden.totales.total_cop, 76000);          // 19 × 4000
    assert.equal(orden.totales.total_ves, 693.5);          // 19 × 36.5
    assert.equal(orden.items[1].notas, 'Con hielo');

    // la mesa queda ocupada y muestra el total acumulado
    const mesa = (await request(baseUrl, '/api/v1/mesas/1', { token: tokenAdmin })).json;
    assert.equal(mesa.mesa.estado, 'ocupada');
    assert.equal(mesa.mesa.total_acumulado_usd, 19.0);
});

test('agregar más ítems acumula sobre el total existente', async () => {
    const coca = precio('Coca-Cola 350ml (Lata)'); // 1.50
    const r = await request(baseUrl, '/api/v1/ordenes/1/items', {
        method: 'POST',
        token: tokenAdmin,
        body: { items: [{ producto_id: coca.id, cantidad: 1 }] },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.orden.totales.total_usd, 20.5);
    assert.equal(r.json.orden.totales.total_ves, 748.25);
});

test('validaciones de ítems: producto inexistente, cantidad 0 y items vacíos', async () => {
    const casos = [
        { items: [{ producto_id: 99999, cantidad: 1 }], espera: /no encontrado/ },
        { items: [{ producto_id: 1, cantidad: 0 }], espera: /entre 1 y 999/ },
        { items: [], espera: /al menos un ítem/ },
        { items: [{ producto_id: 'x', cantidad: 1 }], espera: /producto_id inválido/ },
    ];
    for (const caso of casos) {
        const r = await request(baseUrl, '/api/v1/ordenes/1/items', {
            method: 'POST', token: tokenAdmin, body: { items: caso.items },
        });
        assert.equal(r.status, 400, JSON.stringify(caso.items));
        assert.match(r.json.error.message, caso.espera);
    }
});

test('GET /ordenes/:id y GET /ordenes/abiertas', async () => {
    const detalle = await request(baseUrl, '/api/v1/ordenes/1', { token: tokenAdmin });
    assert.equal(detalle.status, 200);
    assert.equal(detalle.json.orden.items.length, 3);

    const abiertas = await request(baseUrl, '/api/v1/ordenes/abiertas', { token: tokenAdmin });
    assert.equal(abiertas.status, 200);
    assert.ok(abiertas.json.ordenes.some((o) => o.id === 1));
});

test('calculadora de vuelto en VES (endpoint para la tablet)', async () => {
    // total 11.5 USD = 419.75 VES; paga 500 → vuelto 80.25
    const r = await request(baseUrl, '/api/v1/calculadora/vuelto?total_usd=11.5&moneda=VES&monto_recibido=500', { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.json.total_a_pagar, 419.75);
    assert.equal(r.json.vuelto, 80.25);
    assert.equal(r.json.suficiente, true);
    assert.equal(r.json.en_usd.vuelto, 2.2); // 80.25 / 36.5 ≈ 2.2
});

test('calculadora de vuelto en COP', async () => {
    // total 11.5 USD = 46000 COP; paga 50000 → vuelto 4000
    const r = await request(baseUrl, '/api/v1/calculadora/vuelto?total_usd=11.5&moneda=COP&monto_recibido=50000', { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.json.total_a_pagar, 46000);
    assert.equal(r.json.vuelto, 4000);
});

test('calculadora: monto insuficiente devuelve faltante', async () => {
    const r = await request(baseUrl, '/api/v1/calculadora/vuelto?total_usd=11.5&moneda=VES&monto_recibido=100', { token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.json.suficiente, false);
    assert.equal(r.json.faltante, 319.75);
});

test('cobrar la orden en VES: registra pago, vuelto correcto y mesa libre', async () => {
    // Total de la orden: 20.5 USD = 748.25 VES; paga 1000 → vuelto 251.75
    const r = await request(baseUrl, '/api/v1/ordenes/1/pagar', {
        method: 'POST',
        token: tokenMesero,
        body: { moneda: 'VES', monto_recibido: 1000, metodo: 'efectivo' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.pago.moneda, 'VES');
    assert.equal(r.json.pago.monto_total, 748.25);
    assert.equal(r.json.pago.vuelto, 251.75);

    const pagos = db.prepare('SELECT * FROM pagos WHERE orden_id = 1').all();
    assert.equal(pagos.length, 1);
    assert.equal(pagos[0].metodo, 'efectivo');

    const orden = (await request(baseUrl, '/api/v1/ordenes/1', { token: tokenAdmin })).json.orden;
    assert.equal(orden.estado, 'pagada');

    const mesa = (await request(baseUrl, '/api/v1/mesas/1', { token: tokenAdmin })).json;
    assert.equal(mesa.mesa.estado, 'libre');
    assert.equal(mesa.orden_abierta, null);
    assert.equal(mesa.mesa.total_acumulado_usd, 0);
});

test('cobro insuficiente → 400 con el faltante', async () => {
    await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenAdmin, body: { mesa_id: 2 } });
    const mojito = precio('Mojito');
    await request(baseUrl, '/api/v1/ordenes/2/items', {
        method: 'POST', token: tokenAdmin,
        body: { items: [{ producto_id: mojito.id, cantidad: 1 }] }, // 6.00 USD = 219 VES
    });

    const r = await request(baseUrl, '/api/v1/ordenes/2/pagar', {
        method: 'POST', token: tokenAdmin,
        body: { moneda: 'VES', monto_recibido: 50 },
    });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /faltan 169 VES/);
});

test('cobro con moneda inválida o monto 0 → 400', async () => {
    const r1 = await request(baseUrl, '/api/v1/ordenes/2/pagar', {
        method: 'POST', token: tokenAdmin, body: { moneda: 'EUR', monto_recibido: 100 },
    });
    assert.equal(r1.status, 400);

    const r2 = await request(baseUrl, '/api/v1/ordenes/2/pagar', {
        method: 'POST', token: tokenAdmin, body: { moneda: 'USD', monto_recibido: 0 },
    });
    assert.equal(r2.status, 400);
});

test('cobro exacto en USD: vuelto 0 y pago registrado', async () => {
    // La orden 2 tiene 1 Mojito (6.00 USD): paga exacto → vuelto 0
    const r = await request(baseUrl, '/api/v1/ordenes/2/pagar', {
        method: 'POST', token: tokenAdmin,
        body: { moneda: 'USD', monto_recibido: 6 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.pago.vuelto, 0);
    assert.equal(r.json.vuelto_info.vuelto, 0);
});

test('agregar ítems o cobrar una orden cerrada → 400', async () => {
    const items = await request(baseUrl, '/api/v1/ordenes/2/items', {
        method: 'POST', token: tokenAdmin,
        body: { items: [{ producto_id: 1, cantidad: 1 }] },
    });
    assert.equal(items.status, 400);
    assert.match(items.json.error.message, /no está abierta/);

    const pagar = await request(baseUrl, '/api/v1/ordenes/2/pagar', {
        method: 'POST', token: tokenAdmin, body: { moneda: 'USD', monto_recibido: 10 },
    });
    assert.equal(pagar.status, 400);
});

test('cancelar orden: mesa vuelve a libre', async () => {
    await request(baseUrl, '/api/v1/ordenes', { method: 'POST', token: tokenAdmin, body: { mesa_id: 3 } });
    await request(baseUrl, '/api/v1/ordenes/3/items', {
        method: 'POST', token: tokenAdmin,
        body: { items: [{ producto_id: 1, cantidad: 1 }] },
    });

    const r = await request(baseUrl, '/api/v1/ordenes/3/cancelar', { method: 'POST', token: tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.json.mensaje, 'Orden cancelada');

    const mesa = (await request(baseUrl, '/api/v1/mesas/3', { token: tokenAdmin })).json;
    assert.equal(mesa.mesa.estado, 'libre');
});

// ─── Abonos parciales: una cuenta pagada en varias monedas ───
// El cliente puede cancelar una parte en bolívares y el resto en pesos
// o dólares. Cada abono queda registrado y el vuelto solo se entrega
// cuando el pago cierra la cuenta.

const abrirMesa = async (mesaId) => {
    const r = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin, body: { mesa_id: mesaId },
    });
    return r.json.orden.id;
};

const abrirMesaCon = async (mesaId, personas) => {
    const r = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin, body: { mesa_id: mesaId, personas },
    });
    return r.json.orden.id;
};

const agregarItems = (ordenId, items) =>
    request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', token: tokenAdmin, body: { items },
    });

const pagar = (ordenId, body) =>
    request(baseUrl, `/api/v1/ordenes/${ordenId}/pagar`, {
        method: 'POST', token: tokenAdmin, body,
    });

const mesaDe = async (mesaId) =>
    (await request(baseUrl, `/api/v1/mesas/${mesaId}`, { token: tokenAdmin })).json;

test('abono parcial en VES y cierre del saldo en USD', async () => {
    const mojito = precio('Mojito'); // 6.00 USD
    const ordenId = await abrirMesa(4);
    await agregarItems(ordenId, [{ producto_id: mojito.id, cantidad: 2 }]); // 12.00 USD

    // Abona 100 VES = 2.74 USD → la cuenta queda en 9.26 USD y sigue abierta
    const abono = await pagar(ordenId, { moneda: 'VES', monto_recibido: 100, parcial: true });
    assert.equal(abono.status, 200);
    assert.equal(abono.json.orden_estado, 'abierta');
    assert.equal(abono.json.pago.monto_total, 100);   // aplicado en VES
    assert.equal(abono.json.pago.monto_usd, 2.74);
    assert.equal(abono.json.pago.vuelto, 0);
    assert.equal(abono.json.cuenta.saldo_usd, 9.26);
    assert.equal(abono.json.cuenta.abonos.length, 1);

    const mesaOcupada = await mesaDe(4);
    assert.equal(mesaOcupada.mesa.estado, 'ocupada');

    // Cierra el resto en USD: 9.26 exactos, sin vuelto
    const cierre = await pagar(ordenId, { moneda: 'USD', monto_recibido: 9.26, metodo: 'tarjeta' });
    assert.equal(cierre.status, 200);
    assert.equal(cierre.json.orden_estado, 'pagada');
    assert.equal(cierre.json.pago.vuelto, 0);
    assert.equal(cierre.json.cuenta.saldo_usd, 0);

    const pagos = db.prepare('SELECT moneda_pagada, monto_usd FROM pagos WHERE orden_id = ?').all(ordenId);
    assert.equal(pagos.length, 2);
    const sumaUsd = pagos.reduce((acc, p) => acc + p.monto_usd, 0);
    assert.ok(Math.abs(sumaUsd - 12) < 0.01, `abonado ${sumaUsd} ≠ 12 USD`);

    const mesaFinal = await mesaDe(4);
    assert.equal(mesaFinal.mesa.estado, 'libre');
    assert.equal(mesaFinal.orden_abierta, null);
});

test('una cuenta se cobra en tres monedas y el vuelto sale del último pago', async () => {
    const mojito = precio('Mojito'); // 6.00 USD = 24 000 COP = 219 VES
    const ordenId = await abrirMesa(5);
    await agregarItems(ordenId, [{ producto_id: mojito.id, cantidad: 1 }]);

    // 1) 10 000 COP = 2.50 USD → resta 3.50
    const p1 = await pagar(ordenId, { moneda: 'COP', monto_recibido: 10000, parcial: true });
    assert.equal(p1.json.cuenta.saldo_usd, 3.5);

    // 2) 91.25 VES = 2.50 USD → resta 1.00
    const p2 = await pagar(ordenId, { moneda: 'VES', monto_recibido: 91.25, parcial: true });
    assert.equal(p2.json.cuenta.saldo_usd, 1);
    assert.equal(p2.json.cuenta.abonos.length, 2);

    // 3) 2 USD con saldo de 1 USD → cierra con 1 USD de vuelto
    const p3 = await pagar(ordenId, { moneda: 'USD', monto_recibido: 2 });
    assert.equal(p3.status, 200);
    assert.equal(p3.json.orden_estado, 'pagada');
    assert.equal(p3.json.pago.monto_total, 1);
    assert.equal(p3.json.pago.vuelto, 1);
    assert.equal(p3.json.cuenta.saldo_usd, 0);

    const pagos = db.prepare('SELECT * FROM pagos WHERE orden_id = ? ORDER BY id').all(ordenId);
    assert.equal(pagos.length, 3);
    assert.match(p3.json.mensaje, /Orden pagada/);
});

test('abono parcial sin saldo suficiente sigue rechazándose sin `parcial`', async () => {
    const mojito = precio('Mojito');
    const ordenId = await abrirMesa(6);
    await agregarItems(ordenId, [{ producto_id: mojito.id, cantidad: 1 }]); // 6 USD = 219 VES

    const r = await pagar(ordenId, { moneda: 'VES', monto_recibido: 100 });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /faltan 119 VES/);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM pagos WHERE orden_id = ?').get(ordenId).c, 0);
});

test('abono demasiado pequeño (redondea a 0 USD) → 400', async () => {
    const mojito = precio('Mojito');
    const ordenId = await abrirMesa(7);
    await agregarItems(ordenId, [{ producto_id: mojito.id, cantidad: 1 }]);

    const r = await pagar(ordenId, { moneda: 'VES', monto_recibido: 0.02, parcial: true });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /demasiado bajo/);
});

// ─── Dividir la cuenta entre los comensales ──────────────────
// Al abrir la mesa se elige cuántas personas son; esa cantidad divide la
// cuenta en partes iguales y cada persona puede pagar su parte en la
// moneda que quiera.

test('dividir la cuenta entre 3 personas: cada una paga su cuota', async () => {
    const mojito = precio('Mojito'); // 6.00 USD
    const ordenId = await abrirMesaCon(9, 3);
    await agregarItems(ordenId, [{ producto_id: mojito.id, cantidad: 2 }]); // 12.00 USD

    // 12 USD entre 3 → cuota de 4.00 USD
    const detalle = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(detalle.personas, 3);
    assert.equal(detalle.cuenta.reparto.personas, 3);
    assert.equal(detalle.cuenta.reparto.cuota_usd, 4);
    assert.equal(detalle.cuenta.reparto.pagadas, 0);
    assert.equal(detalle.cuenta.reparto.pendientes, 3);
    assert.deepEqual(
        detalle.cuenta.reparto.por_persona.map((p) => p.pendiente_usd),
        [4, 4, 4]
    );

    // Persona 1 en USD, persona 2 en bolívares (su cuota de 4 USD), persona 3 cierra
    const cuotaEnVes = Math.round(4 * tasas.VES);
    const p1 = await pagar(ordenId, { moneda: 'USD', monto_recibido: 4, parcial: true, persona: 1 });
    assert.equal(p1.status, 200);
    assert.equal(p1.json.pago.persona, 1);
    assert.equal(p1.json.orden_estado, 'abierta');
    assert.equal(p1.json.cuenta.reparto.pagadas, 1);
    assert.equal(p1.json.cuenta.reparto.por_persona[0].pagada, true);

    const p2 = await pagar(ordenId, { moneda: 'VES', monto_recibido: cuotaEnVes, parcial: true, persona: 2 });
    assert.equal(p2.json.cuenta.saldo_usd, 4);
    assert.equal(p2.json.cuenta.reparto.pagadas, 2);

    const p3 = await pagar(ordenId, { moneda: 'USD', monto_recibido: 4, persona: 3 });
    assert.equal(p3.status, 200);
    assert.equal(p3.json.orden_estado, 'pagada');
    assert.equal(p3.json.cuenta.saldo_usd, 0);
    assert.equal(p3.json.cuenta.reparto.pendientes, 0);

    const personas = db.prepare('SELECT persona FROM pagos WHERE orden_id = ? ORDER BY id').all(ordenId)
        .map((p) => p.persona);
    assert.deepEqual(personas, [1, 2, 3]);

    const mesa = await mesaDe(9);
    assert.equal(mesa.mesa.estado, 'libre');
});

test('división con centavos: la última persona cierra la cuenta exacta', async () => {
    const mojito = precio('Mojito');      // 6.00
    const margarita = precio('Margarita'); // 7.00 → total 13.00 entre 3 = 4.33…
    const ordenId = await abrirMesaCon(10, 3);
    await agregarItems(ordenId, [
        { producto_id: mojito.id, cantidad: 1 },
        { producto_id: margarita.id, cantidad: 1 },
    ]);

    const inicio = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(inicio.cuenta.reparto.cuota_usd, 4.33);
    // La última debe llevarse el resto (4.34) para no dejar un centavo colgando
    assert.deepEqual(
        inicio.cuenta.reparto.por_persona.map((p) => p.pendiente_usd),
        [4.33, 4.33, 4.34]
    );

    await pagar(ordenId, { moneda: 'USD', monto_recibido: 4.33, parcial: true, persona: 1 });
    await pagar(ordenId, { moneda: 'USD', monto_recibido: 4.33, parcial: true, persona: 2 });

    const ultimo = await pagar(ordenId, { moneda: 'USD', monto_recibido: 4.34, persona: 3 });
    assert.equal(ultimo.json.orden_estado, 'pagada');
    assert.equal(ultimo.json.cuenta.saldo_usd, 0);
});

test('dividir por lo PEDIDO: cada persona paga lo suyo, no partes iguales', async () => {
    const mojito = precio('Mojito');       // 6.00 USD
    const margarita = precio('Margarita'); // 7.00 USD
    const ordenId = await abrirMesaCon(1, 2);
    await agregarItems(ordenId, [
        { producto_id: mojito.id, cantidad: 1, persona: 1 },
        { producto_id: margarita.id, cantidad: 1, persona: 2 },
    ]);

    const detalle = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(detalle.cuenta.reparto.por_cargo, true, 'el reparto usa lo pedido');
    assert.deepEqual(
        detalle.cuenta.reparto.por_persona.map((p) => p.cuota_usd),
        [6, 7]
    );
    assert.deepEqual(
        detalle.cuenta.reparto.por_persona.map((p) => p.pendiente_usd),
        [6, 7]
    );
    // La persona 1 paga solo su mojito y queda "pagada"
    const p1 = await pagar(ordenId, { moneda: 'USD', monto_recibido: 6, parcial: true, persona: 1 });
    assert.equal(p1.status, 200);
    assert.equal(p1.json.cuenta.reparto.por_persona[0].pagada, true);
    assert.equal(p1.json.cuenta.reparto.por_persona[1].pendiente_usd, 7);

    await pagar(ordenId, { moneda: 'USD', monto_recibido: 7, persona: 2 });
    const final = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(final.cuenta.saldo_usd, 0);

    // Sin personas en los ítems el reparto sigue siendo en partes iguales
    const igual = await abrirMesaCon(2, 2);
    await agregarItems(igual, [{ producto_id: mojito.id, cantidad: 2 }]);
    const dIgual = (await request(baseUrl, `/api/v1/ordenes/${igual}`, { token: tokenAdmin })).json.orden;
    assert.equal(dIgual.cuenta.reparto.por_cargo, false);
    assert.deepEqual(dIgual.cuenta.reparto.por_persona.map((p) => p.cuota_usd), [6, 6]);
});

test('un ítem sin persona se reparte a medias entre los comensales', async () => {
    const mojito = precio('Mojito'); // 6.00 USD
    const ordenId = await abrirMesaCon(3, 2);
    await agregarItems(ordenId, [
        { producto_id: mojito.id, cantidad: 1, persona: 1 }, // 6 → persona 1
        { producto_id: mojito.id, cantidad: 2 },             // 12 compartido → 6 y 6
    ]);
    const detalle = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(detalle.cuenta.reparto.por_cargo, true);
    assert.deepEqual(detalle.cuenta.reparto.por_persona.map((p) => p.cuota_usd), [12, 6]);
});

test('división: persona fuera de rango → 400 y personas inválidas al abrir → 400', async () => {
    const invalida = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin, body: { mesa_id: 9, personas: 0 },
    });
    assert.equal(invalida.status, 400);
    assert.match(invalida.json.error.message, /personas debe ser/);

    // La orden de la mesa 9 ya se pagó: se abre una nueva para probar el rango
    const ordenId = await abrirMesaCon(9, 2);
    const mojito = precio('Mojito');
    await agregarItems(ordenId, [{ producto_id: mojito.id, cantidad: 1 }]);
    const mala = await pagar(ordenId, { moneda: 'USD', monto_recibido: 6, persona: 5 });
    assert.equal(mala.status, 400);
    assert.match(mala.json.error.message, /comensales/);

    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
});

test('cancelar una cuenta con abonos: libera la mesa y conserva el historial', async () => {
    const mojito = precio('Mojito');
    const ordenId = await abrirMesa(8);
    await agregarItems(ordenId, [{ producto_id: mojito.id, cantidad: 1 }]);
    await pagar(ordenId, { moneda: 'VES', monto_recibido: 100, parcial: true });

    const r = await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, {
        method: 'POST', token: tokenAdmin,
    });
    assert.equal(r.status, 200);

    const mesa = await mesaDe(8);
    assert.equal(mesa.mesa.estado, 'libre');
    assert.equal(mesa.mesa.total_acumulado_usd, 0);

    const orden = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(orden.estado, 'cancelada');
    assert.equal(orden.cuenta.abonos.length, 1); // el historial del abono no se borra
});

// ─── Quitar UN ítem de la cuenta ─────────────────────────────
// El caso real: al cobrar, el cliente dice que este plato no lo pidió (o
// que no lo trajeron) y hay que sacarlo de la cuenta sin cancelarla.
const quitarItem = (ordenId, itemId, extra = {}) =>
    request(baseUrl, `/api/v1/ordenes/${ordenId}/items/${itemId}`, {
        method: 'DELETE', token: extra.token ?? tokenAdmin, headers: extra.headers,
    });

// Las mesas 11-14 (barra) son las únicas que las pruebas de arriba no usan:
// reutilizarlas dejaría una cuenta abierta con ítems y los totales de
// abajo saldrían mezclados.
test('quitar un ítem recalcula el total con lo que queda en la cuenta', async () => {
    const ordenId = await abrirMesa(11);
    const mojito = precio('Mojito');           // 6.00
    const margarita = precio('Margarita');     // 7.00
    const r = await agregarItems(ordenId, [
        { producto_id: mojito.id, cantidad: 2 },     // 12.00
        { producto_id: margarita.id, cantidad: 2 },  // 14.00
    ]);
    assert.equal(r.json.orden.totales.total_usd, 26.0);

    const items = r.json.orden.items;
    const quitar = await quitarItem(ordenId, items[1].id);

    assert.equal(quitar.status, 200);
    assert.equal(quitar.json.quitado.nombre, 'Margarita');
    assert.equal(quitar.json.quitado.cantidad, 2);

    const orden = quitar.json.orden;
    assert.equal(orden.items.length, 1);
    assert.equal(orden.items[0].nombre, 'Mojito');
    assert.equal(orden.totales.total_usd, 12.0);          // 26 − 14
    assert.equal(orden.totales.total_cop, 48000);         // 12 × 4000
    assert.equal(orden.totales.total_ves, 438);           // 12 × 36.5

    // La cuenta sigue abierta y la mesa ocupada: quedan ítems.
    const mesa = await mesaDe(11);
    assert.equal(mesa.mesa.estado, 'ocupada');
    assert.equal(mesa.mesa.total_acumulado_usd, 12.0);

    // …y quitarlo otra vez responde 404 (ya no está en la cuenta).
    const repetido = await quitarItem(ordenId, items[1].id);
    assert.equal(repetido.status, 404);

    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
});

test('quitar el ÚLTIMO ítem deja la cuenta abierta y vacía, con la mesa libre', async () => {
    const ordenId = await abrirMesa(12);
    const r = await agregarItems(ordenId, [{ producto_id: precio('Mojito').id, cantidad: 1 }]);
    const item = r.json.orden.items[0];

    const quitar = await quitarItem(ordenId, item.id);
    assert.equal(quitar.status, 200);
    assert.equal(quitar.json.orden.items.length, 0);
    assert.equal(quitar.json.orden.totales.total_usd, 0);
    assert.equal(quitar.json.orden.totales.total_cop, 0);
    assert.equal(quitar.json.orden.estado, 'abierta');

    // La mesa vuelve a estar libre (espejo de cuando se agrega el primer
    // ítem): si no, quedaría "ocupada" con la cuenta en cero.
    const mesa = await mesaDe(12);
    assert.equal(mesa.mesa.estado, 'libre');

    // Y se puede cancelar como cualquier cuenta vacía.
    const cancelar = await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, {
        method: 'POST', token: tokenAdmin,
    });
    assert.equal(cancelar.status, 200);
});

test('quitar un ítem respeta los abonos: el saldo baja con el total', async () => {
    const ordenId = await abrirMesaCon(13, 2);
    const r = await agregarItems(ordenId, [
        { producto_id: precio('Mojito').id, cantidad: 1 },     //  6.00
        { producto_id: precio('Margarita').id, cantidad: 1 },  //  7.00
    ]); // = 13.00
    const margarita = r.json.orden.items.find((i) => i.nombre === 'Margarita');

    await pagar(ordenId, { moneda: 'USD', monto_recibido: 4, parcial: true });
    const antes = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(antes.cuenta.saldo_usd, 9);

    // El cliente devuelve la margarita: el saldo tiene que bajar solo, y el
    // abono que ya pagó sigue contando (4 de los 6 que quedan).
    const quitar = await quitarItem(ordenId, margarita.id);
    assert.equal(quitar.json.orden.totales.total_usd, 6);
    assert.equal(quitar.json.orden.cuenta.pagado_usd, 4);
    assert.equal(quitar.json.orden.cuenta.saldo_usd, 2);

    await pagar(ordenId, { moneda: 'USD', monto_recibido: 2 });
    const mesa = await mesaDe(13);
    assert.equal(mesa.mesa.estado, 'libre');
});

test('una cuenta cobrada o cancelada no acepta que le quiten ítems', async () => {
    const ordenId = await abrirMesa(14);
    const r = await agregarItems(ordenId, [{ producto_id: precio('Mojito').id, cantidad: 1 }]);
    const item = r.json.orden.items[0];

    await pagar(ordenId, { moneda: 'USD', monto_recibido: 6 });
    const cobrada = await quitarItem(ordenId, item.id);
    assert.equal(cobrada.status, 400);
    assert.match(cobrada.json.error.message, /cobrada/i);

    const canceladaId = await abrirMesa(14);
    const r2 = await agregarItems(canceladaId, [{ producto_id: precio('Mojito').id, cantidad: 1 }]);
    await request(baseUrl, `/api/v1/ordenes/${canceladaId}/cancelar`, { method: 'POST', token: tokenAdmin });
    const cancelada = await quitarItem(canceladaId, r2.json.orden.items[0].id);
    assert.equal(cancelada.status, 400);
    assert.match(cancelada.json.error.message, /cancelada/i);
});

test('quitar un ítem también pide el PIN del administrador al mesero', async () => {
    const ordenId = await abrirMesa(11);
    const r = await agregarItems(ordenId, [{ producto_id: precio('Mojito').id, cantidad: 1 }]);
    const item = r.json.orden.items[0];

    // 1) Un mesero sin autorización no puede tocar la cuenta
    const sinPermiso = await quitarItem(ordenId, item.id, { token: tokenMesero });
    assert.equal(sinPermiso.status, 403);
    assert.match(sinPermiso.json.error.message, /PIN del administrador/i);

    // 2) El ítem sigue ahí: la negativa no borró nada
    const orden = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(orden.items.length, 1);

    // 3) Con el PIN del admin entra
    const auth = await request(baseUrl, '/api/v1/auth/autorizacion', {
        method: 'POST', token: tokenMesero, body: { pin: '1234' },
    });
    const conPin = await quitarItem(ordenId, item.id, {
        token: tokenMesero, headers: { 'X-Autorizacion': auth.json.autorizacion },
    });
    assert.equal(conPin.status, 200);
    assert.equal(conPin.json.orden.items.length, 0);
});

// ─── Modificar la orden: el mesero necesita al administrador ─────
test('un mesero solo cancela la cuenta con el PIN del administrador', async () => {
    const ordenId = await abrirMesa(8);
    await agregarItems(ordenId, [{ producto_id: precio('Mojito').id, cantidad: 1 }]);

    // 1) Sin autorización el backend se niega (no basta con estar logueado)
    const sinPermiso = await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, {
        method: 'POST', token: tokenMesero,
    });
    assert.equal(sinPermiso.status, 403);
    assert.match(sinPermiso.json.error.message, /PIN del administrador/i);

    // 2) El PIN de un mesero tampoco autoriza
    const conPinDeMesero = await request(baseUrl, '/api/v1/auth/autorizacion', {
        method: 'POST', token: tokenMesero, body: { pin: '5566' },
    });
    assert.equal(conPinDeMesero.status, 403);

    // 3) Con el PIN del admin obtiene la autorización y ya puede cancelar
    const auth = await request(baseUrl, '/api/v1/auth/autorizacion', {
        method: 'POST', token: tokenMesero, body: { pin: '1234' },
    });
    assert.equal(auth.status, 200);
    assert.ok(auth.json.autorizacion);

    const conAutorizacion = await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, {
        method: 'POST', token: tokenMesero,
        headers: { 'X-Autorizacion': auth.json.autorizacion },
    });
    assert.equal(conAutorizacion.status, 200);

    const mesa = await mesaDe(8);
    assert.equal(mesa.mesa.estado, 'libre');

    // 4) La autorización NO es una sesión de administrador
    const comoSesion = await request(baseUrl, '/api/v1/caja/pendiente', {
        token: auth.json.autorizacion,
    });
    assert.equal(comoSesion.status, 401);
});
// ─── Comensales con nombre ──────────────────────────────────
// El salón puede agregar personas a la cuenta después de abrirla y ponerles
// nombre («Miguel» en vez de «Persona 1»). El nombre viaja con la cuenta:
// lo ve el reparto del cobro y sale en la factura.
const patchPersonas = (ordenId, body) =>
    request(baseUrl, `/api/v1/ordenes/${ordenId}/personas`, {
        method: 'PATCH', token: tokenAdmin, body,
    });

// Una mesa sin cuenta abierta: estos casos necesitan una cuenta propia y no
// pueden depender de en qué mesa haya quedado abierta la prueba anterior.
const mesaLibre = () => db.prepare(`
    SELECT m.id FROM mesas m
    WHERE m.activo = 1 AND NOT EXISTS (
        SELECT 1 FROM ordenes o WHERE o.mesa_id = m.id AND o.estado = 'abierta'
    )
    ORDER BY m.id LIMIT 1
`).get().id;

test('abrir la cuenta con nombres de comensales los guarda y los devuelve', async () => {
    const r = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token: tokenAdmin,
        body: { mesa_id: mesaLibre(), personas: 3, nombres: ['  Ana ', 'Luis   Pérez'] },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.orden.personas, 3);
    // La lista se alinea con los comensales: la persona 3 aún no tiene nombre
    assert.deepEqual(r.json.orden.nombres, ['Ana', 'Luis Pérez']);

    // Y queda igual al volver a pedir la cuenta (no es solo la respuesta)
    const guardada = (await request(baseUrl, `/api/v1/ordenes/${r.json.orden.id}`, { token: tokenAdmin })).json.orden;
    assert.deepEqual(guardada.nombres, ['Ana', 'Luis Pérez']);

    // La lista de cuentas abiertas (lo que ve el mapa de mesas) también lo trae
    const abiertas = (await request(baseUrl, '/api/v1/ordenes/abiertas', { token: tokenAdmin })).json.ordenes;
    const encontrada = abiertas.find((o) => o.id === r.json.orden.id);
    assert.deepEqual(encontrada.nombres, ['Ana', 'Luis Pérez']);
});

test('PATCH personas: agrega una persona más y le pone nombre', async () => {
    const ordenId = await abrirMesaCon(mesaLibre(), 2);
    await agregarItems(ordenId, [
        { producto_id: precio('Mojito').id, cantidad: 1, persona: 1 },
        { producto_id: precio('Margarita').id, cantidad: 1, persona: 2 },
    ]);

    const r = await patchPersonas(ordenId, { personas: 3, nombres: ['Ana', 'Luis', 'Eva'] });
    assert.equal(r.status, 200);
    assert.equal(r.json.orden.personas, 3);
    assert.deepEqual(r.json.orden.nombres, ['Ana', 'Luis', 'Eva']);

    // La persona nueva ya puede pedir lo suyo
    const conItems = await agregarItems(ordenId, [{ producto_id: precio('Mojito').id, cantidad: 1, persona: 3 }]);
    assert.equal(conItems.status, 201);

    const detalle = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(detalle.cuenta.reparto.personas, 3);
    assert.deepEqual(detalle.cuenta.reparto.por_persona.map((p) => p.cuota_usd), [6, 7, 6]);
});

test('PATCH personas: sin `nombres` en el cuerpo se conservan los que había', async () => {
    const ordenId = await abrirMesaCon(mesaLibre(), 2);
    await patchPersonas(ordenId, { nombres: ['Ana', 'Luis'] });

    // Solo se cambia el número de comensales: los nombres siguen ahí
    const r = await patchPersonas(ordenId, { personas: 3 });
    assert.equal(r.status, 200);
    assert.equal(r.json.orden.personas, 3);
    assert.deepEqual(r.json.orden.nombres, ['Ana', 'Luis']);

    // Y con `nombres: null` se borran (vuelven a ser «Persona 1», «Persona 2»)
    const limpio = await patchPersonas(ordenId, { nombres: null });
    assert.equal(limpio.status, 200);
    assert.equal(limpio.json.orden.nombres, null);
    assert.equal(limpio.json.orden.personas, 3);
});

test('PATCH personas: no deja bajar los comensales por debajo de quien ya pidió', async () => {
    const ordenId = await abrirMesaCon(mesaLibre(), 3);
    await agregarItems(ordenId, [{ producto_id: precio('Mojito').id, cantidad: 1, persona: 3 }]);

    const r = await patchPersonas(ordenId, { personas: 2 });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /persona 3/i);
    // La cuenta queda como estaba
    assert.equal((await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden.personas, 3);
});

// ─── Restar unidades de una línea («x2» → «x1») ─────────────
// El caso real de la mesa: el cliente pidió dos y se arrepiente de uno. La
// línea se queda en la cuenta con una unidad menos (no desaparece), con su
// total recalculado; si se le piden más unidades de las que hay, sale entera.
const restarUnidades = (ordenId, itemId, cantidad, extra = {}) =>
    request(baseUrl, `/api/v1/ordenes/${ordenId}/items/${itemId}?cantidad=${cantidad}`, {
        method: 'DELETE', token: extra.token ?? tokenAdmin, headers: extra.headers,
    });

test('restar una unidad deja la línea con una menos y recalcula la cuenta', async () => {
    const beso = precio('Beso de Ángel');        // 7.00 USD = 28.000 COP
    const ordenId = await abrirMesaCon(mesaLibre(), 1);
    const r = await agregarItems(ordenId, [{ producto_id: beso.id, cantidad: 2 }]);
    assert.equal(r.json.orden.totales.total_usd, 14.0);
    const item = r.json.orden.items[0];

    const restar = await restarUnidades(ordenId, item.id, 1);
    assert.equal(restar.status, 200);
    assert.equal(restar.json.quitado.cantidad, 1);     // salió una unidad
    assert.equal(restar.json.quitado.linea, 2);        // la línea tenía dos
    assert.equal(restar.json.quitado.restante, 1);     // y queda con una

    // La línea SIGUE en la cuenta, con el precio unitario que se congeló
    const orden = restar.json.orden;
    assert.equal(orden.items.length, 1);
    assert.equal(orden.items[0].cantidad, 1);
    assert.equal(orden.items[0].subtotal_usd, 7.0);
    assert.equal(orden.items[0].subtotal_cop, 28000);
    assert.equal(orden.totales.total_usd, 7.0);
    assert.equal(orden.totales.total_cop, 28000);
    assert.equal(orden.estado, 'abierta');

    // La mesa sigue ocupada: todavía hay algo pedido
    const mesa = await mesaDe(orden.mesa_id);
    assert.equal(mesa.mesa.estado, 'ocupada');

    // Y con la última unidad la línea sale de la cuenta (mesa libre)
    const ultima = await restarUnidades(ordenId, item.id, 1);
    assert.equal(ultima.json.quitado.restante, 0);
    assert.equal(ultima.json.orden.items.length, 0);
    assert.equal(ultima.json.orden.totales.total_usd, 0);
    assert.equal((await mesaDe(orden.mesa_id)).mesa.estado, 'libre');

    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
});

test('restar más unidades de las que hay quita la línea entera y el saldo baja con el total', async () => {
    const ordenId = await abrirMesaCon(mesaLibre(), 1);
    const r = await agregarItems(ordenId, [
        { producto_id: precio('Mojito').id, cantidad: 2 },      // 12.00
        { producto_id: precio('Margarita').id, cantidad: 1 },   //  7.00
    ]);
    const mojito = r.json.orden.items.find((i) => i.nombre === 'Mojito');
    await pagar(ordenId, { moneda: 'USD', monto_recibido: 5, parcial: true });

    const restar = await restarUnidades(ordenId, mojito.id, 5);
    assert.equal(restar.status, 200);
    assert.equal(restar.json.quitado.cantidad, 2);      // salieron las dos que había
    assert.equal(restar.json.quitado.restante, 0);
    assert.equal(restar.json.orden.items.length, 1);
    assert.equal(restar.json.orden.totales.total_usd, 7.0);
    // El abono que ya pagó sigue contando: saldo 2 de los 7 que quedan
    assert.equal(restar.json.orden.cuenta.pagado_usd, 5);
    assert.equal(restar.json.orden.cuenta.saldo_usd, 2);

    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
});

test('restar unidades respeta el comensal de la línea y su parte del reparto', async () => {
    const ordenId = await abrirMesaCon(mesaLibre(), 2);
    await agregarItems(ordenId, [
        { producto_id: precio('Mojito').id, cantidad: 2, persona: 1 },   // 12.00 a la persona 1
    ]);
    // El reparto se lee de la cuenta (el POST de ítems no lo devuelve)
    const antes = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.deepEqual(antes.cuenta.reparto.por_persona.map((p) => p.pendiente_usd), [12, 0]);

    const restar = await restarUnidades(ordenId, antes.items[0].id, 1);
    assert.equal(restar.json.orden.items[0].persona, 1);
    assert.equal(restar.json.orden.items[0].cantidad, 1);
    assert.deepEqual(restar.json.orden.cuenta.reparto.por_persona.map((p) => p.pendiente_usd), [6, 0]);

    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
});

test('restar unidades valida la cantidad y sigue pidiendo autorización al mesero', async () => {
    const ordenId = await abrirMesaCon(mesaLibre(), 1);
    const r = await agregarItems(ordenId, [{ producto_id: precio('Mojito').id, cantidad: 2 }]);
    const item = r.json.orden.items[0];

    const cero = await restarUnidades(ordenId, item.id, 0);
    assert.equal(cero.status, 400);
    assert.match(cero.json.error.message, /cantidad/);

    const texto = await restarUnidades(ordenId, item.id, 'dos');
    assert.equal(texto.status, 400);

    // La negativa no tocó la cuenta
    const orden = (await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token: tokenAdmin })).json.orden;
    assert.equal(orden.items[0].cantidad, 2);

    // Un mesero tampoco puede restar unidades sin el PIN del administrador
    const sinPermiso = await restarUnidades(ordenId, item.id, 1, { token: tokenMesero });
    assert.equal(sinPermiso.status, 403);
    assert.match(sinPermiso.json.error.message, /PIN del administrador/i);

    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
});

test('PATCH personas: valida el cuerpo y la cuenta abierta', async () => {
    const ordenId = await abrirMesaCon(mesaLibre(), 2);

    const personasMal = await patchPersonas(ordenId, { personas: 0 });
    assert.equal(personasMal.status, 400);
    assert.match(personasMal.json.error.message, /personas debe ser/);

    const nombresMal = await patchPersonas(ordenId, { nombres: 'Ana' });
    assert.equal(nombresMal.status, 400);
    assert.match(nombresMal.json.error.message, /nombres debe ser/);

    const inexistente = await patchPersonas(9999, { personas: 2 });
    assert.equal(inexistente.status, 404);

    // Una cuenta cancelada no acepta cambios
    await request(baseUrl, `/api/v1/ordenes/${ordenId}/cancelar`, { method: 'POST', token: tokenAdmin });
    const cerrada = await patchPersonas(ordenId, { personas: 3 });
    assert.equal(cerrada.status, 400);
    assert.match(cerrada.json.error.message, /no está abierta/);
});
