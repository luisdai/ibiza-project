// ============================================================
//  services/bluetooth.js — PrinterManager (ESC/POS)
//
//  IMPRESORA FÍSICA
//  Este módulo es el ÚNICO punto por el que sale un ticket de la app, y
//  tiene dos caminos físicos (más el de vista previa):
//
//   A. USB DE LA COMPUTADORA: la impresora está conectada por USB a la
//      computadora del servidor y la imprime ella. La tablet sólo manda
//      los bytes a la API (`services/impresoraUsb.js`). Los dispositivos
//      de este camino llegan marcados con `usb: true`.
//   B. BLUETOOTH: la impresora está vinculada a la propia tablet, con
//      dos variantes posibles:
//
//   1. APK de la tablet (Capacitor + WebView) → plugin nativo local
//      `ImpresoraBluetooth` (ESC/POS por SPP), envuelto por
//      `services/impresoraBluetooth.js`. Es el camino normal del local.
//   2. Build nativa de Expo (`npx expo prebuild && npx expo run:android`) →
//      librería `react-native-bluetooth-escpos-printer`, que se inyecta al
//      arrancar desde App.js:
//        global.__ESC_POS_DRIVER__ = { BluetoothManager, BluetoothEscposPrinter };
//
//  Si no hay ninguno de los dos (navegador, Expo Go), el driver queda en
//  `null` y la app usa IMPRESORA VIRTUAL: el ticket se muestra en pantalla
//  (vista previa ASCII) en vez de salir por el papel.
//
//  Permisos Android: hacen falta BLUETOOTH_SCAN / BLUETOOTH_CONNECT
//  (Android 12+) o ubicación (Android ≤11). Están declarados en
//  AndroidManifest.xml y los pide `pedirPermisos()` antes de escanear:
//  en la APK los gestiona el plugin nativo.
//
//  La impresora elegida se guarda en usePrinterStore (localStorage) y
//  este módulo la mantiene sincronizada.
// ============================================================
import { Platform, PermissionsAndroid } from 'react-native';
import {
    construirTicketBytes,
    construirQrBytes,
    construirFacturaBytes,
    construirCierreBytes,
    textoPlano,
    textoPlanoFactura,
} from './escpos.mjs';
import { textoCierre } from '../utils/cierreTicket.mjs';
import { crearDriverBluetoothCapacitor } from './impresoraBluetooth';
import { listarImpresorasUsb, imprimirEnUsb } from './impresoraUsb';
import { usePrinterStore } from '../store/usePrinterStore';
import { reportarError, textoDeError } from './reporteErrores';
import {
    esDispositivoUsb,
    aDispositivoUsb,
    avisoSinUsb,
    mensajeBusqueda,
} from '../utils/impresoraUsb.mjs';

// Impresora que SIEMPRE está disponible: no requiere hardware.
export const IMPRESORA_VIRTUAL = {
    nombre: 'Impresora Virtual (Demo)',
    direccion: 'VIRTUAL',
    virtual: true,
};

// ─── Inicialización del driver nativo (BLINDADA) ────────────
// Se carga SIEMPRE dentro de un try/catch: si la librería nativa no está
// vinculada (APK web/Capacitor), no soporta el WebView o lanza al
// evaluarse, la app continúa en modo Impresora Virtual. Esta inicialización
// ocurre al importar el módulo, así que un throw aquí rompería el arranque
// completo (pantalla blanca) antes de que React monte.
function cargarDriverNativo() {
    try {
        // Build nativa de Expo: la librería se autolinkea y se inyecta sola.
        // eslint-disable-next-line global-require
        const nativo = (typeof global !== 'undefined' && global.__ESC_POS_DRIVER__)
            || (Platform.OS !== 'web' ? require('react-native-bluetooth-escpos-printer') : null);
        if (nativo?.BluetoothManager && nativo?.BluetoothEscposPrinter) {
            return {
                BluetoothManager: nativo.BluetoothManager,
                BluetoothEscposPrinter: nativo.BluetoothEscposPrinter,
            };
        }
    } catch (e) {
        console.warn('[bluetooth] Driver de React Native no disponible:', e?.message ?? e);
    }

    // APK de la tablet: el hardware se habla por el plugin nativo de
    // Capacitor. En navegador esto devuelve null y se sigue con la
    // Impresora Virtual.
    try {
        const capacitor = crearDriverBluetoothCapacitor();
        if (capacitor) return capacitor;
    } catch (e) {
        console.warn('[bluetooth] Plugin nativo de Bluetooth no disponible:', e?.message ?? e);
    }

    return null;
}

