// ============================================================
//  store/useServerStore.js — estado de conexión al servidor
//
//  'verificando'  → probando la última dirección conocida (rápido)
//  'pide_ip'      → no hay dirección guardada: la tablet pide la IP
//  'conectado'    → backend respondiendo
//  'sin_conexion' → hay dirección, pero no responde: se sigue
//                   trabajando en MODO LOCAL con los pedidos en cola
// ============================================================
import { create } from 'zustand';

export const useServerStore = create((set) => ({
    estado: 'verificando',
    ip: null,                    // host activo del backend (sin protocolo)
    urlBase: null,               // URL base activa (http://ip:4000/api/v1)
    metodo: null,                // cómo se encontró (manual/guardada/escaneo)
    subred: null,                // subred escaneada (debug)
    probados: 0,                 // progreso del escaneo
    total: 0,
    algunaVezConectado: false,   // true tras la 1ª conexión
    modoLocal: false,            // trabajando sin servidor (pedidos en cola)
    motivo: null,                // 'sin_respuesta' | 'sin_direccion' | 'red'

    setEstado: (estado) => set({ estado }),

    setServidor: (ip, urlBase, metodo) =>
        set({
            estado: 'conectado',
            ip,
            urlBase,
            metodo,
            modoLocal: false,
            motivo: null,
            algunaVezConectado: true,
        }),

    setProgreso: (probados, total, subred) => set({ probados, total, subred }),

    setModoLocal: (modoLocal) => set({ modoLocal }),

    setMotivo: (motivo) => set({ motivo }),

    // Vuelve al estado "pide la IP" (primer arranque o botón de Config)
    pedirIp: () => set({ estado: 'pide_ip', motivo: 'sin_direccion' }),
}));
