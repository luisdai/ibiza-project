// ============================================================
//  scripts/generar-logo-raster.js — logo → bitmap ESC/POS
//
//  La impresora térmica NO entiende imágenes: hay que mandarle un
//  mapa de bits de 1 bit por punto (comando GS v 0). Este script
//  toma `assets/logo-ibiza.png`, lo reduce al ancho de la impresora
//  (384 puntos ≈ 80 mm a 203 dpi) y escribe el bitmap ya empaquetado
//  en `src/assets/logoRaster.js`, que la app importa al vuelo.
//
//  Se ejecuta UNA vez (y cuando cambie el logo):
//      cd frontend-tablet && npm run logo:raster
//
//  Sin dependencias externas: el PNG se decodifica con `zlib`, que
//  viene con Node. Así el script corre en cualquier equipo con Node,
//  sin instalar nada.
//
//  Opciones:
//      --ancho <n>     Ancho en puntos (default 384)
//      --umbral <n>    Luminancia 0-255 por debajo de la cual el punto
//                      se imprime negro (default 160)
//      --preview       Imprime el mapa de bits en la consola (ASCII)
//      --entrada <r>   PNG de origen (default assets/logo-ibiza.png)
//      --salida <r>    Módulo JS de salida (default src/assets/logoRaster.js)
// ============================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const RAIZ = path.resolve(__dirname, '..');

// ─── Decodificador PNG mínimo (8 bits por canal) ────────────
// Soportamos los 5 tipos de color del estándar: gris, RGB,
// paleta, gris+alfa y RGBA. Nada de 16 bits ni entrelazado:
// si el PNG no encaja, el script avisa en vez de inventar.
function decodificarPng(ruta) {
    const buf = fs.readFileSync(ruta);
    if (buf.readUInt32BE(0) !== 0x89504e47) {
        throw new Error(`${ruta} no es un archivo PNG`);
    }

    let ancho = 0;
    let alto = 0;
    let profundidad = 0;
    let tipoColor = 0;
    let entrelazado = 0;
    let paleta = null;
    let trns = null;
    const trozos = [];

    let pos = 8;
    while (pos < buf.length) {
        const largo = buf.readUInt32BE(pos);
        const tipo = buf.toString('ascii', pos + 4, pos + 8);
        const datos = buf.subarray(pos + 8, pos + 8 + largo);

        if (tipo === 'IHDR') {
            ancho = datos.readUInt32BE(0);
            alto = datos.readUInt32BE(4);
            profundidad = datos[8];
            tipoColor = datos[9];
            entrelazado = datos[12];
        } else if (tipo === 'PLTE') {
            paleta = datos;
        } else if (tipo === 'tRNS') {
            trns = datos;
        } else if (tipo === 'IDAT') {
            trozos.push(datos);
        } else if (tipo === 'IEND') {
            break;
        }
        pos += 12 + largo;
    }

    if (!ancho || !alto) throw new Error('PNG sin cabecera IHDR legible');
    if (profundidad !== 8) throw new Error(`Solo PNG de 8 bits por canal (este tiene ${profundidad})`);
    if (entrelazado) throw new Error('PNG entrelazado (Adam7) no soportado');

    // Canales por píxel según el tipo de color del PNG
    const canales = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[tipoColor];
    if (!canales) throw new Error(`Tipo de color PNG no soportado: ${tipoColor}`);

    // Descomprimir y "desfiltrar" (los filtros 0-4 de la especificación PNG)
    const crudo = zlib.inflateSync(Buffer.concat(trozos));
    const bytesFila = ancho * canales;
    const pixeles = Buffer.alloc(alto * bytesFila);

    let previa = Buffer.alloc(bytesFila);
    let origen = 0;
    for (let y = 0; y < alto; y++) {
        const filtro = crudo[origen++];
        const fila = crudo.subarray(origen, origen + bytesFila);
        origen += bytesFila;
        const salida = pixeles.subarray(y * bytesFila, (y + 1) * bytesFila);

        for (let i = 0; i < bytesFila; i++) {
            const a = i >= canales ? salida[i - canales] : 0; // izquierda
            const b = previa[i];                              // arriba
            const c = i >= canales ? previa[i - canales] : 0;  // arriba-izquierda
            let valor = fila[i];

            switch (filtro) {
                case 0: break;
                case 1: valor += a; break;
                case 2: valor += b; break;
                case 3: valor += Math.floor((a + b) / 2); break;
                case 4: {
                    const p = a + b - c;
                    const pa = Math.abs(p - a);
                    const pb = Math.abs(p - b);
                    const pc = Math.abs(p - c);
                    valor += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
                    break;
                }
                default: throw new Error(`Filtro PNG desconocido: ${filtro}`);
            }
            salida[i] = valor & 0xff;
        }
        previa = salida;
    }

    // Normalizar a RGBA (es lo que necesita el generador de bitmap)
    const rgba = new Uint8Array(ancho * alto * 4);
    for (let p = 0; p < ancho * alto; p++) {
        const i = p * canales;
        let r, g, b, a = 255;
        if (tipoColor === 0 || tipoColor === 4) {
            r = g = b = pixeles[i];
            if (tipoColor === 4) a = pixeles[i + 1];
        } else if (tipoColor === 2) {
            r = pixeles[i]; g = pixeles[i + 1]; b = pixeles[i + 2];
        } else if (tipoColor === 6) {
            r = pixeles[i]; g = pixeles[i + 1]; b = pixeles[i + 2]; a = pixeles[i + 3];
        } else {
            const idx = pixeles[i] * 3;
            r = paleta[idx]; g = paleta[idx + 1]; b = paleta[idx + 2];
            if (trns && pixeles[i] < trns.length) a = trns[pixeles[i]];
        }
        rgba[p * 4] = r;
        rgba[p * 4 + 1] = g;
        rgba[p * 4 + 2] = b;
        rgba[p * 4 + 3] = a;
    }

    return { ancho, alto, rgba };
}

