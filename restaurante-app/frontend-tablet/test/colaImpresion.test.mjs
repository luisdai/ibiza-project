// ============================================================
//  test/colaImpresion.test.mjs — cola de impresión (Bar / Parrilla)
//
//  `services/impresoraService.js` habla con el hardware (Bluetooth y
//  React Native), así que en Node se prueba su parte pura:
//  `utils/colaImpresion.mjs` — el reparto de los ítems por área, el
//  ciclo estricto connect → imprimir → disconnect, y la cola secuencial
//  con su espera de 300 ms.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    AREAS,
    ESPERA_ENTRE_TAREAS_MS,
    normalizarArea,
    areasDeItem,
    filtrarPorArea,
    repartirPorArea,
    areasConItems,
    ticketsPorArea,
    destinoDeArea,
    macDeDispositivo,
    filasVinculacion,
    enviarAlDriver,
    cicloDeImpresion,
    crearColaImpresion,
    resumenColaImpresion,
    avisoSinImpresora,
} from '../src/utils/colaImpresion.mjs';

// ─── Reparto por área ────────────────────────────────────────
test('cada ítem cae en su área y los de «ambas» salen en las dos', () => {
    const items = [
        { nombre: 'Mojito', impresora: 'bar' },
        { nombre: 'Parrilla Mixta', impresora: 'parrilla' },
        { nombre: 'Picada', impresora: 'ambas' },
        { nombre: 'Agua', impresora: null },          // sin dato → barra (igual que el backend)
    ];

    assert.deepEqual(repartirPorArea(items).bar.map((i) => i.nombre), ['Mojito', 'Picada', 'Agua']);
    assert.deepEqual(repartirPorArea(items).parrilla.map((i) => i.nombre), ['Parrilla Mixta', 'Picada']);
    assert.deepEqual(areasConItems(items), ['bar', 'parrilla']);
    assert.deepEqual(filtrarPorArea(items, 'PARRILLA').map((i) => i.nombre), ['Parrilla Mixta', 'Picada']);
});

test('el área se normaliza igual que en el backend', () => {
    assert.equal(normalizarArea('Parrilla'), 'parrilla');
    assert.equal(normalizarArea(' AMBAS '), 'ambas');
    assert.deepEqual(areasDeItem({ impresora: 'ambas' }), [...AREAS]);
    assert.deepEqual(areasDeItem({ impresora: 'desconocida' }), ['bar']);
    assert.deepEqual(repartirPorArea(null), { bar: [], parrilla: [] });
    assert.deepEqual(areasConItems([{ impresora: 'bar' }]), ['bar']);
});

test('los tickets del backend se vuelven a filtrar por área', () => {
    // Forma real de POST /impresion/comanda: un ticket por destino.
    const tickets = [
        { destino: 'bar', titulo: 'COMANDA — BAR', orden_id: 7, mesa_numero: 3, texto: 'BAR', items: [{ nombre: 'Mojito', cantidad: 2 }] },
        { destino: 'parrilla', titulo: 'COMANDA — PARRILLA', orden_id: 7, mesa_numero: 3, texto: 'PARRILLA', items: [{ nombre: 'Parrilla Mixta', cantidad: 1 }] },
    ];
    const porArea = ticketsPorArea(tickets);

    assert.deepEqual(porArea.map((t) => t.destino), ['bar', 'parrilla']);
    assert.deepEqual(porArea[0].items.map((i) => i.nombre), ['Mojito']);
    assert.deepEqual(porArea[1].items.map((i) => i.nombre), ['Parrilla Mixta']);
    // Se conserva la cabecera (mesa, cuenta, texto del papel).
    assert.equal(porArea[1].orden_id, 7);
    assert.equal(porArea[1].texto, 'PARRILLA');
});

test('un solo ticket de barra no inventa un ticket de parrilla', () => {
    const porArea = ticketsPorArea([{ destino: 'bar', items: [{ nombre: 'Agua' }] }]);
    assert.equal(porArea.length, 1);
    assert.equal(porArea[0].destino, 'bar');
});

