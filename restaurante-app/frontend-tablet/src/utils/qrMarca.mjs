// ============================================================
//  utils/qrMarca.mjs — el QR de la casa (blanco sobre negro, con el logo)
//
//  Aquí se arma la GEOMETRÍA del QR personalizado de Ibiza: los puntos
//  redondos, los tres ojos de esquinas redondeadas, el hueco del logo en el
//  centro y el margen negro. Este módulo no dibuja nada: devuelve los `d` de
//  los <path> del SVG en unidades de MÓDULO (1 = un módulo del QR), para que
//  la pantalla los escale al tamaño que quiera sin deformar el diseño.
//
//  Las medidas NO son inventadas: salen de medir la imagen que trajo el dueño
//  (el QR de la mesa 1). Esa imagen decodifica con cualquier lector a
//  `https://ibiza-menu.web.app/?mesa=1`, con corrección H y 33 módulos
//  (versión 4). Midiendo sus píxeles (34,61 px por módulo):
//
//    · 33 módulos (el nivel H es el que da 33 y no 29, como el Q)
//    · margen negro alrededor: 69 px = 2 módulos  → aquí se usan 3, que es
//      lo que recomienda el estándar; la diferencia no se ve
//    · punto de datos: 20,8 px de diámetro = 0,60 módulos → radio 0,30
//    · ojo: 7 × 7 módulos, anillo de 1 módulo de grosor con las esquinas
//      redondeadas (radio exterior ~1,75 módulos) y punto central de 3
//      módulos (medido 2,92) → radio 1,5
//    · hueco del logo: en la imagen se borran las celdas 11 a 21 de las 33,
//      o sea 11 × 11 módulos centrados → CAJA_LOGO = 11
//    · el logo mide 9,8 módulos de ancho = 30% del lado, centrado
//
//  Dos reglas que sostienen que el QR siga leyéndose:
//
//   · El hueco del logo se BORRA de la matriz (no se tapa con un cuadrado):
//     donde no hay punto, el lector ve negro y no bordes de imagen.
//   · Todo lo borrado cabe en la corrección H: el hueco se lleva ~11% de los
//     puntos del símbolo, y H recupera hasta el 30%. La prueba
//     `test/qrMarca.test.mjs` vigila ese margen para todas las mesas.
//
//  Se ejecuta con:  cd frontend-tablet && npm test
// ============================================================
import qrcode from 'qrcode-generator';

// Nivel de corrección. H (30% de recuperación) es lo que permite el logo.
export const NIVEL = 'H';

// Módulos de negro alrededor del símbolo (el «margen» del QR). Su imagen
// usa 2; 3 se ve igual y aguanta mejor un lector exigente.
export const MARGEN = 3;

// Punto de datos: círculo de 0,60 módulos de diámetro.
export const RADIO_PUNTO = 0.3;

// Ojo (finder): 7 × 7 módulos, anillo de 1 módulo (radio exterior 1,75,
// interior 0,75 —concéntricos, para que el grosor no cambie en la curva—)
// y punto central de 3 módulos de diámetro.
export const LADO_OJO = 7;
export const RADIO_OJO = 1.75;
export const RADIO_OJO_INTERNO = 0.75;
export const RADIO_PUNTO_OJO = 1.5;

// Hueco del logo (en módulos) y ancho del logo (proporción del lado).
export const CAJA_LOGO = 11;
export const ANCHO_LOGO = 0.3;

// Relación de aspecto de `assets/logo-ibiza.png` (1824 × 774). Si el logo se
// recorta, hay que cambiar esto: si no, el logo sale aplastado.
export const ASPECTO_LOGO = 1824 / 774;

// Colores del diseño: módulos blancos sobre fondo negro.
export const NEGRO = '#000000';
export const BLANCO = '#ffffff';

// Los números van a 3 decimales y sin ceros de arrastre: el `d` de un QR de
// 33 módulos tiene ~550 círculos y así el texto no se hincha.
function limpio(valor) {
    return String(Math.round(valor * 1000) / 1000);
}

// ─── La matriz ──────────────────────────────────────────────
// { lado, celdas }: celdas[fila][columna] === true si esa celda lleva punto.
export function matrizQr(texto, { nivel = NIVEL } = {}) {
    const contenido = String(texto ?? '');
    if (!contenido) throw new Error('Sin enlace no hay QR');

    const qr = qrcode(0, nivel);            // 0 = versión automática
    qr.addData(contenido);
    qr.make();

    const lado = qr.getModuleCount();
    const celdas = [];
    for (let fila = 0; fila < lado; fila++) {
        const filaCeldas = [];
        for (let columna = 0; columna < lado; columna++) filaCeldas.push(qr.isDark(fila, columna));
        celdas.push(filaCeldas);
    }
    return { lado, celdas };
}

// ─── El hueco del logo ──────────────────────────────────────
// Cuadrado de 11 × 11 módulos centrado. Con 33 módulos cae exactamente en las
// celdas 11..21, las mismas que se borran en la imagen del dueño.
export function cajaDelLogo(lado, tamano = CAJA_LOGO) {
    const ancho = Math.min(tamano, lado);
    const sobra = (lado - ancho) / 2;
    // Con un lado impar y un hueco impar no hay medio módulo: se corre medio
    // módulo hacia arriba/izquierda, que es lo que hace la imagen.
    const fila = lado % 2 === ancho % 2 ? sobra : Math.floor(sobra);
    return { fila, columna: fila, lado: ancho };
}

