// ============================================================
//  test/firestoreMapa.test.js — mapeador de Firestore → menú
//  Lo que se prueba: que el menú que sale de Firestore sea el MISMO que
//  devolvía `GET /api/v1/menu` (ids numéricos, en pesos, agrupado) y que
//  los documentos incompletos no rompan la interfaz.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    agruparMenu, hayTasasUtilizables, idDeDoc, normalizarCategoria,
    normalizarProducto, precioUsdDesdeCop, tasasDeDoc,
} from '../src/services/firestoreMapa.js';

const TASAS = [{ moneda: 'USD', tasa: 1 }, { moneda: 'COP', tasa: 4150 }, { moneda: 'VES', tasa: 36.5 }];

test('idDeDoc: el id del documento sigue siendo el número de SQLite', () => {
    // El pedido viaja al backend como `producto_id`: si esto dejara de ser
    // un número, la comanda pediría un producto inexistente.
    assert.equal(idDeDoc('12'), 12);
    assert.equal(idDeDoc(12), 12);
    assert.equal(idDeDoc('cuba-libre'), 'cuba-libre');
    assert.equal(idDeDoc(''), null);
    assert.equal(idDeDoc(undefined), null);
});

test('tasasDeDoc: limpia, sin duplicados y garantiza el USD', () => {
    const tasas = tasasDeDoc({
        tasas: [
            { moneda: 'cop', tasa: '4150' },
            { moneda: 'COP', tasa: 4000 },   // duplicado: se conserva el primero
            { moneda: 'VES', tasa: 0 },      // inválida
            { moneda: '', tasa: 10 },        // inválida
        ],
    });
    assert.deepEqual(tasas, [
        { moneda: 'COP', tasa: 4150 },
        { moneda: 'USD', tasa: 1 },
    ]);
});

test('tasasDeDoc: un documento vacío o ausente no rompe', () => {
    assert.deepEqual(tasasDeDoc(null), [{ moneda: 'USD', tasa: 1 }]);
    assert.deepEqual(tasasDeDoc({}), [{ moneda: 'USD', tasa: 1 }]);
});

test('precioUsdDesdeCop: deriva sin redondear (26.000 COP con 4.150)', () => {
    const usd = precioUsdDesdeCop(26000, TASAS);
    assert.equal(usd, 26000 / 4150);
    // Redondear a 6,27 haría que el menú volviera a mostrar 26.021 pesos.
    assert.notEqual(usd, 6.27);
});

test('precioUsdDesdeCop: sin tasa de pesos devuelve null', () => {
    assert.equal(precioUsdDesdeCop(26000, [{ moneda: 'USD', tasa: 1 }]), null);
    assert.equal(precioUsdDesdeCop(null, TASAS), null);
});

test('hayTasasUtilizables: el menú necesita la tasa de su moneda base', () => {
    assert.equal(hayTasasUtilizables(TASAS), true);
    assert.equal(hayTasasUtilizables([{ moneda: 'USD', tasa: 1 }]), true);
    assert.equal(hayTasasUtilizables([]), false);
});

test('normalizarCategoria: activa/orden con respaldos y nombre por defecto', () => {
    assert.deepEqual(normalizarCategoria('3', { nombre: ' Cocteles ', impresora: 'bar', activa: true, orden: '2' }), {
        id: 3, nombre: 'Cocteles', impresora: 'bar', activa: true, orden: 2,
    });
    // Sin banderas: visible (un documento recién creado debe verse).
    assert.equal(normalizarCategoria('3', { nombre: 'X' }).activa, true);
    // `activo` (SQLite) y `activa` (Firestore) valen igual.
    assert.equal(normalizarCategoria('3', { nombre: 'X', activo: false }).activa, false);
    assert.equal(normalizarCategoria('3', { nombre: 'X', activa: 0 }).activa, false);
    // Impresora desconocida → 'bar' (nunca un destino inexistente).
    assert.equal(normalizarCategoria('3', { nombre: 'X', impresora: 'laser' }).impresora, 'bar');
});

test('normalizarProducto: el precio en pesos manda y el dólar se deriva', () => {
    const p = normalizarProducto('7', {
        categoria_id: '2', nombre: 'Ceviche', precio_cop: 26000, precio_usd: 6.5, imagen: '/uploads/ceviche.jpg',
    }, TASAS);
    assert.equal(p.id, 7);
    assert.equal(p.categoria_id, 2);
    assert.equal(p.precio_cop, 26000);
    assert.equal(p.precio_usd, 26000 / 4150); // se recalcula, no se copia el espejo
    assert.equal(p.opciones.length, 0);
    assert.equal(p.disponible, true);
});

test('normalizarProducto: documento sólo con precio en dólares (antiguo)', () => {
    const p = normalizarProducto('7', { categoria_id: 2, nombre: 'X', precio_usd: 6.5 }, TASAS);
    assert.equal(p.precio_usd, 6.5);
    assert.equal(p.precio_cop, 6.5 * 4150); // se completa en pesos
});

test('agruparMenu: agrupa, filtra apagados y respeta el orden', () => {
    const menu = agruparMenu({
        categorias: [
            { id: '2', nombre: 'Platos', orden: 2 },
            { id: '1', nombre: 'Cocteles', orden: 1 },
            { id: '9', nombre: 'Apagada', activa: false, orden: 3 },
        ],
        productos: [
            { id: '10', categoria_id: '1', nombre: 'Mojito', precio_cop: 24000, orden: 2 },
            { id: '11', categoria_id: '1', nombre: 'Cuba Libre', precio_cop: 24000, orden: 1 },
            { id: '12', categoria_id: '2', nombre: 'Ceviche', precio_cop: 26000, disponible: false },
            { id: '13', categoria_id: '2', nombre: 'Pasta', precio_cop: 30000 },
            { id: '14', categoria_id: '9', nombre: 'Huérfano', precio_cop: 1000 },
        ],
        tasas: TASAS,
    });

    assert.equal(menu.fuente, 'firestore');
    assert.equal(menu.moneda_base, 'COP');
    assert.deepEqual(menu.categorias.map((c) => c.nombre), ['Cocteles', 'Platos']);
    assert.deepEqual(menu.categorias[0].productos.map((p) => p.nombre), ['Cuba Libre', 'Mojito']);
    // Ceviche no está disponible y Huérfano cuelga de una categoría apagada.
    assert.deepEqual(menu.categorias[1].productos.map((p) => p.nombre), ['Pasta']);
    assert.equal(menu.tasas.find((t) => t.moneda === 'COP').tasa, 4150);
});

test('agruparMenu: los ids de producto son números (los que espera el backend)', () => {
    const menu = agruparMenu({
        categorias: [{ id: '1', nombre: 'Bar' }],
        productos: [{ id: '42', categoria_id: '1', nombre: 'Agua', precio_cop: 8000 }],
        tasas: TASAS,
    });
    assert.equal(menu.categorias[0].productos[0].id, 42);
    assert.equal(typeof menu.categorias[0].productos[0].id, 'number');
});

test('agruparMenu: sin categorías devuelve un menú vacío pero válido', () => {
    const menu = agruparMenu({ categorias: [], productos: [], tasas: TASAS });
    assert.deepEqual(menu.categorias, []);
    assert.equal(menu.ok, true);
});
