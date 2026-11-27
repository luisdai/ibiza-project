// ============================================================
//  test/enlaceQr.test.mjs — el enlace del QR de la mesa
//
//  Es el dato que se imprime en papel y se pega en la mesa: si sale mal,
//  el cliente no llega al menú y no hay forma de arreglarlo sin reimprimir.
//  Se ejecuta con:  cd frontend-tablet && npm test
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    normalizarDireccionMenu,
    baseMenuCliente,
    enlaceQrDeMesa,
    esIpv4,
    esHostLocal,
    pareceDominioPublico,
    PUERTO_MENU_LOCAL,
} from '../src/utils/enlaceQr.mjs';

const MESA = { numero: 5 };

test('una URL https se usa tal cual: SIN puerto', () => {
    const r = enlaceQrDeMesa(MESA, { qrHost: 'https://ibiza-menu.web.app' });
    assert.equal(r, 'https://ibiza-menu.web.app/?mesa=5');
    assert.ok(!r.includes(':8092'), 'una URL https no lleva el puerto del menú local');
});

test('el menú público del servidor manda y tampoco lleva puerto', () => {
    const r = enlaceQrDeMesa(MESA, {
        menuUrlPublica: 'https://ibiza-menu.web.app',
        qrHost: '192.168.1.50',        // hay una IP configurada…
        qrPuerto: 8092,
    });
    assert.equal(r, 'https://ibiza-menu.web.app/?mesa=5');  // …pero manda la pública
});

test('un dominio sin esquema es Firebase: se asume HTTPS y sin puerto', () => {
    const r = enlaceQrDeMesa(MESA, { qrHost: 'ibiza-menu.web.app' });
    assert.equal(r, 'https://ibiza-menu.web.app/?mesa=5');
});

test('un dominio con el puerto viejo pegado se limpia', () => {
    const r = normalizarDireccionMenu('ibiza-menu.web.app:8092');
    assert.equal(r.ok, true);
    assert.equal(r.valor, 'https://ibiza-menu.web.app');
    assert.equal(r.puerto, null);
});

test('una IP local conserva el puerto :8092 (modo offline)', () => {
    assert.equal(
        enlaceQrDeMesa(MESA, { qrHost: '192.168.1.50' }),
        `http://192.168.1.50:${PUERTO_MENU_LOCAL}/?mesa=5`
    );
});

test('una IP local con puerto propio lo respeta', () => {
    const r = enlaceQrDeMesa(MESA, { qrHost: '192.168.1.50:8080' });
    assert.equal(r, 'http://192.168.1.50:8080/?mesa=5');
});

test('un host de la red local (sin puntos) usa http + 8092', () => {
    assert.equal(enlaceQrDeMesa(MESA, { qrHost: 'servidor' }), 'http://servidor:8092/?mesa=5');
    assert.equal(enlaceQrDeMesa(MESA, { qrHost: 'laptop.local' }), 'http://laptop.local:8092/?mesa=5');
});

test('sin nada configurado se usa el host que sirve la app', () => {
    assert.equal(enlaceQrDeMesa(MESA, { hostLocal: '192.168.0.13' }), 'http://192.168.0.13:8092/?mesa=5');
    assert.equal(enlaceQrDeMesa(MESA, {}), null, 'sin base no se inventa un enlace');
    assert.equal(enlaceQrDeMesa({ numero: null }, { hostLocal: 'x' }), null, 'sin mesa tampoco');
});

test('el QR usa el NÚMERO de la mesa, no su id interno', () => {
    // El id y el número no coinciden en las instalaciones reales: si el QR
    // llevara el id, abriría otra mesa.
    assert.equal(
        enlaceQrDeMesa({ id: 99, numero: 5, token_qr: 'a1b2c3' }, { menuUrlPublica: 'https://ibiza-menu.web.app' }),
        'https://ibiza-menu.web.app/?mesa=5'
    );
    assert.equal(
        enlaceQrDeMesa({ id: 1, numero: 'B1' }, { menuUrlPublica: 'https://ibiza-menu.web.app' }),
        'https://ibiza-menu.web.app/?mesa=B1'
    );
});

test('una mesa sin número no genera enlace', () => {
    assert.equal(
        enlaceQrDeMesa({ id: 5 }, { menuUrlPublica: 'https://ibiza-menu.web.app' }),
        null
    );
});

test('una base con ruta propia no duplica la barra', () => {
    assert.equal(
        enlaceQrDeMesa(MESA, { menuUrlPublica: 'https://midominio.com/menu' }),
        'https://midominio.com/menu/?mesa=5'
    );
});

test('una dirección inválida se rechaza con un mensaje entendible', () => {
    for (const mala of ['http://', 'ftp://algo', 'a b', '192.168.1.999']) {
        const r = normalizarDireccionMenu(mala);
        assert.equal(r.ok, false, `no debería aceptarse: ${mala}`);
        assert.ok(r.error.length > 10);
    }
    // Una dirección inválida no debe romper el enlace: se cae al host local.
    assert.equal(
        enlaceQrDeMesa(MESA, { qrHost: 'a b', hostLocal: '192.168.0.13' }),
        'http://192.168.0.13:8092/?mesa=5'
    );
});

test('el vacío significa «usa la IP del servidor»', () => {
    const r = normalizarDireccionMenu('   ');
    assert.deepEqual({ ok: r.ok, valor: r.valor, tipo: r.tipo }, { ok: true, valor: '', tipo: '' });
    assert.equal(baseMenuCliente({ qrHost: '' }), '');
});

test('clasificación de hosts', () => {
    assert.equal(esIpv4('192.168.1.1'), true);
    assert.equal(esIpv4('192.168.1.999'), false);
    assert.equal(esHostLocal('10.0.0.9'), true);
    assert.equal(esHostLocal('172.20.5.4'), true);
    assert.equal(esHostLocal('172.40.5.4'), false);
    assert.equal(esHostLocal('ibiza-menu.web.app'), false);
    assert.equal(pareceDominioPublico('ibiza-menu.web.app'), true);
    assert.equal(pareceDominioPublico('8.8.8.8'), false);
    assert.equal(pareceDominioPublico('servidor'), false);
});
