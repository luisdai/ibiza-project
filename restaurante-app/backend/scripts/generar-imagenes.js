// ============================================================
//  scripts/generar-imagenes.js — ilustraciones del catálogo
//
//  Dibuja en PNG las bebidas (botellas y latas) y los cócteles que no
//  tienen foto, para que las tarjetas del menú no queden con el ícono
//  genérico de la categoría. No son fotos: son ilustraciones propias
//  (pngjs, sin fuentes ni assets externos), así que no arrastran licencias.
//
//  Si algún día consigues la foto real, déjala en backend/uploads/ y apunta
//  productos.imagen a ese archivo (la migración no pisa una imagen puesta).
//
//  Uso:  node scripts/generar-imagenes.js                 # todo
//        node scripts/generar-imagenes.js --solo=cocteles  # una familia
// ============================================================
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { hex, lienzo, pintar, rectRedondo, elipse, degradado, barraRotada, recortar } = require('./dibujo');

const SALIDA = {
    bebidas: path.join(__dirname, '..', 'uploads', 'bebidas'),
    cocteles: path.join(__dirname, '..', 'uploads', 'cocteles'),
};
const SOLO = (process.argv.find((a) => a.startsWith('--solo=')) || '').split('=')[1];

// ─── Bebidas: lata y botella ────────────────────────────────
// Lata de 355 ml vista de frente: cuerpo redondeado, tapa metálica y banda.
function dibujarLata(png, { cuerpo, cuerpoClaro, banda, bandaOscura, tapa, alto = 485 }) {
    const cuerpoForma = (x, y) => rectRedondo(x, y, 206, 150, 394, alto, 46);
    const cajaCuerpo = [200, 144, 400, alto + 6];

    // Cuerpo con degradado (luz a la izquierda)
    const grad = degradado(cuerpoClaro, cuerpo);
    pintar(png, cajaCuerpo, cuerpoForma, (x) => grad(x));

    // Banda de la etiqueta siguiendo el cuerpo
    const bandaForma = (x, y) => (y >= 250 && y <= 415 ? cuerpoForma(x, y) : 0);
    pintar(png, [200, 248, 400, 418], bandaForma, (x) => degradado(banda, bandaOscura)(x));

    // Línea oscura al pie de la banda (marca las latas)
    pintar(png, [200, 410, 400, 420], (x, y) => (y >= 410 && y <= 418 ? cuerpoForma(x, y) : 0), () => hex(bandaOscura));

    // Tapa metálica
    pintar(png, [200, 138, 400, 196], (x, y) => elipse(x, y, 300, 152, 94, 20), () => hex(tapa));
    pintar(png, [200, 138, 400, 172], (x, y) => elipse(x, y, 300, 148, 70, 12), () => hex(cuerpoClaro));

    // Brillo vertical
    pintar(png, [222, 152, 268, alto], (x, y) => (cuerpoForma(x, y) && x >= 228 && x <= 262 ? 0.35 : 0), () => [255, 255, 255]);
    // Sombra del borde derecho
    pintar(png, [360, 152, 400, alto], (x, y) => (cuerpoForma(x, y) && x >= 366 && x <= 392 ? 0.18 : 0), () => [0, 0, 0]);
}

