// ============================================================
//  test/qrMarca.test.mjs — el QR de la casa (puntos, ojos y logo)
//
//  Esto es lo que el cliente escanea desde la mesa: si el dibujo se sale del
//  patrón (o el hueco del logo se come más de lo que aguanta la corrección),
//  el QR deja de leerse y no hay forma de arreglarlo sin reimprimir. Por eso
//  aquí se congela la matriz de la imagen del dueño, se comprueba que ningún
//  punto cae debajo del logo y que el hueco deja margen en TODAS las mesas.
//  Se ejecuta con:  cd frontend-tablet && npm test
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    NIVEL,
    MARGEN,
    RADIO_PUNTO,
    LADO_OJO,
    RADIO_OJO,
    RADIO_OJO_INTERNO,
    RADIO_PUNTO_OJO,
    CAJA_LOGO,
    ANCHO_LOGO,
    ASPECTO_LOGO,
    matrizQr,
    cajaDelLogo,
    enElHueco,
    celdasConPunto,
    caminoPuntos,
    caminoOjos,
    totalConMargen,
    recuadroDelLogo,
    borradoDelHueco,
} from '../src/utils/qrMarca.mjs';

// El enlace de la imagen que trajo el dueño (su QR decodifica a esto).
const ENLACE = 'https://ibiza-menu.web.app/?mesa=1';

// La matriz del QR de la mesa 1, tal como salió de la imagen del dueño
// (33 filas de 33, `#` = punto). Si alguien cambia el nivel de corrección o
// el codificador, esta prueba lo grita antes de que el papel salga mal.
const MATRIZ_ESPERADA = [
    '#######...#..###.####..##.#######',
    '#.....#..#..#.####..#.##..#.....#',
    '#.###.#...##..##.###...#..#.###.#',
    '#.###.#..#....#..#..#.##..#.###.#',
    '#.###.#.##.####..#..#.....#.###.#',
    '#.....#...##...#..#.#.#.#.#.....#',
    '#######.#.#.#.#.#.#.#.#.#.#######',
    '........#...##.#.#.#..##.........',
    '..##..######.#.#.##.##...##.#....',
    '.###...##.#.#.#.......##.##..##.#',
    '#.#.#.####..###..###..##.......##',
    '..###...##.###.....##..######....',
    '#####.#.##..#####.#....###.##...#',
    '.##.#....#.#...###.####.#..#..#..',
    '#.#.#.#.##...#....#..#..#..####..',
    '#.#.##..#.#..#..#.#.###..#..#.#.#',
    '###..####.#..####..###..###.#.#.#',
    '...#...#.#####.##.....##.####.###',
    '###..##.####..#.##.####..#..#.#..',
    '..####.##.##..#.....#.#..###....#',
    '##...####....####.#..#.....#.###.',
    '###.##...#.#..#.#...##.#.##...###',
    '..#..###..#..#.##.##...##.##.####',
    '.#####.#..#...#..#.#..##.#...#.##',
    '#.#...#.#..#####...##.#.#####..##',
    '........#...##........###...#.#..',
    '#######.#..##.###.#...###.#.#.#..',
    '#.....#..##.##.#.#.####.#...#####',
    '#.###.#..##.....#####..######.##.',
    '#.###.#.##.#.#.#..###.#.#..#.####',
    '#.###.#.#.#.#...##....#.###..#...',
    '#.....#..#..##.###.##..##.#.....#',
    '#######..####.###....#.....##.#..',
];

test('el QR de la mesa 1 sale igual que la imagen del dueño (33 módulos, nivel H)', () => {
    const { lado, celdas } = matrizQr(ENLACE);
    assert.equal(NIVEL, 'H');
    assert.equal(lado, 33, 'la imagen del dueño tiene 33 módulos');
    assert.deepEqual(
        celdas.map((fila) => fila.map((v) => (v ? '#' : '.')).join('')),
        MATRIZ_ESPERADA
    );
});

test('el hueco del logo cae donde cae en la imagen: celdas 11 a 21', () => {
    assert.deepEqual(cajaDelLogo(33), { fila: 11, columna: 11, lado: 11 });
    // Y el hueco queda centrado en cualquier tamaño de símbolo.
    for (const lado of [33, 37, 41, 45, 49]) {
        const caja = cajaDelLogo(lado);
        const izq = caja.columna;
        const der = lado - (caja.columna + caja.lado);
        assert.ok(Math.abs(izq - der) <= 1, `hueco descentrado con ${lado} módulos`);
    }
});

test('el hueco del logo no se monta encima de los ojos', () => {
    for (const lado of [33, 37, 41, 45, 49]) {
        const caja = cajaDelLogo(lado);
        assert.ok(caja.fila >= LADO_OJO, 'el hueco toca el ojo de arriba');
        assert.ok(
            caja.columna + caja.lado <= lado - LADO_OJO,
            'el hueco toca el ojo de arriba a la derecha'
        );
        assert.ok(
            caja.fila + caja.lado <= lado - LADO_OJO,
            'el hueco toca el ojo de abajo a la izquierda'
        );
    }
});

