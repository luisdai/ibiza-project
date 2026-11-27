// ============================================================
//  store/useCartStore.js — comanda en curso (carrito)
//  Cada ítem guarda: { clave, producto, cantidad, modificadores?, notas? }
//  `clave` identifica de forma única producto + personalización, de modo
//  que dos versiones del mismo producto (p. ej. una parrilla 3/4 y otra
//  bien cocida) conviven como ítems separados.
// ============================================================
import { create } from 'zustand';
import { redondear } from '../utils/moneda';
import { precioValido } from '../bootstrap/precios';

export const useCartStore = create((set, get) => ({
    mesa: null,      // { id, numero, area_nombre }
    ordenId: null,   // orden abierta (o null si aún no existe)
    items: [],       // [{ clave, producto, cantidad, modificadores?, notas? }]

    setContexto: (mesa, ordenId) => set({ mesa, ordenId }),

    // Clave única del ítem: para productos sin personalizar (ni persona) es
    // el id del producto (mismo comportamiento de antes); con modificadores,
    // notas o persona se firma la personalización para que cada variante —y
    // cada comensal— sea un ítem distinto.
    claveDeItem: (producto, opciones) => {
        const base = String(producto?.id ?? producto);
        const modificadores = opciones?.modificadores ?? [];
        const notas = opciones?.notas ?? '';
        const persona = opciones?.persona ?? null;
        if (modificadores.length === 0 && !notas && persona == null) return base;
        const firma = JSON.stringify({
            m: modificadores.map((g) => [g.nombre, g.opciones ?? []]),
            n: notas,
            p: persona,
        });
        return `${base}::${firma}`;
    },

    // Agrega `cantidad` unidades. Si ya existe la misma personalización,
    // suma la cantidad en lugar de duplicar el ítem.
    //
    // Un producto sin precio válido (null, 0 o descartado por viejo) NO
    // entra a la comanda: en un POS vender a cero es un error de dinero,
    // no un caso borde. Se avisa por consola y la pantalla sigue igual.
    agregar: (producto, opciones, cantidad = 1) => {
        if (!precioValido(producto)) {
            console.warn(
                `[carrito] «${producto?.nombre ?? producto?.id ?? 'producto'}» no tiene precio válido: no se agrega.`
            );
            return;
        }

        set((s) => {
            const clave = get().claveDeItem(producto, opciones);
            const existe = s.items.find((i) => i.clave === clave);
            if (existe) {
                return {
                    items: s.items.map((i) =>
                        i.clave === clave ? { ...i, cantidad: i.cantidad + cantidad } : i
                    ),
                };
            }
            return {
                items: [
                    ...s.items,
                    {
                        clave,
                        producto,
                        cantidad,
                        ...(opciones || {}),
                    },
                ],
            };
        });
    },

    // Reemplaza una variante por su nueva personalización conservando su
    // posición en la lista (usado al editar un ítem desde el resumen).
    // Si la nueva personalización coincide con otra variante existente, se
    // fusionan las cantidades en vez de duplicar el ítem.
    reemplazar: (claveVieja, producto, opciones, cantidad = 1) =>
        set((s) => {
            const clave = get().claveDeItem(producto, opciones);
            const nuevo = { clave, producto, cantidad, ...(opciones || {}) };
            const idxViejo = s.items.findIndex((i) => String(i.clave) === String(claveVieja));
            if (idxViejo === -1) return { items: [...s.items, nuevo] };

            const idxIgual = s.items.findIndex((i, j) => j !== idxViejo && i.clave === clave);
            if (idxIgual === -1) {
                return { items: s.items.map((i, j) => (j === idxViejo ? nuevo : i)) };
            }

            return {
                items: s.items
                    .map((i, j) => (j === idxIgual ? { ...i, cantidad: i.cantidad + cantidad } : i))
                    .filter((_, j) => j !== idxViejo),
            };
        }),

    restar: (clave) =>
        set((s) => ({
            items: s.items
                .map((i) => (String(i.clave) === String(clave) ? { ...i, cantidad: i.cantidad - 1 } : i))
                .filter((i) => i.cantidad > 0),
        })),

    quitar: (clave) =>
        set((s) => ({ items: s.items.filter((i) => String(i.clave) !== String(clave)) })),

    limpiar: () => set({ items: [], ordenId: null, mesa: null }),

    cantidadTotal: () => get().items.reduce((acc, i) => acc + i.cantidad, 0),

    // Importe del pedido en la moneda base (PESOS). Se suma con el precio del
    // menú en pesos (`precio_cop`), no con la vista en dólares: así el total
    // que ve el mesero es exacto y no arrastra redondeos de conversión.
    totalBase: () => get().items.reduce(
        (acc, i) => acc + (Number(i.producto?.precio_cop) || 0) * i.cantidad,
        0
    ),

    // Vista en dólares del pedido (solo para mostrar)
    totalUsd: () => redondear(get().items.reduce((acc, i) => acc + i.producto.precio_usd * i.cantidad, 0)),
}));