// Botella vista de frente: cápsula, cuello, hombro, cuerpo y etiqueta.
function dibujarBotella(png, { vidrio, vidrioClaro, etiqueta, etiquetaOscura, tapa, cuello = 34, altoCuerpo = 530, anchoCuerpo = 96 }) {
    const hombroInicio = 258;
    const hombroFin = 318;
    const anchoHombro = (y) => {
        const t = Math.min(1, Math.max(0, (y - hombroInicio) / (hombroFin - hombroInicio)));
        return cuello + (anchoCuerpo - cuello) * (t * t * (3 - 2 * t)); // suavizado
    };

    const cuerpoForma = (x, y) => {
        if (y >= 300 && y <= altoCuerpo) return rectRedondo(x, y, 300 - anchoCuerpo, 300, 300 + anchoCuerpo, altoCuerpo, 26);
        if (y >= 118 && y < 300) {
            const ancho = y < hombroInicio ? cuello : anchoHombro(y);
            return Math.abs(x - 300) <= ancho ? 1 : 0;
        }
        return 0;
    };

    pintar(png, [180, 112, 420, altoCuerpo + 6], cuerpoForma, (x) => degradado(vidrioClaro, vidrio)(x));

    // Etiqueta sobre la panza
    const desdeY = 348;
    const hastaY = 470;
    pintar(png, [180, desdeY - 2, 420, hastaY + 2], (x, y) => (y >= desdeY && y <= hastaY ? cuerpoForma(x, y) : 0), (x) => degradado(etiqueta, etiquetaOscura)(x));
    pintar(png, [180, desdeY - 4, 420, desdeY + 2], (x, y) => (y >= desdeY - 3 && y <= desdeY + 1 ? cuerpoForma(x, y) : 0), () => hex(etiquetaOscura));
    pintar(png, [180, hastaY - 1, 420, hastaY + 4], (x, y) => (y >= hastaY && y <= hastaY + 3 ? cuerpoForma(x, y) : 0), () => hex(etiquetaOscura));

    // Cápsula
    pintar(png, [250, 70, 350, 130], (x, y) => rectRedondo(x, y, 262, 76, 338, 124, 10), () => hex(tapa));
    pintar(png, [250, 120, 350, 136], (x, y) => rectRedondo(x, y, 262, 118, 338, 132, 4), () => hex(tapa));

    // Brillo del vidrio
    pintar(png, [222, 130, 270, altoCuerpo], (x, y) => (cuerpoForma(x, y) && x >= 232 && x <= 258 ? 0.32 : 0), () => [255, 255, 255]);
    // Sombra del lado derecho
    pintar(png, [340, 300, 400, altoCuerpo], (x, y) => (cuerpoForma(x, y) && x >= 360 && x <= 392 ? 0.16 : 0), () => [0, 0, 0]);
}

const BEBIDAS = [
    { archivo: 'agua-mineral', tipo: 'botella', vidrio: '#8fc9e8', vidrioClaro: '#d8f0fb', etiqueta: '#eaf7ff', etiquetaOscura: '#bcdff5', tapa: '#2f7fd6', cuello: 30 },
    { archivo: 'coca-cola-lata', tipo: 'lata', cuerpo: '#b31212', cuerpoClaro: '#e02020', banda: '#d21a1a', bandaOscura: '#8c0c0c', tapa: '#c9ced6' },
    { archivo: 'coca-cola-125l', tipo: 'botella', vidrio: '#3a0f0b', vidrioClaro: '#7a2a1c', etiqueta: '#d21a1a', etiquetaOscura: '#9c0f0f', tapa: '#e02020', cuello: 32, anchoCuerpo: 88, altoCuerpo: 508 },
    { archivo: 'coca-cola-2l', tipo: 'botella', vidrio: '#3a0f0b', vidrioClaro: '#7a2a1c', etiqueta: '#d21a1a', etiquetaOscura: '#9c0f0f', tapa: '#e02020', cuello: 40, anchoCuerpo: 116, altoCuerpo: 560 },
    { archivo: 'cerveza-solera-azul', tipo: 'lata', cuerpo: '#123f7d', cuerpoClaro: '#2563c4', banda: '#1a6ad4', bandaOscura: '#0d2c59', tapa: '#c9ced6' },
    { archivo: 'cerveza-solera-verde', tipo: 'lata', cuerpo: '#14532d', cuerpoClaro: '#22863a', banda: '#2f9e44', bandaOscura: '#0b3a1f', tapa: '#c9ced6' },
    { archivo: 'cerveza-polar-negra', tipo: 'botella', vidrio: '#2b1a0f', vidrioClaro: '#6b4423', etiqueta: '#d4af37', etiquetaOscura: '#3b2a10', tapa: '#d4af37', cuello: 30 },
    { archivo: 'cerveza-polar-light', tipo: 'botella', vidrio: '#3a2a12', vidrioClaro: '#7a5c28', etiqueta: '#dbeafe', etiquetaOscura: '#93b4d6', tapa: '#c9ced6', cuello: 30 },
    { archivo: 'malta-pequena', tipo: 'lata', cuerpo: '#3f2408', cuerpoClaro: '#8a5a17', banda: '#5a3410', bandaOscura: '#2b1806', tapa: '#d4af37', alto: 440 },
    { archivo: 'carorena-lata', tipo: 'lata', cuerpo: '#8a5a06', cuerpoClaro: '#d9a326', banda: '#c8860d', bandaOscura: '#6b4404', tapa: '#e8c56a' },
    { archivo: 'sodas-saborizadas', tipo: 'lata', cuerpo: '#7c3aed', cuerpoClaro: '#c084fc', banda: '#ec4899', bandaOscura: '#0ea5e9', tapa: '#e2e8f0' },
];

