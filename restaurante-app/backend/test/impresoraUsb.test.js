// ============================================================
//  test/impresoraUsb.test.js — impresión por USB desde la computadora
//
//  Acá no se imprime nada: se reemplaza el puente con PowerShell por un
//  doble que (a) anota qué script y qué archivos se le pasaron y (b)
//  responde lo que la prueba necesite. Lo que se verifica es lo que se le
//  PIDE a Windows —los bytes exactos, el nombre de la impresora— y que los
//  archivos temporales nunca queden tirados en la computadora del local.
// ============================================================
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');
const impresoraUsb = require('../src/services/impresoraUsbService');
const { __internos } = impresoraUsb;

const {
    PATRON_DISPOSITIVO_IMPRESORA,
    esPuertoUsb,
    normalizarLista,
    normalizarImpresora,
    ordenarImpresoras,
    motivoLegible,
    motivoSinImpresoras,
    SCRIPT_LISTAR,
} = __internos;

// ─── Doble de PowerShell ─────────────────────────────────────
// `respuesta` es lo que el script habría escrito en el archivo de salida;
// puede ser una función (según los argumentos) o un texto fijo.
let respuesta = '';
let llamadas = [];

function arg(args, nombre) {
    const i = args.indexOf(nombre);
    return i === -1 ? null : args[i + 1];
}

__internos.setEjecutarPowerShell(async (archivoScript, args) => {
    const salida = arg(args, '-Salida');
    llamadas.push({
        script: fs.readFileSync(archivoScript, 'utf8'),
        args,
        archivoTicket: arg(args, '-Archivo'),
        impresora: arg(args, '-Impresora'),
        salida,
        // Los temporales se leen AHORA: el servicio los borra al terminar.
        ticket: arg(args, '-Archivo') ? fs.readFileSync(arg(args, '-Archivo')) : null,
    });
    const texto = typeof respuesta === 'function' ? respuesta(args) : respuesta;
    fs.writeFileSync(salida, texto ?? '', 'utf8');
    return { stdout: '', stderr: '' };
});

const temporales = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('ibizi-usb-'));

before(() => {
    llamadas = [];
    respuesta = '';
});

// ─── Puertos ─────────────────────────────────────────────────
test('sólo los puertos locales cuentan como USB', () => {
    for (const puerto of ['USB001', 'usb002', 'DOT4_001', 'COM3', 'LPT1']) {
        assert.equal(esPuertoUsb(puerto), true, `${puerto} debería ser USB`);
    }
    for (const puerto of ['IP_192.168.1.50', 'WSD-8f2c', 'nul', '', null, undefined, 'PDF']) {
        assert.equal(esPuertoUsb(puerto), false, `${String(puerto)} NO debería ser USB`);
    }
});

test('una impresora se normaliza con su puerto y se marca si es USB', () => {
    assert.deepEqual(
        normalizarImpresora({ nombre: ' POS-58 ', driver: 'Generic', puerto: 'USB001', estado: 'Normal' }),
        { nombre: 'POS-58', driver: 'Generic', puerto: 'USB001', estado: 'Normal', usb: true }
    );
    // Windows puede no devolver driver ni estado: no puede romper nada.
    assert.deepEqual(
        normalizarImpresora({ nombre: 'Red' }),
        { nombre: 'Red', driver: null, puerto: null, estado: null, usb: false }
    );
});

test('ConvertTo-Json: una sola impresora llega como objeto y no como lista', () => {
    assert.deepEqual(normalizarLista({ nombre: 'A' }), [{ nombre: 'A' }]);
    assert.deepEqual(normalizarLista([{ nombre: 'A' }, { nombre: 'B' }]).length, 2);
    assert.deepEqual(normalizarLista(null), []);
    assert.deepEqual(normalizarLista(undefined), []);
});