const driver = cargarDriverNativo();

const estadoInicial = {
    conectado: false,
    dispositivo: null,
    modo: driver ? 'bluetooth' : 'virtual',
};

// Arranca con la impresora vinculada en una sesión anterior (si hay).
// La lectura del store también va protegida: si el almacenamiento está
// corrupto o bloqueado, se arranca sin impresora vinculada en vez de
// tumbar el módulo (y con él toda la app).
let estado = estadoInicial;
try {
    const guardada = usePrinterStore.getState().dispositivo ?? null;
    estado = {
        ...estadoInicial,
        dispositivo: guardada,
        // La impresora guardada puede ser de la computadora (USB): no es
        // Bluetooth, pero se comporta como una vinculada más.
        conectado: esDispositivoUsb(guardada),
        modo: esDispositivoUsb(guardada) ? 'usb' : ((guardada?.virtual || !driver) ? 'virtual' : 'bluetooth'),
    };
} catch (e) {
    console.warn('[bluetooth] No se pudo leer la impresora guardada:', e?.message ?? e);
}

// Último diagnóstico del escaneo (lo muestra Configuración)
let ultimoDiagnostico = { driver: !!driver, permiso: null, encontradas: 0, motivo: null, usb: { total: 0, aviso: null } };

function obtenerEstado() {
    return { ...estado };
}

function diagnostico() {
    return { ...ultimoDiagnostico };
}

function sincronizarStore() {
    usePrinterStore.getState().setEstado(estado);
}

// ─── Permisos Bluetooth / ubicación (solo Android) ──────────
// Devuelve { concedido, motivo }. En web no hace falta y se da por bueno.
async function pedirPermisos() {
    // En la APK los permisos (BLUETOOTH_CONNECT / BLUETOOTH_SCAN) los pide el
    // plugin nativo: los de React Native no existen dentro del WebView.
    if (typeof driver?.pedirPermisos === 'function') {
        try {
            return await driver.pedirPermisos();
        } catch (e) {
            return { concedido: false, motivo: `No se pudieron pedir los permisos: ${e?.message ?? e}` };
        }
    }

    if (Platform.OS !== 'android' || !PermissionsAndroid) {
        return { concedido: true, motivo: null };
    }
    try {
        const api = Number(Platform.Version) >= 31
            ? [
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            ].filter(Boolean)
            : [
                PermissionsAndroid.PERMISSIONS.BLUETOOTH,
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADMIN,
                PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            ].filter(Boolean);

        const resultado = await PermissionsAndroid.requestMultiple(api);
        const denegado = Object.entries(resultado)
            .filter(([, v]) => v !== PermissionsAndroid.RESULTS.GRANTED)
            .map(([k]) => k.replace('android.permission.', ''));

        return denegado.length
            ? { concedido: false, motivo: `Permiso denegado: ${denegado.join(', ')}` }
            : { concedido: true, motivo: null };
    } catch (e) {
        return { concedido: false, motivo: `No se pudieron pedir los permisos: ${e?.message ?? e}` };
    }
}

