// ============================================================
//  store/useImpresorasStore.js — impresora de cada área
//
//  La tablet tiene dos impresoras térmicas JAL-1258: una en la BARRA y
//  otra en la PARRILLA. Aquí se guarda cuál es cuál, con su número de
//  MAC, para que la cola de impresión (services/impresoraService.js)
//  sepa a qué dirección mandar cada comanda.
//
//  Se persiste en localStorage: el dueño lo configura una vez y la
//  tablet lo recuerda entre sesiones, igual que la impresora vinculada
//  (usePrinterStore).
// ============================================================
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { AREAS, macDeDispositivo } from '../utils/colaImpresion.mjs';

const storage = typeof window !== 'undefined' && window.localStorage
    ? window.localStorage
    : {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
    };

// De un dispositivo escaneado (o del vinculado) sólo se guarda lo que
// hace falta para reconectar: nombre y dirección (el MAC). Nunca se
// persiste el objeto nativo `raw`, que no se puede serializar.
export function datosDeImpresora(dispositivo) {
    const direccion = String(dispositivo?.direccion ?? '').trim();
    if (!direccion) return null;
    return {
        nombre: dispositivo?.nombre ?? 'Impresora',
        direccion,
        ...(macDeDispositivo(dispositivo) ? { mac: macDeDispositivo(dispositivo) } : {}),
        ...(dispositivo?.usb ? { usb: true } : {}),
        ...(dispositivo?.virtual ? { virtual: true } : {}),
    };
}

export const useImpresorasStore = create(
    persist(
        (set, get) => ({
            // { bar: { nombre, direccion }, parrilla: null }
            areas: { bar: null, parrilla: null },

            /** Impresora asignada a un área (o null). */
            impresoraDe: (area) => get().areas?.[area] ?? null,

            /** Asigna un dispositivo (escaneado o el vinculado) a un área. */
            asignar: (area, dispositivo) => {
                const datos = datosDeImpresora(dispositivo);
                if (!AREAS.includes(area) || !datos) return false;
                set((s) => ({ areas: { ...s.areas, [area]: datos } }));
                return true;
            },

            /** Deja el área sin impresora. */
            quitar: (area) => set((s) => ({ areas: { ...s.areas, [area]: null } })),

            /** Reparte las dos áreas a la vez (lo usa el asistente de Configuración). */
            asignarVarias: (mapa) => set((s) => {
                const areas = { ...s.areas };
                for (const [area, dispositivo] of Object.entries(mapa ?? {})) {
                    const datos = datosDeImpresora(dispositivo);
                    if (AREAS.includes(area) && datos) areas[area] = datos;
                }
                return { areas };
            }),
        }),
        {
            name: 'ibizi_impresoras_areas',
            storage: createJSONStorage(() => storage),
            partialize: (s) => ({ areas: s.areas }),
        }
    )
);
