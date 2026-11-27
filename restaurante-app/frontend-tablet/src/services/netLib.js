// ============================================================
//  services/netLib.js — acceso SEGURO a librerías de red
//  NetInfo y AsyncStorage se cargan con require() envuelto en
//  try/catch: si el módulo no está vinculado o lanza al importar
//  (p. ej. @react-native-community/netinfo lanza si el módulo
//  nativo es null), la app NO se cae: se usan fallbacks seguros
//  (eventos del navegador y localStorage).
// ============================================================

let NetInfo = null;
let AsyncStorage = null;

try {
    // require() en lugar de import estático: si el módulo lanza al
    // evaluarse, el try/catch lo captura y no tumba el bundle.
    // eslint-disable-next-line global-require
    const mod = require('@react-native-community/netinfo');
    NetInfo = mod?.default ?? mod ?? null;
} catch (e) {
    console.warn('[netLib] NetInfo no disponible, se usan eventos del navegador:', e?.message ?? e);
}

try {
    // eslint-disable-next-line global-require
    const mod = require('@react-native-async-storage/async-storage');
    AsyncStorage = mod?.default ?? mod ?? null;
} catch (e) {
    console.warn('[netLib] AsyncStorage no disponible, se usa localStorage:', e?.message ?? e);
}

// Almacenamiento seguro: AsyncStorage si está disponible, si no localStorage
export const almacen = {
    async getItem(clave) {
        try {
            if (AsyncStorage) return await AsyncStorage.getItem(clave);
            if (typeof window !== 'undefined' && window.localStorage) {
                return window.localStorage.getItem(clave);
            }
        } catch { /* noop */ }
        return null;
    },
    async setItem(clave, valor) {
        try {
            if (AsyncStorage) await AsyncStorage.setItem(clave, valor);
            if (typeof window !== 'undefined' && window.localStorage) {
                window.localStorage.setItem(clave, valor);
            }
        } catch { /* noop */ }
    },
};

export { NetInfo, AsyncStorage };