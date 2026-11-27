// ============================================================
//  services/reporteErrores.js — errores de la tablet → servidor
//
//  La factura se arma y se imprime EN LA TABLET (impresora Bluetooth,
//  ESC/POS), así que un fallo ahí no aparecería nunca en la laptop. Con
//  esto la app lo manda al backend, que lo escribe con el resto de la
//  traza en  C:\ProgramData\IbiziServer\logs\error.log.
//
//  Nunca lanza y nunca bloquea: si el servidor no responde, el flujo de
//  impresión sigue igual (se pierde la telemetría, no la factura).
// ============================================================
import { getApiUrl, APP_VERSION } from '../config';

const TIMEOUT_MS = 3000;

// Aplana cualquier cosa lanzada (Error, string, objeto) a un texto útil.
export function textoDeError(e) {
    if (e instanceof Error) return e.stack || `${e.name}: ${e.message}`;
    if (typeof e === 'string') return e;
    try {
        return JSON.stringify(e);
    } catch {
        return String(e);
    }
}

// Envía el error al log del servidor. `origen` etiqueta el flujo
// ('factura:bluetooth', 'factura:armado'…) y `contexto` lleva datos para
// reproducirlo (cuenta, mesa, modo de impresora…).
export async function reportarError(origen, error, contexto = null) {
    const mensaje = textoDeError(error);
    // Consola local: si no hay red, al menos queda en el dispositivo.
    console.warn(`[${origen}]`, mensaje);

    const base = getApiUrl();
    if (!base) return false;

    const corte = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let temporizador = null;
    try {
        if (corte) temporizador = setTimeout(() => corte.abort(), TIMEOUT_MS);

        await fetch(`${base}/logs/cliente`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                origen,
                mensaje,
                contexto,
                version: APP_VERSION,
            }),
            signal: corte?.signal,
        });
        return true;
    } catch {
        // Sin servidor, sin red o endpoint ausente: no es motivo para
        // interrumpir la operación del restaurante.
        return false;
    } finally {
        if (temporizador) clearTimeout(temporizador);
    }
}

export default { reportarError, textoDeError };
