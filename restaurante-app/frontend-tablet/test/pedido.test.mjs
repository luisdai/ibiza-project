// ============================================================
//  test/pedido.test.mjs — qué productos piden personalización
//
//  Gemelo de `web-qr-client/test/pedido.test.js`: los mismos casos, para
//  que la tablet y el menú del cliente no puedan discrepar.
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
} from '../src/utils/pedido.mjs';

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

// ─── Los cócteles se cargan de un toque (2026-09-27, sólo en la tablet) ──
test('los cócteles NO abren recuadro: se agregan directo y sólo llevan notas', () => {
    // Siguen siendo «coctel»: ese tipo es lo que mantiene el ítem editable
    // en el carrito (Editar detalles → notas).
    assert.equal(tipoConfiguracion('Cócteles de la casa'), 'coctel');
    assert.equal(tipoConfiguracion('Cócteles clásicos'), 'coctel');
    assert.equal(tipoConfiguracion('Mojitos'), 'coctel');
    assert.deepEqual(OPCIONES_POR_TIPO.coctel, []);

    for (const nombre of ['Mojito', 'Blue Océan', 'Margarita']) {
        assert.equal(requiereOpciones({ nombre }, 'coctel'), false, nombre);
        assert.deepEqual(gruposDe({ nombre }, 'coctel'), [], nombre);
    }

    // El recuadro abierto a mano (editar desde el carrito) sólo muestra
    // notas y cantidad: sin grupos que elegir.
    assert.equal(gruposDe({ nombre: 'Mojito' }, 'coctel').length, 0);

    // Un cóctel con grupos PROPIOS en el catálogo sí los respeta: eso lo
    // decide el dueño producto por producto.
    const especial = { nombre: 'Mojito', opciones: [{ nombre: 'Extra', multiple: false, opciones: ['Doble'] }] };
    assert.equal(requiereOpciones(especial, 'coctel'), true);
    assert.deepEqual(gruposDe(especial, 'coctel').map((g) => g.nombre), ['Extra']);
});

// ─── Lo que sigue pidiendo personalización ───────────────────
test('las parrillas y las hookas siguen abriendo el recuadro', () => {
    assert.equal(tipoConfiguracion('Parrillas'), 'parrilla');
    assert.equal(tipoConfiguracion('Narguiles'), 'hooka');

    assert.equal(requiereOpciones({ nombre: 'Chuleta' }, 'parrilla'), true);
    assert.equal(gruposDe({ nombre: 'Chuleta' }, 'parrilla').length, 2);
    assert.equal(requiereOpciones({ nombre: 'Narguile' }, 'hooka'), true);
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