// ─── Impresoras de la COMPUTADORA (USB) ─────────────────────
// No las ve la tablet: las lista el servidor (`GET /impresion/usb`), que
// es quien tiene el puerto USB. Se preguntan SIEMPRE, aunque esta build no
// tenga Bluetooth (navegador), porque es el camino para imprimir desde la
// computadora del local.
async function impresorasDeLaComputadora() {
    const datos = await listarImpresorasUsb();
    const dispositivos = (datos?.impresoras ?? []).map(aDispositivoUsb).filter(Boolean);
    return { dispositivos, aviso: avisoSinUsb(datos), soportado: datos?.soportado !== false };
}

// ─── Buscar impresoras ──────────────────────────────────────
// Siempre devuelve algo: las impresoras Bluetooth encontradas (si hay
// driver y permisos) + las de la computadora + la Impresora Virtual. El
// diagnóstico explica por qué no aparecieron impresoras físicas.
async function escanearImpresoras() {
    const lista = [];
    let motivoBluetooth = null;

    if (!driver) {
        motivoBluetooth = 'Esta build no trae el puente Bluetooth (navegador o Expo Go).';
    } else {
        const permiso = await pedirPermisos();
        if (!permiso.concedido) {
            motivoBluetooth = permiso.motivo;
        } else {
            try {
                const encontradas = await driver.BluetoothManager.discover();
                for (const d of encontradas ?? []) {
                    lista.push({
                        nombre: d.name || d.address || 'Impresora',
                        direccion: d.address,
                        // El driver de React Native no distingue: se asume emparejada.
                        emparejado: d.emparejado !== false,
                        raw: d,
                    });
                }
                if (!lista.length) {
                    motivoBluetooth = driver.motivo?.()
                        ?? 'No se encontraron impresoras Bluetooth. Verifica que esté encendida, emparejada en Ajustes y cerca de la tablet.';
                }
            } catch (e) {
                motivoBluetooth = `Error al escanear: ${e?.message ?? e}`;
            }
        }
    }

    const usb = await impresorasDeLaComputadora();
    lista.push(...usb.dispositivos);

    ultimoDiagnostico = {
        driver: !!driver,
        permiso: driver ? ultimoDiagnostico.permiso : null,
        encontradas: lista.length,
        // El motivo prioriza lo que SÍ sirve: si hay impresoras de la
        // computadora, eso se dice antes que el problema de Bluetooth.
        motivo: lista.length
            ? null
            : (usb.aviso ?? motivoBluetooth ?? 'No se encontraron impresoras.'),
        usb: { total: usb.dispositivos.length, aviso: usb.aviso, soportado: usb.soportado },
        bluetooth: motivoBluetooth,
    };

    return [...lista, IMPRESORA_VIRTUAL];
}

// Conecta a una impresora escaneada y la guarda como vinculada.
// La Impresora Virtual siempre "conecta" (es el modo vista previa) y la de
// la computadora también: ahí no hay nada que abrir, la computadora ya la
// tiene instalada (si falla, lo dice el trabajo de impresión).
async function conectarImpresora(dispositivo) {
    if (!dispositivo) return false;

    if (esDispositivoUsb(dispositivo)) {
        estado = { conectado: true, dispositivo, modo: 'usb' };
        usePrinterStore.getState().vincular(dispositivo);
        sincronizarStore();
        return true;
    }

    if (dispositivo.virtual) {
        estado = { conectado: true, dispositivo, modo: 'virtual' };
        usePrinterStore.getState().vincular(dispositivo);
        sincronizarStore();
        return true;
    }

    if (!driver) return false;
    try {
        await driver.BluetoothManager.connect(dispositivo.raw ?? dispositivo);
        estado = { conectado: true, dispositivo, modo: 'bluetooth' };
        usePrinterStore.getState().vincular(dispositivo);
        sincronizarStore();
        return true;
    } catch (e) {
        console.warn('Error conectando impresora:', e?.message ?? e);
        ultimoDiagnostico = {
            ...ultimoDiagnostico,
            motivo: `No se pudo conectar con ${dispositivo.nombre ?? 'la impresora'}: ${e?.message ?? e}`,
        };
        return false;
    }
}