export function enElHueco(fila, columna, caja) {
    return fila >= caja.fila && fila < caja.fila + caja.lado
        && columna >= caja.columna && columna < caja.columna + caja.lado;
}

// Celdas que llevan punto de verdad (las del hueco no se dibujan).
export function celdasConPunto(celdas, caja) {
    const puntos = [];
    for (let fila = 0; fila < celdas.length; fila++) {
        for (let columna = 0; columna < celdas[fila].length; columna++) {
            if (!celdas[fila][columna]) continue;
            if (caja && enElHueco(fila, columna, caja)) continue;
            puntos.push([fila, columna]);
        }
    }
    return puntos;
}

// ─── Puntos de datos (un <path> con todos los círculos) ─────
export function caminoPuntos(celdas, { caja = null, radio = RADIO_PUNTO } = {}) {
    const r = limpio(radio);
    const diametro = limpio(radio * 2);
    return celdasConPunto(celdas, caja)
        .map(([fila, columna]) => {
            const x = limpio(columna + 0.5 - radio);
            const y = limpio(fila + 0.5);
            return `M ${x} ${y} a ${r} ${r} 0 1 0 ${diametro} 0 a ${r} ${r} 0 1 0 -${diametro} 0`;
        })
        .join(' ');
}

// ─── Ojos (esquinas redondeadas + punto central) ────────────
function cuadradoRedondeado(x, y, tamano, radio) {
    const r = Math.min(radio, tamano / 2);
    const x1 = x + tamano;
    const y1 = y + tamano;
    return [
        `M ${limpio(x + r)} ${limpio(y)}`,
        `H ${limpio(x1 - r)}`,
        `A ${limpio(r)} ${limpio(r)} 0 0 1 ${limpio(x1)} ${limpio(y + r)}`,
        `V ${limpio(y1 - r)}`,
        `A ${limpio(r)} ${limpio(r)} 0 0 1 ${limpio(x1 - r)} ${limpio(y1)}`,
        `H ${limpio(x + r)}`,
        `A ${limpio(r)} ${limpio(r)} 0 0 1 ${limpio(x)} ${limpio(y1 - r)}`,
        `V ${limpio(y + r)}`,
        `A ${limpio(r)} ${limpio(r)} 0 0 1 ${limpio(x + r)} ${limpio(y)}`,
        'Z',
    ].join(' ');
}

function circulo(cx, cy, radio) {
    const r = limpio(radio);
    const d = limpio(radio * 2);
    return `M ${limpio(cx - radio)} ${limpio(cy)} a ${r} ${r} 0 1 0 ${d} 0 a ${r} ${r} 0 1 0 -${d} 0`;
}

// Un ojo = anillo (cuadrado exterior menos el agujero) + punto central. Los
// tres trozos van en el MISMO `d` y se pintan con `fill-rule: evenodd`: un
// punto dentro del anillo queda impar (se pinta) y dentro del agujero, par
// (no se pinta) — así el agujero sale solo, sin máscaras.
export function caminoOjos(lado, {
    radio = RADIO_OJO,
    radioInterno = RADIO_OJO_INTERNO,
    punto = RADIO_PUNTO_OJO,
} = {}) {
    const esquinas = [
        [0, 0],
        [lado - LADO_OJO, 0],
        [0, lado - LADO_OJO],
    ];
    const trozos = [];
    for (const [x, y] of esquinas) {
        trozos.push(cuadradoRedondeado(x, y, LADO_OJO, radio));
        trozos.push(cuadradoRedondeado(x + 1, y + 1, LADO_OJO - 2, radioInterno));
        trozos.push(circulo(x + LADO_OJO / 2, y + LADO_OJO / 2, punto));
    }
    return trozos.join(' ');
}

// ─── Medidas para la pantalla ───────────────────────────────
// Lado del lienzo completo, margen incluido (es el `viewBox` del SVG).
export function totalConMargen(lado, margen = MARGEN) {
    return lado + margen * 2;
}

// Caja del logo en módulos, centrada y con la proporción de la imagen.
export function recuadroDelLogo(lado, { anchoRelativo = ANCHO_LOGO, aspecto = ASPECTO_LOGO } = {}) {
    const ancho = lado * anchoRelativo;
    const alto = ancho / aspecto;
    return { x: (lado - ancho) / 2, y: (lado - alto) / 2, ancho, alto };
}

// ¿El QR se sigue leyendo con el hueco? Se mide en PUNTOS: la corrección H
// aguanta hasta ~30% del símbolo y el hueco se lleva ~11%. Sin esto, un
// cambio de nivel (o un logo más grande) dejaría QRs muertos sin avisar.
export function borradoDelHueco(celdas, caja) {
    let puntosTotales = 0;
    let puntosBorrados = 0;
    for (let fila = 0; fila < celdas.length; fila++) {
        for (let columna = 0; columna < celdas[fila].length; columna++) {
            if (!celdas[fila][columna]) continue;
            puntosTotales++;
            if (enElHueco(fila, columna, caja)) puntosBorrados++;
        }
    }
    const total = celdas.length * celdas.length;
    return {
        puntos: puntosTotales,
        borrados: puntosBorrados,
        proporcionPuntos: puntosTotales ? puntosBorrados / puntosTotales : 0,
        proporcionSimbolo: total ? (caja.lado * caja.lado) / total : 0,
    };
}
