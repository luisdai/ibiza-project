// ============================================================
//  test/impresoraUsb.test.mjs — impresora USB de la computadora
//
//  `services/impresoraUsb.js` habla con la API (y con React Native), así
//  que en Node se prueba la parte pura: `utils/impresoraUsb.mjs` (cómo se
//  convierte la lista de la computadora en «dispositivos» iguales a los de
//  Bluetooth, qué mensaje sale en cada caso) y `utils/base64.mjs`, que es
//  cómo viajan los bytes ESC/POS.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    RUTA_LISTAR,
    RUTA_IMPRIMIR,
    PREFIJO_USB,
    esDispositivoUsb,
    nombreImpresoraUsb,
    aDispositivoUsb,
    cuerpoImpresion,
    detalleDispositivo,
    mensajeBusqueda,
    avisoSinUsb,
    resumenImpresion,
} from '../src/utils/impresoraUsb.mjs';
import { bytesABase64 } from '../src/utils/base64.mjs';

// ─── Dispositivos ────────────────────────────────────────────
test('una impresora de la computadora se vuelve un dispositivo como los de Bluetooth', () => {
    const d = aDispositivoUsb({ nombre: 'POS-58', puerto: 'USB001', driver: 'Generic / Text Only' });
    assert.deepEqual(d, {
        nombre: 'POS-58',
        direccion: `${PREFIJO_USB}POS-58`,
        usb: true,
        puerto: 'USB001',
        driver: 'Generic / Text Only',
        emparejado: true,   // ya está instalada: no hay nada que emparejar
    });
    assert.equal(esDispositivoUsb(d), true);
    assert.equal(detalleDispositivo(d), 'USB001');
});

test('una impresora sin nombre no se puede usar', () => {
    assert.equal(aDispositivoUsb({ puerto: 'USB001' }), null);
    assert.equal(aDispositivoUsb({ nombre: '   ' }), null);
    assert.equal(aDispositivoUsb(null), null);
});

test('las de Bluetooth NO se confunden con las de USB', () => {
    const bt = { nombre: 'POS-58', direccion: '66:22:AA:BB:CC:DD' };
    assert.equal(esDispositivoUsb(bt), false);
    assert.equal(detalleDispositivo(bt), null);
    assert.equal(esDispositivoUsb({ virtual: true, direccion: 'VIRTUAL' }), false);
    // Un dispositivo guardado de una sesión anterior sigue siendo USB.
    assert.equal(esDispositivoUsb({ direccion: 'USB:POS-58', nombre: 'POS-58' }), true);
});

test('el nombre que se manda al servidor va sin el prefijo', () => {
    assert.equal(nombreImpresoraUsb({ direccion: 'USB:POS-58', nombre: 'POS-58' }), 'POS-58');
    assert.equal(nombreImpresoraUsb('USB:POS-58'), 'POS-58');
    assert.equal(nombreImpresoraUsb({ nombre: 'POS-58' }), 'POS-58');
});

test('el trabajo de impresión lleva la impresora y los bytes en base64', () => {
    const cuerpo = cuerpoImpresion({ direccion: 'USB:POS-58', nombre: 'POS-58', usb: true }, 'G0Fob2xh');
    assert.deepEqual(cuerpo, { impresora: 'POS-58', base64: 'G0Fob2xh' });
    assert.equal(RUTA_LISTAR, '/impresion/usb');
    assert.equal(RUTA_IMPRIMIR, '/impresion/usb/imprimir');
});

// ─── Mensajes de la pantalla ─────────────────────────────────
test('el mensaje del escaneo distingue Bluetooth de USB', () => {
    assert.match(mensajeBusqueda({ fisicas: 0, usb: 2 }), /2 impresora\(s\) de la computadora/);
    assert.match(mensajeBusqueda({ fisicas: 1, usb: 0 }), /1 impresora\(s\) Bluetooth/);
    assert.match(mensajeBusqueda({ fisicas: 1, usb: 1 }), /1 Bluetooth y 1 de la computadora/);
    assert.equal(mensajeBusqueda({ fisicas: 0, usb: 0 }), null);
});

test('si la computadora no puede, el aviso usa SU motivo', () => {
    assert.match(
        avisoSinUsb({ impresoras: [], motivo: 'El servicio «Cola de impresión» de Windows está detenido.' }),
        /Cola de impresión/
    );
    assert.match(
        avisoSinUsb({ impresoras: [], dispositivosSinCola: ['USB Thermal Printer'] }),
        /USB Thermal Printer/
    );
    assert.match(avisoSinUsb({ impresoras: [], error: 'sin conexión' }), /sin conexión/);
    // Con impresoras no hay nada que avisar, aunque el motivo venga cargado.
    assert.equal(avisoSinUsb({ impresoras: [{ nombre: 'POS-58' }], motivo: 'x' }), null);
});

test('el resultado de imprimir se traduce al contrato que ya usa la tablet', () => {
    assert.deepEqual(
        resumenImpresion({ impreso: true, impresora: 'POS-58', bytes: 120 }),
        { impreso: true, impresora: 'POS-58', bytes: 120 }
    );
    const fallo = resumenImpresion({ impreso: false, error: 'La impresora no recibió los datos.' });
    assert.equal(fallo.impreso, false);
    assert.match(fallo.error, /no recibió los datos/);
    // Sin respuesta (servidor caído) tampoco puede quedar sin mensaje.
    assert.match(resumenImpresion(null).error, /no respondió/);
});

// ─── Bytes a base64 ──────────────────────────────────────────
test('los bytes ESC/POS viajan en base64 sin cambiar', () => {
    // Btoa no existe en Node: se usa el camino manual, que es el mismo
    // resultado que el del navegador.
    const bytes = Uint8Array.from([0x1b, 0x40, 0x48, 0x6f, 0x6c, 0x61, 0x1d, 0x56, 0x42, 0x00]);
    const base64 = bytesABase64(bytes);

    assert.equal(base64, Buffer.from(bytes).toString('base64'));
    assert.deepEqual(Buffer.from(base64, 'base64'), Buffer.from(bytes));
});

test('un ticket largo (con logo) no rompe la conversión', () => {
    // 64 kB de bytes aleatorios: antes se armaba la cadena binaria de una
    // sola vez y un ticket con logo podía reventar la pila.
    const grandes = Uint8Array.from({ length: 64 * 1024 }, (_, i) => (i * 37) % 256);
    const base64 = bytesABase64(grandes);
    assert.equal(base64.length, Math.ceil((grandes.length / 3)) * 4);
    assert.deepEqual(Buffer.from(base64, 'base64'), Buffer.from(grandes));
});

test('un ticket vacío no explota', () => {
    assert.equal(bytesABase64(new Uint8Array()), '');
    assert.equal(bytesABase64(undefined), '');
});