// Reintenta conectar la impresora guardada (al abrir Configuración o
// antes de imprimir). Devuelve true si logró conectarse.
async function autoReconectar() {
    const guardada = usePrinterStore.getState().dispositivo;
    if (!guardada) return false;

    if (guardada.virtual) return conectarImpresora(guardada);

    // La de la computadora no se "conecta": el servidor la tiene instalada
    // y, si está apagada o sin papel, lo dirá el propio trabajo.
    if (esDispositivoUsb(guardada)) return conectarImpresora(guardada);
    if (!driver) return false;

    // Driver que se conecta por la dirección guardada (APK): entra directo,
    // sin esperar los segundos que tarda un barrido de impresoras.
    if (typeof driver.reconectar === 'function') {
        try {
            const ok = await driver.reconectar(guardada);
            if (!ok) return false;
            estado = { conectado: true, dispositivo: guardada, modo: 'bluetooth' };
            sincronizarStore();
            return true;
        } catch (e) {
            console.warn('[bluetooth] No se pudo reconectar la impresora:', e?.message ?? e);
            return false;
        }
    }

    const lista = await escanearImpresoras();
    const objetivo = lista.find(
        (d) => !d.virtual && ((guardada.direccion && d.direccion === guardada.direccion) || d.nombre === guardada.nombre)
    ) ?? null;
    if (!objetivo) return false;
    return conectarImpresora(objetivo);
}

async function desconectar() {
    if (driver && estado.conectado && estado.modo === 'bluetooth') {
        try { await driver.BluetoothManager.disconnect(); } catch { /* noop */ }
    }
    estado = { ...estadoInicial, dispositivo: null, modo: driver ? 'bluetooth' : 'virtual' };
    usePrinterStore.getState().setEstado(estado);
}

// ─── Puente para la COLA DE IMPRESIÓN ───────────────────────
// La cola (services/impresoraService.js) imprime varias comandas seguidas
// abriendo y cerrando el canal por trabajo:
//
//     connect(mac) → printText/printRawData → disconnect()
//
// Para eso necesita el driver crudo, que es privado de este módulo.
function obtenerDriver() {
    return driver;
}

// La cola cierra el Bluetooth al terminar cada ticket. Sin avisar aquí,
// este módulo seguiría creyendo que el canal está abierto y el próximo
// imprimirTicket fallaría en vez de reconectar.
function marcarDesconectado() {
    if (!estado.conectado) return;
    estado = { ...estado, conectado: false };
    sincronizarStore();
}

// ─── Imprimir en la computadora ────────────────────────────
// Los bytes son los mismos que irían por Bluetooth; los escribe el puerto
// USB de la computadora del servidor (services/impresoraUsb.js).
async function imprimirPorUsb(bytes, texto) {
    const dispositivo = usePrinterStore.getState().dispositivo;
    const r = await imprimirEnUsb(dispositivo, bytes);
    if (r.impreso) {
        return { impreso: true, modo: 'usb', texto, impresora: dispositivo?.nombre ?? null };
    }
    return { impreso: false, modo: 'error', error: r.error, texto };
}

// Imprime un ticket (los bytes ESC/POS los arma escpos.mjs).
// Sin impresora física devuelve { impreso:false, modo:'virtual'|'preview', texto }
// para que la pantalla muestre la vista previa en lugar de fallar.
async function imprimirTicket(ticket) {
    const bytes = construirTicketBytes(ticket);
    const texto = textoPlano(ticket);

    // Camino USB: la impresora está conectada a la computadora del local,
    // así que los bytes los escribe el servidor (misma salida de papel).
    if (esDispositivoUsb(usePrinterStore.getState().dispositivo)) {
        return imprimirPorUsb(bytes, texto);
    }

    if (driver && !estado.conectado && usePrinterStore.getState().dispositivo) {
        await autoReconectar();
    }

    if (!driver || estado.modo === 'virtual' || !estado.conectado) {
        return {
            impreso: false,
            modo: estado.modo === 'virtual' ? 'virtual' : 'preview',
            texto,
            bytes,
        };
    }

    try {
        await driver.BluetoothEscposPrinter.printRawData(bytes);
        return { impreso: true, modo: 'bluetooth', texto };
    } catch (e) {
        console.warn('Error imprimiendo:', e?.message ?? e);
        return { impreso: false, modo: 'error', error: String(e?.message ?? e), texto };
    }
}

