// ============================================================
//  services/fuenteMenu.js — política de fuente del menú (puro)
//
//  Sin imports de red ni de configuración: así se puede probar con
//  `node --test` y la política queda en un solo sitio, lejos del código
//  que hace las peticiones (el patrón de `utils/enlaceQr.mjs` de la tablet).
//
//    firestore → el menú SÓLO se lee de Firestore (si falla, se ve el error)
//    api       → sólo el backend local (comportamiento anterior)
//    auto      → Firestore y, si no se puede, backend local
// ============================================================

export const FUENTES = ['auto', 'firestore', 'api'];

export const FUENTE_POR_DEFECTO = 'auto';

// Una variable de entorno con un valor raro ('Firestore', 'firestore ') no
// debe dejar el menú sin datos: se normaliza o se cae al valor por defecto.
export function normalizarFuente(valor) {
    const v = String(valor ?? '').toLowerCase().trim();
    return FUENTES.includes(v) ? v : FUENTE_POR_DEFECTO;
}

// ¿Se puede usar el backend local cuando Firestore falló?
//   · 'api'       → sí, es su única fuente
//   · 'auto'      → sí, el respaldo es justo la red de seguridad
//   · 'firestore' → NO: si el operador eligió Firestore quiere ver el
//                   problema (reglas sin publicar, base borrada), no un
//                   menú distinto que oculte la causa.
export function permiteRespaldo(fuente, error = null) {
    void error;
    if (normalizarFuente(fuente) === 'firestore') return false;
    return true;
}

// ¿Hay que intentar Firestore con esta fuente?
export function usaFirestore(fuente) {
    return normalizarFuente(fuente) !== 'api';
}

export function marcarFuente(menu, fuente) {
    return { ...menu, fuente: normalizarFuente(fuente) };
}
