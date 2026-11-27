// ============================================================
//  store/usePrinterStore.js — impresora térmica vinculada
//  Estado global persistido en localStorage para que toda la app
//  recuerde qué impresora usar entre sesiones: Bluetooth (la de la
//  tablet), USB de la computadora (la imprime el servidor) o la
//  Impresora Virtual (vista previa en pantalla).
// ============================================================
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { ANCHO_PAPEL_POR_DEFECTO, normalizarAncho } from '../utils/documentoTicket.mjs';

// En web y en la WebView de Capacitor hay localStorage; en Expo Go
// o simulador se usa un almacenamiento en memoria para no romper.
const storage = typeof window !== 'undefined' && window.localStorage
    ? window.localStorage
    : {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
    };

export const usePrinterStore = create(
    persist(
        (set) => ({
            // Impresora vinculada: { nombre, direccion, usb?, puerto?, raw? }
            dispositivo: null,
            conectado: false,
            modo: 'preview', // 'bluetooth' | 'usb' | 'virtual' | 'preview'

            // Ancho del papel del DOCUMENTO DEL CLIENTE (factura y cuenta),
            // en columnas de la fuente A: 48 = térmica de 80 mm (la del
            // cobro, por defecto), 32 = rollo de 58 mm. Se elige en
            // Configuración → Impresión y viaja hasta escpos.mjs.
            anchoPapel: ANCHO_PAPEL_POR_DEFECTO,

            setAnchoPapel: (ancho) => set({
                anchoPapel: normalizarAncho(ancho, ANCHO_PAPEL_POR_DEFECTO),
            }),

            // Refleja el estado del driver (services/bluetooth.js)
            setEstado: (estado) => set({
                conectado: Boolean(estado?.conectado),
                modo: estado?.modo ?? 'preview',
                dispositivo: estado?.dispositivo ?? null,
            }),

            // Vincula la impresora elegida (se persiste sin `raw`)
            vincular: (dispositivo) => set({ dispositivo }),

            desvincular: () => set({ dispositivo: null, conectado: false, modo: 'preview' }),
        }),
        {
            name: 'ibizi_impresora_vinculada',
            storage: createJSONStorage(() => storage),
            // Solo se persiste el dispositivo (sin `raw`: el objeto
            // nativo del Bluetooth no se puede serializar) y el ancho del
            // papel de la factura. Se guardan `virtual` (Impresora Virtual)
            // y `usb` + `puerto` (impresora de la computadora) para saber
            // por dónde imprime al abrir.
            partialize: (s) => ({
                anchoPapel: s.anchoPapel,
                dispositivo: s.dispositivo
                    ? {
                        nombre: s.dispositivo.nombre,
                        direccion: s.dispositivo.direccion,
                        ...(s.dispositivo.virtual ? { virtual: true } : {}),
                        ...(s.dispositivo.usb
                            ? { usb: true, puerto: s.dispositivo.puerto ?? null }
                            : {}),
                    }
                    : null,
            }),
        }
    )
);