async function imprimirTickets(tickets) {
    const resultados = [];
    for (const t of tickets ?? []) {
        // eslint-disable-next-line no-await-in-loop
        resultados.push(await imprimirTicket(t));
    }
    return resultados;
}

// Imprime el PAPEL DEL CLIENTE: la FACTURA del cobro confirmado o la
// CUENTA (pre-cuenta) que se pide desde la mesa. `documento.tipo` decide
// la cabecera, la etiqueta del total y el pie (ver
// utils/documentoTicket.mjs); el armado vive en utils/factura.js
// (armarFactura / armarCuenta). A diferencia de la comanda, lleva el logo
// en mapa de bits y el total; nunca lleva la división entre comensales.
// Devuelve el mismo contrato que imprimirTicket.
async function imprimirFactura(factura) {
    // El armado de los bytes ESC/POS puede fallar (p. ej. un ítem con un
    // campo inesperado): se aísla para que la cancelación de la cuenta no
    // se rompa por un problema de impresión, y queda traza en el servidor.
    let bytes;
    let texto;
    try {
        // El ancho del papel lo elige el dueño en Configuración → Impresión
        // (80 mm = 48 columnas, la térmica del cobro). Así la factura y la
        // cuenta se arman al ancho de SU impresora y no a un valor fijo.
        const ancho = usePrinterStore.getState().anchoPapel;
        bytes = construirFacturaBytes(factura, { ancho });
        texto = textoPlanoFactura(factura, { ancho });
    } catch (e) {
        reportarError('factura:armado', e, {
            cuenta: factura?.numero ?? null,
            tipo: factura?.tipo ?? null,
            mesa: factura?.mesa ?? null,
            items: factura?.items?.length ?? 0,
        });
        return { impreso: false, modo: 'error', error: textoDeError(e), texto: '' };
    }

    // Camino USB: la imprime la computadora del servidor. Un fallo queda en
    // el log del servidor (`impresion:usb`), que es quien tiene el puerto.
    if (esDispositivoUsb(usePrinterStore.getState().dispositivo)) {
        return imprimirPorUsb(bytes, texto);
    }

    if (driver && !estado.conectado && usePrinterStore.getState().dispositivo) {
        await autoReconectar();
    }

    if (!driver || estado.modo === 'virtual' || !estado.conectado) {
        return {
            impreso: false,
            modo: estado.modo === 'virtual' ? 'virtual' : 'preview',
            texto,
            bytes,
        };
    }

    try {
        await driver.BluetoothEscposPrinter.printRawData(bytes);
        return { impreso: true, modo: 'bluetooth', texto };
    } catch (e) {
        // La impresora no respondió (apagada, fuera de rango, emparejamiento
        // roto): se reporta al servidor con el contexto de la cuenta.
        reportarError('factura:bluetooth', e, {
            cuenta: factura?.numero ?? null,
            tipo: factura?.tipo ?? null,
            mesa: factura?.mesa ?? null,
            modo: estado.modo,
            impresora: usePrinterStore.getState().dispositivo?.nombre ?? null,
        });
        return { impreso: false, modo: 'error', error: String(e?.message ?? e), texto };
    }
}

