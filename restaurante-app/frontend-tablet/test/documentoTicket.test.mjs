// ============================================================
//  test/documentoTicket.test.mjs — el papel que sale por la impresora
//
//  Son dos documentos distintos y el cliente los lee en la mesa:
//
//   · CUENTA  — «cuánto llevo pedido», se pide antes de pagar. No es
//               comprobante y lo tiene que decir.
//   · FACTURA — lo que ya se pagó.
//
//  Si la cuenta saliera con la cabecera «FACTURA DE CONSUMO», el cliente
//  creería que ya pagó; si la factura perdiera su rótulo, no habría
//  comprobante. Por eso el texto se prueba aquí.
//  Se ejecuta con:  cd frontend-tablet && npm test
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    ANCHO_DOCUMENTO,
    ANCHO_PAPEL_58,
    ANCHO_PAPEL_80,
    ANCHO_PAPEL_POR_DEFECTO,
    MENSAJE_CUENTA_POR_DEFECTO,
    MENSAJE_FACTURA_POR_DEFECTO,
    TIPO_CUENTA,
    TIPO_FACTURA,
    abonosDocumento,
    agruparPorPersona,
    esCuenta,
    etiquetaTotal,
    filaDocumento,
    formatearMonto,
    lineaDocumento,
    lineasAbonos,
    mensajeDocumento,
    normalizarAncho,
    textoDocumento,
    tituloDocumento,
} from '../src/utils/documentoTicket.mjs';

// Un documento realista (los importes van en pesos, la moneda del menú).
const cuentaBase = () => ({
    negocio: 'IBIZA Restaurante',
    numero: 31,
    mesa: 1,
    area: 'Interior',
    mesero: 'Administrador',
    fecha: '16/09/2026 15:20',
    items: [
        { cantidad: 2, nombre: 'Mojito', precio_unitario_cop: 22400, subtotal_cop: 44800, subtotal_usd: 14 },
        { cantidad: 1, nombre: 'Picada para 2', precio_unitario_cop: 35000, subtotal_cop: 35000, subtotal_usd: 10.94 },
    ],
    totales: { total_cop: 79800, total_usd: 24.94, total_ves: 911.7 },
});

const factura = () => ({ ...cuentaBase(), tipo: TIPO_FACTURA, mensaje: MENSAJE_FACTURA_POR_DEFECTO });
const cuenta = () => ({ ...cuentaBase(), tipo: TIPO_CUENTA, mensaje: MENSAJE_CUENTA_POR_DEFECTO });

const lineas = (texto) => texto.split('\n').filter((l) => l !== '');

test('la CUENTA no se anuncia como factura: es una cuenta para revisar', () => {
    const papel = textoDocumento(cuenta());
    assert.match(papel, /CUENTA DEL CLIENTE/);
    assert.match(papel, /TOTAL A PAGAR/);
    assert.ok(!papel.includes('FACTURA DE CONSUMO'), 'la pre-cuenta no puede decir «factura»');
    assert.ok(!papel.includes('FACTURA'), 'ninguna línea de la cuenta menciona una factura');
});

test('la CUENTA avisa que no es comprobante de pago', () => {
    const papel = textoDocumento(cuenta());
    assert.match(papel, /CUENTA PARA REVISIÓN/);
    assert.match(papel, /NO ES COMPROBANTE DE PAGO/);
});

test('la FACTURA sigue saliendo como comprobante del pago', () => {
    const papel = textoDocumento(factura());
    assert.match(papel, /FACTURA DE CONSUMO/);
    assert.match(papel, /TOTAL/);
    assert.ok(!papel.includes('NO ES COMPROBANTE'), 'la factura no lleva el aviso de la cuenta');
    assert.ok(!papel.includes('CUENTA DEL CLIENTE'));
});

test('un documento viejo sin `tipo` se imprime como factura', () => {
    const viejo = cuentaBase();          // sin `tipo`
    assert.equal(esCuenta(viejo), false);
    assert.equal(tituloDocumento(viejo), 'FACTURA DE CONSUMO');
    assert.equal(etiquetaTotal(viejo), 'TOTAL');
    assert.match(textoDocumento(viejo), /FACTURA DE CONSUMO/);
});

