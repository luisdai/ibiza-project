// ============================================================
//  components/FloatingCartBar.jsx — barra flotante tipo dock
//  Cápsula oscura centrada en la parte inferior estilo iOS:
//   · Izquierda: ícono de categorías (vuelve arriba).
//   · Centro: botón del carrito con badge + total; hace un
//     "spring pop" cada vez que cambian cantidad o precio.
//   · Derecha: ícono de usuario/mesa (abre el pedido).
// ============================================================
import { forwardRef, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { LayoutGrid, ShoppingBag, User } from 'lucide-react';
import { convertir } from '../utils/moneda';

// Total compacto estilo "2 | $31": sin decimales cuando el monto es entero.
function totalCompacto(totalUsd, moneda, tasas) {
    const monto = Number(convertir(totalUsd, moneda, tasas)) || 0;
    const simbolo = moneda === 'VES' ? 'Bs.S ' : '$';
    const texto = monto.toLocaleString('es-VE', {
        maximumFractionDigits: monto % 1 === 0 ? 0 : 2,
    });
    return `${simbolo}${texto}`;
}

const FloatingCartBar = forwardRef(function FloatingCartBar(
    { conteo, totalUsd, moneda, tasas, onAbrir, onCategorias },
    ref
) {
    const [pop, setPop] = useState(false);
    const primera = useRef(true);
    const total = totalCompacto(totalUsd, moneda, tasas);
    const vacio = conteo === 0;

    // Spring pop (rebote) cada vez que cambian la cantidad o el total
    useEffect(() => {
        if (primera.current) {
            primera.current = false;
            return;
        }
        setPop(true);
        const t = setTimeout(() => setPop(false), 420);
        return () => clearTimeout(t);
    }, [conteo, totalUsd]);

    return (
        <div className="dock" ref={ref}>
            <button type="button" className="dock-boton" onClick={onCategorias} aria-label="Ver categorías">
                <LayoutGrid size={20} />
            </button>

            <motion.button
                type="button"
                className="dock-centro"
                onClick={onAbrir}
                aria-label="Ver mi pedido"
                animate={pop ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                transition={pop ? { duration: 0.4, ease: [0.34, 1.56, 0.64, 1] } : { duration: 0.2 }}
                whileTap={{ scale: 0.94 }}
            >
                <span className="dock-bolsa">
                    <ShoppingBag size={19} />
                    {!vacio ? <span className="dock-badge">{conteo}</span> : null}
                </span>
                <span className={`dock-total ${vacio ? 'dock-total-vacio' : ''}`}>
                    {vacio ? '0' : total}
                </span>
            </motion.button>

            <button type="button" className="dock-boton" onClick={onAbrir} aria-label="Mi mesa">
                <User size={20} />
            </button>
        </div>
    );
});

export default FloatingCartBar;