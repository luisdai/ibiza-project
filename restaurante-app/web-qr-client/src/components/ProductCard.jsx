// ============================================================
//  components/ProductCard.jsx — tarjeta de producto (framer-motion)
//  Tarjeta vertical blanca con foto, nombre, descripción y precio.
//   · La tarjeta entera abre el DETALLE del producto, que es donde
//     se agrega al carrito (la tarjeta ya no lleva botón «+»: así
//     la foto y el plato se ven completos, sin controles encima).
//   · Si el plato ya está pedido, un aviso discreto lo dice con la
//     cantidad: informa sin ofrecer botones.
// ============================================================
import { motion } from 'framer-motion';
import { ShoppingBag, Heart } from 'lucide-react';
import { formatear, convertir } from '../utils/moneda';
import { iconoProducto } from '../utils/pedido';
import { urlImagen } from '../utils/imagen';
import { MEDIA_BASE, MEDIA_RESPALDO } from '../config';
import FotoProducto from './FotoProducto';

const spring = { type: 'spring', stiffness: 520, damping: 32 };

export default function ProductCard({
    producto, moneda, tasas, cantidad,
    onAbrirDetalle, favorito, onAlternarFavorito,
}) {
    const precio = formatear(convertir(producto.precio_usd, moneda, tasas), moneda);
    const ic = iconoProducto(producto.nombre);
    // Foto del producto (ruta del local + base de medios, o URL absoluta)
    // o ícono por defecto. Sin base configurada no se arma una ruta rota.
    // Puede haber varias candidatas (copia del menú y respaldo del local).
    const imagen = urlImagen(producto, MEDIA_BASE, MEDIA_RESPALDO);
    const abrir = () => onAbrirDetalle(producto);

    return (
        <motion.article
            layout
            className="producto-card"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.18 } }}
            transition={spring}
        >
            {/* Foto del producto (abre el detalle) */}
            <div
                className="producto-foto"
                style={{ backgroundColor: ic.fondo }}
                onClick={abrir}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && abrir()}
                aria-label={`Ver detalles de ${producto.nombre}`}
            >
                {imagen ? (
                    <FotoProducto
                        producto={producto}
                        className="producto-foto-img"
                        classNameEmoji="producto-foto-emoji"
                        emoji={ic.emoji}
                    />
                ) : (
                    <span className="producto-foto-emoji">{ic.emoji}</span>
                )}
                <button
                    type="button"
                    className={`producto-favorito ${favorito ? 'producto-favorito-activo' : ''}`}
                    onClick={(e) => { e.stopPropagation(); onAlternarFavorito(producto.id); }}
                    aria-label={favorito ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                >
                    <Heart size={15} fill={favorito ? 'currentColor' : 'none'} />
                </button>
            </div>

            {/* Información. Toda la tarjeta abre el detalle del producto. */}
            <div
                className="producto-cuerpo"
                onClick={abrir}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && abrir()}
                aria-label={`Ver detalles de ${producto.nombre}`}
            >
                <h3 className="producto-card-nombre">{producto.nombre}</h3>
                {producto.descripcion ? (
                    <p className="producto-card-desc">{producto.descripcion}</p>
                ) : null}

                <div className="producto-fila">
                    <span className="producto-card-precio">{precio}</span>
                    {cantidad > 0 ? (
                        <motion.span
                            className="producto-card-cantidad"
                            initial={{ opacity: 0, scale: 0.7 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={spring}
                            aria-label={`${cantidad} en tu pedido`}
                        >
                            <ShoppingBag size={13} />
                            {cantidad}
                        </motion.span>
                    ) : null}
                </div>
            </div>
        </motion.article>
    );
}