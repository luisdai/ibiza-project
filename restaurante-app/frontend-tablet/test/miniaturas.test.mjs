// ============================================================
//  test/miniaturas.test.mjs — comprimir la foto antes de publicarla
//
//  `services/miniaturas.js` usa canvas, así que en Node se prueba con un DOM
//  de mentira: lo que se verifica es LO QUE LE PIDE al navegador (medidas del
//  lienzo, reintentos si pesa demasiado, qué hacer si la imagen no carga) y
//  que nunca devuelva algo que el servidor vaya a rechazar.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

const JPEG = (bytes) => `data:image/jpeg;base64,${'A'.repeat(bytes)}`;

// ─── DOM de mentira ──────────────────────────────────────────
const lienzos = [];       // lo que el código pidió dibujar
let respuestaCanvas = []; // qué devuelve toDataURL en cada llamada
let imagenFalla = false;

function canvasFalso() {
    const lienzo = {
        width: 0,
        height: 0,
        dibujos: [],
        getContext: () => ({
            fillStyle: '',
            fillRect: () => {},
            drawImage: (_img, x, y, w, h) => { lienzo.dibujos.push({ x, y, w, h }); },
        }),
        toDataURL: (tipo, calidad) => {
            lienzo.tipo = tipo;
            lienzo.calidad = calidad;
            const siguiente = respuestaCanvas.shift();
            if (siguiente instanceof Error) throw siguiente;
            return siguiente ?? JPEG(100);
        },
    };
    lienzos.push(lienzo);
    return lienzo;
}

function instalarDom() {
    globalThis.document = { createElement: (etiqueta) => (etiqueta === 'canvas' ? canvasFalso() : {}) };
    globalThis.Image = class {
        constructor() {
            this.naturalWidth = 982;
            this.naturalHeight = 574;
        }

        set src(valor) {
            this._src = valor;
            setTimeout(() => (imagenFalla ? this.onerror?.() : this.onload?.()), 0);
        }

        get src() { return this._src; }
    };
}

function quitarDom() {
    delete globalThis.document;
    delete globalThis.Image;
}

const { miniaturaDe } = await import('../src/services/miniaturas.js');

test.beforeEach(() => {
    instalado = true;
    lienzos.length = 0;
    respuestaCanvas = [];
    imagenFalla = false;
    instalarDom();
});
let instalado = true;

test.after(() => { if (instalado) quitarDom(); });

// ─── Casos ───────────────────────────────────────────────────
test('sin navegador devuelve vacío (no rompe en Node ni en un entorno raro)', async () => {
    quitarDom();
    instalado = false;
    assert.equal(await miniaturaDe('data:image/png;base64,AAA'), '');
    instalarDom();
    instalado = true;
});

test('una foto apaisada se dibuja dentro del cuadrado de 480 y sale en JPEG', async () => {
    respuestaCanvas = [JPEG(9000)];
    const r = await miniaturaDe('data:image/png;base64,AAA');

    assert.equal(r, JPEG(9000));
    assert.equal(lienzos.length, 1);
    assert.deepEqual({ w: lienzos[0].width, h: lienzos[0].height }, { w: 480, h: 281 });
    assert.equal(lienzos[0].tipo, 'image/jpeg');
    assert.equal(lienzos[0].calidad, 0.62);
    // Y se dibuja la imagen completa, sin recortes.
    assert.deepEqual(lienzos[0].dibujos[0], { x: 0, y: 0, w: 480, h: 281 });
});

test('si la primera miniatura pesa demasiado, se reintenta más chica', async () => {
    // 200 000 caracteres de base64 ≈ 150 kB: por encima del tope del servidor.
    respuestaCanvas = [JPEG(200000), JPEG(12000)];
    const r = await miniaturaDe('data:image/png;base64,AAA');

    assert.equal(r, JPEG(12000));
    assert.equal(lienzos.length, 2, 'hubo un segundo intento');
    assert.deepEqual({ w: lienzos[1].width, h: lienzos[1].height }, { w: 400, h: 234 });
    assert.equal(lienzos[1].calidad, 0.55);
});

test('si ningún intento baja del tope, devuelve el más chico (mejor que nada)', async () => {
    respuestaCanvas = [JPEG(200000), JPEG(180000), JPEG(150000)];
    const r = await miniaturaDe('data:image/png;base64,AAA');

    assert.equal(r, JPEG(150000));
    assert.equal(lienzos.length, 3);
});

test('una foto que no carga devuelve vacío (el menú quedará con el ícono)', async () => {
    imagenFalla = true;
    respuestaCanvas = [JPEG(9000)];
    assert.equal(await miniaturaDe('/uploads/productos/no-existe.jpg'), '');
    assert.equal(lienzos.length, 0, 'ni siquiera se abre el lienzo');
});

test('sin fuente no se intenta nada', async () => {
    assert.equal(await miniaturaDe(''), '');
    assert.equal(await miniaturaDe(null), '');
});

test('un lienzo manchado (CORS) devuelve vacío en vez de un error', async () => {
    // Pasa cuando el servidor no manda cabeceras CORS: toDataURL lanza.
    respuestaCanvas = [new Error('SecurityError'), new Error('SecurityError'), new Error('SecurityError')];
    assert.equal(await miniaturaDe('http://172.10.33.43:4000/uploads/productos/x.jpg'), '');
});
