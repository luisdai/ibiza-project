// ============================================================
//  services/miniaturas.js — comprimir una foto (canvas)
//
//  La tablet es el único lugar donde está la foto cuando el dueño la elige,
//  y su WebView sabe leer JPG, PNG y WEBP sin agregar ninguna dependencia:
//  se dibuja la imagen en un <canvas> y se vuelve a escribir como JPEG.
//
//  Es el mismo trabajo que haría el servidor con una librería nativa, pero
//  funciona igual en la APK (Capacitor) y en la versión web, y no toca el
//  empaquetado del .exe.
//
//  `miniaturaDe(fuente)` acepta:
//    · un data URL (la foto recién elegida en el dispositivo), o
//    · una URL http(s) del servidor (las fotos que ya están guardadas).
//
//  Nunca lanza: si no hay navegador o la imagen no se puede leer devuelve
//  '' y quien llama decide (la app avisa y sigue funcionando).
// ============================================================
import { PLAN_MINIATURA, esMiniatura, MAX_BYTES, medidasMiniatura, pesoDeMiniatura } from '../utils/miniatura.mjs';

const TIEMPO_MAX = 20000;   // una foto que no carga en 20 s no existe

function hayNavegador() {
    return typeof document !== 'undefined' && typeof Image !== 'undefined';
}

// Carga la imagen. Las de otro origen se piden con CORS: sin eso el canvas
// queda «manchado» y no deja leer los píxeles.
function cargarImagen(fuente) {
    return new Promise((resolve, reject) => {
        const url = String(fuente ?? '').trim();
        if (!url) {
            reject(new Error('sin imagen'));
            return;
        }

        const imagen = new Image();
        if (!/^data:/i.test(url)) imagen.crossOrigin = 'anonymous';

        const reloj = setTimeout(() => reject(new Error('la imagen no cargó')), TIEMPO_MAX);
        imagen.onload = () => {
            clearTimeout(reloj);
            resolve(imagen);
        };
        imagen.onerror = () => {
            clearTimeout(reloj);
            reject(new Error('la imagen no se pudo leer'));
        };
        imagen.src = url;
    });
}

function aMiniatura(imagen, { lado, calidad }) {
    const { ancho, alto } = medidasMiniatura(imagen.naturalWidth || imagen.width, imagen.naturalHeight || imagen.height, lado);
    if (!ancho || !alto) return '';

    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const pincel = lienzo.getContext('2d');
    if (!pincel) return '';

    // Fondo blanco: una foto con transparencia (PNG) no puede salir en negro.
    pincel.fillStyle = '#ffffff';
    pincel.fillRect(0, 0, ancho, alto);
    pincel.drawImage(imagen, 0, 0, ancho, alto);

    try {
        return lienzo.toDataURL('image/jpeg', calidad);
    } catch {
        return '';   // canvas manchado (CORS): mejor sin miniatura que rota
    }
}

/**
 * Comprime una foto y devuelve su miniatura como data URL JPEG.
 * @param {string} fuente data URL de la foto elegida o URL http(s) del servidor.
 * @returns {Promise<string>} '' si no se pudo (sin navegador, CORS, imagen rota).
 */
export async function miniaturaDe(fuente) {
    if (!hayNavegador()) return '';

    let imagen;
    try {
        imagen = await cargarImagen(fuente);
    } catch {
        return '';
    }

    // Se prueban los planes en orden y se devuelve el primero que entre en el
    // tope; si ninguno entra, se devuelve el más chico (mejor eso que nada).
    let ultima = '';
    for (const plan of PLAN_MINIATURA) {
        const intento = aMiniatura(imagen, plan);
        if (!esMiniatura(intento)) continue;
        ultima = intento;
        if (pesoDeMiniatura(intento) <= MAX_BYTES) return intento;
    }
    return ultima;
}

export default { miniaturaDe };