test('las USB van primero y no se repiten', () => {
    const lista = ordenarImpresoras([
        { nombre: 'Zebra Red', puerto: 'IP_10.0.0.9', usb: false },
        { nombre: 'POS-58', puerto: 'USB001', usb: true },
        { nombre: 'pos-58 ', puerto: 'USB001', usb: true },   // repetida
        { nombre: '', puerto: 'USB009', usb: true },          // sin nombre
        { nombre: 'Bixolon', puerto: 'USB002', usb: true },
    ]);
    assert.deepEqual(lista.map((i) => i.nombre), ['Bixolon', 'POS-58', 'Zebra Red']);
});

// ─── Mensajes cuando Windows no puede ────────────────────────
test('la cola de impresión detenida se explica con esas palabras', () => {
    const texto = motivoLegible(new Error('El servicio de cola de impresión es inaccesible.'));
    assert.match(texto, /Cola de impresión/);
    assert.match(texto, /services\.msc/);
    // La instrucción tiene que servir sin buscar en internet: sale el comando.
    assert.match(texto, /Start-Service Spooler/);
});

test('sin impresoras, el motivo distingue las tres causas', () => {
    // 1. Windows acepta trabajos, pero no hay ninguna impresora instalada.
    assert.match(motivoSinImpresoras({ spooler: 'Running' }), /no tiene ninguna impresora instalada/);

    // 2. La cola de impresión está caída (Get-Printer devuelve vacío y esto
    //    se veía como «no hay impresoras» sin explicación).
    assert.match(motivoSinImpresoras({ spooler: 'Stopped' }), /Cola de impresión/);

    // 3. Hay una impresora USB conectada pero sin cola instalada.
    assert.match(
        motivoSinImpresoras({ spooler: 'Running', dispositivosSinCola: ['USB Thermal Printer'] }),
        /USB Thermal Printer/
    );

    // Con impresoras, no hay nada que explicar.
    assert.equal(motivoSinImpresoras({ impresoras: [{ nombre: 'POS-58' }], spooler: 'Running' }), null);
});

// ─── Filtro de dispositivos USB ──────────────────────────────
// Es lo que decide si la tablet puede decir «Windows tiene conectada
// <impresora>, instálale la cola»: si el filtro es ancho de más, aparece
// cualquier hub; si es estrecho de más, no aparece nada y el aviso se
// pierde.
test('el filtro reconoce térmicas y no confunde hubs con impresoras', () => {
    const pasan = (nombres) => nombres.filter((n) => PATRON_DISPOSITIVO_IMPRESORA.test(n));

    assert.deepEqual(
        pasan([
            'USB Thermal Printer',
            'POS-58 Printer',
            'Xprinter XP-80C',
            'Rongta RP80',
            '58mm Thermal Receipt Printer',
            'Impresora térmica 80mm',
        ]).length,
        6
    );

    // «Dispositivo compuesto USB» contiene «pos»: por eso el patrón pide
    // «pos-<dígito>» y no «pos» suelto.
    assert.deepEqual(
        pasan(['Dispositivo compuesto USB', 'Generic USB Hub', 'Concentrador raíz USB', 'USB Mass Storage Device']),
        []
    );

    // El patrón tiene que viajar DENTRO del script: si la interpolación se
    // rompe, el script compara con el texto literal y no filtra nada.
    assert.match(SCRIPT_LISTAR, new RegExp(PATRON_DISPOSITIVO_IMPRESORA.source));
    assert.doesNotMatch(SCRIPT_LISTAR, /\$\{PATRON_DISPOSITIVO_IMPRESORA\.source\}/);
});

// ─── Listar (contra el doble) ────────────────────────────────
test('listarImpresoras lee el JSON de Windows y ordena por USB', async () => {
    llamadas = [];
    respuesta = JSON.stringify({
        spooler: 'Running',
        impresoras: [
            { nombre: 'HP LaserJet', driver: 'HP', puerto: 'IP_10.0.0.4', estado: 'Normal' },
            { nombre: 'POS-58', driver: 'Generic / Text Only', puerto: 'USB001', estado: 'Normal' },
        ],
        dispositivos: [],
    });

    const r = await impresoraUsb.listarImpresoras();

    assert.equal(r.soportado, true);
    assert.equal(r.motivo, null);
    assert.deepEqual(r.impresoras.map((i) => i.nombre), ['POS-58', 'HP LaserJet']);
    assert.equal(r.impresoras[0].usb, true);
    assert.equal(r.impresoras[1].usb, false);
    assert.equal(impresoraUsb.datosImpresora().soportado, true);
});

