// ============================================================
//  test/personas.test.js — normalización de los nombres de los
//  comensales (utils/personas.js) y cómo viajan con la cuenta.
// ============================================================
const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    MAX_NOMBRE,
    normalizarNombre,
    normalizarNombres,
    serializarNombres,
    leerNombres,
} = require('../src/utils/personas');

test('normalizarNombre: recorta espacios, colapsa los del medio y corta el largo', () => {
    assert.equal(normalizarNombre('  Miguel  '), 'Miguel');
    assert.equal(normalizarNombre('Juan   Pérez'), 'Juan Pérez');
    assert.equal(normalizarNombre('x'.repeat(80)), 'x'.repeat(MAX_NOMBRE));
    assert.equal(normalizarNombre('   '), null);
    assert.equal(normalizarNombre(''), null);
    // Lo que no es texto no es un nombre
    assert.equal(normalizarNombre(42), null);
    assert.equal(normalizarNombre(null), null);
    assert.equal(normalizarNombre(undefined), null);
});

test('normalizarNombres: corta los nombres que sobran', () => {
    // Con 2 comensales, el nombre de la persona 3 no se guarda
    assert.deepEqual(normalizarNombres(['Ana', 'Luis', 'Eva'], 2), ['Ana', 'Luis']);
    // Los huecos del MEDIO se conservan: el null es la persona 2 sin nombre
    assert.deepEqual(normalizarNombres(['Ana', null, 'Luis'], 3), ['Ana', null, 'Luis']);
    // Sin número de comensales no se corta nada
    assert.deepEqual(normalizarNombres(['Ana', 'Luis']), ['Ana', 'Luis']);
});

test('normalizarNombres: sin nombres devuelve null (no se guarda una lista vacía)', () => {
    assert.equal(normalizarNombres([], 3), null);
    assert.equal(normalizarNombres(['  ', '', null], 2), null);
    assert.equal(normalizarNombres('Ana', 2), null);
    assert.equal(normalizarNombres(null, 2), null);
    // Los null del final se recortan: no se guarda «['Ana', null, null]»
    assert.deepEqual(normalizarNombres([null, null, 'Ana'], 3), [null, null, 'Ana']);
    assert.deepEqual(normalizarNombres(['Ana', null, null], 3), ['Ana']);
});

test('serializarNombres/leerNombres: ida y vuelta por la columna', () => {
    const texto = serializarNombres(['Ana', null, 'Luis'], 3);
    assert.equal(texto, '["Ana",null,"Luis"]');
    assert.deepEqual(leerNombres(texto), ['Ana', null, 'Luis']);

    assert.equal(serializarNombres([], 2), null);
    assert.equal(leerNombres(null), null);
    assert.equal(leerNombres(''), null);
    // Una columna con basura no debe romper la respuesta de la API
    assert.equal(leerNombres('{esto no es json'), null);
    assert.equal(leerNombres('"solo un texto"'), null);
});
