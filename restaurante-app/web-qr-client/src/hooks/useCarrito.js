// ============================================================
//  hooks/useCarrito.js — carrito del cliente
//  Cada ítem: { clave, producto, cantidad, modificadores?, notas?, tipo? }
//  `clave` identifica producto + personalización, así las variantes
//  (p. ej. una parrilla 3/4 y otra bien cocida) conviven separadas.
// ============================================================
import { useMemo, useState } from 'react';
import { claveDeItem } from '../utils/pedido';

export function useCarrito() {
    const [items, setItems] = useState([]);

    const agregar = (producto, opciones, cantidad = 1) =>
        setItems((prev) => {
            const clave = claveDeItem(producto, opciones);
            const idx = prev.findIndex((it) => it.clave === clave);
            if (idx !== -1) {
                return prev.map((it, j) => (j === idx ? { ...it, cantidad: it.cantidad + cantidad } : it));
            }
            return [...prev, { clave, producto, cantidad, ...(opciones || {}) }];
        });

    // Edita una variante conservando su posición en la lista
    const reemplazar = (claveVieja, producto, opciones, cantidad = 1) =>
        setItems((prev) => {
            const clave = claveDeItem(producto, opciones);
            const nuevo = { clave, producto, cantidad, ...(opciones || {}) };
            const idxViejo = prev.findIndex((it) => it.clave === claveVieja);
            if (idxViejo === -1) return [...prev, nuevo];

            const idxIgual = prev.findIndex((it, j) => j !== idxViejo && it.clave === clave);
            if (idxIgual === -1) return prev.map((it, j) => (j === idxViejo ? nuevo : it));

            // Coincide con otra variante existente → se fusionan las cantidades
            return prev
                .map((it, j) => (j === idxIgual ? { ...it, cantidad: it.cantidad + cantidad } : it))
                .filter((_, j) => j !== idxViejo);
        });

    const restar = (clave) =>
        setItems((prev) =>
            prev
                .map((it) => (it.clave === clave ? { ...it, cantidad: it.cantidad - 1 } : it))
                .filter((it) => it.cantidad > 0)
        );

    const quitar = (clave) => setItems((prev) => prev.filter((it) => it.clave !== clave));

    const limpiar = () => setItems([]);

    const cantidadTotal = useMemo(() => items.reduce((a, it) => a + it.cantidad, 0), [items]);
    const totalUsd = useMemo(
        () => items.reduce((a, it) => a + it.producto.precio_usd * it.cantidad, 0),
        [items]
    );

    return { items, agregar, restar, quitar, reemplazar, limpiar, cantidadTotal, totalUsd };
}
