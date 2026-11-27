// ============================================================
//  test/precios-pesos.test.js — el menú y las cuentas en PESOS
//
//  Lo que estas pruebas defienden:
//    · el precio del menú se define en pesos y NO se mueve cuando
//      cambia la tasa del día (el dólar es solo una vista);
//    · la cuenta se cobra en pesos exactos, aunque la tasa sea
//      «quebrada» (26.000 COP con tasa 4.150 no son 6,50 redondos);
//    · los abonos parciales dejan el saldo en pesos exacto.
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');
const db = require('../src/config/db');
const tasaModel = require('../src/models/tasaModel');

let server, baseUrl, token;
let categoriaId;
let contador = 0;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    token = login.json.token;
    categoriaId = db.prepare('SELECT id FROM categorias ORDER BY posicion LIMIT 1').get().id;
});

after(async () => {
    db.prepare("DELETE FROM productos WHERE nombre LIKE 'ZZ %'").run();
    await server.close();
});

// Crea un producto de prueba (para no depender de los precios del seed)
async function crearPrecio(precioCop, extra = {}) {
    contador += 1;
    const r = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token,
        body: {
            nombre: `ZZ Pesos ${contador}`,
            precio_cop: precioCop,
            categoria_id: categoriaId,
            ...extra,
        },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.producto;
}

async function abrirMesa(numero = '1') {
    const mesa = db.prepare('SELECT id FROM mesas WHERE numero = ?').get(numero);
    const r = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', token, body: { mesa_id: mesa.id },
    });
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.json));
    return r.json.orden.id;
}

async function agregar(ordenId, productoId, cantidad = 1) {
    const r = await request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', token, body: { items: [{ producto_id: productoId, cantidad }] },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.orden;
}

// ─── El precio del menú ─────────────────────────────────────

test('el menú del seed quedó convertido a pesos (una sola vez)', async () => {
    // El seed trae precios en dólares de demostración (Mojito = 6.00 USD);
    // la migración los convierte con la tasa del día (4.000) y a partir de
    // ahí el precio es en pesos.
    const mojito = db.prepare("SELECT precio_cop, precio_usd FROM productos WHERE nombre = 'Mojito'").get();
    assert.equal(mojito.precio_cop, 24000, 'Mojito: 6,00 USD × 4.000 = 24.000 COP');
    // La vista en dólares se sigue calculando al leer
    const r = await request(baseUrl, '/api/v1/productos', { token });
    const enApi = r.json.productos.find((p) => p.nombre === 'Mojito');
    assert.equal(enApi.precio_cop, 24000);
    assert.equal(enApi.precio_usd, 6);
});

test('un producto se crea en pesos y acepta los miles escritos a mano', async () => {
    const producto = await crearPrecio(26000);
    assert.equal(producto.precio_cop, 26000, 'se guarda en pesos, tal cual');
    // 26.000 COP con la tasa del día (4.000) son 6,50 USD: es la vista
    assert.equal(producto.precio_usd, 6.5);

    const conPuntos = await crearPrecio('26.000');
    assert.equal(conPuntos.precio_cop, 26000, '«26.000» se entiende como 26.000 pesos');
});

test('el precio en pesos NO se mueve cuando cambia la tasa del día', async () => {
    const producto = await crearPrecio(26000);

    // El día siguiente la tasa sube: 1 USD = 4.150 COP
    tasaModel.upsertTasa({ moneda: 'COP', tasa: 4150 });

    const r = await request(baseUrl, '/api/v1/productos', { token });
    const enApi = r.json.productos.find((p) => p.id === producto.id);
    assert.equal(enApi.precio_cop, 26000, 'el precio del menú sigue siendo 26.000');
    assert.equal(Math.round(enApi.precio_usd * 4150), 26000, 'la vista en USD es la que se recalcula');
    // Ni siquiera con un redondeo se pierde un peso en el menú
    assert.notEqual(enApi.precio_cop, 26021, '26.000 no debe volverse 26.021');

    tasaModel.upsertTasa({ moneda: 'COP', tasa: 4000 });
});

