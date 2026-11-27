// ============================================================
//  utils/colaImpresion.mjs — cola de impresión por Bluetooth
//
//  La tablet tiene DOS impresoras (JAL-1258): BAR y PARRILLA. El canal
//  Bluetooth es UNO SOLO: si los dos tickets salen a la vez, Android
//  corta una conexión, deja el adaptador tomado («antena bloqueada») y
//  el siguiente papel no sale hasta reiniciar la tablet. Por eso todo
//  ticket pasa por una COLA: se encola y se imprime de uno en uno, con
//  la secuencia estricta connect → printText → disconnect y un respiro
//  de 300 ms entre tareas.
//
//  Este módulo es la parte PURA (sin React Native, sin Bluetooth): el
//  reparto de los ítems por área y la máquina de estados de la cola.
//  El hardware lo pone `services/impresoraService.js`, que le inyecta
//  aquí la función que realmente conecta e imprime. Al ser puro se
//  prueba en Node con `node --test` (test/colaImpresion.test.mjs).
// ============================================================

// Las dos áreas con impresora propia, en este orden de trabajo.
export const AREAS = ['bar', 'parrilla'];

export const ETIQUETAS_AREA = { bar: 'Bar', parrilla: 'Parrilla' };

// Respiro entre un ticket y el siguiente. Android tarda unos cientos de
// milisegundos en liberar el socket SPP después del `disconnect()`; sin
// esta espera la reconexión falla con «read failed, socket might closed».
export const ESPERA_ENTRE_TAREAS_MS = 300;

// ─── Áreas ───────────────────────────────────────────────────
// La categoría de un producto guarda en qué impresora sale
// ('bar' | 'parrilla' | 'ambas'). Aquí se normaliza lo que llegue: un
// valor raro cae a 'bar', que es lo que hace también el backend.
export function normalizarArea(valor) {
    const texto = String(valor ?? '').trim().toLowerCase();
    if (texto === 'parrilla') return 'parrilla';
    if (texto === 'ambas') return 'ambas';
    return 'bar';
}

// Áreas por las que sale UN ítem (uno o los dos tickets).
export function areasDeItem(item) {
    const area = normalizarArea(item?.impresora ?? item?.area ?? item?.destino);
    return area === 'ambas' ? [...AREAS] : [area];
}

// Ítems de una comanda que van a UNA impresora concreta. Los de categoría
// «ambas» salen en las dos, así que aparecen en ambos filtros.
export function filtrarPorArea(items, area) {
    const destino = normalizarArea(area);
    return (items ?? []).filter((i) => areasDeItem(i).includes(destino));
}

// Reparte los ítems de una comanda en sus dos tickets. Siempre devuelve
// las dos claves (aunque una vaya vacía): quien la use decide si hay
// algo que mandar.
export function repartirPorArea(items) {
    const reparto = {};
    for (const area of AREAS) reparto[area] = filtrarPorArea(items, area);
    return reparto;
}

// Áreas que tienen al menos un ítem (para no encolar un ticket vacío).
export function areasConItems(items) {
    const reparto = repartirPorArea(items);
    return AREAS.filter((a) => reparto[a].length > 0);
}

// Título del papel de cada área (lo mismo que imprime el backend, para
// cuando los tickets se arman en la tablet). Sin guión largo: las térmicas
// del local lo sacan como un símbolo raro (ver utils/textoTicket.mjs).
export const TITULOS_AREA = { bar: 'COMANDA - BAR', parrilla: 'COMANDA - PARRILLA' };

// ─── Del pedido a los tickets por área ───────────────────────
// Acepta las dos formas en que puede llegar una comanda:
//
//   a) TICKETS YA SEPARADOS (lo que devuelve POST /impresion/comanda o
//      `ticketsLocales`): [{ destino: 'bar', items: [...], texto }, …].
//      Aquí sólo se re-filtran sus ítems por área, para que el filtro sea
//      el mismo de la pantalla y no dependa del servidor.
//   b) ÍTEMS SUELTOS con su `impresora`/`area`: [{ nombre, cantidad,
//      impresora: 'parrilla' }…]. Se arma un ticket por área usando
//      `contexto` (mesa, cuenta, fecha…) como cabecera.
//
// Devuelve [{ destino, titulo, items, … }] sin áreas vacías. El texto
// (`texto`) lo completa quien imprime, no este módulo.
export function ticketsPorArea(entrada, contexto = {}) {
    const lista = (entrada ?? []).filter(Boolean);
    if (!lista.length) return [];

    const yaSeparados = lista.filter((t) => t?.destino && Array.isArray(t?.items));
    if (yaSeparados.length) {
        return AREAS.map((area) => {
            const ticket = yaSeparados.find((t) => normalizarArea(t.destino) === area);
            if (!ticket) return null;
            // El backend ya repartió: cada ítem de este ticket pertenece a
            // esta área (incluidos los de categoría «ambas», que salen en
            // los dos papeles).
            const items = filtrarPorArea(
                (ticket.items ?? []).map((i) => ({ ...i, impresora: ticket.destino })),
                area,
            );
            if (!items.length) return null;
            return { ...ticket, destino: area, titulo: ticket.titulo ?? TITULOS_AREA[area], items };
        }).filter(Boolean);
    }

    return AREAS.map((area) => {
        const items = filtrarPorArea(lista, area);
        if (!items.length) return null;
        return {
            ...contexto,
            destino: area,
            titulo: contexto.titulo ?? TITULOS_AREA[area],
            items,
        };
    }).filter(Boolean);
}

