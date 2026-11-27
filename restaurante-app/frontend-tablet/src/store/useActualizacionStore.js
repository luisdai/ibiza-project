// ============================================================
//  store/useActualizacionStore.js — estado del chequeo OTA
//
//  Solo diagnóstico: la actualización ocurre sola en segundo plano.
//  Se expone en `globalThis.__app` para poder inspeccionarlo desde la
//  vista previa y se muestra en Configuración si algo falla.
// ============================================================
import { create } from 'zustand';

export const useActualizacionStore = create((set) => ({
    // inactivo | no_aplica | chequeando | al_dia | descargando | aplicada | error
    estado: 'inactivo',
    versionActual: null,
    versionRemota: null,
    mensaje: null,
    ultimoChequeo: null,

    setEstado: (estado) => set({ estado }),
    setMensaje: (mensaje) => set({ mensaje }),

    setChequeo: (datos) => set({ ...datos, ultimoChequeo: new Date().toISOString() }),

    reiniciar: () => set({ estado: 'inactivo', mensaje: null }),
}));
