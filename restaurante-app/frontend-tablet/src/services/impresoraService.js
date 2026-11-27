// ============================================================
//  services/impresoraService.js — cola de impresión en segundo plano
//
//  ImpresoraService es el ÚNICO punto por el que una comanda sale hacia
//  las dos impresoras térmicas JAL-1258 (BARRA y PARRILLA). Su razón de
//  ser: el canal Bluetooth de la tablet es uno solo. Si el mesero pulsa
//  «Imprimir en Bar y Parrilla» y se intentan las dos conexiones a la
//  vez, Android tumba una, el adaptador queda tomado («antena bloqueada»)
//  y el siguiente ticket no sale hasta reiniciar la tablet.
//
//  Por eso todo trabajo pasa por una cola secuencial:
//
//      agregarACola(mac, texto, area)  → encola y responde al instante
//      procesarSiguiente()             → de uno en uno, en este ciclo:
//          1) BluetoothManager.connect(mac)
//          2) BluetoothEscposPrinter.printText(...)  (o printRawData)
//          3) BluetoothManager.disconnect()  ← en `finally`, SIEMPRE
//      y 300 ms de respiro entre tareas (ESPERA_ENTRE_TAREAS_MS).
//
//  El modal de ventas NO espera: encola y se cierra de inmediato. El
//  estado real (cuántos van, qué falló) se ve en useColaImpresionStore
//  y en Configuración → Impresión.
//
//  El reparto por área y la máquina de la cola viven en el módulo puro
//  `utils/colaImpresion.mjs` (probado con node --test). Aquí sólo está el
//  hardware: el driver Bluetooth y el camino USB de la computadora.
// ============================================================
import printerManager from './bluetooth';
import { construirTicketBytes, textoPlano } from './escpos.mjs';
import { esDispositivoUsb } from '../utils/impresoraUsb.mjs';
import {
    AREAS,
    ESPERA_ENTRE_TAREAS_MS,
    cicloDeImpresion,
    crearColaImpresion,
    destinoDeArea,
    ticketsPorArea,
} from '../utils/colaImpresion.mjs';
import { useImpresorasStore } from '../store/useImpresorasStore';
import { usePrinterStore } from '../store/usePrinterStore';
import { useColaImpresionStore } from '../store/useColaImpresionStore';
import { reportarError } from './reporteErrores';

export { ESPERA_ENTRE_TAREAS_MS };

// ─── Un trabajo de impresión, con el ciclo estricto ─────────
// Lanza si el ticket no salió (la cola lo reporta a la pantalla).
async function imprimirTrabajo(trabajo) {
    const dispositivo = { nombre: trabajo.area, direccion: trabajo.mac };

    // Las impresoras de la COMPUTADORA (USB) no pasan por el Bluetooth de
    // la tablet: las imprime el servidor por su puerto USB, como siempre.
    if (esDispositivoUsb(dispositivo)) {
        if (!trabajo.ticket) throw new Error('Falta el ticket para imprimir por USB.');
        const r = await printerManager.imprimirTicket(trabajo.ticket);
        if (r?.impreso) return r;
        throw new Error(r?.error ?? 'La computadora no pudo imprimir.');
    }

    if (!trabajo.mac || trabajo.mac === 'VIRTUAL') {
        throw new Error('Esta área no tiene una impresora física asignada.');
    }

    const driver = printerManager.obtenerDriver();
    if (!driver) throw new Error('Esta build no trae el puente Bluetooth (navegador o Expo Go).');

    // El ciclo estricto (connect → imprimir → disconnect SIEMPRE) está en
    // utils/colaImpresion.mjs, donde se prueba en Node sin hardware.
    // `onCierre` avisa a la app de que el canal ya no está abierto.
    await cicloDeImpresion(driver, trabajo, {
        onCierre: () => printerManager.marcarDesconectado(),
    });

    return { impreso: true, modo: 'bluetooth', area: trabajo.area, mac: trabajo.mac };
}

// ─── La cola (instancia única de toda la app) ────────────────
const cola = crearColaImpresion({
    imprimir: imprimirTrabajo,
    esperarMs: ESPERA_ENTRE_TAREAS_MS,
    onCambio: ({ pendientes, procesando }) => {
        useColaImpresionStore.getState().setEstado({ pendientes, procesando });
    },
    onResultado: ({ area, mac, ok, error }) => {
        useColaImpresionStore.getState().setResultado({ area, mac, ok, error });
        if (!ok) {
            // Queda traza en el servidor: la impresión es crítica en cocina
            // y un fallo silencioso en la tablet es lo peor que puede pasar.
            reportarError('cola:impresion', new Error(error ?? 'No se pudo imprimir'), { area, mac });
        }
    },
});

