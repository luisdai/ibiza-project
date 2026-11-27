// ============================================================
//  services/impresoraUsb.js — impresión en la computadora (USB)
//
//  Puente entre la app y `services/impresoraUsbService.js` del backend:
//    GET  /impresion/usb           → impresoras instaladas en la PC
//    POST /impresion/usb/imprimir  → manda los bytes ESC/POS y la PC
//                                    los escribe en el puerto USB
//
//  Los bytes son los MISMOS que arma escpos.mjs para Bluetooth, así que
//  el papel sale idéntico: sólo cambia por dónde viaja. Sin servidor
//  (o en modo offline) devuelve `{ impreso:false, error }`, nunca lanza:
//  quien imprime ya sabe mostrar ese mensaje.
// ============================================================
import { api, mensajeError } from './api';
import { bytesABase64 } from '../utils/base64.mjs';
import { RUTA_LISTAR, RUTA_IMPRIMIR, cuerpoImpresion, resumenImpresion } from '../utils/impresoraUsb.mjs';

// Lista las impresoras de la computadora. Siempre devuelve el mismo
// contrato: { soportado, impresoras, dispositivosSinCola, motivo, error }.
export async function listarImpresorasUsb() {
    try {
        const { data } = await api.get(RUTA_LISTAR);
        return {
            soportado: data?.soportado !== false,
            impresoras: Array.isArray(data?.impresoras) ? data.impresoras : [],
            dispositivosSinCola: Array.isArray(data?.dispositivosSinCola) ? data.dispositivosSinCola : [],
            predeterminada: data?.predeterminada ?? null,
            motivo: data?.motivo ?? null,
            error: null,
        };
    } catch (e) {
        return {
            soportado: false,
            impresoras: [],
            dispositivosSinCola: [],
            predeterminada: null,
            motivo: null,
            error: `No se pudo preguntar a la computadora por sus impresoras: ${mensajeError(e)}`,
        };
    }
}

// Imprime los bytes ESC/POS en la impresora USB elegida. Devuelve el
// mismo contrato que el camino Bluetooth (`{ impreso, error }`).
export async function imprimirEnUsb(dispositivo, bytes) {
    try {
        const cuerpo = cuerpoImpresion(dispositivo, bytesABase64(bytes));
        if (!cuerpo.impresora) return { impreso: false, error: 'No hay una impresora USB elegida.' };
        const { data } = await api.post(RUTA_IMPRIMIR, cuerpo);
        return resumenImpresion(data);
    } catch (e) {
        return {
            impreso: false,
            error: `La computadora no pudo imprimir: ${mensajeError(e)}`,
        };
    }
}

export default { listarImpresorasUsb, imprimirEnUsb };