test('con ítems sueltos se arma un ticket por área usando el contexto', () => {
    const porArea = ticketsPorArea(
        [{ nombre: 'Mojito', cantidad: 1, impresora: 'bar' }, { nombre: 'Churrasco', cantidad: 2, impresora: 'parrilla' }],
        { mesa_numero: 4, orden_id: 12, area_nombre: 'Terraza' },
    );

    assert.deepEqual(porArea.map((t) => t.destino), ['bar', 'parrilla']);
    // Sin guión largo: la térmica del local no lo imprime (utils/textoTicket).
    assert.equal(porArea[1].titulo, 'COMANDA - PARRILLA');
    assert.equal(porArea[1].mesa_numero, 4);
    assert.equal(porArea[1].items.length, 1);
    assert.equal(porArea[0].texto, undefined);   // el texto lo pone el servicio
    assert.deepEqual(ticketsPorArea([]), []);
});

// ─── Impresora de cada área ──────────────────────────────────
test('la impresora del área asignada gana; sin reparto se usa la vinculada', () => {
    const barra = { nombre: 'JAL-1258 Barra', direccion: '66:22:AA:BB:CC:01' };
    const parrilla = { nombre: 'JAL-1258 Parrilla', direccion: '66:22:AA:BB:CC:02' };
    const vinculada = { nombre: 'POS-58', direccion: '11:22:33:44:55:66' };

    // Sin reparto: todo sale por la impresora vinculada (una sola impresora).
    assert.equal(destinoDeArea('bar', { bar: null, parrilla: null }, vinculada), vinculada);
    assert.equal(destinoDeArea('parrilla', {}, vinculada), vinculada);
    assert.equal(destinoDeArea('bar', {}, null), null);

    // Con reparto: cada área usa la suya y la otra no se presta.
    const areas = { bar: barra, parrilla: null };
    assert.equal(destinoDeArea('bar', areas, vinculada), barra);
    assert.equal(destinoDeArea('parrilla', areas, vinculada), null);
    assert.equal(destinoDeArea('BAR', areas, vinculada), barra);
    assert.equal(destinoDeArea('parrilla', { bar: null, parrilla }, vinculada), parrilla);
});

test('solo una impresora Bluetooth tiene MAC', () => {
    assert.equal(macDeDispositivo({ direccion: '66:22:AA:BB:CC:01' }), '66:22:AA:BB:CC:01');
    assert.equal(macDeDispositivo({ direccion: 'USB:POS-58' }), null);
    assert.equal(macDeDispositivo({ direccion: 'VIRTUAL' }), null);
    assert.equal(macDeDispositivo({ virtual: true }), null);
    assert.equal(macDeDispositivo(null), null);
});

test('Configuración ve la MAC de cada área y si hereda la vinculada', () => {
    const filas = filasVinculacion(
        { bar: { nombre: 'JAL-1258', direccion: '66:22:AA:BB:CC:01' }, parrilla: null },
        { nombre: 'POS-58', direccion: 'USB:POS-58', usb: true },
    );

    assert.deepEqual(filas.map((f) => f.titulo), ['Bar', 'Parrilla']);
    assert.equal(filas[0].mac, '66:22:AA:BB:CC:01');
    assert.equal(filas[0].conectada, true);
    assert.equal(filas[0].heredada, false);
    // Parrilla no tiene impresora propia y el reparto ya se hizo: se queda
    // vacía a propósito (su comanda no debe salir en la impresora de barra).
    assert.equal(filas[1].nombre, null);
    assert.equal(filas[1].heredada, false);
    assert.equal(filas[1].conectada, false);

    // Sin reparto configurado, las dos áreas muestran la impresora vinculada.
    const heredadas = filasVinculacion(
        {},
        { nombre: 'POS-58', direccion: 'USB:POS-58', usb: true },
    );
    assert.deepEqual(heredadas.map((f) => [f.heredada, f.usb, f.mac]), [[true, true, null], [true, true, null]]);
    assert.equal(filasVinculacion({}, null)[0].nombre, null);
});

