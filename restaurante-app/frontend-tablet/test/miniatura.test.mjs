// ============================================================
//  test/miniatura.test.mjs — la foto comprimida que viaja al menú
//
//  Lo que se protege aquí: las medidas de la miniatura (nunca agrandar, nunca
//  un lienzo de 0 px) y QUÉ fotos están pendientes. Si esto se equivoca, el
//  botón «Publicar las fotos del menú» deja de publicar fotos o manda 30 kB
//  por cada uno de los 45 productos cada vez que se toca.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    MAX_BYTES, medidasMiniatura, esMiniatura, pesoDeMiniatura,
    necesitaMiniatura, contarPendientes, PLAN_MINIATURA,
} from '../src/utils/miniatura.mjs';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';

// ─── Medidas ─────────────────────────────────────────────────
test('una foto apaisada entra en el cuadrado sin deformarse', () => {
    assert.deepEqual(medidasMiniatura(4000, 3000, 480), { ancho: 480, alto: 360 });
    assert.deepEqual(medidasMiniatura(3000, 4000, 480), { ancho: 360, alto: 480 });
});

test('una foto cuadrada y una vertical se achican por el lado mayor', () => {
    assert.deepEqual(medidasMiniatura(1000, 1000, 320), { ancho: 320, alto: 320 });
    assert.deepEqual(medidasMiniatura(600, 900, 480), { ancho: 320, alto: 480 });
});

test('nunca agranda una foto chica (gastaría bytes sin ganar nada)', () => {
    assert.deepEqual(medidasMiniatura(200, 150, 480), { ancho: 200, alto: 150 });
    assert.deepEqual(medidasMiniatura(480, 480, 480), { ancho: 480, alto: 480 });
});

test('medidas inválidas no producen un lienzo de tamaño cero', () => {
    assert.deepEqual(medidasMiniatura(0, 0, 480), { ancho: 0, alto: 0 });
    assert.deepEqual(medidasMiniatura(undefined, 800, 480), { ancho: 0, alto: 0 });
    assert.deepEqual(medidasMiniatura(800, 600, 0), { ancho: 0, alto: 0 });
    // Un lado que redondea a 0 se fuerza a 1 px (un lienzo de 0 px revienta).
    assert.deepEqual(medidasMiniatura(10000, 2, 480), { ancho: 480, alto: 1 });
});

// ─── Peso y formato ──────────────────────────────────────────
test('el peso sale del base64 (sin el 33 % que agrega la codificación)', () => {
    // 8 caracteres base64 = 6 bytes
    const ocho = 'data:image/jpeg;base64,AAAAAAAA';
    assert.equal(pesoDeMiniatura(ocho), 6);
    assert.equal(pesoDeMiniatura(''), 0);
    assert.equal(pesoDeMiniatura('/uploads/x.jpg'), 0);
});

test('los tres intentos del plan van de mayor a menor', () => {
    assert.equal(PLAN_MINIATURA.length, 3);
    for (let i = 1; i < PLAN_MINIATURA.length; i += 1) {
        assert.ok(PLAN_MINIATURA[i].lado < PLAN_MINIATURA[i - 1].lado);
        assert.ok(PLAN_MINIATURA[i].calidad < PLAN_MINIATURA[i - 1].calidad);
    }
    // El primer intento tiene que caber en el tope del servidor (90 kB de
    // texto) con aire de sobra para el resto del cuerpo JSON.
    assert.ok(MAX_BYTES * 1.4 < 90 * 1024);
});

// ─── Qué está pendiente ──────────────────────────────────────
test('un producto con foto del servidor y sin miniatura está pendiente', () => {
    assert.equal(necesitaMiniatura({ id: 1, imagen: '/uploads/productos/coca.jpg' }), true);
    assert.equal(necesitaMiniatura({ id: 1, imagen: '/uploads/productos/coca.jpg', imagen_min: '' }), true);
});

test('no está pendiente si ya tiene miniatura, si no tiene foto o si la foto es de internet', () => {
    assert.equal(necesitaMiniatura({ imagen: '/uploads/x.jpg', imagen_min: JPEG }), false);
    assert.equal(necesitaMiniatura({ imagen: null, imagen_min: null }), false);
    assert.equal(necesitaMiniatura({ imagen: '' }), false);
    assert.equal(necesitaMiniatura({}), false);
    assert.equal(necesitaMiniatura(null), false);
    // Una foto ya publicada en otra parte (CDN/Storage) no necesita nada.
    assert.equal(necesitaMiniatura({ imagen: 'https://cdn.com/foto.jpg' }), false);
});

test('contarPendientes tolera un catálogo vacío o raro', () => {
    assert.equal(contarPendientes([]), 0);
    assert.equal(contarPendientes(undefined), 0);
    assert.equal(contarPendientes([
        { imagen: '/uploads/a.jpg' },
        { imagen: '/uploads/b.jpg', imagen_min: JPEG },
        { imagen: '' },
        { imagen: '/uploads/c.jpg' },
    ]), 2);
});

test('esMiniatura distingue un data URL de una ruta', () => {
    assert.equal(esMiniatura(JPEG), true);
    assert.equal(esMiniatura('  ' + JPEG + '  '), true);
    assert.equal(esMiniatura('/uploads/x.jpg'), false);
    assert.equal(esMiniatura(null), false);
    assert.equal(esMiniatura('data:text/plain;base64,AAA'), false);
});
