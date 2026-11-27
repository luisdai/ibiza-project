// ============================================================
//  test/fuenteMenu.test.js — de dónde sale el menú
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    FUENTE_POR_DEFECTO, marcarFuente, normalizarFuente, permiteRespaldo, usaFirestore,
} from '../src/services/fuenteMenu.js';

test('normalizarFuente: valores raros caen a "auto"', () => {
    assert.equal(normalizarFuente('firestore'), 'firestore');
    assert.equal(normalizarFuente(' FireStore '), 'firestore');
    assert.equal(normalizarFuente('api'), 'api');
    assert.equal(normalizarFuente('sqlite'), FUENTE_POR_DEFECTO);
    assert.equal(normalizarFuente(undefined), FUENTE_POR_DEFECTO);
});

test('permiteRespaldo: con Firestore obligatorio NO se cae al backend', () => {
    // Un menú de respaldo escondería el problema real (reglas sin publicar,
    // base borrada) y el operador eligió justo lo contrario.
    assert.equal(permiteRespaldo('firestore'), false);
    assert.equal(permiteRespaldo('auto'), true);
    assert.equal(permiteRespaldo('api'), true);
});

test('usaFirestore: sólo la fuente "api" lo desactiva', () => {
    assert.equal(usaFirestore('auto'), true);
    assert.equal(usaFirestore('firestore'), true);
    assert.equal(usaFirestore('api'), false);
});

test('marcarFuente: deja constancia de la fuente en el menú', () => {
    assert.deepEqual(marcarFuente({ categorias: [] }, 'API'), { categorias: [], fuente: 'api' });
});
