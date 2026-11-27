// ============================================================
//  store/useColaImpresionStore.js — estado visible de la cola
//
//  La cola de impresión corre en segundo plano: el mesero cierra el
//  modal de ventas al instante y el papel sale unos segundos después.
//  Ese trabajo invisible necesita una cara, o nadie sabría si el ticket
//  llegó a la impresora. Aquí vive ese resumen (cuántos van, cuál se
//  imprimió y qué falló), y Configuración lo muestra.
//
//  No se persiste: es el estado de ESTA sesión.
// ============================================================
import { create } from 'zustand';
import { ETIQUETAS_AREA, normalizarArea } from '../utils/colaImpresion.mjs';

export const useColaImpresionStore = create((set) => ({
    pendientes: 0,
    procesando: false,
    // Último trabajo terminado: { area, mac, ok, error, cuando }
    ultimo: null,
    // Turnos sin impresora del último envío: ['parrilla']
    sinImpresora: [],

    /** Lo llama la cola (services/impresoraService.js) en cada cambio. */
    setEstado: ({ pendientes, procesando }) => set({
        pendientes: Number(pendientes) || 0,
        procesando: Boolean(procesando),
    }),

    /** Lo llama la cola al terminar cada ticket. */
    setResultado: ({ area, mac, ok, error }) => set({
        ultimo: {
            area: normalizarArea(area),
            etiqueta: ETIQUETAS_AREA[normalizarArea(area)] ?? area,
            mac: mac ?? null,
            ok: Boolean(ok),
            error: error ?? null,
            cuando: new Date().toISOString(),
        },
    }),

    /** Áreas que se quedaron sin impresora en el último envío. */
    setSinImpresora: (areas) => set({ sinImpresora: (areas ?? []).filter(Boolean) }),

    limpiar: () => set({ ultimo: null, sinImpresora: [] }),
}));
