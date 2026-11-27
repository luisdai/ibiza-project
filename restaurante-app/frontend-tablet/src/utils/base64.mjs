// ============================================================
//  utils/base64.mjs — bytes → base64 (sin dependencias)
//
//  Los bytes ESC/POS cruzan el puente nativo (Bluetooth, Capacitor) o van
//  al servidor (impresora USB de la computadora) siempre en base64: es la
//  forma sin ambigüedades de mandar binario por un JSON.
//
//  Se arma la cadena binaria por trozos para no reventar la pila con
//  tickets largos (una factura con el logo pasa de los 20 kB).
// ============================================================

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const TROZO = 0x8000;

export function bytesABase64(bytes) {
    const datos = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes ?? []);
    let binario = '';
    for (let i = 0; i < datos.length; i += TROZO) {
        binario += String.fromCharCode.apply(null, datos.subarray(i, i + TROZO));
    }

    if (typeof btoa === 'function') return btoa(binario);

    // Sin btoa (entornos raros): base64 a mano.
    let salida = '';
    for (let i = 0; i < binario.length; i += 3) {
        const a = binario.charCodeAt(i);
        const b = i + 1 < binario.length ? binario.charCodeAt(i + 1) : NaN;
        const c = i + 2 < binario.length ? binario.charCodeAt(i + 2) : NaN;
        salida += ALFABETO[a >> 2];
        salida += ALFABETO[((a & 3) << 4) | (Number.isNaN(b) ? 0 : b >> 4)];
        salida += Number.isNaN(b) ? '=' : ALFABETO[((b & 15) << 2) | (Number.isNaN(c) ? 0 : c >> 6)];
        salida += Number.isNaN(c) ? '=' : ALFABETO[c & 63];
    }
    return salida;
}

export default { bytesABase64 };