// ─── La cuenta y el cobro en pesos ──────────────────────────

test('la cuenta en pesos cierra exacta con una tasa quebrada', async () => {
    tasaModel.upsertTasa({ moneda: 'COP', tasa: 4150 }); // 26.000 / 4.150 = 6,265060…
    const producto = await crearPrecio(26000);
    const ordenId = await abrirMesa();

    const agregada = await agregar(ordenId, producto.id);
    assert.equal(agregada.totales.total_cop, 26000, 'el total de la cuenta es el precio en pesos');

    const detalle = await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token });
    const cuenta = detalle.json.orden.cuenta;
    assert.equal(cuenta.saldo_cop, 26000);
    assert.equal(cuenta.saldo_por_moneda.COP, 26000, 'el saldo en COP no arrastra el redondeo del dólar');

    // El cajero teclea exactamente lo que ve y la cuenta cierra
    const pago = await request(baseUrl, `/api/v1/ordenes/${ordenId}/pagar`, {
        method: 'POST', token, body: { moneda: 'COP', monto_recibido: 26000 },
    });
    assert.equal(pago.status, 200, JSON.stringify(pago.json));
    assert.equal(pago.json.vuelto_info.cubre, true);
    assert.equal(pago.json.vuelto_info.faltante, 0, 'no debe pedir 20 pesos «fantasma»');
    assert.equal(pago.json.pago.monto_cop, 26000, 'el abono queda registrado en pesos exactos');
    assert.equal(pago.json.cuenta.saldo_cop, 0);
    assert.equal(pago.json.cuenta.saldo_por_moneda.COP, 0);
    assert.equal(pago.json.totales.total_cop, 26000);

    tasaModel.upsertTasa({ moneda: 'COP', tasa: 4000 });
});

test('los abonos parciales dejan el saldo exacto en pesos', async () => {
    tasaModel.upsertTasa({ moneda: 'COP', tasa: 4150 });
    const producto = await crearPrecio(26000);
    const ordenId = await abrirMesa('2');
    await agregar(ordenId, producto.id, 2); // 52.000 COP

    const abono = await request(baseUrl, `/api/v1/ordenes/${ordenId}/pagar`, {
        method: 'POST', token, body: { moneda: 'COP', monto_recibido: 20000, parcial: true },
    });
    assert.equal(abono.status, 200, JSON.stringify(abono.json));
    assert.equal(abono.json.cuenta.saldo_cop, 32000);
    assert.equal(abono.json.cuenta.saldo_por_moneda.COP, 32000);

    const cierre = await request(baseUrl, `/api/v1/ordenes/${ordenId}/pagar`, {
        method: 'POST', token, body: { moneda: 'COP', monto_recibido: 32000 },
    });
    assert.equal(cierre.status, 200, JSON.stringify(cierre.json));
    assert.equal(cierre.json.orden_estado, 'pagada');
    assert.equal(cierre.json.cuenta.saldo_cop, 0);

    tasaModel.upsertTasa({ moneda: 'COP', tasa: 4000 });
});

test('la factura y el ticket llevan el importe de cada ítem en pesos', async () => {
    const producto = await crearPrecio(26000);
    const ordenId = await abrirMesa('3');
    await agregar(ordenId, producto.id, 2);

    const detalle = await request(baseUrl, `/api/v1/ordenes/${ordenId}`, { token });
    const item = detalle.json.orden.items[0];
    assert.equal(item.precio_unitario_cop, 26000);
    assert.equal(item.subtotal_cop, 52000);
    assert.equal(detalle.json.orden.totales.total_cop, 52000);

    // El ticket que arma el backend (comanda/factura) también va en pesos
    const comanda = await request(baseUrl, '/api/v1/impresion/comanda', {
        method: 'POST', token, body: { orden_id: ordenId, items: [{ producto_id: producto.id, cantidad: 2 }] },
    });
    assert.equal(comanda.status, 200, JSON.stringify(comanda.json));
    const ticket = comanda.json.tickets[0];
    assert.equal(ticket.items[0].subtotal_cop, 52000);
    assert.match(ticket.texto, /52000 COP/);
});