// ─── Cócteles: vaso, líquido por capas y adorno ─────────────
// Cada vaso es una función (x, y, margen) → cobertura, centrada en x = 300.
const VASOS = {
    // Vaso alto (highball)
    alto: (x, y, m = 0) => {
        if (y < 150 || y > 548) return 0;
        const mitad = 74 - 8 * ((y - 150) / 398) - m;
        return Math.abs(x - 300) <= mitad ? 1 : 0;
    },
    // Vaso corto y ancho (tumbler)
    tumbler: (x, y, m = 0) => {
        if (y < 268 || y > 548) return 0;
        const mitad = 88 - 8 * ((y - 268) / 280) - m;
        return Math.abs(x - 300) <= mitad ? 1 : 0;
    },
    // Copa de cóctel (cono, tallo y base)
    copa: (x, y, m = 0) => {
        if (y >= 186 && y <= 380) {
            const mitad = 118 * (1 - (y - 186) / 194) - m;
            return mitad > 0 && Math.abs(x - 300) <= mitad ? 1 : 0;
        }
        if (y > 380 && y <= 530 && Math.abs(x - 300) <= 8 - m) return 1;
        if (y > 516 && y <= 550) return elipse(x, y, 300, 536, 70 - m, 14 - m);
        return 0;
    },
};

const TOPE = { alto: 150, tumbler: 268, copa: 186 };
const FONDO = { alto: 542, tumbler: 542, copa: 372 };
const ANCHO_BOCA = { alto: 74, tumbler: 88, copa: 116 };

// Rodaja de cítrico en el borde del vaso: cáscara, pulpa y gajos.
function pintarRodaja(png, { cx, cy, r, cascara, pulpa }) {
    pintar(png, [cx - r - 3, cy - r - 3, cx + r + 3, cy + r + 3], (x, y) => elipse(x, y, cx, cy, r, r), () => hex(cascara));
    pintar(png, [cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2], (x, y) => elipse(x, y, cx, cy, r - 4, r - 4), () => hex(pulpa));
    for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        const dx = Math.cos(a) * r * 0.42;
        const dy = Math.sin(a) * r * 0.42;
        pintar(png, [cx - r, cy - r, cx + r, cy + r], barraRotada(cx + dx, cy + dy, r * 0.78, 2.4, a), () => hex(cascara));
    }
}

function pintarMenta(png, { cx, cy }) {
    for (const [dx, dy, rx] of [[-24, -6, 22], [22, -10, 20], [-2, -24, 18]]) {
        pintar(png, [cx + dx - rx - 2, cy + dy - 16, cx + dx + rx + 2, cy + dy + 16], (x, y) => elipse(x, y, cx + dx, cy + dy, rx, 11), () => hex('#2f9e44'));
    }
}

