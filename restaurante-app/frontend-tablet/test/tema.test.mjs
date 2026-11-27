// ============================================================
//  test/tema.test.mjs — el tema claro/oscuro de la tablet
//
//  Lo que se protege aquí: que las dos paletas tengan las MISMAS
//  claves (una clave que falte deja ese color en blanco en el tema
//  oscuro), que `COLOR` sean variables y no literales, y que el
//  tokenizador haga las tres traducciones de las que depende que el
//  tema oscuro se lea bien:
//
//   · un blanco de FONDO  → superficie del tema (oscura)
//   · un blanco de TINTA  → blanco de verdad (texto sobre un color)
//   · marca/rojo como tinta → su variante de acento (clara en oscuro)
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    PALETAS, CLAVES_TEMA, COLOR, PAPEL,
    tokenizarValor, tokenizarEstilos, variablesCSS,
} from '../src/utils/tema.mjs';

// ─── Paletas ─────────────────────────────────────────────────
test('las dos paletas tienen exactamente las mismas claves', () => {
    const claro = Object.keys(PALETAS.claro).sort();
    const oscuro = Object.keys(PALETAS.oscuro).sort();
    assert.deepEqual(oscuro, claro);
    assert.ok(claro.length > 30, `sólo ${claro.length} colores en la paleta`);
});

test('sólo quedan iguales los colores que deben quedarlo', () => {
    // Iguales A PROPÓSITO:
    //  · blanco      → tinta sobre un color (chip activo, botón dorado).
    //  · marca       → relleno de los botones: oscuro en los dos temas para
    //                  que el texto blanco de encima se lea (el acento claro
    //                  va en marcaAcento).
    //  · carbon*     → el negro de la marca, ya es oscuro.
    const aProposito = ['blanco', 'marca', 'carbonSuave', 'carbonBorde'];
    const iguales = CLAVES_TEMA.filter((k) => PALETAS.claro[k] === PALETAS.oscuro[k]);
    assert.deepEqual(iguales.sort(), [...aProposito].sort());
});

test('las variables CSS cubren todas las claves y sólo son colores', () => {
    const variables = variablesCSS('oscuro');
    assert.equal(Object.keys(variables).length, CLAVES_TEMA.length);
    assert.equal(variables['--ibiza-fondo'], PALETAS.oscuro.fondo);
    for (const [nombre, valor] of Object.entries(variables)) {
        assert.match(nombre, /^--ibiza-[a-zA-Z]+$/);
        assert.match(valor, /^#[0-9a-f]{6}$/, `${nombre} no es un color: ${valor}`);
    }
});

test('COLOR son variables del tema, nunca colores literales', () => {
    for (const clave of CLAVES_TEMA) {
        assert.equal(COLOR[clave], `var(--ibiza-${clave})`);
    }
});

test('el papel de la impresora no está en la paleta (no sigue al tema)', () => {
    for (const valor of Object.values(PAPEL)) {
        assert.ok(!Object.values(PALETAS.claro).includes(valor), `${valor} sí está en la paleta`);
        assert.ok(!Object.values(PALETAS.oscuro).includes(valor), `${valor} sí está en la paleta`);
    }
});

// ─── Tokenizador ─────────────────────────────────────────────
test('los literales del tema claro se vuelven variables', () => {
    assert.equal(tokenizarValor('backgroundColor', '#0f766e'), 'var(--ibiza-marca)');
    assert.equal(tokenizarValor('borderColor', '#e2e8f0'), 'var(--ibiza-borde)');
    assert.equal(tokenizarValor('color', '#64748b'), 'var(--ibiza-gris)');
});

test('el blanco de fondo es la superficie y el blanco de tinta es blanco', () => {
    assert.equal(tokenizarValor('backgroundColor', '#ffffff'), 'var(--ibiza-superficie)');
    assert.equal(tokenizarValor('borderColor', '#ffffff'), 'var(--ibiza-superficie)');
    assert.equal(tokenizarValor('backgroundColor', COLOR.blanco), 'var(--ibiza-superficie)');
    assert.equal(tokenizarValor('color', '#ffffff'), '#ffffff');
    assert.equal(tokenizarValor('tintColor', COLOR.blanco), 'var(--ibiza-blanco)');
});

test('marca y rojo cambian de variante según sean tinta o relleno', () => {
    assert.equal(tokenizarValor('backgroundColor', COLOR.marca), 'var(--ibiza-marca)');
    assert.equal(tokenizarValor('borderColor', '#0f766e'), 'var(--ibiza-marca)');
    assert.equal(tokenizarValor('color', COLOR.marca), 'var(--ibiza-marcaAcento)');
    assert.equal(tokenizarValor('color', '#0f766e'), 'var(--ibiza-marcaAcento)');
    assert.equal(tokenizarValor('backgroundColor', COLOR.rojo), 'var(--ibiza-rojo)');
    assert.equal(tokenizarValor('color', COLOR.rojo), 'var(--ibiza-rojoAcento)');
});

test('un fondo pintado con el color del texto es un relleno oscuro', () => {
    // `backgroundColor: '#0f172a'` (botones oscuros de los modales) no puede
    // volverse claro en el tema oscuro: se pinta con el negro de la marca.
    assert.equal(tokenizarValor('backgroundColor', '#0f172a'), 'var(--ibiza-carbon)');
    assert.equal(tokenizarValor('backgroundColor', COLOR.texto), 'var(--ibiza-carbon)');
    // Como tinta sigue siendo el color del texto.
    assert.equal(tokenizarValor('color', '#0f172a'), 'var(--ibiza-texto)');
});

test('lo que no es un color del tema se deja intacto', () => {
    assert.equal(tokenizarValor('backgroundColor', 'transparent'), 'transparent');
    assert.equal(tokenizarValor('backgroundColor', 'rgba(15,23,42,0.55)'), 'rgba(15,23,42,0.55)');
    assert.equal(tokenizarValor('color', PAPEL.texto), PAPEL.texto);
    assert.equal(tokenizarValor('borderRadius', 18), 18);
    assert.equal(tokenizarValor('flex', 1), 1);
});

test('la hoja de estilos completa se tokeniza, incluidos los objetos anidados', () => {
    const estilos = tokenizarEstilos({
        tarjeta: {
            backgroundColor: '#ffffff',
            borderColor: COLOR.borde,
            borderRadius: 22,
            shadowOffset: { width: 0, height: 5 },
        },
        titulo: { color: COLOR.texto, fontFamily: 'Inter_800ExtraBold' },
        boton: { backgroundColor: COLOR.oro, color: COLOR.oroTexto },
    });

    assert.deepEqual(estilos.tarjeta, {
        backgroundColor: 'var(--ibiza-superficie)',
        borderColor: 'var(--ibiza-borde)',
        borderRadius: 22,
        shadowOffset: { width: 0, height: 5 },
    });
    assert.equal(estilos.titulo.color, 'var(--ibiza-texto)');
    assert.equal(estilos.titulo.fontFamily, 'Inter_800ExtraBold');
    assert.equal(estilos.boton.backgroundColor, 'var(--ibiza-oro)');
    assert.equal(estilos.boton.color, 'var(--ibiza-oroTexto)');
});