// ─── Reducción de tamaño (box filter) ───────────────────────
// Promedia los píxeles de origen que caen en cada punto destino.
// Sin esto, bajar de 1824 a 384 puntos deja el logo con dientes
// de sierra (los trazos son finos).
function reducir(img, anchoDestino) {
    const ancho = Math.min(anchoDestino, img.ancho);
    const alto = Math.max(1, Math.round((img.alto * ancho) / img.ancho));
    const salida = new Float32Array(ancho * alto * 4);

    for (let y = 0; y < alto; y++) {
        const y0 = Math.floor((y * img.alto) / alto);
        const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.alto) / alto));
        for (let x = 0; x < ancho; x++) {
            const x0 = Math.floor((x * img.ancho) / ancho);
            const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.ancho) / ancho));

            let r = 0, g = 0, b = 0, a = 0, n = 0;
            for (let sy = y0; sy < y1; sy++) {
                for (let sx = x0; sx < x1; sx++) {
                    const i = (sy * img.ancho + sx) * 4;
                    r += img.rgba[i];
                    g += img.rgba[i + 1];
                    b += img.rgba[i + 2];
                    a += img.rgba[i + 3];
                    n++;
                }
            }
            const o = (y * ancho + x) * 4;
            salida[o] = r / n;
            salida[o + 1] = g / n;
            salida[o + 2] = b / n;
            salida[o + 3] = a / n;
        }
    }

    return { ancho, alto, rgba: salida };
}

