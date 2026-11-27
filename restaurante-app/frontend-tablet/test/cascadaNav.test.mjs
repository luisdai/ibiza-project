// ============================================================
//  test/cascadaNav.test.mjs — cascada de la barra lateral
//
//  La NavBar usa Animated/React Native, así que en Node se prueba su
//  parte pura: `utils/cascadaNav.mjs` — cuánto espera cada ítem, cuánto
//  tarda la cascada entera y desde dónde entra la sección activa.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    PASO_MS,
    DURACION_MS,
    DESLIZ,
    FACTOR_ACTIVO,
    ESCALA_ACTIVA,
    ESCALA_REPOSO,
    OPACIDAD_INICIAL,
    MARGEN_SEGURO_MS,
    retrasoDeItem,
    duracionCascada,
    entradaDeItem,
    esperaMaximaItem,
} from '../src/utils/cascadaNav.mjs';

// Cuántos ítems dibuja el riel con sesión de admin: Mesas, Menú,
// Reportes, Config + Salir.
const ITEMS_ADMIN = 5;

// ─── El retraso va en orden ──────────────────────────────────
test('los ítems entran uno detrás de otro, de arriba abajo', () => {
    const retrasos = [0, 1, 2, 3, 4].map(retrasoDeItem);

    // El primero arranca ya; cada uno espera PASO_MS más que el anterior.
    assert.equal(retrasos[0], 0);
    retrasos.forEach((r, i) => assert.equal(r, i * PASO_MS));

    for (let i = 1; i < retrasos.length; i++) {
        assert.ok(retrasos[i] > retrasos[i - 1], 'cada ítem espera más que el de arriba');
    }
});

test('el orden se sanea: negativos, decimales y basura no rompen el ritmo', () => {
    assert.equal(retrasoDeItem(-3), 0, 'nunca un retraso negativo');
    assert.equal(retrasoDeItem(0), 0);
    assert.equal(retrasoDeItem(2.9), 2 * PASO_MS, 'se toma el ítem, no la fracción');
    assert.equal(retrasoDeItem('2'), 2 * PASO_MS, 'acepta el índice en texto');
    assert.equal(retrasoDeItem(undefined), 0);
    assert.equal(retrasoDeItem(NaN), 0);
    assert.equal(retrasoDeItem(Infinity), 0);
});

// ─── La cascada termina rápido ───────────────────────────────
test('la cascada completa se asienta en medio segundo', () => {
    const total = duracionCascada(ITEMS_ADMIN);

    // (5 - 1) * 55 + 260 = 480 ms
    assert.equal(total, (ITEMS_ADMIN - 1) * PASO_MS + DURACION_MS);
    assert.equal(total, 480);

    // Que no se haga eterno: el usuario tiene que poder tocar enseguida.
    assert.ok(total < 600, `la cascada dura ${total} ms, demasiado lenta`);

    // Y que se vea: hace falta algo más que un parpadeo.
    assert.ok(DURACION_MS >= 200, 'la animación de cada ítem es casi invisible');
    assert.ok(PASO_MS >= 30, 'los ítems entran tan juntos que se ven todos a la vez');
});

test('la duración se sanea con cantidades raras', () => {
    assert.equal(duracionCascada(1), DURACION_MS, 'un solo ítem no tiene cascada');
    assert.equal(duracionCascada(0), DURACION_MS);
    assert.equal(duracionCascada(-2), DURACION_MS);
    assert.equal(duracionCascada(undefined), DURACION_MS);
    assert.equal(duracionCascada(NaN), DURACION_MS);
});

// ─── La sección activa se distingue ──────────────────────────
test('la sección activa entra de más lejos y desde más chica', () => {
    const activa = entradaDeItem(true);
    const reposo = entradaDeItem(false);

    assert.equal(reposo.desliz, DESLIZ);
    assert.equal(reposo.escala, ESCALA_REPOSO);
    assert.equal(activa.desliz, DESLIZ * FACTOR_ACTIVO);
    assert.equal(activa.escala, ESCALA_ACTIVA);

    assert.ok(activa.desliz > reposo.desliz, 'la activa recorre más camino');
    assert.ok(activa.escala < reposo.escala, 'la activa arranca más chica');
});

test('nadie arranca invisible ni recorre una barbaridad', () => {
    for (const seleccionado of [true, false]) {
        const { desliz, escala } = entradaDeItem(seleccionado);
        assert.ok(escala > 0.8 && escala < 1, `escala ${escala} exagerada`);
        assert.ok(desliz > 0 && desliz <= DESLIZ * 2, `desliz ${desliz} exagerado`);
    }
    // El riel se intuye desde el primer frame: nunca opacity 0.
    assert.ok(OPACIDAD_INICIAL > 0 && OPACIDAD_INICIAL < 1);
});

// ─── Red de seguridad ────────────────────────────────────────
test('la red de seguridad llega después de la animación del ítem', () => {
    for (const orden of [0, 1, 4]) {
        assert.equal(esperaMaximaItem(orden), retrasoDeItem(orden) + DURACION_MS + MARGEN_SEGURO_MS);
        assert.ok(
            esperaMaximaItem(orden) > retrasoDeItem(orden) + DURACION_MS,
            'pondría el ítem en su sitio antes de que termine de entrar'
        );
    }

    // La cascada nunca debe quedar colgada más de un segundo.
    assert.ok(esperaMaximaItem(ITEMS_ADMIN - 1) < 1000);
});
