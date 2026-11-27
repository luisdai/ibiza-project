// ============================================================
//  utils/textoTicket.mjs — texto de la COMANDA listo para la térmica
//
//  Gemelo de `backend/src/utils/textoTicket.js`: la comanda se puede armar
//  en el servidor (y la tablet imprime sus campos) o en la propia tablet
//  cuando no hay servidor (`colaImpresion.ticketsPorArea` con ítems
//  sueltos, cola offline). En los dos caminos el papel tiene que salir sin
//  tildes, porque las térmicas JAL-1258 del local no están en CP850 y las
//  tildes salen como símbolos raros.
//
//  Módulo puro (se prueba con `node --test` en test/textoTicket.test.mjs).
//  OJO: esto es SÓLO para la comanda. La FACTURA/cuenta del cliente
//  conserva sus tildes (ver `utils/documentoTicket.mjs`).
// ============================================================

// Caracteres que no son letras pero aparecen en los textos del sistema.
const EQUIVALENTES = [
    [/[—–]/g, '-'],
    [/[·•]/g, '-'],
    [/[“”«»]/g, '"'],
    [/[‘’]/g, "'"],
    [/…/g, '...'],
    [/\u00a0/g, ' '],
];

// Texto imprimible en ASCII: sin tildes, sin eñe, sin comillas raras y sin
// ningún byte fuera de ASCII (lo que quede se vuelve '?'). Se respetan el
// salto de línea y el tabulador porque la comanda los usa.
export function sinAcentos(texto) {
    if (texto == null) return texto;

    let limpio = String(texto);
    for (const [re, reemplazo] of EQUIVALENTES) limpio = limpio.replace(re, reemplazo);

    // NFD separa la letra de su tilde y el rango 0300–036f borra la tilde:
    // «Océan» → «Ocean», «Piña» → «Pina», «Jalapeño» → «Jalapeno».
    limpio = limpio.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    // Con la bandera `u` un emoji (dos unidades UTF-16) se vuelve UN '?'.
    return limpio.replace(/[^\x20-\x7e\n\t]/gu, '?');
}

// Campos que se imprimen de un ticket de comanda: título del área, nombre
// del área de la mesa, nombre de cada producto y sus notas.
export function limpiarComanda(ticket) {
    if (!ticket) return ticket;
    return {
        ...ticket,
        titulo: sinAcentos(ticket.titulo),
        area_nombre: sinAcentos(ticket.area_nombre),
        items: (ticket.items ?? []).map((item) => ({
            ...item,
            nombre: sinAcentos(item?.nombre),
            notas: sinAcentos(item?.notas),
        })),
    };
}

export default { sinAcentos, limpiarComanda };