function pintarCereza(png, { cx, cy, tallo, color = '#b3123c' }) {
    pintar(png, [cx - 19, cy - 19, cx + 19, cy + 19], (x, y) => elipse(x, y, cx, cy, 17, 17), () => hex(color));
    pintar(png, [cx - 12, cy - 12, cx - 2, cy - 1], (x, y) => elipse(x, y, cx - 8, cy - 8, 5, 4), () => [255, 255, 255]);
    if (tallo) pintar(png, [cx - 40, cy - 90, cx + 10, cy + 4], barraRotada(cx - 12, cy - 44, 92, 4, -0.35), () => hex('#2f6b2f'));
}

function pintarPajilla(png, { x, y, largo = 250, ang = -0.28, color = '#e03131' }) {
    pintar(png, [x - 160, y - largo, x + 160, y + 40], barraRotada(x, y - largo / 2, largo, 13, ang), () => hex(color));
}

function adorno(png, tipo, { x, y }) {
    if (tipo === 'limon') pintarRodaja(png, { cx: x, cy: y, r: 40, cascara: '#b5c81e', pulpa: '#f3f7c8' });
    else if (tipo === 'naranja') pintarRodaja(png, { cx: x, cy: y, r: 38, cascara: '#e07b12', pulpa: '#ffd08a' });
    else if (tipo === 'menta') pintarMenta(png, { cx: x, cy: y });
    else if (tipo === 'cereza') pintarCereza(png, { cx: x, cy: y + 2, tallo: true });
    else if (tipo === 'fresa') pintarCereza(png, { cx: x, cy: y + 2, tallo: true, color: '#e0315a' });
}

// Dibuja el cóctel completo: líquido por capas, hielo, brillos y adorno.
function dibujarCoctel(png, { vaso, capas, hielo = false, adornos = [], pajilla }) {
    const forma = VASOS[vaso];
    const yTope = TOPE[vaso];
    const yFondo = FONDO[vaso];
    const boca = ANCHO_BOCA[vaso];
    const dentro = (x, y, m) => forma(x, y, m);
    const altura = yFondo - yTope - 6;

    // El líquido no llega al borde: deja el aire del vaso (y el hielo flota)
    let y = yFondo - 6;
    for (const capa of capas) {
        const alto = altura * capa.alto;
        const desde = y - alto;
        pintar(png, [180, desde - 1, 420, y + 1], (px, py) => (py >= desde && py <= y ? dentro(px, py, 5) : 0), () => hex(capa.color));
        y = desde;
    }

    // Superficie del líquido: elipse un poco más clara
    const mitadTope = vaso === 'copa' ? boca * (1 - (y - 186) / 194) : boca - 8 * ((y - TOPE[vaso]) / (FONDO[vaso] - TOPE[vaso]));
    pintar(png, [180, y - 14, 420, y + 14], (px, py) => elipse(px, py, 300, y, Math.max(6, mitadTope), 11), () => hex(capas[capas.length - 1].color));

    if (hielo) {
        for (const [cx, cy] of [[272, yFondo - 62], [332, yFondo - 40], [300, yFondo - 100], [268, yFondo - 140], [330, yFondo - 160]]) {
            pintar(png, [cx - 32, cy - 32, cx + 32, cy + 32], (px, py) => (dentro(px, py, 7) && rectRedondo(px, py, cx - 24, cy - 24, cx + 24, cy + 24, 8) ? 0.32 : 0), () => [255, 255, 255]);
        }
    }

    // Brillo del vidrio: contorno translúcido + franja vertical
    pintar(png, [170, yTope - 6, 430, yFondo + 20], (px, py) => (forma(px, py, 0) && !forma(px, py, 6) ? 1 : 0), () => [255, 255, 255]);
    pintar(png, [230, yTope, 276, yFondo], (px, py) => (forma(px, py, 0) && px >= 240 && px <= 262 ? 0.3 : 0), () => [255, 255, 255]);

    if (pajilla) pintarPajilla(png, { x: 352, y: yTope + 30, largo: 300 });
    for (const a of adornos) adorno(png, a.tipo, { x: a.x ?? 300 - boca - 6, y: a.y ?? yTope - 4 });
}

