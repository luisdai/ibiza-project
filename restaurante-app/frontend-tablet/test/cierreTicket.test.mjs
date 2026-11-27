// ============================================================
//  test/cierreTicket.test.mjs — el papel del cierre del día
//
//  El cierre sale por la impresora al cerrar la caja y es un papel de
//  dinero: tiene que llevar los totales por moneda, las cuentas cobradas
//  y los productos vendidos, y NINGUNA línea puede pasarse del ancho del
//  papel (una línea larga se enrolla y descoloca las columnas).
//  Se ejecuta con:  cd frontend-tablet && npm test
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    ANCHO_PAPEL_58,
    ANCHO_PAPEL_80,
} from '../src/utils/documentoTicket.mjs';
import {
    MENSAJE_CIERRE_POR_DEFECTO,
    TITULO_CIERRE,
    etiquetaCuenta,
    textoCierre,
    totalesPorMoneda,
} from '../src/utils/cierreTicket.mjs';

const CIERRE = {
    id: 12,
    cerrado_en: '2026-10-02 22:14:05',
    desde: '2026-10-02 08:05:00',
    usuario: 'Miguel',
    notas: 'Cierre de prueba',
    cobros: 3,
    ordenes: 2,
    total_usd: 18,
    total_cop: 24000,
    total_ves: 0,
    total_por_moneda: { USD: 12, COP: 24000, VES: 0 },
    cuentas: [
        { orden_id: 1, mesa_numero: '7', area_nombre: 'Jardín', mesero: 'Mesero Caja', total_usd: 12, cobros: 1 },
        { orden_id: 2, mesa_numero: '8', area_nombre: 'Barra', mesero: null, total_usd: 6, cobros: 2 },
    ],
    productos: [
        { nombre: 'Mojito', cantidad: 3, total_usd: 18 },
    ],
};

const lineas = (texto) => texto.split('\n').filter((l) => l !== '');

test('el cierre lleva cabecera, totales por moneda, cuentas y productos', () => {
    const texto = textoCierre({ negocio: 'IBIZA Restaurante', ...CIERRE });

    assert.ok(texto.includes('IBIZA RESTAURANTE'), 'la cabecera va en mayúsculas');
    assert.ok(texto.includes(`${TITULO_CIERRE} #12`), 'y el número del cierre');
    assert.ok(texto.includes('Cerrado: 2026-10-02 22:14:05'));
    assert.ok(texto.includes('Por:     Miguel'), 'queda quién cerró la caja');
    assert.ok(texto.includes('Notas:   Cierre de prueba'));

    // Totales recibidos por moneda y el equivalente comparable
    assert.ok(texto.includes('TOTALES POR MONEDA'));
    assert.ok(/Recibido USD\s+12[,.]00/.test(texto));
    assert.ok(/Recibido COP\s+24[.,]000/.test(texto));
    assert.ok(/Recibido VES\s+0[,.]00/.test(texto));
    assert.ok(/Equivalente\s+18[,.]00 USD/.test(texto));

    // Cuentas cobradas: una por cuenta, con su mesa y su mesero
    assert.ok(texto.includes('CUENTAS COBRADAS (2)'));
    assert.ok(texto.includes('Mesa 7 (Jardín)'));
    assert.ok(texto.includes('Barra 8'), 'la barra se rotula «Barra N»');
    assert.ok(texto.includes('Mesero Caja'));

    // Productos vendidos: cantidad y total
    assert.ok(texto.includes('PRODUCTOS VENDIDOS (1)'));
    assert.ok(texto.includes('3x Mojito'));
    assert.ok(texto.includes(MENSAJE_CIERRE_POR_DEFECTO));
});

test('ninguna línea se pasa del ancho del papel (80 mm y 58 mm)', () => {
    for (const ancho of [ANCHO_PAPEL_80, ANCHO_PAPEL_58]) {
        const texto = textoCierre(CIERRE, { ancho });
        for (const l of lineas(texto)) {
            assert.ok(
                l.length <= ancho,
                `línea de ${l.length} > ${ancho}: «${l}»`
            );
        }
    }
});

test('un cierre sin cuentas ni productos no rompe el papel', () => {
    const texto = textoCierre({ id: 1, ordenes: 0, cobros: 0, cuentas: [], productos: [] });
    assert.ok(texto.includes('CUENTAS COBRADAS (0)'));
    assert.ok(texto.includes('(sin cuentas en el periodo)'));
    assert.ok(texto.includes('PRODUCTOS VENDIDOS (0)'));
    assert.ok(texto.includes('(sin productos en el periodo)'));
});

test('totalesPorMoneda cae a los totales guardados si falta el desglose', () => {
    const sinDesglose = { total_usd: 18, total_cop: 24000, total_ves: 500 };
    assert.deepEqual(totalesPorMoneda(sinDesglose), { USD: 18, COP: 24000, VES: 500 });
    // Con desglose manda el desglose (lo recibido), no el equivalente
    assert.deepEqual(totalesPorMoneda(CIERRE), { USD: 12, COP: 24000, VES: 0 });
});

test('etiquetaCuenta rotula mesa, barra y cuenta sin área', () => {
    assert.equal(etiquetaCuenta({ mesa_numero: '7', area_nombre: 'Jardín' }), 'Mesa 7 (Jardín)');
    assert.equal(etiquetaCuenta({ mesa_numero: '3', area_nombre: 'Barra' }), 'Barra 3');
    assert.equal(etiquetaCuenta({ mesa_numero: '9' }), 'Mesa 9');
});
