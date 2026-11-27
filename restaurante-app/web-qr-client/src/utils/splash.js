// ============================================================
//  utils/splash.js — el splash de entrada del menú QR
//
//  Tres cosas, todas sin DOM ni red (para poder probarlas con
//  `node --test`, igual que `utils/mesaQr.js`):
//
//    1. LA LÍNEA DE TIEMPO de la animación (~3.2 s): pantalla blanca con la
//       marca en negro → el iris se cierra y aparece el NARANJA de la marca
//       (`#FF911F`) → las letras de «IBIZA» LLEGAN una a una desde
//       sitios distintos → el iris se vuelve a abrir y todo regresa al
//       blanco. El CSS repite estos números como porcentajes del total;
//       `test/splash.test.js` comprueba que no se separen (si alguien mueve
//       una constante y no el CSS, el test falla).
//    2. EL RETRASO DE CADA LETRA: escalonado (`retrasoLetra`) y con el
//       momento en que la capa naranja ya se ve (`retrasoEntrada`), que es
//       cuando de verdad tiene sentido que empiecen a llegar.
//    3. SI HAY QUE REPRODUCIRLO: una sola vez por sesión del navegador
//       (`sessionStorage`). Al recargar el menú o volver desde el enlace
//       de la cuenta NO vuelve a salir; en una pestaña nueva (otro
//       comensal escanea el QR) sí.
//
//  Es decorativo: nunca bloquea el menú (el splash es una capa por encima
//  que se desmonta sola al terminar, ver `components/Splash.jsx`).
// ============================================================

// Clave del sessionStorage. Lleva versión para poder cambiar la animación
// y que los que ya la vieron la vuelvan a ver una vez.
export const CLAVE_SPLASH = 'ibiza:splash:v3';

// ─── Línea de tiempo (ms) ────────────────────────────────────
//  Cinco tramos, un solo iris circular que se cierra y se vuelve a abrir:
//
//   inicial     Pantalla BLANCA con la marca en negro (se sostiene).
//   cierre      El iris se cierra sobre el centro: queda el NARANJA de la
//               marca y el rótulo se invierte a blanco.
//   llegada     Las letras de «IBIZA» LLEGAN desde sitios distintos (cada
//               una desde su propio lado) hasta quedar la marca entera
//               sobre el naranja.
//   apertura    El iris se abre otra vez: vuelve el blanco y la marca
//               vuelve a ser negra al paso del filo.
//   salida      Fundido + deslizamiento hacia arriba, y se desmonta.
//
//  El tramo de «llegada» es el más largo a propósito: es el que da tiempo a
//  que el movimiento de cada letra se vea suave y no un salto.
export const DURACION_TOTAL_MS = 3200;
export const FASE_INICIAL_MS = 200;
export const FASE_CIERRE_MS = 900;
export const FASE_LLEGADA_MS = 2100;
export const FASE_APERTURA_MS = 2700;
// El último tramo es la salida.
export const DURACION_SALIDA_MS = 300;

// Cada letra LLEGA (vuelo + desenfoque que se disipa) con su propio retraso
// para que se lean una detrás de otra (ver `.splash-letra` en el CSS).
export const DURACION_LETRA_MS = 900;
export const RETRASO_LETRA_MS = 70;

// El retraso de la letra `i` (0 = la primera) respecto al arranque de la
// capa naranja. Se escribe en línea en el componente porque cada letra
// lleva el suyo.
export function retrasoLetra(i) {
    const n = Number(i) || 0;
    return Math.max(0, n) * RETRASO_LETRA_MS;
}

// Cuándo empieza a llegar la letra `i`, contando desde el montaje del
// splash. Las letras NO pueden empezar en 0: hasta que el iris no se ha
// cerrado (FASE_CIERRE_MS) la capa naranja está tapada por la blanca, así
// que medio vuelo quedaría escondido. `test/splash.test.js` comprueba que
// la última letra acabe dentro del tramo de llegada.
export function retrasoEntrada(i) {
    return FASE_CIERRE_MS + retrasoLetra(i);
}

// Posición (0–100) de un instante dentro de la animación. Es el número que
// se escribe como porcentaje en los `@keyframes` de `index.css`.
export function porcentajeDe(ms, total = DURACION_TOTAL_MS) {
    const t = Number(total) || 0;
    if (!t) return 0;
    const p = (Number(ms) / t) * 100;
    return Math.min(100, Math.max(0, Math.round(p * 100) / 100));
}

// En qué fase está la animación en un instante dado. Lo usa el splash para
// apagar las interacciones justo en la salida; el CSS no lo necesita (cada
// animación lleva su propia línea de tiempo).
export function faseEn(ms) {
    const t = Number(ms) || 0;
    if (t >= DURACION_TOTAL_MS) return 'fin';
    if (t >= DURACION_TOTAL_MS - DURACION_SALIDA_MS) return 'salida';
    // «apertura» incluye el rato en que el iris ya está abierto y el blanco
    // se sostiene (de FASE_APERTURA_MS hasta la salida).
    if (t >= FASE_LLEGADA_MS) return 'apertura';
    if (t >= FASE_CIERRE_MS) return 'llegada';
    if (t >= FASE_INICIAL_MS) return 'cierre';
    return 'inicial';
}

// ─── Una sola vez por sesión ─────────────────────────────────

// El sessionStorage del navegador, o null si no existe (Node) o el
// navegador lo tiene bloqueado (Safari en modo privado lanza al leerlo).
export function almacenSesion() {
    if (typeof window === 'undefined') return null;
    try {
        return window.sessionStorage || null;
    } catch {
        return null;
    }
}

// ¿Ya se vio el splash en esta sesión? Sin almacén disponible dice que NO
// (mejor verlo de más que no verlo nunca), y sin lanzar excepciones.
export function splashYaVisto(almacen = almacenSesion()) {
    try {
        return almacen?.getItem(CLAVE_SPLASH) === '1';
    } catch {
        return false;
    }
}

export function marcarSplashVisto(almacen = almacenSesion()) {
    if (!almacen) return false;
    try {
        almacen.setItem(CLAVE_SPLASH, '1');
        return true;
    } catch {
        return false;
    }
}

// La decisión se toma como mucho una vez por CARGA de página: React puede
// llamar dos veces al inicializador de un estado y no queremos que la
// segunda llamada (que ya vería la marca puesta) se cargue el splash.
let decision = null;

export function reiniciarDecisionSplash() {
    decision = null;
}

// Decide si toca reproducir el splash y, si sí, lo marca en la sesión en
// el mismo momento (así una recarga a mitad de animación no lo repite).
// Con `prefers-reduced-motion: reduce` no se reproduce NI se marca: no hay
// animación que ver y el menú aparece directo.
export function prepararSplash({ almacen = almacenSesion(), reducido = false } = {}) {
    if (decision !== null) return decision;

    if (reducido) {
        decision = false;
        return decision;
    }
    if (splashYaVisto(almacen)) {
        decision = false;
        return decision;
    }

    marcarSplashVisto(almacen);
    decision = true;
    return decision;
}

// ¿El sistema pide movimiento reducido? Fuera del navegador, no.
export function movimientoReducido() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
    } catch {
        return false;
    }
}
