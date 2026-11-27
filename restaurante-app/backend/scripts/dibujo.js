// ============================================================
//  scripts/dibujo.js — utilidades para dibujar los PNG del catálogo
//
//  Todo se dibuja a mano sobre un lienzo transparente con pngjs: no hay
//  fuentes ni imágenes externas, así que las ilustraciones son propias y
//  no arrastran licencias. Sirve tanto a las bebidas (botellas y latas)
//  como a los cócteles (vasos con líquido y adorno).
//
//  Al final `recortar()` quita el aire transparente para que la pieza
//  ocupe el máximo de la tarjeta del menú.
// ============================================================
const { PNG } = require('pngjs');

const LADO = 600;

const hex = (h) => {
    const s = h.replace('#', '');
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
};

function lienzo(ancho = LADO, alto = LADO) {
    const png = new PNG({ width: ancho, height: alto });
    png.data.fill(0); // transparente
    return png;
}

function pintarPixel(png, x, y, [r, g, b], alpha) {
    if (alpha <= 0) return;
    if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
    const i = (png.width * y + x) << 2;
    const sa = png.data[i + 3] / 255;
    const outA = alpha + sa * (1 - alpha);
    if (outA <= 0) return;
    const mezcla = (sc, dc) => Math.round((sc * alpha + dc * sa * (1 - alpha)) / outA);
    png.data[i] = mezcla(r, png.data[i]);
    png.data[i + 1] = mezcla(g, png.data[i + 1]);
    png.data[i + 2] = mezcla(b, png.data[i + 2]);
    png.data[i + 3] = Math.round(outA * 255);
}

// Pinta una forma con antialiasing (supersampling 3×3) dentro de su caja.
// `forma(x, y)` devuelve cobertura 0..1 y `color(x, y)` el color del píxel.
function pintar(png, caja, forma, color) {
    const [x0, y0, x1, y1] = caja;
    for (let y = Math.max(0, y0 | 0); y <= Math.min(png.height - 1, y1 | 0); y++) {
        for (let x = Math.max(0, x0 | 0); x <= Math.min(png.width - 1, x1 | 0); x++) {
            let cov = 0;
            for (let sy = 0; sy < 3; sy++) {
                for (let sx = 0; sx < 3; sx++) {
                    const a = forma(x + (sx + 0.5) / 3, y + (sy + 0.5) / 3);
                    if (a > 0) cov += a;
                }
            }
            cov /= 9;
            if (cov > 0.002) pintarPixel(png, x, y, color(x, y), cov);
        }
    }
}

// Rectángulo con esquinas redondeadas
function rectRedondo(x, y, x0, y0, x1, y1, r) {
    if (x < x0 || x > x1 || y < y0 || y > y1) return 0;
    const cx = Math.min(Math.max(x, x0 + r), x1 - r);
    const cy = Math.min(Math.max(y, y0 + r), y1 - r);
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= r * r ? 1 : 0;
}

function elipse(x, y, cx, cy, rx, ry) {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    return dx * dx + dy * dy <= 1 ? 1 : 0;
}

// Degradado horizontal suave entre dos colores (da volumen a botellas y latas)
function degradado(izq, der, desde = 200, hasta = 400) {
    const a = hex(izq);
    const b = hex(der);
    return (x) => {
        const t = Math.min(1, Math.max(0, (x - desde) / (hasta - desde)));
        return a.map((v, i) => Math.round(v + (b[i] - v) * t));
    };
}

// Barra rotada (pajillas). `ang` en radianes, sentido antihorario.
function barraRotada(cx, cy, largo, ancho, ang) {
    const cos = Math.cos(-ang);
    const sin = Math.sin(-ang);
    return (x, y) => {
        const dx = x - cx;
        const dy = y - cy;
        const u = dx * cos - dy * sin;
        const v = dx * sin + dy * cos;
        return Math.abs(u) <= largo / 2 && Math.abs(v) <= ancho / 2 ? 1 : 0;
    };
}

// Recorta el lienzo a los píxeles con contenido (alfa >= umbral), dejando
// `aire` píxeles alrededor. Sin esto la pieza queda pequeña y descentrada
// dentro de un cuadrado con mucho transparente.
function recortar(png, aire = 8, umbral = 12) {
    const { width, height, data } = png;
    const alfa = (x, y) => data[(y * width + x) * 4 + 3];
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (alfa(x, y) >= umbral) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0) return png;
    const x0 = Math.max(0, minX - aire);
    const y0 = Math.max(0, minY - aire);
    const ancho = Math.min(width - 1, maxX + aire) - x0 + 1;
    const alto = Math.min(height - 1, maxY + aire) - y0 + 1;
    const salida = new PNG({ width: ancho, height: alto });
    PNG.bitblt(png, salida, x0, y0, ancho, alto, 0, 0);
    return salida;
}

module.exports = {
    LADO,
    hex,
    lienzo,
    pintarPixel,
    pintar,
    rectRedondo,
    elipse,
    degradado,
    barraRotada,
    recortar,
};