// ─── RGBA → bitmap de 1 bit (formato ESC/POS) ───────────────
// Punto negro = tinta. Un píxel se imprime cuando es opaco (alfa
// alto) y su luminancia está por debajo del umbral. La transparencia
// se compone sobre blanco: así un PNG con fondo transparente no sale
// como un rectángulo negro.
function aBitmap(img, umbral) {
    const bytesFila = Math.ceil(img.ancho / 8);
    const datos = Buffer.alloc(bytesFila * img.alto);

    for (let y = 0; y < img.alto; y++) {
        for (let x = 0; x < img.ancho; x++) {
            const i = (y * img.ancho + x) * 4;
            const alfa = img.rgba[i + 3] / 255;
            // Compón sobre blanco y calcula la luminancia
            const r = img.rgba[i] * alfa + 255 * (1 - alfa);
            const g = img.rgba[i + 1] * alfa + 255 * (1 - alfa);
            const b = img.rgba[i + 2] * alfa + 255 * (1 - alfa);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            if (lum < umbral) {
                datos[y * bytesFila + (x >> 3)] |= 0x80 >> (x & 7);
            }
        }
    }

    return { ancho: img.ancho, alto: img.alto, bytesFila, datos };
}

function opciones() {
    const args = process.argv.slice(2);
    const valor = (nombre, porDefecto) => {
        const i = args.indexOf(`--${nombre}`);
        return i >= 0 && args[i + 1] ? args[i + 1] : porDefecto;
    };
    return {
        entrada: path.resolve(RAIZ, valor('entrada', 'assets/logo-ibiza.png')),
        salida: path.resolve(RAIZ, valor('salida', 'src/assets/logoRaster.js')),
        ancho: Number(valor('ancho', '384')),
        umbral: Number(valor('umbral', '160')),
        preview: args.includes('--preview'),
    };
}

function main() {
    const op = opciones();
    const original = decodificarPng(op.entrada);
    const reducido = reducir(original, op.ancho);
    const bitmap = aBitmap(reducido, op.umbral);

    if (op.preview) {
        console.log(`Vista previa (${bitmap.ancho}x${bitmap.alto}, umbral ${op.umbral}):`);
        for (let y = 0; y < bitmap.alto; y++) {
            let linea = '';
            for (let x = 0; x < bitmap.ancho; x++) {
                const negro = bitmap.datos[y * bitmap.bytesFila + (x >> 3)] & (0x80 >> (x & 7));
                linea += negro ? '#' : ' ';
            }
            console.log(linea);
        }
    }

    const base64 = bitmap.datos.toString('base64');
    const contenido = `// ============================================================
//  assets/logoRaster.js — AUTOGENERADO, no editar a mano.
//
//  Logo de la marca convertido a mapa de bits de 1 bit para la
//  impresora térmica (comando ESC/POS GS v 0).
//
//  Origen : ${path.relative(RAIZ, op.entrada).replace(/\\/g, '/')} (${original.ancho}x${original.alto})
//  Tamaño : ${bitmap.ancho}x${bitmap.alto} puntos · ${bitmap.bytesFila} bytes por fila
//  Regenerar: npm run logo:raster   (opciones: --ancho --umbral --preview)
// ============================================================
export const LOGO_FACTURA = {
    ancho: ${bitmap.ancho},
    alto: ${bitmap.alto},
    // Filas empaquetadas MSB-first, izquierda→derecha, sin relleno entre
    // filas. 1 = punto negro (tinta), 0 = blanco. Listo para GS v 0.
    datos: '${base64}',
};

export default LOGO_FACTURA;
`;

    fs.mkdirSync(path.dirname(op.salida), { recursive: true });
    fs.writeFileSync(op.salida, contenido, 'utf8');

    const kb = (base64.length / 1024).toFixed(1);
    console.log(`✔ ${path.relative(RAIZ, op.salida)}`);
    console.log(`  ${bitmap.ancho}x${bitmap.alto} puntos · ${bitmap.bytesFila} bytes/fila · ${kb} KB en base64`);
}

// Ejecutable por línea de comandos. Al importarlo desde otro script
// (p. ej. para inspeccionar el bitmap) no hace nada por sí solo.
if (require.main === module) main();

module.exports = { decodificarPng, reducir, aBitmap };
