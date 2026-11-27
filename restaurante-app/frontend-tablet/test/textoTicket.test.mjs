// ============================================================
//  test/textoTicket.test.mjs — la comanda va sin tildes
//
//  Gemelo de lo que se prueba en el backend (test/impresion.test.js): las
//  térmicas del local no están en CP850 y sacan las tildes como símbolos
//  raros en el papel de cocina.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import { sinAcentos, limpiarComanda } from '../src/utils/textoTicket.mjs';

test('sinAcentos: tildes, eñe y diéresis fuera', () => {
    assert.equal(sinAcentos('Blue Océan'), 'Blue Ocean');
    assert.equal(sinAcentos('Piña Colada'), 'Pina Colada');
    assert.equal(sinAcentos('Jalapeño'), 'Jalapeno');
    assert.equal(sinAcentos('Pingüino'), 'Pinguino');
    assert.equal(sinAcentos('SÁBADO'), 'SABADO');
    assert.equal(sinAcentos('Término medio'), 'Termino medio');
    assert.equal(sinAcentos('¿Sin hielo?'), '?Sin hielo?');
});

test('sinAcentos: los signos tipográficos se vuelven ASCII', () => {
    assert.equal(sinAcentos('COMANDA — BAR'), 'COMANDA - BAR');
    assert.equal(sinAcentos('Mesa 1 · Interior'), 'Mesa 1 - Interior');
    assert.equal(sinAcentos('«Especial»'), '"Especial"');
    assert.equal(sinAcentos('jamón “extra”'), 'jamon "extra"');
    assert.equal(sinAcentos('espera…'), 'espera...');
    assert.equal(sinAcentos('sin\u00a0sal'), 'sin sal');
});

test('sinAcentos: nada fuera de ASCII sobrevive, y lo raro se marca', () => {
    assert.equal(sinAcentos('Mojito 🍹'), 'Mojito ?');
    assert.equal(sinAcentos('Привет'), '??????');
    // Sólo ASCII imprimible: es lo que la térmica imprime sin sorpresas.
    for (const texto of ['Cócteles de la casa', 'Jalapeño · 80 mm — 2×']) {
        assert.match(sinAcentos(texto), /^[\x20-\x7e]*$/);
    }
});

test('sinAcentos: respeta saltos de línea y no rompe con vacíos', () => {
    assert.equal(sinAcentos('línea 1\nlínea 2'), 'linea 1\nlinea 2');
    assert.equal(sinAcentos(''), '');
    assert.equal(sinAcentos(null), null);
    assert.equal(sinAcentos(undefined), undefined);
    assert.equal(sinAcentos(42), '42');
});

test('limpiarComanda: título, área, nombres y notas; lo demás igual', () => {
    const ticket = {
        destino: 'bar',
        titulo: 'COMANDA — BAR',
        orden_id: 122,
        mesa_numero: '8',
        area_nombre: 'Jardín',
        creado_en: '2026-09-27 12:55',
        items: [
            { producto_id: 7, cantidad: 2, nombre: 'Blue Océan', notas: 'sin azúcar · bien frío', subtotal_cop: 44800, subtotal_usd: 14 },
            { producto_id: 9, cantidad: 1, nombre: 'Piña Colada', notas: null, subtotal_cop: 16000, subtotal_usd: 5 },
        ],
        subtotal_cop: 60800,
        subtotal_usd: 19,
    };

    const limpio = limpiarComanda(ticket);

    assert.equal(limpio.titulo, 'COMANDA - BAR');
    assert.equal(limpio.area_nombre, 'Jardin');
    assert.deepEqual(limpio.items.map((i) => i.nombre), ['Blue Ocean', 'Pina Colada']);
    assert.equal(limpio.items[0].notas, 'sin azucar - bien frio');
    assert.equal(limpio.items[1].notas, null);
    // Los números y las fechas no se tocan, y el original tampoco.
    assert.equal(limpio.subtotal_cop, 60800);
    assert.equal(limpio.creado_en, '2026-09-27 12:55');
    assert.equal(limpio.items[0].producto_id, 7);
    assert.equal(ticket.items[0].nombre, 'Blue Océan');
    assert.equal(limpiarComanda(null), null);
});

test('el título de la comanda ya no lleva guión largo', async () => {
    const { TITULOS_AREA } = await import('../src/utils/colaImpresion.mjs');
    for (const titulo of Object.values(TITULOS_AREA)) {
        assert.match(titulo, /^[\x20-\x7e]+$/);
        assert.ok(titulo.startsWith('COMANDA'));
    }
});