test('cabeceras y rótulos por tipo', () => {
    assert.equal(tituloDocumento({ tipo: TIPO_CUENTA }), 'CUENTA DEL CLIENTE');
    assert.equal(tituloDocumento({ tipo: TIPO_FACTURA }), 'FACTURA DE CONSUMO');
    assert.equal(etiquetaTotal({ tipo: TIPO_CUENTA }), 'TOTAL A PAGAR');
    assert.equal(etiquetaTotal({ tipo: TIPO_FACTURA }), 'TOTAL');
    assert.equal(esCuenta({ tipo: TIPO_CUENTA }), true);
    assert.equal(esCuenta({ tipo: TIPO_FACTURA }), false);
    assert.equal(esCuenta(null), false);
});

test('el pie es el del tipo del documento (y el escrito a mano manda)', () => {
    assert.equal(mensajeDocumento({ tipo: TIPO_CUENTA }), MENSAJE_CUENTA_POR_DEFECTO);
    assert.equal(mensajeDocumento({ tipo: TIPO_FACTURA }), MENSAJE_FACTURA_POR_DEFECTO);
    assert.equal(mensajeDocumento({ tipo: TIPO_CUENTA, mensaje: 'PIE PROPIO' }), 'PIE PROPIO');
    assert.equal(mensajeDocumento({ tipo: TIPO_FACTURA, mensaje: '   ' }), MENSAJE_FACTURA_POR_DEFECTO);
});

