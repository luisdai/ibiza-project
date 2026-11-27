// ============================================================
//  utils/textoTicket.js — texto de la COMANDA listo para la térmica
//
//  Las impresoras térmicas baratas (las JAL-1258 del local) NO están
//  configuradas en CP850, así que las tildes, la eñe y los guiones largos
//  salen como símbolos raros en el papel de cocina. La comanda es un papel
//  de trabajo: se lee de un vistazo y no necesita tildes, así que aquí se
//  pasan a ASCII antes de armar el ticket.
//
//  OJO: esto es SÓLO para la comanda (lo que va a Bar y Parrilla). La
//  FACTURA/cuenta del cliente se arma en otro sitio y conserva sus tildes
//  (ver `frontend-tablet/src/utils/documentoTicket.mjs`).
//
//  Módulo puro y sin dependencias: se prueba con `node --test`
//  (test/impresion.test.js). Tiene un gemelo en la tablet
//  (`frontend-tablet/src/utils/textoTicket.mjs`) porque allí la comanda
//  también se puede armar sin pasar por el servidor (cola offline).
// ============================================================

// Caracteres que no son letras pero aparecen en los textos del sistema
// (los «·» de las etiquetas, las comillas tipográficas, los guiones largos
// de los títulos de área…). Se cambian por su equivalente ASCII antes de
// tirar de `normalize`, que sólo quita diacríticos.
const EQUIVALENTES = [
    [/[—–]/g, '-'],
    [/[·•]/g, '-'],
    [/[“”«»]/g, '"'],
    [/[‘’]/g, "'"],
    [/…/g, '...'],
    [/\u00a0/g, ' '],
];

// Texto imprimible en ASCII: sin tildes, sin eñe, sin comillas raras y sin
// ningún byte fuera de ASCII (lo que quede se vuelve '?', como hace el
// codificador ESC/POS). El salto de línea y el tabulador se respetan porque
// la comanda los usa.
// Ojo: el backend es CommonJS. Este archivo NO lleva `export` (Node, al ver
// sintaxis ESM en un `.js`, lo cargaría como módulo y `module.exports`
// reventaría): se exporta abajo con `module.exports`.
function sinAcentos(texto) {
    if (texto == null) return texto;

    let limpio = String(texto);
    for (const [re, reemplazo] of EQUIVALENTES) limpio = limpio.replace(re, reemplazo);

    // NFD separa la letra de su tilde y el rango 0300–036f borra la tilde:
    // «Océan» → «Ocean», «Piña» → «Pina», «Jalapeño» → «Jalapeno».
    limpio = limpio.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    // Lo que aún no sea ASCII (emoji, alfabetos raros) se marca con '?' en
    // vez de salir como bytes sueltos que descuadran el papel. Con la
    // bandera `u` un emoji (dos unidades UTF-16) se vuelve UN '?'.
    return limpio.replace(/[^\x20-\x7e\n\t]/gu, '?');
}

// Aplica `sinAcentos` a los campos que se imprimen de un ticket de comanda:
// el título del área, el nombre del área de la mesa, el nombre de cada
// producto y sus notas. Los números, los ids y las fechas se dejan como
// están (son ASCII siempre).
function limpiarComanda(ticket) {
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

module.exports = { sinAcentos, limpiarComanda };
