// ============================================================
//  test/impresion.test.js — separación de comanda por impresora
//  Tickets BAR (bebidas/cocteles) vs PARRILLA (comidas).
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request, idProducto } = require('./helpers');
const db = require('../src/config/db');
const ticketService = require('../src/services/ticketService');
const { sinAcentos, limpiarComanda } = require('../src/utils/textoTicket');

let server, baseUrl;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
});

after(async () => {
    await server.close();
});

async function login() {
    const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    return r.json.token;
}

// Abre una cuenta (en la mesa indicada) y agrega ítems
async function prepararCuenta(items, mesaId = 3) {
    const token = await login();
    const abrir = await request(baseUrl, '/api/v1/ordenes', {
        method: 'POST', body: { mesa_id: mesaId }, token,
    });
    const ordenId = abrir.json.orden.id;
    const agregar = await request(baseUrl, `/api/v1/ordenes/${ordenId}/items`, {
        method: 'POST', body: { items }, token,
    });
    assert.equal(agregar.status, 201);
    return { token, ordenId };
}

const ITEMS_MIXTOS = [
    { producto_id: idProducto('Mojito'), cantidad: 2 },                 // → bar
    { producto_id: idProducto('Coca-Cola 350ml (Lata)'), cantidad: 1 }, // → bar
    { producto_id: idProducto('Parrilla Mixta'), cantidad: 1 },         // → parrilla
];

test('sin token JWT no se generan tickets', async () => {
    const r = await request(baseUrl, '/api/v1/impresion/comanda', {
        method: 'POST', body: { orden_id: 1 },
    });
    assert.equal(r.status, 401);
});

test('POST /impresion/comanda separa la comanda en tickets bar y parrilla', async () => {
    const { token, ordenId } = await prepararCuenta(ITEMS_MIXTOS);

    const r = await request(baseUrl, '/api/v1/impresion/comanda', {
        method: 'POST', body: { orden_id: ordenId }, token,
    });
    assert.equal(r.status, 200);
    const { tickets } = r.json;

    const destinos = tickets.map((t) => t.destino).sort();
    assert.deepEqual(destinos, ['bar', 'parrilla']);

    const bar = tickets.find((t) => t.destino === 'bar');
    const parrilla = tickets.find((t) => t.destino === 'parrilla');

    // BAR: solo bebidas (2×Mojito + Coca-Cola = 13.50 USD)
    assert.equal(bar.items.length, 2);
    assert.deepEqual(
        bar.items.map((i) => i.nombre),
        ['Mojito', 'Coca-Cola 350ml (Lata)']
    );
    assert.equal(bar.subtotal_usd, 13.5);

    // PARRILLA: solo comidas (Parrilla Mixta = 12.00 USD)
    assert.equal(parrilla.items.length, 1);
    assert.equal(parrilla.items[0].nombre, 'Parrilla Mixta');
    assert.equal(parrilla.subtotal_usd, 12.0);

    // Ambos tickets conocen la mesa y el total de la cuenta
    for (const t of tickets) {
        assert.equal(t.orden_id, ordenId);
        assert.equal(t.mesa_numero, '3');
        assert.equal(t.total_usd, 25.5);
        assert.match(t.titulo, /COMANDA/);
        assert.match(t.texto, /Mesa: 3/);
    }
    assert.match(bar.texto, /Mojito/);
    assert.match(parrilla.texto, /Parrilla Mixta/);

    // EL PESO ES LA MONEDA QUE SE IMPRIME: los importes por ítem tienen que
    // salir en COP, no en cero. (Regresión: `detalleConImpresora` no traía
    // `subtotal_cop` y el papel salía con «2x Mojito .... 0 COP».)
    const precioCop = (nombre) => db.prepare('SELECT precio_cop FROM productos WHERE id = ?')
        .get(idProducto(nombre)).precio_cop;

    assert.equal(bar.items[0].subtotal_cop, precioCop('Mojito') * 2);
    assert.equal(bar.items[1].subtotal_cop, precioCop('Coca-Cola 350ml (Lata)'));
    assert.equal(bar.subtotal_cop, precioCop('Mojito') * 2 + precioCop('Coca-Cola 350ml (Lata)'));
    assert.equal(parrilla.items[0].subtotal_cop, precioCop('Parrilla Mixta'));
    assert.ok(bar.subtotal_cop > 0 && parrilla.subtotal_cop > 0, 'los subtotales en pesos no pueden ser 0');

    assert.doesNotMatch(bar.texto, /\b0 COP/, 'el texto del papel no puede mostrar importes en cero');
    assert.match(bar.texto, new RegExp(`${bar.subtotal_cop} COP`));
});

