// ============================================================
//  utils/pedido.js — lógica compartida del pedido del cliente
//  (la misma que usa la tablet del mesero):
//   · tipo de personalización según la categoría
//   · clave única por variante (producto + personalización)
//   · notas de la comanda (modificadores + observaciones)
// ============================================================

// Opciones configurables por tipo de categoría.
//  `multiple: false` → selección única (por defecto la primera opción)
//  `multiple: true`  → multi-selección
//
// ⚠️ Las BEBIDAS (refrescos, cervezas, aguas, jugos, maltas…) no están aquí
// a propósito: cada una ya es un producto con su marca y su presentación
// («Coca-Cola 350ml (Lata)», «Agua Mineral · Botella 500 ml»), así que
// «Sabor / Marca» no tiene sentido y «Hielo» sobra en las que vienen en lata
// o botella. Ahora se agregan al pedido de un solo toque; si una sí necesita
// opciones (p. ej. «Sodas Saborizadas», con fresa/uva/limón), se le ponen SUS
// grupos en Admin → Productos: los del producto siempre mandan (ver `gruposDe`).
//
// Este archivo es el gemelo de `frontend-tablet/src/utils/pedido.mjs`: las dos
// suites comprueban los mismos casos para que no puedan discrepar.
export const OPCIONES_POR_TIPO = {
    parrilla: [
        { nombre: 'Término de la carne', multiple: false, opciones: ['3/4', 'Bien cocido', 'Término medio', 'Poco cocido'] },
        { nombre: 'Acompañantes / Contornos', multiple: true, opciones: ['Yuca', 'Papas fritas', 'Ensalada', 'Arepitas'] },
    ],
    // ⚠️ Los cócteles SÍ preguntan aquí (en la tablet no: allí se cargan de un
    // toque y sólo llevan notas, ver `frontend-tablet/src/utils/pedido.mjs`).
    // Es la única diferencia a propósito entre los dos gemelos: al cliente le
    // toca elegir su licor.
    coctel: [
        { nombre: 'Licor base', multiple: false, opciones: ['Vodka', 'Ron', 'Whisky', 'Tequila', 'Gin', 'Sin licor'] },
        { nombre: 'Preparación', multiple: false, opciones: ['Con hielo', 'Sin hielo', 'Poco hielo', 'Con azúcar', 'Sin azúcar'] },
    ],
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

// Tipo de personalización que requiere una categoría (o null si se agrega directo)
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

// Los grupos que le tocan a un producto: los suyos mandan; si no tiene, los
// del tipo de su categoría.
export function gruposDe(producto, tipo) {
    const propios = gruposDeProducto(producto);
    return propios.length ? propios : (OPCIONES_POR_TIPO[tipo] ?? []);
}

// ¿Hay que pedirle la personalización antes de agregarlo al pedido? Un
// producto sin grupos (una bebida, una picada) entra de un solo toque.
export function requiereOpciones(producto, tipo) {
    return gruposDe(producto, tipo).length > 0;
}

// Clave única del ítem: el id del producto si no hay personalización, o una
// firma de producto + modificadores + notas (así conviven variantes distintas).
export function claveDeItem(producto, opciones) {
    const base = String(producto?.id ?? producto);
    const modificadores = opciones?.modificadores ?? [];
    const notas = opciones?.notas ?? '';
    if (modificadores.length === 0 && !notas) return base;
    const firma = JSON.stringify({
        m: modificadores.map((g) => [g.nombre, g.opciones ?? []]),
        n: notas,
    });
    return `${base}::${firma}`;
}

// Texto de notas que viaja en la comanda (modificadores + observaciones).
export function construirNotas(item) {
    const partes = [];
    for (const g of item?.modificadores ?? []) {
        if (g.opciones?.length) partes.push(`${g.nombre}: ${g.opciones.join(', ')}`);
    }
    if (item?.notas) partes.push(`Nota: ${item.notas}`);
    return partes.length ? partes.join(' | ') : null;
}

// Ícono/color de la miniatura según el nombre del producto (para avatares del carrito)
export function iconoProducto(nombre = '') {
    const n = String(nombre).toLowerCase();
    // Cócteles primero: sus nombres/ingredientes (limón, fresa…) también
    // aparecen en los sabores de hooka, así que hay que resolverlos antes.
    if (n.includes('coctel') || n.includes('cocktail') || n.includes('mojito') ||
        n.includes('margarita') || n.includes('cerveza') || n.includes('ron') ||
        n.includes('vodka') || n.includes('whisky') || n.includes('tequila') ||
        n.includes('alcohol') || n.includes('licor')) {
        return { emoji: '🍸', fondo: '#fde8e8' };
    }
    if (n.includes('hooka') || n.includes('narguile') || n.includes('cachimba') ||
        n.includes('menta') || n.includes('sandía') || n.includes('manzana') ||
        n.includes('uva') || n.includes('limón') || n.includes('fresa')) {
        return { emoji: '💨', fondo: '#ede9fe' };
    }
    if (n.includes('coca') || n.includes('agua') || n.includes('jugo') ||
        n.includes('sprite') || n.includes('pepsi') || n.includes('hit') ||
        n.includes('refresco')) {
        return { emoji: '🥤', fondo: '#e0f2fe' };
    }
    if (n.includes('parrill') || n.includes('carne') || n.includes('pollo') ||
        n.includes('chorizo') || n.includes('costilla') || n.includes('chuleta') ||
        n.includes('arepa')) {
        return { emoji: '🔥', fondo: '#fef3c7' };
    }
    return { emoji: '🍽️', fondo: '#f1f5f9' };
}
