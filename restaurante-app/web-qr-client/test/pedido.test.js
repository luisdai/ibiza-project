// ============================================================
//  test/pedido.test.js — qué productos piden personalización
//
//  Gemelo de `frontend-tablet/test/pedido.test.mjs`: los mismos casos,
//  para que el menú del cliente y la tablet no puedan discrepar.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    OPCIONES_POR_TIPO,
    tipoConfiguracion,
    gruposDeProducto,
    gruposDe,
    requiereOpciones,
    construirNotas,
} from '../src/utils/pedido.js';

// ─── Bebidas: se agregan directo ─────────────────────────────
test('las bebidas no piden personalización (ni Sabor / Marca ni Hielo)', () => {
    for (const nombre of ['Bebidas', 'Refrescos', 'Cocas', 'Jugos naturales', 'Aguas', 'Cervezas']) {
        assert.equal(tipoConfiguracion(nombre), null, nombre);
        assert.equal(requiereOpciones({ nombre: 'Agua Mineral' }, tipoConfiguracion(nombre)), false);
    }

    // El tipo y sus grupos tenían que desaparecer juntos: si quedara el
    // grupo, alguna categoría futura lo volvería a mostrar por accidente.
    assert.equal(OPCIONES_POR_TIPO.refresco, undefined);
    assert.deepEqual(Object.keys(OPCIONES_POR_TIPO).sort(), ['coctel', 'hooka', 'parrilla']);
});

test('una bebida que sí necesita opciones las lleva en el producto', () => {
    const soda = {
        nombre: 'Sodas Saborizadas (Lata)',
        opciones: [{ nombre: 'Sabor', multiple: false, opciones: ['Fresa', 'Uva', 'Limón'] }],
    };
    assert.equal(requiereOpciones(soda, tipoConfiguracion('Bebidas')), true);
    assert.deepEqual(gruposDe(soda, null).map((g) => g.nombre), ['Sabor']);
});

// ─── Lo que sigue pidiendo personalización ───────────────────
test('las categorías configurables siguen abriendo el recuadro', () => {
    assert.equal(tipoConfiguracion('Cócteles de la casa'), 'coctel');
    assert.equal(tipoConfiguracion('Cócteles clásicos'), 'coctel');
    assert.equal(tipoConfiguracion('Mojitos'), 'coctel');
    assert.equal(tipoConfiguracion('Parrillas'), 'parrilla');
    assert.equal(tipoConfiguracion('Narguiles'), 'hooka');

    assert.equal(requiereOpciones({ nombre: 'Chuleta' }, 'parrilla'), true);
    assert.equal(gruposDe({ nombre: 'Mojito' }, 'coctel').length, 2);
});

test('las categorías sin personalización agregan de un toque', () => {
    for (const nombre of ['Picadas', 'Toqueños y antojitos']) {
        assert.equal(tipoConfiguracion(nombre), null, nombre);
        assert.equal(requiereOpciones({ nombre: 'Picada para 2' }, null), false);
    }
});

// ─── Grupos: los del producto mandan y se filtran ─────────────
test('los grupos del producto tienen prioridad sobre los del tipo', () => {
    const propio = { opciones: [{ nombre: 'Salsa', multiple: true, opciones: ['Ajo', 'Picante'] }] };
    assert.deepEqual(gruposDe(propio, 'parrilla').map((g) => g.nombre), ['Salsa']);
});

test('un grupo mal formado no abre el recuadro', () => {
    const roto = { opciones: [{ nombre: '   ', opciones: ['A'] }, { nombre: 'Sin opciones', opciones: [] }, null] };
    assert.deepEqual(gruposDeProducto(roto), []);
    assert.equal(requiereOpciones(roto, null), false);
    assert.equal(requiereOpciones(null, null), false);
});

// ─── Notas de la comanda ─────────────────────────────────────
test('construirNotas arma el texto que viaja en la comanda', () => {
    assert.equal(
        construirNotas({ modificadores: [{ nombre: 'Hielo', opciones: ['Sin hielo'] }], notas: 'bien fría' }),
        'Hielo: Sin hielo | Nota: bien fría'
    );
    assert.equal(construirNotas({ modificadores: [{ nombre: 'Extras', opciones: [] }] }), null);
    assert.equal(construirNotas({}), null);
    assert.equal(construirNotas(null), null);
});