test('con items nuevos se imprimen SOLO esos ítems (comanda recién enviada)', async () => {
    const { token, ordenId } = await prepararCuenta([{ producto_id: idProducto('Mojito'), cantidad: 1 }], 4);

    const r = await request(baseUrl, '/api/v1/impresion/comanda', {
        method: 'POST',
        body: {
            orden_id: ordenId,
            items: [{ producto_id: idProducto('Parrilla Mixta'), cantidad: 1, notas: 'Sin guarnición' }],
        },
        token,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.tickets.length, 1, 'solo parrilla: bebidas ya impresas antes');
    const t = r.json.tickets[0];
    assert.equal(t.destino, 'parrilla');
    assert.equal(t.items.length, 1);
    assert.equal(t.items[0].nombre, 'Parrilla Mixta');
    // La nota sale sin tilde: la comanda se imprime en ASCII (utils/textoTicket).
    assert.equal(t.items[0].notas, 'Sin guarnicion');
    assert.match(t.texto, /NOTA: Sin guarnicion/);
});

test('una comanda solo de bebidas NO genera ticket de parrilla', async () => {
    const { token, ordenId } = await prepararCuenta([{ producto_id: idProducto('Agua Mineral'), cantidad: 1 }], 5);

    const r = await request(baseUrl, '/api/v1/impresion/comanda', {
        method: 'POST', body: { orden_id: ordenId }, token,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.tickets.length, 1);
    assert.equal(r.json.tickets[0].destino, 'bar');
    assert.equal(r.json.tickets[0].items[0].nombre, 'Agua Mineral');
});

test('una categoría con impresora=ambas sale en los dos tickets', async () => {
    // Categoría de prueba: productos que se preparan en ambas estaciones
    db.prepare('INSERT INTO categorias (nombre, impresora, posicion) VALUES (?, ?, ?)')
        .run('Extras', 'ambas', 99);
    const cat = db.prepare('SELECT id FROM categorias WHERE nombre = ?').get('Extras');
    const r = db.prepare(
        'INSERT INTO productos (categoria_id, nombre, descripcion, precio_usd) VALUES (?, ?, ?, ?)'
    ).run(cat.id, 'Papas Fritas', 'Para compartir', 3.0);
    const productoId = r.lastInsertRowid;

    const { token, ordenId } = await prepararCuenta([{ producto_id: productoId, cantidad: 1 }], 6);
    const tickets = (await request(baseUrl, '/api/v1/impresion/comanda', {
        method: 'POST', body: { orden_id: ordenId }, token,
    })).json.tickets;

    assert.equal(tickets.length, 2);
    for (const t of tickets) {
        assert.deepEqual(t.items.map((i) => i.nombre), ['Papas Fritas']);
    }
});

test('GET /autopedido/mesa resuelve la mesa por token o por id/número', async () => {
    // La mesa se resuelve por número: los ids cambian si el salón cambia.
    const mesa = db.prepare("SELECT id, token_qr FROM mesas WHERE numero = '3'").get();

    const ok = await request(baseUrl, `/api/v1/autopedido/mesa?token=${mesa.token_qr}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.mesa.id, mesa.id);
    assert.equal(ok.json.mesa.numero, '3');
    assert.ok(ok.json.mesa.area_nombre);

    // El token del QR ya no se valida: con mesa_id/número la mesa entra
    // aunque el token sea basura o no exista.
    const porId = await request(baseUrl, `/api/v1/autopedido/mesa?token=no-valido&mesa_id=${mesa.id}`);
    assert.equal(porId.status, 200);
    assert.equal(porId.json.mesa.id, mesa.id);

    const porNumero = await request(baseUrl, "/api/v1/autopedido/mesa?numero=3&token=" + 'b'.repeat(32));
    assert.equal(porNumero.status, 200);
    assert.equal(porNumero.json.mesa.numero, '3');

    // Sin mesa_id ni número, el token es la única vía: si no existe, 404.
    const inexistente = await request(baseUrl, `/api/v1/autopedido/mesa?token=${'b'.repeat(32)}`);
    assert.equal(inexistente.status, 404);
});

test('ticketService.separarComanda: unit — impresora nula cae a bar y subtotales redondean', () => {
    const orden = { id: 9, mesa_numero: '7', area_nombre: 'Jardín', total_usd: 3.3333 };
    const detalle = [
        { producto_id: 1, nombre_producto: 'X', cantidad: 1, notas: null, subtotal_usd: 1.11111, impresora: null },
        { producto_id: 2, nombre_producto: 'Y', cantidad: 2, notas: 's', subtotal_usd: 2.22222, impresora: 'parrilla' },
    ];
    const tickets = ticketService.separarComanda({ orden, detalle });
    assert.equal(tickets.length, 2);
    const bar = tickets.find((t) => t.destino === 'bar');
    assert.equal(bar.items[0].nombre, 'X');
    assert.equal(bar.subtotal_usd, 1.11);
    assert.equal(tickets.find((t) => t.destino === 'parrilla').subtotal_usd, 2.22);
    assert.match(tickets[0].texto, /1\.11 USD/);
});

// ─── La comanda va SIN tildes (2026-09-27) ───────────────────
// Las térmicas JAL-1258 del local no están en CP850 y sacaban las tildes y
// la eñe como símbolos raros en el papel de cocina. La comanda es un papel
// de trabajo: se imprime en ASCII puro. La FACTURA del cliente NO se toca.
test('ticketService: la comanda sale sin tildes ni signos tipográficos', () => {
    const orden = { id: 122, mesa_numero: '8', area_nombre: 'Jardín', total_usd: 19 };
    const detalle = [
        { producto_id: 1, nombre_producto: 'Blue Océan', cantidad: 2, notas: 'sin azúcar · bien frío', subtotal_usd: 14, impresora: 'bar' },
        { producto_id: 2, nombre_producto: 'Piña Colada', cantidad: 1, notas: null, subtotal_usd: 5, impresora: 'bar' },
    ];

    const [bar] = ticketService.separarComanda({ orden, detalle });

    assert.equal(bar.titulo, 'COMANDA - BAR');
    assert.equal(bar.area_nombre, 'Jardin');
    assert.deepEqual(bar.items.map((i) => i.nombre), ['Blue Ocean', 'Pina Colada']);
    assert.equal(bar.items[0].notas, 'sin azucar - bien frio');
    assert.equal(bar.items[1].notas, null);
    // Lo que se imprime y la vista previa dicen lo mismo.
    assert.match(bar.texto, /Blue Ocean/);
    assert.doesNotMatch(bar.texto, /[áéíóúüñÁÉÍÓÚÜÑ—–·«»“”]/);
    // Nada del ticket pierde los números ni el id.
    assert.equal(bar.orden_id, 122);
});

test('sinAcentos: tildes, eñe, diéresis y signos raros a ASCII', () => {
    assert.equal(sinAcentos('Blue Océan'), 'Blue Ocean');
    assert.equal(sinAcentos('Piña Colada'), 'Pina Colada');
    assert.equal(sinAcentos('Pingüino'), 'Pinguino');
    assert.equal(sinAcentos('COMANDA — BAR'), 'COMANDA - BAR');
    assert.equal(sinAcentos('Mesa 1 · Interior'), 'Mesa 1 - Interior');
    assert.equal(sinAcentos('espera…'), 'espera...');
    assert.equal(sinAcentos('¿Sin hielo?'), '?Sin hielo?');
    assert.equal(sinAcentos('Mojito 🍹'), 'Mojito ?');
    // Sólo ASCII imprimible (+ los saltos que usa la comanda).
    for (const texto of ['Cócteles de la casa', 'Jalapeño · 80 mm — 2×']) {
        assert.match(sinAcentos(texto), /^[\x20-\x7e]*$/);
    }
    assert.equal(sinAcentos('línea 1\nlínea 2'), 'linea 1\nlinea 2');
    assert.equal(sinAcentos(null), null);
    assert.equal(sinAcentos(42), '42');
});

test('limpiarComanda: no toca el ticket original ni los campos numéricos', () => {
    const ticket = {
        titulo: 'COMANDA — PARRILLA',
        area_nombre: 'Jardín',
        creado_en: '2026-09-27 12:55',
        subtotal_cop: 60800,
        items: [{ producto_id: 7, cantidad: 2, nombre: 'Parrilla Mixta', notas: 'sin sal', subtotal_usd: 12 }],
    };

    const limpio = limpiarComanda(ticket);

    assert.equal(limpio.titulo, 'COMANDA - PARRILLA');
    assert.equal(limpio.area_nombre, 'Jardin');
    assert.equal(limpio.subtotal_cop, 60800);
    assert.equal(limpio.creado_en, '2026-09-27 12:55');
    assert.equal(limpio.items[0].producto_id, 7);
    // El original queda intacto (nadie más lo espera mutado).
    assert.equal(ticket.titulo, 'COMANDA — PARRILLA');
    assert.equal(limpiarComanda(null), null);
});