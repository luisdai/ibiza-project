// ============================================================
//  test/mesaQr.test.js — la mesa provisional y cuándo seguir sin servidor
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    esFalloDeConexion, etiquetaMesa, identificacionPedido, mesaDesdeQr, numeroMesa,
} from '../src/utils/mesaQr.js';

// ─── ¿Se arregla esperando o hay que revisar el QR? ──────────
test('esFalloDeConexion: red y túnel caído sí; 404 de la mesa NO', () => {
    assert.equal(esFalloDeConexion('CONEXION'), true);
    assert.equal(esFalloDeConexion('conexion'), true);   // mayúsculas da igual
    assert.equal(esFalloDeConexion('CONFIG'), true);     // API sin configurar
    assert.equal(esFalloDeConexion('MESA'), false);      // el servidor contestó
    assert.equal(esFalloDeConexion('API'), false);
    assert.equal(esFalloDeConexion(undefined), false);
});

test('esFalloDeConexion: un 5xx del túnel también cuenta', () => {
    // Cloudflare devuelve 502/1033 con la laptop apagada: el código puede
    // llegar como 'API' pero el estado delata que el servidor no está.
    assert.equal(esFalloDeConexion('API', 502), true);
    assert.equal(esFalloDeConexion('API', 504), true);
    assert.equal(esFalloDeConexion('MESA', 404), false);
    assert.equal(esFalloDeConexion('API', 400), false);
});

// ─── Mesa provisional desde la URL ───────────────────────────
test('mesaDesdeQr: el número de la URL es suficiente', () => {
    const { mesa, motivo } = mesaDesdeQr({ numero: '7' });
    assert.equal(motivo, 'numero');
    assert.deepEqual(mesa, { id: null, numero: 7, area_nombre: '', sinValidar: true });
});

test('mesaDesdeQr: con mesa_id se usa como número si no hay número', () => {
    const { mesa, motivo } = mesaDesdeQr({ mesaId: 12 });
    assert.equal(motivo, 'id');
    assert.equal(mesa.id, 12);
    assert.equal(mesa.numero, 12);
});

test('mesaDesdeQr: sólo token → mesa sin número (no se inventa)', () => {
    const { mesa, motivo } = mesaDesdeQr({ token: 'a'.repeat(32) });
    assert.equal(motivo, 'token');
    assert.equal(mesa.numero, null);
    assert.equal(mesa.id, null);
});

test('mesaDesdeQr: un número no numérico se conserva como texto', () => {
    assert.equal(mesaDesdeQr({ numero: 'A1' }).mesa.numero, 'A1');
    assert.equal(mesaDesdeQr({ numero: ' 7 ' }).mesa.numero, 7);
});

test('mesaDesdeQr: enlace sin mesa no inventa nada', () => {
    assert.equal(mesaDesdeQr({}), null);
    assert.equal(mesaDesdeQr({ numero: '   ', mesaId: 0, token: '' }), null);
});

test('numeroMesa: números y cadenas raras', () => {
    assert.equal(numeroMesa('5'), 5);
    assert.equal(numeroMesa(5), 5);
    assert.equal(numeroMesa('05'), 5);
    assert.equal(numeroMesa('Terraza 2'), 'Terraza 2');
    assert.equal(numeroMesa(''), null);
    assert.equal(numeroMesa(null), null);
});

// ─── Pedido: la mesa provisional tiene que poder pedir ───────
test('identificacionPedido: servidor OK → mesa_id (como siempre)', () => {
    const campos = identificacionPedido(
        { id: 3, numero: 3, area_nombre: 'Salón' },
        'abc'
    );
    assert.deepEqual(campos, { mesa_id: 3, mesa_token: 'abc' });
});

test('identificacionPedido: mesa provisional → numero, no mesa_id:null', () => {
    // Este era el fallo silencioso: con la mesa provisional se mandaba
    // `mesa_id: null` y el pedido se perdía aunque el servidor estuviera de
    // vuelta. `recepcionarComanda` acepta `numero`.
    const campos = identificacionPedido(
        { id: null, numero: 7, area_nombre: '', sinValidar: true },
        'abc'
    );
    assert.deepEqual(campos, { numero: 7, mesa_token: 'abc' });
});

test('identificacionPedido: sin número sólo viaja el token', () => {
    assert.deepEqual(
        identificacionPedido({ id: null, numero: null }, 'tok'),
        { mesa_token: 'tok' }
    );
    assert.deepEqual(identificacionPedido(null, ''), {});
});

// ─── Etiqueta de la mesa ─────────────────────────────────────
test('etiquetaMesa: con área, sin área y sin número', () => {
    assert.equal(etiquetaMesa({ numero: 4, area_nombre: 'Terraza' }), 'Mesa 4 · Terraza');
    assert.equal(etiquetaMesa({ numero: 4, area_nombre: '' }), 'Mesa 4');
    assert.equal(etiquetaMesa({ numero: 4, area_nombre: '  ' }), 'Mesa 4');
    assert.equal(etiquetaMesa({ numero: null, area_nombre: '' }), 'Tu mesa');
    assert.equal(etiquetaMesa(null), '');
});
