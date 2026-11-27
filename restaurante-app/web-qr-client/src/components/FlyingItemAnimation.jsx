// ============================================================
//  components/FlyingItemAnimation.jsx — miniatura volando al carrito
//  Al agregar un producto se renderiza una miniatura flotante que
//  recorre una trayectoria parabólica (arco) desde el origen
//  (tarjeta/modal) hasta la barra flotante del carrito, reduciendo
//  escala y opacidad al llegar. 100% framer-motion → 60fps.
// ============================================================
import { motion } from 'framer-motion';
import { iconoProducto } from '../utils/pedido';

const DURACION = 0.7;

export default function FlyingItemAnimation({ vuelo, onDone }) {
    const { producto, desde, hasta } = vuelo;
    const ic = iconoProducto(producto.nombre);
    const TAM = 48;

    return (
        <div style={{ position: 'fixed', inset: 0, zIndex: 90, pointerEvents: 'none' }} aria-hidden="true">
            {/* Capa externa: traslado lineal desde el origen al carrito */}
            <motion.div
                initial={{ x: desde.x - TAM / 2, y: desde.y - TAM / 2, scale: 1, opacity: 1, rotate: 0 }}
                animate={{ x: hasta.x - TAM / 2, y: hasta.y - TAM / 2, scale: 0.18, opacity: 0.8, rotate: -10 }}
                transition={{ duration: DURACION, ease: [0.3, 0.7, 0.35, 1] }}
                onAnimationComplete={onDone}
                style={{ position: 'absolute', left: 0, top: 0, width: TAM, height: TAM }}
            >
                {/* Capa interna: arco parabólico (sube y vuelve a bajar) */}
                <motion.div
                    initial={{ y: 0 }}
                    animate={{ y: [0, -120, 0] }}
                    transition={{ duration: DURACION, times: [0, 0.45, 1], ease: 'easeInOut' }}
                    style={{ width: '100%', height: '100%' }}
                >
                    <div className="fly-item" style={{ backgroundColor: ic.fondo }}>
                        <span>{ic.emoji}</span>
                    </div>
                </motion.div>
            </motion.div>
        </div>
    );
}