// ─── Ciclo estricto connect → imprimir → disconnect ──────────
// Driver de mentira: apunta el orden de las llamadas.
function driverFalso({ fallaConectar = false, fallaImprimir = false, soloTexto = false } = {}) {
    const llamadas = [];
    const driver = {
        llamadas,
        BluetoothManager: {
            async connect(mac) {
                llamadas.push(`connect:${mac}`);
                if (fallaConectar) throw new Error('la impresora no respondió');
                return true;
            },
            async disconnect() {
                llamadas.push('disconnect');
                return true;
            },
        },
        BluetoothEscposPrinter: {
            async printText(texto) {
                llamadas.push(`printText:${texto}`);
                if (fallaImprimir) throw new Error('sin papel');
                return true;
            },
        },
    };
    if (!soloTexto) {
        driver.BluetoothEscposPrinter.printRawData = async (bytes) => {
            llamadas.push(`raw:${bytes.length}`);
            if (fallaImprimir) throw new Error('sin papel');
            return true;
        };
    }
    return driver;
}

test('el ciclo es connect(mac) → imprimir → disconnect()', async () => {
    const driver = driverFalso();
    const creados = [];
    await cicloDeImpresion(
        driver,
        { mac: '66:22:AA:BB:CC:01', texto: 'COMANDA BAR', bytes: Uint8Array.from([1, 2, 3]) },
        { onCierre: () => creados.push('cerrado') },
    );

    assert.deepEqual(driver.llamadas, ['connect:66:22:AA:BB:CC:01', 'raw:3', 'disconnect']);
    assert.deepEqual(creados, ['cerrado']);
});

test('si imprimir falla, el disconnect se llama igual (antena libre)', async () => {
    const driver = driverFalso({ fallaImprimir: true });
    await assert.rejects(
        cicloDeImpresion(driver, { mac: 'AA:BB', texto: 'x', bytes: Uint8Array.from([1]) }),
        /sin papel/,
    );
    assert.deepEqual(driver.llamadas, ['connect:AA:BB', 'raw:1', 'disconnect']);
});

test('si el connect falla, también se intenta cerrar el canal', async () => {
    const driver = driverFalso({ fallaConectar: true });
    const cerrados = [];
    await assert.rejects(
        cicloDeImpresion(driver, { mac: 'AA:BB', texto: 'x' }, { onCierre: () => cerrados.push(1) }),
        /no respondió/,
    );
    // El canal no llegó a abrirse: se llama a disconnect por si quedó a
    // medias, pero no se avisa a la app de un cierre que no existió.
    assert.deepEqual(driver.llamadas, ['connect:AA:BB', 'disconnect']);
    assert.deepEqual(cerrados, []);
});

test('un driver sin printRawData usa printText, y sin driver se avisa', async () => {
    const driver = driverFalso({ soloTexto: true });
    await cicloDeImpresion(driver, { mac: 'AA:BB', texto: 'COMANDA — BARRA' });
    assert.deepEqual(driver.llamadas, ['connect:AA:BB', 'printText:COMANDA — BARRA', 'disconnect']);

    await assert.rejects(cicloDeImpresion(null, { mac: 'AA:BB' }), /driver Bluetooth no está disponible/);
    await assert.rejects(enviarAlDriver(null, {}), /no tiene la impresora ESC\/POS/);
    await assert.rejects(enviarAlDriver({}, {}), /no sabe imprimir/);
});

// ─── La cola ─────────────────────────────────────────────────
// Reloj de mentira: guarda las esperas y las dispara cuando se le pide.
function relojFalso() {
    const pendientes = [];
    return {
        esperas: [],
        setTimer(fn, ms) {
            this.esperas.push(ms);
            pendientes.push(fn);
        },
        // Ejecuta lo que quedó agendado (y lo que se agende al correrlo).
        async correr() {
            while (pendientes.length) {
                const fn = pendientes.shift();
                // eslint-disable-next-line no-await-in-loop
                await fn();
            }
        },
    };
}

