// ============================================================
//  store/useAppStore.js — moneda, tasas del día, colores de mesas,
//  tema de la interfaz y configuración del QR (IP/dominio del menú
//  cliente).
// ============================================================
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { tasasArrayAMapa } from '../utils/moneda';

// Almacenamiento: localStorage en web/Capacitor, en memoria en Expo Go
const storage = typeof window !== 'undefined' && window.localStorage
    ? window.localStorage
    : { getItem: () => null, setItem: () => {}, removeItem: () => {} };

// Colores por defecto para cada estado de mesa
const COLORES_POR_DEFECTO = {
    libre: {
        color: '#16a34a',
        bgColor: '#ffffff',
        borderColor: '#e2e8f0',
    },
    ocupada: {
        color: '#f97316',
        bgColor: '#fff7ed',
        borderColor: '#fed7aa',
    },
    // Reservada: azul con relleno real (antes #eff6ff era casi blanco y la
    // mesa se perdía entre las libres). `color` es el texto de la tarjeta y
    // también el fondo de la cabecera del modal, por eso va oscuro.
    reservada: {
        color: '#1e3a8a',
        bgColor: '#93c5fd',
        borderColor: '#3b82f6',
    },
    inactiva: {
        color: '#9ca3af',
        bgColor: '#f9fafb',
        borderColor: '#e5e7eb',
    },
};

export const useAppStore = create(
    persist(
        (set) => ({
    // El negocio piensa en PESOS: el menú, el cobro y la factura abren en
    // la moneda base. El selector sigue ahí para ver/cobrar en USD o Bs.
    moneda: 'COP',
    tasasMap: { USD: 1 },
    coloresMesas: COLORES_POR_DEFECTO,

    // IP o dominio del menú QR (ej. '192.168.1.50', 'ibizi.com' o la URL
    // completa 'https://ibizi.web.app'). Si está vacío, se usa la IP del
    // backend automáticamente.
    qrHost: '',
    qrPuerto: 8092,

    // Tema de la interfaz: 'claro' | 'oscuro'. Se cambia desde
    // Configuración → Apariencia y se aplica escribiendo las variables
    // CSS del documento (ver src/theme.js). Se guarda, así que la tablet
    // abre con el tema elegido.
    tema: 'claro',

    // URL pública del menú que publica EL SERVIDOR (Firebase Hosting, con
    // la API detrás del túnel de Cloudflare). Es una sola para todo el
    // restaurante: se lee de /api/v1/config/menu al abrir la app y manda
    // sobre `qrHost`. Vacía = los QR usan la IP local (como siempre).
    menuUrlPublica: '',

    setQrHost: (host) => set({ qrHost: host }),
    setQrPuerto: (puerto) => set({ qrPuerto: Number(puerto) || 8092 }),
    setMenuUrlPublica: (url) => set({ menuUrlPublica: String(url ?? '').trim() }),

    setMoneda: (moneda) => set({ moneda }),

    setTema: (tema) => set({ tema: tema === 'oscuro' ? 'oscuro' : 'claro' }),

    setTasas: (tasasArray) => set({ tasasMap: tasasArrayAMapa(tasasArray) }),

    setColoresMesas: (colores) => set({ coloresMesas: colores }),

    setColorEstado: (estado, nuevosColores) => set((state) => ({
        coloresMesas: {
            ...state.coloresMesas,
            [estado]: {
                ...state.coloresMesas[estado],
                ...nuevosColores,
            },
        },
    })),

    resetColores: () => set({ coloresMesas: COLORES_POR_DEFECTO }),
}),
    {
        name: 'ibizi_app_config',
        storage: createJSONStorage(() => storage),
        // Solo se persisten las preferencias del usuario, no las tasas en vivo
        partialize: (s) => ({
            qrHost: s.qrHost,
            qrPuerto: s.qrPuerto,
            menuUrlPublica: s.menuUrlPublica,
            coloresMesas: s.coloresMesas,
            tema: s.tema,
        }),
    }
    )
);