// ============================================================
//  utils/pedido.mjs — personalización del pedido, sin React
//
//  Módulo puro (se prueba en Node: `node --test test/pedido.test.mjs`).
//  Gemelo de `web-qr-client/src/utils/pedido.js`: el menú del cliente y la
//  tablet ofrecen la misma personalización, así que lo que se toca acá se
//  toca allá (las dos suites lo verifican con los mismos casos).
//
//  ⚠️ LA ÚNICA DIFERENCIA A PROPÓSITO (2026-09-27): los CÓCTELES. En la
//  tablet se cargan de un toque y sólo llevan notas (es el mesero frente al
//  cliente: cada grupo extra son dos toques por trago en plena barra); en el
//  menú QR el cliente SÍ elige «Licor base» y «Preparación», que es justo lo
//  que se quiere saber de él. Por eso `OPCIONES_POR_TIPO.coctel` está vacío
//  aquí y con sus dos grupos allá.
//
//  Antes esto vivía dentro de `screens/MenuScreen.js` y los grupos por
//  defecto en `components/ProductOptionsModal.js`: la pantalla decidía si
//  abrir el recuadro mirando sólo el nombre de la categoría, y el recuadro
//  tenía su propia copia de los grupos. Ahora hay una sola respuesta a
//  «¿este producto pide personalización?» y una sola lista de grupos.
// ============================================================

// Grupos de opciones POR DEFECTO según el tipo de categoría.
// Un tipo con lista VACÍA (hoy `coctel`) significa «no preguntes nada»: el
// producto se agrega de un toque y sólo se le pueden poner notas.
//  `multiple: false` → selección única (se preselecciona la primera
//                      opción, así confirmar rápido es un solo toque).
//  `multiple: true`  → multi-selección (cero o más opciones).
//
//  ⚠️ Las BEBIDAS (refrescos, cervezas, aguas, jugos, maltas…) no están
//  aquí a propósito. Cada bebida ya es un producto con su marca y su
//  presentación («Coca-Cola 350ml (Lata)», «Agua Mineral · Botella 500 ml»),
//  así que pedir «Sabor / Marca» no tiene sentido y el «Hielo» sobra en las
//  que vienen en lata o botella: lo único que hacía era costar un toque más
//  por cada bebida que pide la mesa.
//
//  Si una bebida sí necesita opciones (p. ej. «Sodas Saborizadas», con
//  fresa/uva/limón), se le ponen SUS PROPIOS grupos en Admin → Productos:
//  los del producto siempre mandan sobre los del tipo (ver `gruposDe`).
export const OPCIONES_POR_TIPO = {
    parrilla: [
        { nombre: 'Término de la carne', multiple: false, opciones: ['3/4', 'Bien cocido', 'Término medio', 'Poco cocido'] },
        { nombre: 'Acompañantes / Contornos', multiple: true, opciones: ['Yuca', 'Papas fritas', 'Ensalada', 'Arepitas'] },
    ],
    // LOS CÓCTELES NO PIDEN NADA (2026-09-27): se cargan con un solo toque
    // desde la tarjeta (o desde su foto) y lo que haya que aclarar va en las
    // NOTAS del ítem (que se editan desde el carrito → «Editar detalles»).
    // Antes salía «Licor base» y «Preparación» por delante de cada cóctel:
    // dos toques más por trago en la barra. El `tipo` sigue siendo 'coctel'
    // (lo devuelve `tipoConfiguracion`), y eso es lo que mantiene el ítem
    // editable en el carrito: con la lista vacía, `requiereOpciones` da
    // false y el recuadro sólo muestra las notas.
    coctel: [],
    hooka: [
        { nombre: 'Sabor de la esencia', multiple: false, opciones: ['Menta', 'Sandía', 'Doble Manzana', 'Uva', 'Limón', 'Fresa', 'Mango', 'Blueberry'] },
        { nombre: 'Extras', multiple: true, opciones: ['Carbón extra', 'Manguera adicional'] },
    ],
};

// Minúsculas y SIN tildes: las categorías del menú se llaman «Cócteles
// clásicos» y «Cócteles de la casa», y buscar «coctel» en «cócteles» falla
// por la «ó» (por eso los cócteles se agregaban sin sus opciones de licor y
// preparación). Vale para cualquier tecla que se acentúe al escribir.
function sinTildes(texto) {
    return String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// Tipo de personalización de una categoría, o null si sus productos se
// agregan directo.
export function tipoConfiguracion(nombre = '') {
    const n = sinTildes(nombre);
    if (n.includes('hooka') || n.includes('narguile') || n.includes('cachimba')) return 'hooka';
    if (n.includes('parrill') || n.includes('carne') || n.includes('pollo')) return 'parrilla';
    if (n.includes('coctel') || n.includes('cocktail') || n.includes('alcohol') || n.includes('trago') || n.includes('licor') || n.includes('mojito')) return 'coctel';
    return null;
}

// Grupos propios del producto (los que el dueño guardó en el catálogo).
// Se filtran: un grupo sin nombre o sin opciones no se puede usar.
export function gruposDeProducto(producto) {
    const lista = Array.isArray(producto?.opciones) ? producto.opciones : [];
    return lista.filter(
        (g) => g && typeof g.nombre === 'string' && g.nombre.trim()
            && Array.isArray(g.opciones) && g.opciones.length > 0
    );
}

// Los grupos que le tocan a un producto: los suyos mandan; si no tiene,
// los del tipo de su categoría.
export function gruposDe(producto, tipo) {
    const propios = gruposDeProducto(producto);
    return propios.length ? propios : (OPCIONES_POR_TIPO[tipo] ?? []);
}

// ¿Hay que abrir el recuadro de personalización antes de agregarlo?
// Un producto sin grupos (una bebida, una picada) entra a la comanda con
// un solo toque.
export function requiereOpciones(producto, tipo) {
    return gruposDe(producto, tipo).length > 0;
}

// Convierte los modificadores + notas de un ítem en el texto que viaja como
// `notas` de la comanda (sale en el resumen de la cuenta y en el ticket).
export function construirNotas(item) {
    const partes = [];
    for (const g of item?.modificadores ?? []) {
        if (g.opciones?.length) partes.push(`${g.nombre}: ${g.opciones.join(', ')}`);
    }
    if (item?.notas) partes.push(`Nota: ${item.notas}`);
    return partes.length ? partes.join(' | ') : null;
}

export default {
    OPCIONES_POR_TIPO,
    tipoConfiguracion,
    gruposDeProducto,
    gruposDe,
    requiereOpciones,
    construirNotas,
};