// Cada cóctel sin foto del menú: color de sus ingredientes, vaso y adorno.
const COCTELES = [
    { archivo: 'dragon-paradise', vaso: 'alto', hielo: true, adornos: [{ tipo: 'limon' }, { tipo: 'cereza', x: 300 - 74 - 56, y: 150 - 30 }], capas: [{ color: '#c2185b', alto: 0.30 }, { color: '#8e0f2f', alto: 0.18 }, { color: '#f0a51e', alto: 0.28 }, { color: '#f6fbff', alto: 0.24 }] },
    { archivo: 'sun-kiss', vaso: 'alto', hielo: true, adornos: [{ tipo: 'limon' }], capas: [{ color: '#f2a71b', alto: 0.42 }, { color: '#f7fbff', alto: 0.34 }, { color: '#e8f4ff', alto: 0.24 }] },
    { archivo: 'bob-marley', vaso: 'alto', hielo: true, pajilla: true, adornos: [{ tipo: 'cereza' }], capas: [{ color: '#d81b60', alto: 0.34 }, { color: '#f2c200', alto: 0.33 }, { color: '#1e88e5', alto: 0.33 }] },
    { archivo: 'margarita-ibiza', vaso: 'copa', adornos: [{ tipo: 'limon' }], capas: [{ color: '#f7f0c4', alto: 1 }] },
    { archivo: 'ibiza-tropical', vaso: 'alto', hielo: true, pajilla: true, adornos: [{ tipo: 'limon' }], capas: [{ color: '#f6b021', alto: 0.34 }, { color: '#fbd44b', alto: 0.33 }, { color: '#ff9aa8', alto: 0.33 }] },
    { archivo: 'cuba-libre', vaso: 'tumbler', hielo: true, adornos: [{ tipo: 'limon' }], capas: [{ color: '#3d1c0d', alto: 0.78 }, { color: '#6b3a1c', alto: 0.22 }] },
    { archivo: 'tequila-sunrise', vaso: 'alto', hielo: true, pajilla: true, adornos: [{ tipo: 'naranja' }], capas: [{ color: '#d81b30', alto: 0.36 }, { color: '#f2762a', alto: 0.34 }, { color: '#f7b733', alto: 0.30 }] },
    { archivo: 'margarita-naranja', vaso: 'copa', adornos: [{ tipo: 'naranja' }], capas: [{ color: '#f59f18', alto: 1 }] },
    { archivo: 'margarita-maracuya', vaso: 'copa', adornos: [{ tipo: 'limon' }], capas: [{ color: '#f2b300', alto: 1 }] },
    { archivo: 'margarita-fresa', vaso: 'copa', adornos: [{ tipo: 'fresa' }], capas: [{ color: '#e0466b', alto: 1 }] },
];

// ─── Generación ─────────────────────────────────────────────
function escribir(png, carpeta, archivo) {
    fs.mkdirSync(carpeta, { recursive: true });
    const destino = path.join(carpeta, `${archivo}.png`);
    fs.writeFileSync(destino, PNG.sync.write(recortar(png, 10), { colorType: 6 }));
    const { width, height } = PNG.sync.read(fs.readFileSync(destino));
    console.log(`✓ ${path.relative(process.cwd(), destino)}  ${width}×${height}`);
}

if (!SOLO || SOLO === 'bebidas') {
    for (const b of BEBIDAS) {
        const png = lienzo();
        if (b.tipo === 'lata') dibujarLata(png, b);
        else dibujarBotella(png, b);
        escribir(png, SALIDA.bebidas, b.archivo);
    }
}

if (!SOLO || SOLO === 'cocteles') {
    for (const c of COCTELES) {
        const png = lienzo();
        const { archivo, ...receta } = c;
        dibujarCoctel(png, receta);
        escribir(png, SALIDA.cocteles, archivo);
    }
}