const esperarMicro = () => new Promise((r) => { setImmediate(r); });

test('la cola imprime de uno en uno, con 300 ms entre tareas', async () => {
    const reloj = relojFalso();
    const hechos = [];
    let enParalelo = 0;

    const cola = crearColaImpresion({
        imprimir: async (trabajo) => {
            enParalelo += 1;
            assert.equal(enParalelo, 1, 'no puede haber dos impresiones a la vez');
            await esperarMicro();
            hechos.push(trabajo.texto);
            enParalelo -= 1;
        },
        setTimer: (fn, ms) => reloj.setTimer(fn, ms),
    });

    // Las dos comandas del mismo pedido: BARRA y PARRILLA, sin esperar.
    cola.agregarACola('66:22:AA:BB:CC:01', 'TICKET BARRA', 'BAR');
    cola.agregarACola('66:22:AA:BB:CC:02', 'TICKET PARRILLA', 'PARRILLA');
    assert.deepEqual(cola.estado(), { pendientes: 1, procesando: true, areas: ['parrilla'] });

    await esperarMicro();                 // termina el primero
    assert.deepEqual(hechos, ['TICKET BARRA']);
    assert.deepEqual(reloj.esperas, [ESPERA_ENTRE_TAREAS_MS]);

    await reloj.correr();                 // se cumple la espera y sale el segundo
    await esperarMicro();
    assert.deepEqual(hechos, ['TICKET BARRA', 'TICKET PARRILLA']);
    assert.deepEqual(cola.estado(), { pendientes: 0, procesando: false, areas: [] });
});

test('un ticket que falla no detiene al siguiente', async () => {
    const reloj = relojFalso();
    const resultados = [];
    const cola = crearColaImpresion({
        imprimir: async (t) => {
            if (t.area === 'bar') throw new Error('sin papel');
        },
        setTimer: (fn, ms) => reloj.setTimer(fn, ms),
        onResultado: (r) => resultados.push(r),
    });

    cola.agregarACola('AA:BB', 'BARRA', 'bar');
    cola.agregarACola('CC:DD', 'PARRILLA', 'parrilla');
    await esperarMicro();
    await reloj.correr();
    await esperarMicro();

    assert.deepEqual(resultados.map((r) => [r.area, r.ok]), [['bar', false], ['parrilla', true]]);
    assert.match(resultados[0].error, /sin papel/);
    assert.equal(cola.estado().pendientes, 0);
});

test('agregarACola responde al instante (no devuelve una promesa)', () => {
    const cola = crearColaImpresion({ imprimir: async () => {}, setTimer: () => {} });
    const id = cola.agregarACola('AA:BB', 'TICKET', 'PARRILLA');
    assert.equal(typeof id, 'number');
    // El trabajo ya está en la impresora: encolar no bloquea a quien llama.
    assert.equal(cola.estado().procesando, true);
    assert.deepEqual(cola.trabajos.map((t) => t.area), []);

    cola.agregarACola('CC:DD', 'OTRO', 'BAR');    // éste sí queda esperando
    assert.deepEqual(cola.estado().areas, ['bar']);
    assert.equal(cola.vaciar(), 1);
    assert.equal(cola.estado().pendientes, 0);
    assert.throws(() => crearColaImpresion({}), /necesita una función/);
});

test('los avisos de la pantalla se leen en castellano', () => {
    assert.equal(resumenColaImpresion({ pendientes: 0, procesando: false }), 'Sin tickets en la cola.');
    assert.equal(resumenColaImpresion({ pendientes: 1, procesando: true }), '1 ticket en cola · imprimiendo ahora');
    assert.equal(resumenColaImpresion({ pendientes: 3 }), '3 tickets en cola');
    assert.match(avisoSinImpresora(['parrilla']), /Sin impresora asignada a Parrilla/);
    assert.match(avisoSinImpresora(['bar', 'parrilla']), /Bar y Parrilla/);
    assert.equal(avisoSinImpresora([]), null);
});