// ─── Impresora de cada área ──────────────────────────────────
// Una impresora es { nombre, direccion }, donde la dirección es:
//   · un MAC (Bluetooth de la tablet)  → '66:22:AA:BB:CC:DD'
//   · 'USB:<nombre>'                   → la imprime la computadora
//   · 'VIRTUAL'                        → vista previa en pantalla
// `asignadas` es el mapa { bar, parrilla } guardado en Configuración.
export function destinoDeArea(area, asignadas, vinculada = null) {
    const propia = asignadas?.[normalizarArea(area)];
    if (propia?.direccion) return propia;

    // Si el dueño ya repartió las impresoras, un área sin asignar NO se
    // manda a la de la otra Bar/Parrilla (la comanda saldría en el papel
    // equivocado): simplemente no se imprime y la pantalla lo avisa.
    const hayReparto = AREAS.some((a) => asignadas?.[a]?.direccion);
    if (hayReparto) return null;

    // Todavía sin repartir: se usa la única impresora vinculada, como
    // funcionaba la app antes de tener dos áreas.
    return vinculada?.direccion ? vinculada : null;
}

// La MAC de un dispositivo (o null si no es Bluetooth).
export function macDeDispositivo(dispositivo) {
    const direccion = String(dispositivo?.direccion ?? dispositivo?.mac ?? '').trim();
    if (!direccion || direccion === 'VIRTUAL') return null;
    if (direccion.startsWith('USB:')) return null;
    return direccion;
}

// Lo que se muestra en Configuración: una fila por área con su impresora
// y —esto es lo que se quería ver— su número de MAC bien visible.
//    filasVinculacion({ bar: { nombre: 'JAL-1258', direccion: '66:…' } })
export function filasVinculacion(asignadas, vinculada = null) {
    return AREAS.map((area) => {
        const propia = asignadas?.[area] ?? null;
        const usada = propia?.direccion ? propia : destinoDeArea(area, asignadas, vinculada);
        const heredada = !propia?.direccion && Boolean(usada);
        return {
            area,
            titulo: ETIQUETAS_AREA[area],
            nombre: usada?.nombre ?? null,
            direccion: usada?.direccion ?? null,
            mac: macDeDispositivo(usada),
            usb: String(usada?.direccion ?? '').startsWith('USB:'),
            virtual: usada?.direccion === 'VIRTUAL',
            heredada,           // sale por la impresora vinculada, sin reparto
            conectada: Boolean(propia?.direccion),
        };
    });
}

// ─── El ciclo estricto de conexión ───────────────────────────
//  connect(mac) → imprimir → disconnect().
//
//  Vive aquí (y no en el servicio) para que la garantía importante sea
//  PROBABLE en Node: el `disconnect()` va en un `finally`, así que se
//  ejecuta también cuando el `connect` falla a medias o la impresora
//  rechaza el papel. Un socket abierto es lo que deja la antena Bluetooth
//  de Android tomada.

// Manda el trabajo por la impresora ESC/POS del driver. Se prefieren los
// BYTES (llevan formato, corte y acentos en CP850) y se cae a `printText`
// cuando el driver sólo sabe texto (librería de React Native).
export async function enviarAlDriver(escpos, { bytes, texto, opciones } = {}) {
    if (!escpos) throw new Error('El driver Bluetooth no tiene la impresora ESC/POS.');

    if (bytes?.length && typeof escpos.printRawData === 'function') {
        await escpos.printRawData(bytes);
        return 'raw';
    }
    if (typeof escpos.printText === 'function') {
        await escpos.printText(String(texto ?? ''), opciones ?? {});
        return 'texto';
    }
    throw new Error('Este driver no sabe imprimir texto ni bytes ESC/POS.');
}

// `driver` es cualquier objeto con BluetoothManager.connect/disconnect y
// BluetoothEscposPrinter (el nativo o el puente de la APK). `onCierre` se
// avisa sólo si el canal llegó a abrirse, para que la app sepa que ya no
// hay conexión activa.
export async function cicloDeImpresion(driver, trabajo, { onCierre = null } = {}) {
    if (!driver?.BluetoothManager) throw new Error('El driver Bluetooth no está disponible.');

    let abierto = false;
    try {
        await driver.BluetoothManager.connect(trabajo.mac);
        abierto = true;
        await enviarAlDriver(driver.BluetoothEscposPrinter, trabajo);
    } finally {
        try {
            await driver.BluetoothManager.disconnect();
        } catch { /* no había nada que cerrar */ }
        if (abierto && onCierre) onCierre();
    }
}

