// ============================================================
//  services/impresoraBluetooth.js — adaptador del plugin nativo
//
//  La APK (Capacitor) imprime por Bluetooth con el plugin local
//  `ImpresoraBluetooth` (android/app/src/main/java/com/ibizi/tablet/
//  ImpresoraBluetoothPlugin.java), que habla ESC/POS por SPP.
//
//  Este módulo lo envuelve con EXACTAMENTE el mismo contrato que la
//  librería de React Native (`react-native-bluetooth-escpos-printer`)
//  para que `services/bluetooth.js` no tenga que saber de dónde viene
//  el hardware:
//
//      driver.BluetoothManager.discover()      → [{ name, address }]
//      driver.BluetoothManager.connect(dev)    → true
//      driver.BluetoothManager.disconnect()
//      driver.BluetoothEscposPrinter.printRawData(bytes)
//
//  Además expone `pedirPermisos()` (los permisos de Android 12+ se piden
//  desde el lado nativo) y `motivo()`, que devuelve la última explicación
//  legible del plugin (Bluetooth apagado, permiso denegado, nada
//  emparejado…) para mostrarla en Configuración.
//
//  En navegador devuelve `null`: ahí no hay plugin y la app sigue con la
//  Impresora Virtual (vista previa en pantalla), como hasta ahora.
// ============================================================
import { Capacitor, registerPlugin } from '@capacitor/core';

// La conversión a base64 vive en utils/base64.mjs: la usan este puente
// (Capacitor) y la impresora USB de la computadora, y así hay una sola
// implementación. Se reexporta para no cambiar a quien ya la importaba.
import { bytesABase64 } from '../utils/base64.mjs';

export { bytesABase64 };

const NOMBRE_PLUGIN = 'ImpresoraBluetooth';

let _plugin = null;

function plugin() {
    if (!_plugin) _plugin = registerPlugin(NOMBRE_PLUGIN);
    return _plugin;
}

// ¿Estamos dentro de la APK de Android (WebView de Capacitor)?
export function esApkAndroid() {
    try {
        return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    } catch {
        return false;
    }
}

// Crea el driver nativo (o null si no aplica: navegador / build de Expo).
export function crearDriverBluetoothCapacitor() {
    if (!esApkAndroid()) return null;

    let ultimoMotivo = null;

    const driver = {
        // Marca del origen del driver (útil en diagnósticos).
        tipo: 'capacitor',

        /** Última explicación legible del plugin (o null si todo bien). */
        motivo: () => ultimoMotivo,

        /** Pide los permisos de Bluetooth del lado nativo. */
        async pedirPermisos() {
            try {
                const r = await plugin().pedirPermisos();
                const concedido = Boolean(r?.concedido);
                ultimoMotivo = concedido ? null : (r?.motivo ?? 'Permiso de Bluetooth denegado.');
                return { concedido, motivo: ultimoMotivo };
            } catch (e) {
                ultimoMotivo = `No se pudieron pedir los permisos: ${e?.message ?? e}`;
                return { concedido: false, motivo: ultimoMotivo };
            }
        },

        /**
         * Reconecta con la impresora ya vinculada SIN escanear (se conoce su
         * dirección): es el camino rápido al abrir la app o antes de imprimir.
         */
        async reconectar(guardada) {
            const direccion = guardada?.direccion ?? guardada?.raw?.address ?? null;
            if (!direccion || direccion === 'VIRTUAL') return false;
            try {
                await plugin().conectar({ direccion, nombre: guardada?.nombre ?? 'Impresora' });
                ultimoMotivo = null;
                return true;
            } catch (e) {
                ultimoMotivo = `No se pudo conectar con ${guardada?.nombre ?? 'la impresora'}: ${e?.message ?? e}`;
                return false;
            }
        },

        /** Estado del adaptador Bluetooth y de la conexión actual. */
        async estado() {
            try {
                return await plugin().estado();
            } catch {
                return { soportado: false, encendido: false, permiso: false, conectado: false };
            }
        },

        BluetoothManager: {
            async discover() {
                const r = await plugin().escanear({ esperaMs: 6000 });
                ultimoMotivo = r?.motivo ?? null;
                return (r?.dispositivos ?? []).map((d) => ({
                    name: d.nombre,
                    address: d.direccion,
                    emparejado: Boolean(d.emparejado),
                }));
            },

            async connect(dispositivo) {
                const direccion = typeof dispositivo === 'string'
                    ? dispositivo
                    : (dispositivo?.address ?? dispositivo?.direccion ?? null);
                const nombre = dispositivo?.name ?? dispositivo?.nombre ?? 'Impresora';

                if (!direccion) throw new Error('La impresora no tiene dirección Bluetooth.');
                await plugin().conectar({ direccion, nombre });
                return true;
            },

            async disconnect() {
                try {
                    await plugin().desconectar();
                } catch {
                    /* sin conexión que cerrar */
                }
            },
        },

        BluetoothEscposPrinter: {
            async printRawData(bytes) {
                await plugin().imprimir({ base64: bytesABase64(bytes) });
                return true;
            },
        },
    };

    return driver;
}

export default { crearDriverBluetoothCapacitor, esApkAndroid, bytesABase64 };
