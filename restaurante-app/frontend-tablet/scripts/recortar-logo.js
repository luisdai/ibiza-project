// ============================================================
//  scripts/recortar-logo.js — quita el margen transparente del logo
//  El PNG de la marca viene en un lienzo cuadrado con mucho aire
//  alrededor, así que al mostrarlo en la interfaz queda un hueco
//  entre el logo y el texto. Este script recorta al contenido real.
//
//  Uso (desde frontend-tablet):
//    node scripts/recortar-logo.js --dry   # solo reporta el recorte
//    node scripts/recortar-logo.js         # recorta y reescribe el asset
//
//  Rutas ajustables por variables de entorno:
//    LOGO_ORIGEN, LOGO_DESTINO, LOGO_UMBRAL (alfa mínimo, por defecto 16)
// ============================================================
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const RAIZ_PROYECTO = path.resolve(__dirname, '..', '..', '..'); // …/Ibizi
const ORIGEN = process.env.LOGO_ORIGEN || path.join(RAIZ_PROYECTO, 'imagenes', 'IMG_4549.PNG');
const DESTINO = process.env.LOGO_DESTINO || path.resolve(__dirname, '..', 'assets', 'logo-ibiza.png');
const UMBRAL = Number(process.env.LOGO_UMBRAL ?? 16);
const AIRE = 6; // píxeles de aire que se conservan alrededor del contenido
const SECO = process.argv.includes('--dry');

const png = PNG.sync.read(fs.readFileSync(ORIGEN));
const { width, height, data } = png;
const alfa = (x, y) => data[(y * width + x) * 4 + 3];

// Caja del contenido: primer y último píxel con alfa >= UMBRAL
let minX = width, minY = height, maxX = -1, maxY = -1;
for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
        if (alfa(x, y) >= UMBRAL) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
}

if (maxX < 0) {
    console.error('La imagen está completamente transparente; no hay nada que recortar.');
    process.exit(1);
}

const x0 = Math.max(0, minX - AIRE);
const y0 = Math.max(0, minY - AIRE);
const x1 = Math.min(width - 1, maxX + AIRE);
const y1 = Math.min(height - 1, maxY + AIRE);
const ancho = x1 - x0 + 1;
const alto = y1 - y0 + 1;

console.log(`origen   : ${ORIGEN}`);
console.log(`tamaño   : ${width}×${height}  (alfa en la esquina: ${alfa(0, 0)})`);
console.log(`contenido: x ${minX}..${maxX}  y ${minY}..${maxY}  (umbral alfa ${UMBRAL})`);
console.log(`recorte  : x ${x0}..${x1}  y ${y0}..${y1}  →  ${ancho}×${alto}`);
console.log(`recorte  : ${Math.round((1 - ancho / width) * 100)}% menos ancho y ` +
            `${Math.round((1 - alto / height) * 100)}% menos alto`);

if (SECO) {
    console.log('(--dry: no se escribió nada)');
    process.exit(0);
}

const salida = new PNG({ width: ancho, height: alto });
PNG.bitblt(png, salida, x0, y0, ancho, alto, 0, 0);
fs.writeFileSync(DESTINO, PNG.sync.write(salida, { colorType: 6 }));
console.log(`escrito  : ${DESTINO} (${(fs.statSync(DESTINO).size / 1024).toFixed(0)} KB)`);
