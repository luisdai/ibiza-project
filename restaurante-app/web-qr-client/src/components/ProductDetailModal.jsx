// ============================================================
//  components/ProductDetailModal.jsx — detalle del producto
//  Bottom sheet animado (framer-motion) que se abre al tocar la
//  foto o el nombre de un producto: visual grande, etiquetas
//  flotantes de ingredientes/gramaje con ícono, precio y botón
//  de ancho completo "+ Agregar al carrito" con pulsación.
// ============================================================
import { AnimatePresence, motion } from 'framer-motion';
import {
    Scale, Wine, Beef, Drumstick, Wheat, CupSoda, Droplets, Citrus,
    Flame, Salad, Snowflake, UtensilsCrossed, ShoppingBag, X,
} from 'lucide-react';
import { formatear, convertir } from '../utils/moneda';
import { iconoProducto } from '../utils/pedido';
import { urlImagen } from '../utils/imagen';
import { MEDIA_BASE, MEDIA_RESPALDO } from '../config';
import FotoProducto from './FotoProducto';

const spring = { type: 'spring', stiffness: 380, damping: 32 };

// Etiquetas heurísticas de gramaje/ingredientes a partir del
// nombre y descripción del producto (el catálogo no trae fotos
// ni ingredientes reales, igual que las miniaturas con emoji).
function etiquetasProducto(nombre = '', descripcion = '') {
    const n = `${nombre} ${descripcion}`.toLowerCase();
    const etiquetas = [];

    const ml = n.match(/(\d+)\s*ml/);
    if (ml) etiquetas.push({ Icono: Scale, texto: `${ml[1]} ml` });
    else if (n.includes('litro') || n.includes('1 l')) etiquetas.push({ Icono: Scale, texto: '1 L' });
    else if (/parrill|carne|pollo|chuleta|costilla|chorizo|arepa/.test(n)) {
        etiquetas.push({ Icono: Scale, texto: '450 g' });
    }

    const mapa = [
        [/cerveza|ron|vodka|whisky|tequila/, { Icono: Wine, texto: 'Licor' }],
        [/res|carne|parrill/, { Icono: Beef, texto: 'Carne' }],
        [/cerdo/, { Icono: Beef, texto: 'Cerdo' }],
        [/pollo/, { Icono: Drumstick, texto: 'Pollo' }],
        [/arepa/, { Icono: Wheat, texto: 'Maíz' }],
        [/coca|sprite|pepsi|hit|refresco/, { Icono: CupSoda, texto: 'Refresco' }],
        [/agua/, { Icono: Droplets, texto: 'Agua' }],
        [/jugo|naranja|parchita/, { Icono: Citrus, texto: 'Fruta natural' }],
        [/bbq/, { Icono: Flame, texto: 'BBQ' }],
        [/yuca|ensalada|papas|guarnición/, { Icono: Salad, texto: 'Guarnición' }],
        [/limón|limon|hielo/, { Icono: Snowflake, texto: 'Con hielo' }],
    ];
    for (const [re, tag] of mapa) {
        if (re.test(n) && !etiquetas.some((e) => e.texto === tag.texto)) etiquetas.push(tag);
    }

    if (etiquetas.length === 0) etiquetas.push({ Icono: UtensilsCrossed, texto: 'Cocina artesanal' });
    return etiquetas.slice(0, 5);
}

export default function ProductDetailModal({ abierto, producto, moneda, tasas, onCerrar, onAgregar }) {
    const ic = iconoProducto(producto?.nombre ?? '');
    const imagen = urlImagen(producto, MEDIA_BASE, MEDIA_RESPALDO);
    const etiquetas = producto ? etiquetasProducto(producto.nombre, producto.descripcion) : [];
    const precio = producto ? formatear(convertir(producto.precio_usd, moneda, tasas), moneda) : '';

    const agregar = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onAgregar(producto, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    };

    return (
        <AnimatePresence>
            {abierto && producto ? (
                <motion.div
                    className="detalle-fondo"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.22 }}
                    onClick={onCerrar}
                >
                    <motion.div
                        className="detalle-sheet"
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={spring}
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                    >
                        <div className="detalle-agarre" aria-hidden="true" />
                        <button type="button" className="detalle-cerrar" onClick={onCerrar} aria-label="Cerrar">
                            <X size={18} />
                        </button>

                        <div className="detalle-foto" style={{ backgroundColor: ic.fondo }} aria-hidden="true">
                            {imagen ? (
                                <FotoProducto
                                    producto={producto}
                                    className="detalle-foto-img"
                                    emoji={ic.emoji}
                                    loading="eager"
                                />
                            ) : (
                                <span>{ic.emoji}</span>
                            )}
                        </div>

                        <div className="detalle-tags">
                            {etiquetas.map(({ Icono, texto }, i) => (
                                <motion.span
                                    key={texto}
                                    className="detalle-tag"
                                    initial={{ opacity: 0, y: 12, scale: 0.8 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    transition={{ delay: 0.1 + i * 0.05, ...spring }}
                                >
                                    <Icono size={14} />
                                    {texto}
                                </motion.span>
                            ))}
                        </div>

                        <h2 className="detalle-titulo">{producto.nombre}</h2>
                        {producto.descripcion ? <p className="detalle-desc">{producto.descripcion}</p> : null}
                        <span className="detalle-precio">{precio}</span>

                        <motion.button
                            type="button"
                            className="detalle-agregar"
                            whileTap={{ scale: 0.95 }}
                            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                            onClick={agregar}
                        >
                            <ShoppingBag size={19} />
                            Agregar al carrito
                        </motion.button>
                    </motion.div>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}