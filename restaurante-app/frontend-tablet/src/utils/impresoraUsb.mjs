// ============================================================
//  utils/impresoraUsb.mjs — impresora USB de la COMPUTADORA
//
//  Las impresoras USB no las ve la tablet: las ve la computadora donde
//  corre el servidor, y las lista la API (`GET /impresion/usb`). Este
//  módulo es la parte pura de ese camino (módulo sin imports: se puede
//  probar en Node): cómo se convierte una impresora de la lista en un
//  «dispositivo» igual a los de Bluetooth, cómo se arma el trabajo de
//  impresión y qué mensaje sale cuando la computadora no puede.
//
//  La marcamos con `usb: true` y una dirección `USB:<nombre>`: así
//  `services/bluetooth.js` puede tratarla como una impresora más sin
//  confundirla nunca con una dirección Bluetooth (que es un MAC).
// ============================================================

// Rutas del backend.
export const RUTA_LISTAR = '/impresion/usb';
export const RUTA_IMPRIMIR = '/impresion/usb/imprimir';

export const PREFIJO_USB = 'USB:';

// ¿Este dispositivo es de los que imprime la computadora?
export function esDispositivoUsb(dispositivo) {
    if (!dispositivo) return false;
    if (dispositivo.usb === true) return true;
    return String(dispositivo.direccion ?? '').startsWith(PREFIJO_USB);
}

// El nombre con el que Windows tiene instalada la impresora (lo que se
// manda al servidor). Acepta el dispositivo o el nombre ya pelado.
export function nombreImpresoraUsb(dispositivo) {
    const bruto = typeof dispositivo === 'string' ? dispositivo : dispositivo?.nombre;
    const nombre = String(bruto ?? '');
    return nombre.startsWith(PREFIJO_USB) ? nombre.slice(PREFIJO_USB.length) : nombre;
}

// Una impresora de la lista del servidor, en la misma forma que las de
// Bluetooth: la pantalla de Configuración las dibuja con el mismo código.
export function aDispositivoUsb(impresora) {
    const nombre = String(impresora?.nombre ?? '').trim();
    if (!nombre) return null;
    return {
        nombre,
        direccion: `${PREFIJO_USB}${nombre}`,
        usb: true,
        puerto: impresora?.puerto ?? null,
        driver: impresora?.driver ?? null,
        // No hay nada que emparejar: ya está instalada en la computadora.
        emparejado: true,
    };
}

// Cuerpo del POST que imprime en la computadora.
export function cuerpoImpresion(dispositivo, base64) {
    return { impresora: nombreImpresoraUsb(dispositivo), base64 };
}

// Texto corto para la fila de la lista («USB001» o «puerto USB001»).
export function detalleDispositivo(dispositivo) {
    if (!esDispositivoUsb(dispositivo)) return null;
    const puerto = String(dispositivo?.puerto ?? '').trim();
    if (puerto) return puerto;
    return 'USB · computadora';
}

// Qué decir después de buscar impresoras. `fisicas` son las de Bluetooth
// (las de la tablet) y `usb` las de la computadora.
export function mensajeBusqueda({ fisicas = 0, usb = 0 } = {}) {
    if (fisicas > 0 && usb > 0) {
        return `${fisicas} Bluetooth y ${usb} de la computadora. Toca una para vincularla.`;
    }
    if (fisicas > 0) return `${fisicas} impresora(s) Bluetooth. Toca una para vincularla.`;
    if (usb > 0) {
        return `${usb} impresora(s) de la computadora (USB). Toca una para vincularla: el papel sale por esa computadora.`;
    }
    return null;
}

// Lo que se muestra cuando la computadora no pudo listar sus impresoras.
// `datos` es la respuesta de `GET /impresion/usb` (o un error de red).
export function avisoSinUsb(datos) {
    if (datos?.impresoras?.length) return null;   // hay impresoras: no hay nada que avisar
    if (datos?.error) return datos.error;
    if (datos?.motivo) return datos.motivo;
    if (datos?.dispositivosSinCola?.length) {
        return `Windows tiene conectado «${datos.dispositivosSinCola[0]}», pero sin cola de impresión instalada.`;
    }
    return null;
}

// Resumen del resultado de un trabajo enviado a la computadora.
export function resumenImpresion(respuesta) {
    if (!respuesta) return { impreso: false, error: 'La computadora no respondió.' };
    if (respuesta.impreso) {
        return { impreso: true, impresora: respuesta.impresora ?? null, bytes: respuesta.bytes ?? null };
    }
    return { impreso: false, error: respuesta.error ?? 'La computadora no pudo imprimir.' };
}

export default {
    RUTA_LISTAR,
    RUTA_IMPRIMIR,
    PREFIJO_USB,
    esDispositivoUsb,
    nombreImpresoraUsb,
    aDispositivoUsb,
    cuerpoImpresion,
    detalleDispositivo,
    mensajeBusqueda,
    avisoSinUsb,
    resumenImpresion,
};