test('la cuenta lleva los ítems, el unitario y el total en pesos', () => {
    const papel = textoDocumento(cuenta());
    assert.match(papel, /2x Mojito/);
    assert.match(papel, /44\.800 COP/);          // subtotal del ítem
    assert.match(papel, /2 x 22\.400 COP/);      // unitario (cantidad > 1)
    assert.match(papel, /1x Picada para 2/);
    assert.match(papel, /35\.000 COP/);
    assert.match(papel, /79\.800 COP/);          // total a pagar
    assert.match(papel, /en USD/);
    assert.match(papel, /24,94/);                // equivalencia del día
    assert.match(papel, /en Bs\./);
    // Datos de la mesa y de quien atiende
    assert.match(papel, /Cuenta: #31/);
    assert.match(papel, /Mesa: 1 \(Interior\)/);
    assert.match(papel, /Atendido por: Administrador/);
});

test('la cuenta se agrupa por persona cuando se dividió el pedido', () => {
    const doc = {
        ...factura(),
        items: [
            { cantidad: 1, nombre: 'Mojito', subtotal_cop: 24000, subtotal_usd: 6, persona: 1 },
            { cantidad: 1, nombre: 'Margarita', subtotal_cop: 28000, subtotal_usd: 7, persona: 2 },
            { cantidad: 1, nombre: 'Picada', subtotal_cop: 20000, subtotal_usd: 5 },
        ],
    };
    const papel = textoDocumento(doc, { ancho: 48 });
    assert.match(papel, /-- PERSONA 1/);
    assert.match(papel, /-- PERSONA 2/);
    assert.match(papel, /-- COMPARTIDO/);
    assert.match(papel, /1x Mojito/);
    assert.match(papel, /Subtotal/);
    // Ninguna línea del papel se pasa del ancho, ni con las cabeceras
    for (const l of lineas(papel)) {
        assert.ok(l.length <= 48, `línea de ${l.length}: «${l}»`);
    }

    // La agrupación (que también usa la vista en pantalla) separa por persona
    const grupos = agruparPorPersona(doc.items);
    assert.deepEqual(grupos.map((g) => g.persona), [1, 2, null]);
    assert.equal(grupos[0].subtotal_cop, 24000);
    assert.equal(grupos[1].subtotal_usd, 7);
    assert.equal(grupos[2].compartido, true);
    assert.equal(grupos[2].subtotal_cop, 20000);
});

test('con nombres, cada grupo del papel va a nombre del comensal', () => {
    const doc = {
        ...factura(),
        nombres: ['Ana', null, 'Luis'],
        items: [
            { cantidad: 1, nombre: 'Mojito', subtotal_cop: 24000, subtotal_usd: 6, persona: 1 },
            { cantidad: 1, nombre: 'Margarita', subtotal_cop: 28000, subtotal_usd: 7, persona: 2 },
            { cantidad: 1, nombre: 'Picada', subtotal_cop: 20000, subtotal_usd: 5, persona: 3 },
        ],
    };
    const papel = textoDocumento(doc, { ancho: 48 });
    assert.match(papel, /-- ANA/);
    assert.match(papel, /-- LUIS/);
    // Quien no tiene nombre sigue numerado
    assert.match(papel, /-- PERSONA 2/);
    assert.ok(!/-- PERSONA 1/.test(papel), 'la persona 1 tiene nombre: no se numera');

    // El nombre más largo que el papel no lo desborda
    const largo = { ...doc, nombres: ['Nombre larguísimo de comensal'] };
    for (const l of lineas(textoDocumento(largo, { ancho: 48 }))) {
        assert.ok(l.length <= 48, `línea de ${l.length}: «${l}»`);
    }

    // La agrupación que usa la pantalla también trae el nombre
    assert.deepEqual(agruparPorPersona(doc.items, doc.nombres).map((g) => g.nombre), ['Ana', null, 'Luis']);
    assert.equal(agruparPorPersona(doc.items)[0].nombre, null);
});

test('un ítem de uno no repite el unitario', () => {
    const papel = textoDocumento(cuenta());
    assert.ok(!/1 x 35\.000 COP/.test(papel), 'no tiene sentido repetir el precio cuando es 1');
});

test('ninguna línea del papel pasa del ancho de la impresora', () => {
    // Un importe que no quepa se parte en dos líneas, nunca se desborda:
    // en el papel una línea larga se enrolla y rompe la columna.
    for (const doc of [cuenta(), factura()]) {
        for (const l of lineas(textoDocumento(doc))) {
            assert.ok(
                l.length <= ANCHO_DOCUMENTO,
                `línea de ${l.length} caracteres (máx ${ANCHO_DOCUMENTO}): «${l}»`
            );
        }
    }
    // Un nombre de producto más largo que el papel se envuelve y el importe
    // baja a la línea siguiente (queda alineado a la derecha).
    const larga = filaDocumento('1x Un producto con un nombre larguísimo de verdad', '123.456 COP');
    for (const l of lineas(larga)) {
        assert.ok(l.length <= ANCHO_DOCUMENTO, `no se partió: «${l}»`);
    }
    assert.ok(larga.includes('123.456 COP'));
    assert.ok(lineas(larga).length > 1, 'una línea larga ocupa más de una línea de papel');
    // La descripción se parte en varias líneas y el importe queda alineado
    // a la derecha (termina en la última columna del papel)
    const ultimaLinea = lineas(larga).pop();
    assert.ok(ultimaLinea.endsWith('123.456 COP'), `el importe se perdió: «${ultimaLinea}»`);
    assert.equal(ultimaLinea.length, ANCHO_DOCUMENTO);
    assert.match(larga, /1x Un producto con un/);
    // Una palabra gigante (sin espacios) se corta a lo bruto, no se enrolla
    const sinEspacios = filaDocumento('x'.repeat(40), '1 COP');
    for (const l of lineas(sinEspacios)) {
        assert.ok(l.length <= ANCHO_DOCUMENTO);
    }
});

test('la cuenta con abonos muestra lo pagado y lo que falta', () => {
    const conAbono = {
        ...cuenta(),
        cuenta: { pagado_usd: 12.5, pagado_cop: 40000, saldo_usd: 12.44, saldo_cop: 39800 },
    };
    const papel = textoDocumento(conAbono);
    assert.match(papel, /Abonado\s+40\.000 COP/);
    assert.match(papel, /SALDO A PAGAR\s+39\.800 COP/);
    // Las filas estructuradas (para la pantalla) dicen lo mismo que el papel
    assert.deepEqual(abonosDocumento(conAbono), [
        { izquierda: '  Abonado', derecha: '40.000 COP' },
        { izquierda: '  SALDO A PAGAR', derecha: '39.800 COP' },
    ]);
});

test('sin abonos no aparece ninguna línea de saldo', () => {
    const limpio = textoDocumento(cuenta());
    assert.ok(!limpio.includes('Abonado'), 'una cuenta sin abonos no habla de abonos');
    assert.ok(!limpio.includes('SALDO A PAGAR'));
    assert.deepEqual(lineasAbonos(cuenta()), []);
    assert.deepEqual(lineasAbonos({ ...cuenta(), cuenta: { pagado_usd: 0, pagado_cop: 0 } }), []);
});

test('la división entre comensales NO se imprime', () => {
    // El reparto sirve para cobrar en pantalla; el papel es de la cuenta
    // completa. Si algún día alguien lo cuela en el documento, esto falla.
    const conReparto = {
        ...cuenta(),
        reparto: { personas: 2, cuota_usd: 12.47, por_persona: [{ persona: 1, pendiente_usd: 12.47 }] },
        personas: 2,
    };
    const papel = textoDocumento(conReparto);
    assert.ok(!/persona/i.test(papel), 'el papel no reparte la cuenta entre personas');
    assert.ok(!papel.includes('12,47'));
});

test('el papel se adapta al ancho de la impresora (80 mm · 48 columnas)', () => {
    // Es la queja real: la térmica que cobra es de 80 mm. El mismo documento
    // armado a 48 columnas no deja ninguna línea fuera del papel y los
    // separadores llegan hasta el borde.
    assert.equal(ANCHO_PAPEL_POR_DEFECTO, ANCHO_PAPEL_80);
    assert.equal(ANCHO_PAPEL_80, 48);
    assert.equal(ANCHO_PAPEL_58, 32);

    const papel = textoDocumento(cuenta(), { ancho: ANCHO_PAPEL_80 });
    for (const l of lineas(papel)) {
        assert.ok(l.length <= ANCHO_PAPEL_80, `línea de ${l.length} (>48): «${l}»`);
    }
    assert.ok(papel.includes('='.repeat(48)), 'el separador ocupa las 48 columnas');
    assert.ok(!papel.includes('='.repeat(49)), 'no se pasa del papel');
    // El mismo documento a 58 mm sigue cabiendo en 32.
    for (const l of lineas(textoDocumento(cuenta(), { ancho: ANCHO_PAPEL_58 }))) {
        assert.ok(l.length <= ANCHO_PAPEL_58, `línea de ${l.length} (>32): «${l}»`);
    }
});

test('normalizarAncho cae al ancho de referencia ante valores raros', () => {
    assert.equal(normalizarAncho(48), 48);
    assert.equal(normalizarAncho('48'), 48);
    assert.equal(normalizarAncho(48.9), 48);
    assert.equal(normalizarAncho(undefined), ANCHO_DOCUMENTO);
    assert.equal(normalizarAncho(0), ANCHO_DOCUMENTO);
    assert.equal(normalizarAncho(999), ANCHO_DOCUMENTO);
    assert.equal(normalizarAncho(null, ANCHO_PAPEL_80), ANCHO_PAPEL_80);
    assert.equal(lineaDocumento('=', 48), `${'='.repeat(48)}\n`);
});

test('formato de importes del papel', () => {
    assert.equal(formatearMonto(79800, 0), '79.800');
    assert.equal(formatearMonto(24.94), '24,94');
    assert.equal(formatearMonto(undefined), '—');
    assert.equal(formatearMonto('no es un número'), '—');
    assert.equal(lineaDocumento('='), `${'='.repeat(ANCHO_DOCUMENTO)}\n`);
    assert.equal(lineaDocumento().length, ANCHO_DOCUMENTO + 1);
});
