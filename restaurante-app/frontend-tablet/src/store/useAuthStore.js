// ============================================================
//  store/useAuthStore.js — sesión del mesero/admin
//
//  La sesión se GUARDA en el dispositivo (AsyncStorage / localStorage).
//  Es lo que permite seguir tomando pedidos cuando el servidor no está:
//  sin esto la tablet volvería al Login y no podría entrar sin red.
//  Si el servidor responde 401 (token vencido) la app cierra la sesión
//  sola, así que la sesión guardada nunca deja entrar con datos viejos
//  cuando el backend sí está disponible.
// ============================================================
import { create } from 'zustand';
import { almacen } from '../services/netLib';

const CLAVE = 'ibizi_sesion';

export const useAuthStore = create((set) => ({
    token: null,
    usuario: null,
    hidratado: false,     // false hasta leer la sesión guardada

    setAuth: (token, usuario) => {
        set({ token, usuario, hidratado: true });
        almacen.setItem(CLAVE, JSON.stringify({ token, usuario })).catch(() => {});
    },

    logout: () => {
        set({ token: null, usuario: null });
        almacen.setItem(CLAVE, JSON.stringify({ token: null, usuario: null })).catch(() => {});
    },

    // Recupera la sesión al abrir la app (nunca lanza).
    hidratar: async () => {
        try {
            const guardado = JSON.parse((await almacen.getItem(CLAVE)) || 'null');
            if (guardado?.token) {
                set({ token: guardado.token, usuario: guardado.usuario ?? null, hidratado: true });
                return;
            }
        } catch { /* sesión ilegible: se pide el PIN */ }
        set({ hidratado: true });
    },
}));