// Imprime el CIERRE DEL DÍA (papel de la caja, no del cliente): sale al
// pulsar «Cerrar caja» en el Panel y también al reimprimir un cierre del
// historial. El texto lo arma utils/cierreTicket.mjs. Devuelve el mismo
// contrato que imprimirTicket/imprimirFactura.
async function imprimirCierre(cierre) {
    if (!cierre) return { impreso: false, modo: 'error', error: 'Sin datos del cierre', texto: '' };

    // El ancho lo elige el dueño en Configuración → Impresión (la misma
    // impresora de la factura); el cierre sale al ancho de SU papel.
    const ancho = usePrinterStore.getState().anchoPapel;
    let bytes;
    const texto = textoCierre(cierre, { ancho });
    try {
        bytes = construirCierreBytes(cierre, { ancho });
    } catch (e) {
        // Sin bytes el papel sale igual, en texto (printRawData no es
        // obligatorio): el cierre no debe quedarse sin imprimir por esto.
        reportarError('cierre:armado', e, { cierre: cierre?.id ?? null });
        bytes = null;
    }

    if (esDispositivoUsb(usePrinterStore.getState().dispositivo)) {
        return imprimirPorUsb(bytes, texto);
    }

    if (driver && !estado.conectado && usePrinterStore.getState().dispositivo) {
        await autoReconectar();
    }

    if (!driver || estado.modo === 'virtual' || !estado.conectado) {
        return {
            impreso: false,
            modo: estado.modo === 'virtual' ? 'virtual' : 'preview',
            texto,
            bytes,
        };
    }

    try {
        if (bytes?.length) await driver.BluetoothEscposPrinter.printRawData(bytes);
        else await driver.BluetoothEscposPrinter.printText(texto, {});
        return { impreso: true, modo: 'bluetooth', texto };
    } catch (e) {
        reportarError('cierre:bluetooth', e, { cierre: cierre?.id ?? null, modo: estado.modo });
        return { impreso: false, modo: 'error', error: String(e?.message ?? e), texto };
    }
}

async function imprimirQr(url) {
    const bytes = construirQrBytes(url);

    // Camino USB: el QR sale por la impresora de la computadora.
    if (esDispositivoUsb(usePrinterStore.getState().dispositivo)) {
        return imprimirPorUsb(bytes, `QR: ${url}`);
    }

    if (driver && !estado.conectado && usePrinterStore.getState().dispositivo) {
        await autoReconectar();
    }
    if (!driver || estado.modo === 'virtual' || !estado.conectado) {
        return { impreso: false, modo: estado.modo === 'virtual' ? 'virtual' : 'preview', texto: `QR: ${url}` };
    }
    try {
        await driver.BluetoothEscposPrinter.printRawData(bytes);
        return { impreso: true, modo: 'bluetooth', texto: `QR: ${url}` };
    } catch (e) {
        console.warn('Error imprimiendo QR:', e?.message ?? e);
        return { impreso: false, modo: 'error', error: String(e?.message ?? e), texto: `QR: ${url}` };
    }
}

// Ticket de prueba (Configuración → «Imprimir Ticket de Prueba»).
// Funciona con o sin impresora: sin hardware devuelve el texto para
// mostrarlo en pantalla.
async function imprimirPrueba() {
    const ticket = {
        titulo: 'TICKET DE PRUEBA',
        mesa_numero: '—',
        area_nombre: 'Configuración',
        orden_id: 0,
        creado_en: new Date().toLocaleString('es-VE'),
        items: [
            {
                cantidad: 1,
                nombre: 'Impresión de prueba',
                notas: 'Verificando la impresora térmica',
                subtotal_usd: 0,
            },
        ],
        subtotal_usd: 0,
    };
    return imprimirTicket(ticket);
}

export default {
    IMPRESORA_VIRTUAL,
    obtenerDriver,
    marcarDesconectado,
    obtenerEstado,
    diagnostico,
    pedirPermisos,
    escanearImpresoras,
    conectarImpresora,
    autoReconectar,
    desconectar,
    imprimirTicket,
    imprimirTickets,
    imprimirFactura,
    imprimirCierre,
    imprimirQr,
    imprimirPrueba,
};
