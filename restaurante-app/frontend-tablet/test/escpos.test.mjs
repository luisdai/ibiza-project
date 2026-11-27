// ============================================================
//  test/escpos.test.mjs — los BYTES que van a la impresora
//
//  El texto del papel se prueba en documentoTicket.test.mjs, pero lo que
//  sale por la impresora son los bytes de `construirFacturaBytes`. Ese
//  camino se rompió una vez (una función no importada) y el papel de la
//  cuenta no salía: se detectó probando a mano, no con una prueba.
//  Aquí se ejecuta el armado del documento COMPLETO, cuenta y factura.
//  Se ejecuta con:  cd frontend-tablet && npm test
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    construirFacturaBytes,
    construirTicketBytes,
    construirQrBytes,
    textoPlanoFactura,
} from '../src/services/escpos.mjs';
import { TIPO_CUENTA, TIPO_FACTURA } from '../src/utils/documentoTicket.mjs';

// Los bytes van en CP850, así que se comparan contra su versión sin
// acentos ni caracteres raros (que es la que la impresora entiende).
const comoTexto = (bytes) => String.fromCharCode(...bytes);

const documento = (tipo) => ({
    tipo,
    negocio: 'IBIZA Restaurante',
    numero: 31,
    mesa: 1,
    area: 'Interior',
    mesero: 'Administrador',
    fecha: '16/09/2026 15:20',
    items: [
        { cantidad: 2, nombre: 'Mojito', precio_unitario_cop: 22400, subtotal_cop: 44800, subtotal_usd: 14 },
        { cantidad: 1, nombre: 'Picada', precio_unitario_cop: 35000, subtotal_cop: 35000, subtotal_usd: 10.94 },
    ],
    totales: { total_cop: 79800, total_usd: 24.94, total_ves: 911.7 },
});

test('la CUENTA se imprime entera y con su propio rótulo', () => {
    const bytes = construirFacturaBytes({
        ...documento(TIPO_CUENTA),
        cuenta: { pagado_usd: 12.5, pagado_cop: 40000, saldo_usd: 12.44, saldo_cop: 39800 },
    });
    assert.ok(bytes.length > 100, 'el papel tiene bytes de verdad');
    const papel = comoTexto(bytes);
    assert.match(papel, /CUENTA DEL CLIENTE/);
    assert.match(papel, /TOTAL A PAGAR/);
    assert.match(papel, /Abonado/);
    assert.match(papel, /SALDO A PAGAR/);
    assert.match(papel, /NO ES COMPROBANTE DE PAGO/);
    assert.ok(!papel.includes('FACTURA DE CONSUMO'), 'la cuenta no se imprime como factura');
});

test('la FACTURA se imprime con su rótulo y sin aviso de pre-cuenta', () => {
    const papel = comoTexto(construirFacturaBytes(documento(TIPO_FACTURA)));
    assert.match(papel, /FACTURA DE CONSUMO/);
    assert.match(papel, /TOTAL/);
    assert.ok(!papel.includes('NO ES COMPROBANTE'));
    assert.match(papel, /2x Mojito/);
});

test('un documento con logo que no trae mapa de bits no rompe la impresión', () => {
    // La impresora puede no soportar GS v 0: el resto del papel sale igual.
    const bytes = construirFacturaBytes({ ...documento(TIPO_FACTURA), logo: null });
    assert.match(comoTexto(bytes), /FACTURA DE CONSUMO/);
});

test('el texto de la vista previa sale del mismo módulo que el papel', () => {
    const cuenta = { ...documento(TIPO_CUENTA), cuenta: { pagado_usd: 12.5 } };
    const texto = textoPlanoFactura(cuenta);
    assert.match(texto, /CUENTA DEL CLIENTE/);
    assert.equal(texto, textoPlanoFactura(cuenta), 'es determinista');
});

test('la factura respeta el ancho de la impresora de 80 mm', () => {
    // Los bytes son los que salen por el papel: si el ancho no llega hasta
    // aquí, la factura vuelve a salir a 32 columnas en una térmica de 80 mm.
    const papel = comoTexto(construirFacturaBytes(documento(TIPO_FACTURA), { ancho: 48 }));
    assert.ok(papel.includes('='.repeat(48)), 'el separador ocupa las 48 columnas');
    assert.ok(papel.includes('-'.repeat(48)));
    // La vista previa usa el mismo ancho que el papel.
    const previa = textoPlanoFactura(documento(TIPO_FACTURA), { ancho: 48 });
    assert.ok(previa.includes('='.repeat(48)));
});

test('el total en doble ancho no se enrolla en la de 80 mm', () => {
    // ESC ! 0x30 imprime en doble ancho: cada carácter ocupa DOS columnas, así
    // que la línea del total debe armarse a la mitad del ancho del papel (24
    // en la de 80 mm) o se parte en dos renglones.
    const papel = comoTexto(construirFacturaBytes(documento(TIPO_FACTURA), { ancho: 48 }));
    const esperado = `TOTAL${' '.repeat(24 - 5 - 10)}79.800 COP`;   // 24 columnas = 48 en doble ancho
    const malo = `TOTAL${' '.repeat(48 - 5 - 10)}79.800 COP`;       // armado al ancho completo: se enrolla
    assert.ok(papel.includes(esperado), 'el total se arma a la mitad del ancho');
    assert.ok(!papel.includes(malo), 'el total NO se arma al ancho completo (se enrollaría)');
});

test('la comanda (ticket) y el QR siguen armándose', () => {
    // Regresión: son los otros dos papeles que salen por la misma impresora.
    const comanda = construirTicketBytes({
        titulo: 'COMANDA',
        mesa_numero: '5',
        orden_id: 12,
        items: [{ cantidad: 1, nombre: 'Mojito', subtotal_usd: 7, subtotal_cop: 22400 }],
        subtotal_usd: 7,
    });
    assert.ok(comanda.length > 50);
    assert.match(comoTexto(comanda), /COMANDA/);

    const qr = construirQrBytes('http://192.168.1.50:8092/?mesa=5');
    assert.ok(qr.length > 20);
});
