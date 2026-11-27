// ============================================================
//  test/inventario.test.mjs — el inventario, sin pantalla
//
//  Lo que se prueba aquí es lo que el dueño lee en la lista: cuánto hay
//  escrito y con qué unidad, cuál está en alerta, cuál va primero y qué
//  dice cada línea del libro. Si la cuenta sale mal escrita, el dueño
//  pierde la confianza en el inventario aunque los números estén bien.
//  Se ejecuta con:  cd frontend-tablet && npm test
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    MEDIDAS,
    cantidadTexto,
    unidadesTexto,
    estadoDe,
    ordenarInventario,
    filtrarInventario,
    totalesDeInventario,
    movimientoTexto,
} from '../src/utils/inventario.mjs';

test('las cantidades se escriben como en el local (coma decimal, sin decimales de arrastre)', () => {
    assert.equal(cantidadTexto(12), '12');
    assert.equal(cantidadTexto(1.5), '1,5');
    assert.equal(cantidadTexto(-2.25), '-2,25');
    assert.equal(cantidadTexto(0.1 + 0.2), '0,3');   // sin 0,30000000000000004
    assert.equal(cantidadTexto(undefined), '0');
    assert.equal(cantidadTexto('8'), '8');
});

test('la unidad concuerda con la cantidad (6 botellas sí, 2 kg no)', () => {
    assert.equal(unidadesTexto(1, 'botella'), '1 botella');
    assert.equal(unidadesTexto(6, 'botella'), '6 botellas');
    assert.equal(unidadesTexto(3, 'unidad'), '3 unidades');
    assert.equal(unidadesTexto(2, 'kg'), '2 kg');
    assert.equal(unidadesTexto(500, 'gramos'), '500 gramos');
    assert.equal(unidadesTexto(2.5, 'litros'), '2,5 litros');
    assert.equal(unidadesTexto(0, 'caja'), '0 cajas');
    // Sin medida cargada nunca queda el texto cortado
    assert.equal(unidadesTexto(2, ''), '2 unidades');
    assert.equal(unidadesTexto(2, null), '2 unidades');
    // Una consonante final hace el plural en -es
    assert.equal(unidadesTexto(4, 'porcion'), '4 porciones');
});

test('las medidas sugeridas incluyen las del local', () => {
    assert.ok(MEDIDAS.includes('botella'));
    assert.ok(MEDIDAS.includes('kg'));
    assert.ok(MEDIDAS.includes('unidad'));
});

test('el estado avisa del negativo y de la existencia baja; el resto está bien', () => {
    assert.deepEqual(estadoDe({ cantidad: -2, minimo: 6 }).clave, 'negativo');
    assert.equal(estadoDe({ cantidad: -2, minimo: 6 }).etiqueta, 'Sin existencia');
    assert.equal(estadoDe({ cantidad: 0, minimo: 0 }).clave, 'bajo');
    assert.equal(estadoDe({ cantidad: 4, minimo: 6 }).clave, 'bajo');
    assert.equal(estadoDe({ cantidad: 6, minimo: 6 }).clave, 'bajo');   // el mínimo es el aviso
    assert.equal(estadoDe({ cantidad: 7, minimo: 6 }).clave, 'ok');
    assert.equal(estadoDe({ cantidad: 7, minimo: 6 }).critico, false);
    assert.equal(estadoDe({}).clave, 'bajo');   // sin datos: 0 ≤ 0
});

test('la lista pone primero lo que se está acabando y respeta el orden del servidor', () => {
    const filas = [
        { id: 1, nombre: 'Aceite', cantidad: 10, minimo: 2 },
        { id: 2, nombre: 'Ron', cantidad: -1, minimo: 0 },
        { id: 3, nombre: 'Hielo', cantidad: 1, minimo: 5 },
    ];
    assert.deepEqual(ordenarInventario(filas).map((f) => f.nombre), ['Ron', 'Hielo', 'Aceite']);
    // No se muta la lista original (la pantalla la guarda en estado)
    assert.deepEqual(filas.map((f) => f.nombre), ['Aceite', 'Ron', 'Hielo']);
    assert.deepEqual(ordenarInventario([]).length, 0);
});

test('la búsqueda filtra por artículo y por el producto del menú que lo descuenta', () => {
    const filas = [
        { nombre: 'Ron blanco', producto_nombre: 'Mojito' },
        { nombre: 'Hielo', producto_nombre: null },
    ];
    assert.equal(filtrarInventario(filas, 'ron').length, 1);
    assert.equal(filtrarInventario(filas, 'MOJITO')[0].nombre, 'Ron blanco');
    assert.equal(filtrarInventario(filas, '  ').length, 2);
    assert.equal(filtrarInventario(filas, '').length, 2);
});

test('los totales del pie cuentan los artículos, las alertas y el valor de lo que hay', () => {
    const filas = [
        { cantidad: 6, minimo: 2, costo_cop: 45000 },   // ok
        { cantidad: -2, minimo: 6, costo_cop: 10000 },  // alerta (negativo)
        { cantidad: 1, minimo: 4, costo_cop: 5000 },    // alerta (bajo)
    ];
    assert.deepEqual(totalesDeInventario(filas), {
        articulos: 3,
        en_alerta: 2,
        // 270.000 − 20.000 + 5.000: el negativo resta (se vendió sin existencia)
        valor_cop: 255000,
    });
    assert.deepEqual(totalesDeInventario([]), { articulos: 0, en_alerta: 0, valor_cop: 0 });
});

test('cada línea del libro dice qué pasó y cuánto se movió, con su signo', () => {
    assert.equal(movimientoTexto({ tipo: 'entrada', cantidad: 6 }, 'botella'), 'Entrada · +6 botellas');
    assert.equal(movimientoTexto({ tipo: 'comanda', cantidad: -3 }, 'lata'), 'Pedido · −3 latas');
    assert.equal(movimientoTexto({ tipo: 'devolucion', cantidad: 1 }, 'botella'), 'Devolución · +1 botella');
    assert.equal(movimientoTexto({ tipo: 'ajuste', cantidad: -6 }, 'unidad'), 'Ajuste por conteo · −6 unidades');
    assert.equal(movimientoTexto({ tipo: 'raro', cantidad: 0 }, 'unidad'), 'Movimiento · 0 unidades');
});
