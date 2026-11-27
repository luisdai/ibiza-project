// ============================================================
//  store/useOfflineStore.js — pedidos esperando al servidor
//  La tablet sigue tomando pedidos sin conexión: las comandas se
//  guardan localmente y este store alimenta el aviso en pantalla
//  ("Sin conexión · N pedidos en cola").
// ============================================================
import { create } from 'zustand';

export const useOfflineStore = create((set) => ({
    pendientes: 0,           // comandas guardadas sin enviar
    sincronizando: false,    // se está vaciando la cola
    ultimaSync: null,        // ISO de la última sincronización correcta
    descartadas: 0,          // comandas rechazadas por el servidor (dato inválido)
    aviso: null,             // mensaje corto para mostrar al usuario

    setPendientes: (pendientes) => set({ pendientes: Math.max(0, Number(pendientes) || 0) }),
    setSincronizando: (sincronizando) => set({ sincronizando }),
    setUltimaSync: (ultimaSync) => set({ ultimaSync }),
    setDescartadas: (descartadas) => set({ descartadas }),
    setAviso: (aviso) => set({ aviso }),
}));
