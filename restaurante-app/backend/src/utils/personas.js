// ============================================================
//  utils/personas.js — nombres de los comensales de una cuenta
//  Se guardan en `ordenes.nombres` como un JSON con un nombre por
//  persona (índice 0 = persona 1). El nombre es OPCIONAL: quien no
//  tenga nombre se muestra como «Persona N». Al vivir en la orden,
//  el nombre viaja con la cuenta: se ve en el salón (otra tablet),
//  en el reparto del cobro y en la factura.
// ============================================================

// Tope de comensales por cuenta (el mismo que usa la tablet).
const MAX_PERSONAS = 20;
// Lo que entra en un chip del menú y en una línea del papel.
const MAX_NOMBRE = 24;

// «  juan   perez » → «juan perez»; vacío (o algo que no sea texto) → null
function normalizarNombre(valor) {
    if (typeof valor !== 'string') return null;
    const limpio = valor.replace(/\s+/g, ' ').trim().slice(0, MAX_NOMBRE);
    return limpio === '' ? null : limpio;
}

// Lista alineada con los comensales de la cuenta:
//  - se descartan los nombres que sobran (más nombres que personas),
//  - los null del final se recortan (no se guarda «["Ana",null,null]»),
//  - si no queda ningún nombre devuelve null, para no guardar "[]".
// Los huecos del MEDIO se conservan: en ['Ana', null, 'Luis'] el null es
// la persona 2 sin nombre, y quitarlo correría a Luis a la persona 2.
function normalizarNombres(nombres, comensales = null) {
    if (!Array.isArray(nombres)) return null;
    const lista = nombres.slice(0, MAX_PERSONAS).map(normalizarNombre);
    const tope = Number.isInteger(comensales) && comensales > 0
        ? Math.min(comensales, MAX_PERSONAS)
        : null;

    if (tope !== null) lista.length = Math.min(lista.length, tope);
    while (lista.length > 0 && lista[lista.length - 1] === null) lista.pop();
    return lista.length > 0 ? lista : null;
}

// Lo que se escribe en la columna (o null)
function serializarNombres(nombres, comensales = null) {
    const lista = normalizarNombres(nombres, comensales);
    return lista ? JSON.stringify(lista) : null;
}

// Lo que se lee de la columna: un array de nombres/null, o null si la
// base trae basura (una columna vieja, un JSON roto…).
function leerNombres(valor) {
    if (!valor) return null;
    try {
        return normalizarNombres(JSON.parse(valor));
    } catch {
        return null;
    }
}

module.exports = {
    MAX_PERSONAS,
    MAX_NOMBRE,
    normalizarNombre,
    normalizarNombres,
    serializarNombres,
    leerNombres,
};