// ─── Cola (Singleton / Queue) ────────────────────────────────
// `imprimir(trabajo)` es lo único que toca el hardware; debe LANZAR si el
// ticket no salió. `setTimer` se inyecta para poder probar la espera sin
// reloj real. `onCambio` / `onResultado` son para la pantalla.
export function crearColaImpresion({
    imprimir,
    esperarMs = ESPERA_ENTRE_TAREAS_MS,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    onCambio = null,
    onResultado = null,
} = {}) {
    if (typeof imprimir !== 'function') {
        throw new Error('crearColaImpresion necesita una función `imprimir(trabajo)`.');
    }

    const cola = [];
    let procesando = false;
    let contador = 0;

    const avisar = () => {
        if (!onCambio) return;
        try {
            onCambio({ pendientes: cola.length, procesando });
        } catch { /* la pantalla no debe romper la cola */ }
    };

    /**
     * Registra un trabajo y arranca el procesador (sin esperar).
     *   macAddress  MAC de la impresora destino
     *   textoTicket texto plano de la comanda (lo que se ve en el papel)
     *   nombreArea  'BAR' | 'PARRILLA' (informativo, para avisos y logs)
     *   extra       { ticket, bytes } — el objeto del ticket y sus bytes
     *               ESC/POS, si el llamador ya los tiene
     */
    function agregarACola(macAddress, textoTicket, nombreArea, extra = {}) {
        contador += 1;
        const trabajo = {
            id: contador,
            mac: String(macAddress ?? '').trim(),
            area: normalizarArea(nombreArea),
            texto: String(textoTicket ?? ''),
            bytes: extra.bytes ?? null,
            ticket: extra.ticket ?? null,
            encolado_en: new Date().toISOString(),
        };
        cola.push(trabajo);
        avisar();
        // Se dispara el procesador y NO se espera: quien encola (el modal de
        // ventas) tiene que poder cerrarse al instante.
        procesarSiguiente();
        return trabajo.id;
    }

    // Procesa UN trabajo. Al terminar, si queda algo, se vuelve a llamar
    // después de `esperarMs` para que el adaptador Bluetooth de Android
    // alcance a cerrar el socket antes de abrir el siguiente.
    async function procesarSiguiente() {
        if (procesando || cola.length === 0) return;

        procesando = true;
        const trabajo = cola.shift();
        avisar();

        let error = null;
        try {
            await imprimir(trabajo);
        } catch (e) {
            error = e;
        } finally {
            procesando = false;
            avisar();
            if (onResultado) {
                try {
                    onResultado({
                        area: trabajo.area,
                        mac: trabajo.mac,
                        ok: !error,
                        error: error ? String(error?.message ?? error) : null,
                    });
                } catch { /* la pantalla no debe romper la cola */ }
            }
            if (cola.length > 0) {
                setTimer(() => { procesarSiguiente(); }, esperarMs);
            }
        }
    }

    function estado() {
        return {
            pendientes: cola.length,
            procesando,
            areas: cola.map((t) => t.area),
        };
    }

    function vaciar() {
        const n = cola.length;
        cola.length = 0;
        avisar();
        return n;
    }

    return { agregarACola, procesarSiguiente, estado, vaciar, trabajos: cola };
}

// Resumen para la pantalla de Configuración.
export function resumenColaImpresion({ pendientes = 0, procesando = false } = {}) {
    if (pendientes === 0) return procesando ? 'Imprimiendo el último ticket…' : 'Sin tickets en la cola.';
    const cola = `${pendientes} ticket${pendientes === 1 ? '' : 's'} en cola`;
    return procesando ? `${cola} · imprimiendo ahora` : cola;
}

// Aviso cuando un área se quedó sin impresora y su ticket no salió.
export function avisoSinImpresora(areas) {
    const lista = (areas ?? []).filter(Boolean);
    if (!lista.length) return null;
    const nombres = lista.map((a) => ETIQUETAS_AREA[normalizarArea(a)] ?? a);
    return `Sin impresora asignada a ${nombres.join(' y ')}: ese ticket no se imprimió. Asígnala en Configuración → Impresión.`;
}

export default {
    AREAS,
    ETIQUETAS_AREA,
    ESPERA_ENTRE_TAREAS_MS,
    normalizarArea,
    areasDeItem,
    filtrarPorArea,
    repartirPorArea,
    areasConItems,
    TITULOS_AREA,
    ticketsPorArea,
    destinoDeArea,
    macDeDispositivo,
    filasVinculacion,
    enviarAlDriver,
    cicloDeImpresion,
    crearColaImpresion,
    resumenColaImpresion,
    avisoSinImpresora,
};