// Impresora que corresponde a un área: la asignada en Configuración; si el
// dueño todavía no repartió las dos, la única impresora vinculada.
function impresoraDeArea(area) {
    return destinoDeArea(
        area,
        useImpresorasStore.getState().areas,
        usePrinterStore.getState().dispositivo,
    );
}

// Arma el trabajo y lo ENCOLA. No espera ni abre Bluetooth: el papel sale
// en segundo plano.
function encolarTicket(area, ticket, resumen) {
    const destino = impresoraDeArea(area);
    if (!destino) {
        resumen.sinImpresora.push(area);
        return false;
    }
    if (destino.direccion === 'VIRTUAL') {
        // La vista previa ya está en pantalla: no hay papel que encolar.
        resumen.vistaPrevia.push(area);
        return false;
    }

    const texto = ticket.texto || textoPlano(ticket);
    let bytes = null;
    try {
        bytes = construirTicketBytes(ticket);
    } catch (e) {
        // Sin bytes el ticket sale igual, en texto (printText): el papel es
        // menos vistoso pero la cocina lo recibe.
        reportarError('cola:armado', e, { area, cuenta: ticket?.orden_id ?? null });
    }

    cola.agregarACola(destino.direccion, texto, area, { ticket, bytes });
    resumen.encolados += 1;
    return true;
}

/**
 * Manda una comanda a la impresora de cada área con ítems.
 * Es SINCRÓNICO a propósito: encola y responde para que el modal de
 * ventas pueda cerrarse de inmediato, sin `await` ni espera en la UI.
 *
 * `entrada`: los tickets de POST /impresion/comanda (también sirve una
 * lista de ítems con su `impresora`). Devuelve el resumen del envío.
 */
export function imprimirComanda(entrada, contexto = {}) {
    const resumen = { encolados: 0, areas: [], sinImpresora: [], vistaPrevia: [] };

    let tickets = [];
    try {
        tickets = ticketsPorArea(entrada, contexto);
    } catch (e) {
        reportarError('cola:reparto', e, { tickets: Array.isArray(entrada) ? entrada.length : 0 });
        return resumen;
    }

    for (const ticket of tickets) {
        const area = ticket.destino;
        if (encolarTicket(area, ticket, resumen)) resumen.areas.push(area);
    }

    useColaImpresionStore.getState().setSinImpresora(resumen.sinImpresora);
    return resumen;
}

/**
 * Manda UN ticket (el botón «Imprimir» de una fila del modal) a la cola.
 * `destino` es 'bar' | 'parrilla'.
 */
export function imprimirTicketPorArea(destino, ticket) {
    const resumen = { encolados: 0, areas: [], sinImpresora: [], vistaPrevia: [] };
    if (!ticket) return resumen;
    const area = AREAS.includes(destino) ? destino : 'bar';
    if (encolarTicket(area, ticket, resumen)) resumen.areas.push(area);
    useColaImpresionStore.getState().setSinImpresora(resumen.sinImpresora);
    return resumen;
}

// ─── API pública (Singleton) ────────────────────────────────
const ImpresoraService = {
    ESPERA_ENTRE_TAREAS_MS,
    AREAS,

    /** Encola un trabajo: `agregarACola(mac, texto, 'BAR', { ticket, bytes })`. */
    agregarACola: (macAddress, textoTicket, nombreArea, extra) =>
        cola.agregarACola(macAddress, textoTicket, nombreArea, extra),

    /** Procesa el siguiente trabajo de la cola (secuencial; lo dispara la propia cola). */
    procesarSiguiente: () => cola.procesarSiguiente(),

    imprimirComanda,
    imprimirTicketPorArea,
    imprimirTrabajo,

    /** { pendientes, procesando, areas } */
    estado: () => cola.estado(),
    /** Descarta lo que esté esperando (p. ej. al desvincular una impresora). */
    vaciar: () => cola.vaciar(),

    /** Atajo de diagnóstico: la impresora (con su MAC) asignada a un área. */
    impresoraDeArea,
};

export default ImpresoraService;