test('el logo cabe dentro del hueco, centrado y sin aplastarse', () => {
    const lado = 33;
    const caja = cajaDelLogo(lado);
    const logo = recuadroDelLogo(lado);

    assert.equal(logo.ancho, lado * ANCHO_LOGO);
    assert.ok(Math.abs(logo.ancho / logo.alto - ASPECTO_LOGO) < 1e-9, 'el logo sale aplastado');
    assert.ok(Math.abs((logo.x + logo.ancho / 2) - lado / 2) < 1e-9, 'el logo no está centrado');
    assert.ok(Math.abs((logo.y + logo.alto / 2) - lado / 2) < 1e-9);

    // El logo no puede salirse del hueco: si se sale, tapa puntos que quedaron
    // dibujados y el lector se pierde.
    assert.ok(logo.x >= caja.columna, 'el logo se sale por la izquierda');
    assert.ok(logo.x + logo.ancho <= caja.columna + caja.lado, 'se sale por la derecha');
    assert.ok(logo.y >= caja.fila, 'se sale por arriba');
    assert.ok(logo.y + logo.alto <= caja.fila + caja.lado, 'se sale por abajo');
});

test('ningún punto se dibuja debajo del logo', () => {
    const { celdas } = matrizQr(ENLACE);
    const caja = cajaDelLogo(33);
    const camino = caminoPuntos(celdas, { caja });

    // Un `M` por círculo, con las coordenadas del módulo que le toca.
    const marcas = [...camino.matchAll(/M (-?[\d.]+) (-?[\d.]+)/g)]
        .map((m) => [Number(m[1]), Number(m[2])]);

    assert.equal(marcas.length, celdasConPunto(celdas, caja).length, 'faltan o sobran puntos');
    for (const [x, y] of marcas) {
        assert.ok(
            !enElHueco(y, x, caja),
            `hay un punto en (${y}, ${x}), debajo del logo`
        );
    }
});

test('los puntos no se tocan entre sí (el diseño es de puntos sueltos)', () => {
    assert.ok(RADIO_PUNTO > 0 && RADIO_PUNTO * 2 < 1, 'los puntos se pegarían entre sí');
    const { celdas } = matrizQr(ENLACE);
    const camino = caminoPuntos(celdas, { caja: cajaDelLogo(33) });
    // El círculo se escribe con dos arcos del mismo radio.
    assert.ok(camino.includes(`a ${RADIO_PUNTO} ${RADIO_PUNTO} 0 1 0`));
});

test('los ojos van en las tres esquinas, con anillo y punto central', () => {
    const lado = 33;
    const camino = caminoOjos(lado);

    // Cada ojo = contorno exterior + agujero, los dos cerrados.
    assert.equal((camino.match(/Z/g) ?? []).length, 6, 'faltan ojos');

    // Las tres esquinas: arriba-izquierda, arriba-derecha y abajo-izquierda.
    assert.ok(camino.includes('M 1.75 0 H 5.25'), 'no está el ojo de arriba a la izquierda');
    assert.ok(camino.includes(`M ${lado - LADO_OJO + RADIO_OJO} 0`), 'no está el de arriba a la derecha');
    assert.ok(camino.includes(`M 1.75 ${lado - LADO_OJO}`), 'no está el de abajo a la izquierda');

    // Geometría del estándar: anillo de 1 módulo, hueco de 1, punto de 3.
    assert.equal(RADIO_OJO - RADIO_OJO_INTERNO, 1, 'el anillo no mide 1 módulo');
    assert.equal(RADIO_PUNTO_OJO * 2, 3, 'el punto central no mide 3 módulos');
    assert.equal(LADO_OJO, 7);
    assert.equal(RADIO_OJO_INTERNO + 1 + RADIO_PUNTO_OJO, 3.25); // 0,75 + 1 = 1,75 de hueco
});

test('el dibujo lleva margen alrededor (el QR no puede llegar al borde)', () => {
    assert.equal(MARGEN, 3);
    assert.equal(totalConMargen(33), 39);
    assert.equal(totalConMargen(37), 43);
});

test('el hueco del logo siempre deja margen para que el QR se lea', () => {
    const enlaces = [
        'https://ibiza-menu.web.app/?mesa=1',
        'https://ibiza-menu.web.app/?mesa=12',
        'https://ibiza-menu.web.app/?mesa=B1',
        'http://192.168.1.50:8092/?mesa=4',
        'http://192.168.0.13:8092/?mesa=10',
        'https://midominio.com/menu/?mesa=7',
    ];
    for (const enlace of enlaces) {
        const { lado, celdas } = matrizQr(enlace);
        const caja = cajaDelLogo(lado);
        const b = borradoDelHueco(celdas, caja);

        // La corrección H recupera hasta el 30%: el hueco se lleva ~11%.
        assert.ok(
            b.proporcionPuntos < 0.15,
            `el logo se come el ${(b.proporcionPuntos * 100).toFixed(1)}% de los puntos (${enlace})`
        );
        assert.ok(
            b.proporcionSimbolo < 0.12,
            `el hueco ocupa el ${(b.proporcionSimbolo * 100).toFixed(1)}% del símbolo (${enlace})`
        );
    }
});

test('sin enlace no hay QR (y no se inventa uno vacío)', () => {
    assert.throws(() => matrizQr(''), /Sin enlace/);
    assert.throws(() => matrizQr(null), /Sin enlace/);
});

test('la caja del logo es un cuadrado y está dentro del símbolo', () => {
    for (const lado of [33, 37, 41]) {
        const caja = cajaDelLogo(lado);
        assert.equal(caja.lado, CAJA_LOGO);
        assert.equal(caja.fila, caja.columna);
        assert.ok(caja.fila >= 0);
        assert.ok(caja.fila + caja.lado <= lado);
    }
});
