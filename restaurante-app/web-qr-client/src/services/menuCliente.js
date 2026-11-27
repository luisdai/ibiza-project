// ============================================================
//  services/menuCliente.js — de dónde sale el menú que ve el cliente
//
//  Punto ÚNICO de decisión. La interfaz (`pages/MenuPage.jsx`) no sabe si
//  el menú vino de Firestore o del backend local: pide `cargarMenu()` y
//  recibe siempre la misma forma.
//
//      Firestore (lectura pública)  ──primero──┐
//                                              ├─→ menú de la UI
//      GET /api/v1/menu (local)     ──respaldo─┘
//
//  El respaldo es importante durante la migración: si todavía nadie ha
//  publicado el catálogo en Firestore (colecciones vacías), si la laptop
//  del local sirve el menú por HTTP sin internet, o si el comensal entra
//  por la IP del local, el menú sigue funcionando como antes.
//
//  El PEDIDO no cambia: siempre va a la API del restaurante (ahí está la
//  impresora), por eso el respaldo no es sólo cosmético.
// ============================================================
import { MENU_FUENTE } from '../config';
import { api } from './api';
import { escucharMenuFirestore, obtenerMenuFirestore } from './firestoreMenu';
import { permiteRespaldo, marcarFuente, normalizarFuente, usaFirestore } from './fuenteMenu';

// Fuente efectiva del menú (config invalidada → 'auto').
export const FUENTE_MENU = normalizarFuente(MENU_FUENTE);

// Se reexporta para quien quiera preguntar por la política sin cargar la red.
export { permiteRespaldo };

async function menuDelBackend() {
    const data = await api.get('/menu');
    return marcarFuente(data, 'api');
}

// Menú para la primera pintura. Lanza el error sólo si no hay de dónde
// sacarlo (Firestore obligatorio, o Firestore y backend caídos).
export async function cargarMenu() {
    if (!usaFirestore(FUENTE_MENU)) return menuDelBackend();

    try {
        return await obtenerMenuFirestore();
    } catch (e) {
        if (!permiteRespaldo(FUENTE_MENU, e)) throw e;
        // Se registra el motivo: es el dato que explica por qué un local
        // sigue viendo el menú del backend con Firestore ya publicado.
        console.warn(`[menu] Firestore no disponible (${e?.codigo ?? 'ERROR'}: ${e?.message}). Se usa el backend local.`);
        return menuDelBackend();
    }
}

// Tiempo real: cuando el dueño cambia un precio, el menú ya abierto se
// actualiza solo. Si el listener falla (o la fuente es el backend, que no
// emite cambios), no se hace nada: la primera carga ya dejó el menú
// pintado y un fallo aquí no debe borrarlo.
export function escucharMenu(alCambio, alError = () => {}) {
    if (!usaFirestore(FUENTE_MENU)) return () => {};

    try {
        return escucharMenuFirestore(alCambio, alError);
    } catch (e) {
        console.warn(`[menu] no se pudo escuchar Firestore: ${e?.message}`);
        return () => {};
    }
}
