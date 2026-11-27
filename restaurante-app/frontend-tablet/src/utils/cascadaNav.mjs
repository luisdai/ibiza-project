// ============================================================
//  utils/cascadaNav.mjs — ritmo de la cascada de la barra lateral
//
//  La barra lateral (components/NavBar.js) entra ítem por ítem cada vez
//  que se cambia de categoría. Aquí vive SÓLO la aritmética de ese
//  ritmo: cuánto espera cada ítem, cuánto tarda y desde dónde entra.
//  Sin React ni Animated, para poder probarlo con `node --test`.
// ============================================================

// Separación entre un ítem y el siguiente. Es lo que hace que se vean
// "uno detrás de otro" en vez de todos a la vez.
export const PASO_MS = 55;

// Lo que tarda cada ítem en asentarse desde que le toca el turno.
export const DURACION_MS = 260;

// Cuántos px recorre cada ítem al entrar (viene desde la izquierda, como
// si el riel se fuera llenando de arriba abajo).
export const DESLIZ = 20;

// La sección activa entra de más lejos y desde más chica: es la que
// «aterriza» al final de la ola y la que el ojo debe encontrar.
export const FACTOR_ACTIVO = 1.5;
export const ESCALA_ACTIVA = 0.88;
export const ESCALA_REPOSO = 0.95;

// Opacidad con la que arranca cada ítem (nunca en 0: el riel se intuye).
export const OPACIDAD_INICIAL = 0.25;

// Retraso del ítem `orden` (0 = el primero, arranca ya).
export function retrasoDeItem(orden) {
    const n = Number(orden);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.floor(n) * PASO_MS;
}

// Lo que tarda la cascada completa en 5 ítems (4 secciones + salir).
export function duracionCascada(cantidad) {
    const n = Number(cantidad);
    if (!Number.isFinite(n) || n <= 0) return DURACION_MS;
    return (Math.floor(n) - 1) * PASO_MS + DURACION_MS;
}

// Punto de partida de cada ítem, según sea la sección activa o no.
export function entradaDeItem(seleccionado) {
    return {
        desliz: seleccionado ? DESLIZ * FACTOR_ACTIVO : DESLIZ,
        escala: seleccionado ? ESCALA_ACTIVA : ESCALA_REPOSO,
    };
}

// Red de seguridad: si la animación no llega a correr (pestaña en segundo
// plano sin frames, hilo de JS atascado), el ítem se pone en su sitio por
// reloj, sin quedarse a media entrada. La cascada nunca deja el riel gris.
export const MARGEN_SEGURO_MS = 250;

export function esperaMaximaItem(orden) {
    return retrasoDeItem(orden) + DURACION_MS + MARGEN_SEGURO_MS;
}
