// ============================================================
//  utils/personas.mjs — los comensales de una cuenta (tablet)
//
//  Un comensal es un número (1..20) con un nombre OPCIONAL. La lista se
//  guarda como un array donde el índice es la persona menos uno:
//  `['Ana', null, 'Luis']` son tres personas y la 2 no tiene nombre.
//
//  Los nombres viven en la CUENTA (el backend los guarda en
//  `ordenes.nombres`), no en la pantalla: así el salón, el reparto del
//  cobro y la factura dicen lo mismo. Este módulo es puro.
//
//  OJO: `normalizarNombre`/`normalizarNombres` están duplicados a
//  propósito en `backend/src/utils/personas.js` — la tablet no puede
//  importar código del servidor. Mismos casos en ambos test.
// ============================================================

export const MAX_PERSONAS = 20;   // tope de comensales por cuenta
export const MAX_NOMBRE = 24;     // lo que entra en un chip y en el papel

// «  juan   perez » → «juan perez»; vacío (o algo que no sea texto) → null
export function normalizarNombre(valor) {
    if (typeof valor !== 'string') return null;
    const limpio = valor.replace(/\s+/g, ' ').trim().slice(0, MAX_NOMBRE);
    return limpio === '' ? null : limpio;
}

// Lista alineada con los comensales: se cortan los nombres que sobran y
// los null del final (los huecos del MEDIO se conservan: son personas sin
// nombre, y quitarlos correría a las demás).
export function normalizarNombres(nombres, comensales = null) {
    if (!Array.isArray(nombres)) return null;
    const lista = nombres.slice(0, MAX_PERSONAS).map(normalizarNombre);
    const tope = Number.isInteger(comensales) && comensales > 0
        ? Math.min(comensales, MAX_PERSONAS)
        : null;

    if (tope !== null) lista.length = Math.min(lista.length, tope);
    while (lista.length > 0 && lista[lista.length - 1] === null) lista.pop();
    return lista.length > 0 ? lista : null;
}

// Personas con las que se abre el menú: la mesa se abrió con N comensales
// y con 2 o más la cuenta se divide por lo pedido. Con 1 comensal no hay
// nada que dividir: la lista va vacía y los ítems quedan «de la mesa».
export function personasIniciales(capacidad) {
    const n = Math.min(Number(capacidad) || 0, MAX_PERSONAS);
    return n >= 2 ? new Array(n).fill(null) : [];
}

// Personas al abrir una cuenta QUE YA EXISTE: manda el número de
// comensales de la cuenta y le pega los nombres que el servidor tenga
// guardados (una cuenta en la que el salón agregó gente de más).
export function personasDesdeOrden(capacidad, nombres) {
    const guardados = Array.isArray(nombres)
        ? nombres.slice(0, MAX_PERSONAS).map(normalizarNombre)
        : [];
    // El número de comensales sale de la cuenta, con el mismo criterio que
    // una mesa nueva: con 1 comensal no hay división (salvo que la cuenta
    // tenga un nombre guardado, que es señal de que sí hubo personas).
    const n = Math.max(personasIniciales(capacidad).length, guardados.length);
    return Array.from({ length: n }, (_, i) => guardados[i] ?? null);
}

// Lo que se ve en el chip y en el papel: el nombre o «Persona N».
export function etiquetaDePersona(personas, numero) {
    return personas?.[numero - 1] || `Persona ${numero}`;
}

// Lista nueva con el nombre cambiado (vacío = volver a «Persona N»)
export function conNombre(personas, numero, nombre) {
    if (!Number.isInteger(numero) || numero < 1 || numero > personas.length) return personas;
    const lista = [...personas];
    lista[numero - 1] = normalizarNombre(nombre);
    return lista;
}

// Una persona más al final (null = sin nombre todavía). Devuelve la misma
// lista si ya se llegó al tope.
export function agregarPersona(personas) {
    return personas.length >= MAX_PERSONAS ? personas : [...personas, null];
}

// Quita la ÚLTIMA persona. Solo se quita por el final: quitar una de en
// medio correría los números y los ítems ya cargados cambiarían de dueño.
export function quitarUltimaPersona(personas) {
    return personas.length > 1 ? personas.slice(0, -1) : personas;
}

// ¿La persona tiene algo en el carrito? (para no borrarla y dejar sus
// ítems apuntando a nadie)
export function tieneItems(items, numero) {
    return (items ?? []).some((i) => Number(i?.persona) === Number(numero));
}

// ─── Lo que pidió cada comensal (pantalla de cobro) ─────────

// Importe de UN producto de la cuenta en las dos monedas del negocio.
// Los ítems guardados por el servidor traen `subtotal_cop`/`subtotal_usd`;
// los viejos (y los que arma el carrito en memoria) sólo traen el unitario,
// así que aquí se cae a `precio_unitario × cantidad`. Devuelve `null` en
// pesos cuando no hay de dónde sacarlo (un ítem sin precios no debe sumar 0
// y disfrazar el total).
export function importeDeProducto(item) {
    const cantidad = Number(item?.cantidad) || 1;
    const unitarioCop = item?.precio_unitario_cop;
    const unitarioUsd = item?.precio_unitario_usd;

    const cop = item?.subtotal_cop
        ?? (unitarioCop != null ? Number(unitarioCop) * cantidad : null);
    const usd = item?.subtotal_usd
        ?? (unitarioUsd != null ? Number(unitarioUsd) * cantidad : null);

    return {
        cop: cop != null && Number.isFinite(Number(cop)) ? Number(cop) : null,
        usd: usd != null && Number.isFinite(Number(usd)) ? Number(usd) : 0,
    };
}

// Los productos de la cuenta con su importe YA resuelto, para poder
// agruparlos por comensal con `agruparPorPersona` (utils/documentoTicket)
// sin que el grupo diga 0 donde el ítem no traía subtotal.
export function conImportes(items) {
    return (items ?? []).map((it) => {
        const { cop, usd } = importeDeProducto(it);
        return { ...it, subtotal_cop: cop, subtotal_usd: usd };
    });
}