test('listarImpresoras no deja archivos temporales y no lanza si Windows falla', async () => {
    const antes = temporales().length;
    respuesta = 'no es json';

    const r = await impresoraUsb.listarImpresoras();

    assert.equal(r.soportado, true);
    assert.deepEqual(r.impresoras, []);
    assert.ok(r.motivo, 'tiene que explicar por qué no hay impresoras');
    assert.equal(temporales().length, antes, 'no puede dejar .ps1 ni .json tirados');
});

// ─── Imprimir (contra el doble) ──────────────────────────────
test('imprimirRaw manda los bytes EXACTOS y limpia los temporales', async () => {
    llamadas = [];
    const antes = temporales().length;
    respuesta = '';   // cadena vacía = Windows aceptó el trabajo

    const bytes = Buffer.from('\x1B\x40Hola Iz\u00e7a\n\x1D\x56\x42\x00', 'latin1');
    const r = await impresoraUsb.imprimirRaw({ impresora: 'POS-58', bytes });

    assert.equal(r.impreso, true);
    assert.equal(r.impresora, 'POS-58');
    assert.equal(r.bytes, bytes.length);

    const llamada = llamadas.at(-1);
    assert.equal(llamada.impresora, 'POS-58');
    assert.deepEqual(llamada.ticket, bytes, 'la impresora tiene que recibir los mismos bytes ESC/POS');
    // El script que se ejecuta es el que habla con el spooler en modo RAW.
    assert.match(llamada.script, /StartDocPrinter/);
    assert.match(llamada.script, /WritePrinter/);
    assert.match(llamada.script, /"RAW"/);

    assert.equal(temporales().length, antes, 'no puede dejar el ticket en un temporal');
});

test('Uint8Array (lo que manda la tablet en base64) también funciona', async () => {
    const bytes = Uint8Array.from([0x1b, 0x40, 0x41]);
    const r = await impresoraUsb.imprimirRaw({ impresora: 'POS-58', bytes });
    assert.equal(r.impreso, true);
    assert.deepEqual(llamadas.at(-1).ticket, Buffer.from(bytes));
});

test('si Windows explica un error, se devuelve tal cual', async () => {
    respuesta = "Windows no encuentra la impresora 'POS-58' en esta computadora.";
    const r = await impresoraUsb.imprimirRaw({ impresora: 'POS-58', bytes: Buffer.from('x') });
    assert.equal(r.impreso, false);
    assert.match(r.error, /no encuentra la impresora/);
});

// Sin esto el fallo más común de todos (la cola de impresión caída) llega
// como «Windows no encuentra la impresora», que manda a revisar el cable
// cuando el problema está en un servicio de Windows.
test('un fallo por la cola de impresión se traduce al aviso accionable', async () => {
    respuesta =
        "Windows no encuentra la impresora 'POS-58' en esta computadora: " +
        'El servicio de cola de impresión no está iniciado.';

    const r = await impresoraUsb.imprimirRaw({ impresora: 'POS-58', bytes: Buffer.from('x') });

    assert.equal(r.impreso, false);
    assert.equal(r.impresora, 'POS-58');
    assert.match(r.error, /Cola de impresión/);
    assert.match(r.error, /Start-Service Spooler/);
});

test('sin nombre de impresora o sin bytes no se llama a Windows', async () => {
    llamadas = [];
    const sinNombre = await impresoraUsb.imprimirRaw({ impresora: '  ', bytes: Buffer.from('x') });
    assert.equal(sinNombre.impreso, false);
    assert.match(sinNombre.error, /qué impresora/);

    const sinBytes = await impresoraUsb.imprimirRaw({ impresora: 'POS-58', bytes: Buffer.alloc(0) });
    assert.equal(sinBytes.impreso, false);
    assert.match(sinBytes.error, /vacío/);

    assert.equal(llamadas.length, 0, 'no se ejecuta PowerShell sin nada que imprimir');
});

test('el ticket de prueba trae los comandos ESC/POS de inicio y corte', () => {
    const bytes = impresoraUsb.bytesPrueba();
    assert.equal(bytes.subarray(0, 2).toString('latin1'), '\x1B\x40');
    assert.match(bytes.toString('latin1'), /IMPRESION USB DE PRUEBA/);
    assert.ok(bytes.subarray(-4).equals(Buffer.from('\x1D\x56\x42\x00', 'latin1')), 'tiene que cortar el papel');
});

// ─── Las rutas de la API ─────────────────────────────────────
let server;
let baseUrl;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
});

after(async () => {
    await server.close();
});

async function login() {
    const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    return r.json.token;
}

test('GET /impresion/usb exige token', async () => {
    const r = await request(baseUrl, '/api/v1/impresion/usb');
    assert.equal(r.status, 401);
});

test('GET /impresion/usb devuelve las impresoras de la computadora', async () => {
    respuesta = JSON.stringify({
        spooler: 'Running',
        impresoras: [{ nombre: 'POS-58', driver: 'Generic', puerto: 'USB001', estado: 'Normal' }],
        dispositivos: [],
    });

    const r = await request(baseUrl, '/api/v1/impresion/usb', { token: await login() });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.impresoras.length, 1);
    assert.equal(r.json.impresoras[0].nombre, 'POS-58');
    assert.equal(r.json.impresoras[0].usb, true);
});

test('POST /impresion/usb/imprimir imprime los bytes que manda la tablet', async () => {
    llamadas = [];
    respuesta = '';

    const r = await request(baseUrl, '/api/v1/impresion/usb/imprimir', {
        method: 'POST',
        token: await login(),
        body: { impresora: 'POS-58', base64: Buffer.from('\x1B\x40Ticket', 'latin1').toString('base64') },
    });

    assert.equal(r.status, 200);
    assert.equal(r.json.impreso, true);
    assert.equal(r.json.impresora, 'POS-58');
    assert.deepEqual(llamadas.at(-1).ticket, Buffer.from('\x1B\x40Ticket', 'latin1'));
});

test('POST /impresion/usb/imprimir con { prueba: true } no necesita ticket', async () => {
    llamadas = [];
    respuesta = '';

    const r = await request(baseUrl, '/api/v1/impresion/usb/imprimir', {
        method: 'POST',
        token: await login(),
        body: { impresora: 'POS-58', prueba: true },
    });

    assert.equal(r.status, 200);
    assert.equal(r.json.impreso, true);
    assert.match(llamadas.at(-1).ticket.toString('latin1'), /IMPRESION USB DE PRUEBA/);
});

test('al imprimir sin impresora o sin ticket responde 400', async () => {
    const token = await login();

    const sinImpresora = await request(baseUrl, '/api/v1/impresion/usb/imprimir', {
        method: 'POST', token, body: { base64: 'AA==' },
    });
    assert.equal(sinImpresora.status, 400);
    assert.match(sinImpresora.json.error.message, /impresora USB/);

    const sinTicket = await request(baseUrl, '/api/v1/impresion/usb/imprimir', {
        method: 'POST', token, body: { impresora: 'POS-58' },
    });
    assert.equal(sinTicket.status, 400);
    assert.match(sinTicket.json.error.message, /base64/);

    const vacio = await request(baseUrl, '/api/v1/impresion/usb/imprimir', {
        method: 'POST', token, body: { impresora: 'POS-58', base64: '   ' },
    });
    assert.equal(vacio.status, 400);
});

test('si la impresora falla, la respuesta lo dice sin romper la comanda', async () => {
    respuesta = 'La impresora no recibió los datos: El sistema no puede encontrar el archivo especificado.';

    const r = await request(baseUrl, '/api/v1/impresion/usb/imprimir', {
        method: 'POST',
        token: await login(),
        body: { impresora: 'POS-58', base64: Buffer.from('x').toString('base64') },
    });

    assert.equal(r.status, 200, 'un fallo de la impresora no es un error del servidor');
    assert.equal(r.json.impreso, false);
    assert.match(r.json.error, /no recibió los datos/);
});
