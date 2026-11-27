// ============================================================
//  pages/MenuPage.jsx — menú digital del cliente (QR)
//  Experiencia rediseñada estilo app de food delivery:
//   · Header compacto con buscador, categorías, favoritos y carrito.
//   · Grid de tarjetas que se tocan para ver el detalle (sin botones
//     encima de la foto) y "flying to cart" hacia el carrito.
//   · Drawer del pedido.
//   · Detalle de producto (bottom sheet) con etiquetas animadas.
//
//  La barra flotante de abajo se quitó: tapaba la última fila del menú.
//  El acceso al pedido vive ahora en la cabecera (`.btn-carrito`).
// ============================================================
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, Heart, ShoppingBag } from 'lucide-react';
import { api } from '../services/api';
import { cargarMenu, escucharMenu } from '../services/menuCliente';
import { NOMBRE_RESTAURANTE } from '../config';
import { formatear, convertir } from '../utils/moneda';
import { tipoConfiguracion, requiereOpciones, construirNotas } from '../utils/pedido';
import { etiquetaMesa, identificacionPedido } from '../utils/mesaQr';
import { useSesion } from '../store/sesion';
import { useCarrito } from '../hooks/useCarrito';
import ProductCard from '../components/ProductCard';
import CartDrawer from '../components/CartDrawer';
import ProductOptionsModal from '../components/ProductOptionsModal';
import ProductDetailModal from '../components/ProductDetailModal';
import FlyingItemAnimation from '../components/FlyingItemAnimation';

const MONEDA_INICIAL = 'COP';

const springChips = { type: 'spring', stiffness: 500, damping: 35 };

export default function MenuPage() {
    const { mesa, qr, cliente } = useSesion();

    const [categorias, setCategorias] = useState([]);
    const [catActiva, setCatActiva] = useState(null);
    const [tasas, setTasas] = useState([]);
    // El cliente siempre ve los precios en la moneda base (USD):
    // sin selector de divisas en la interfaz.
    const moneda = MONEDA_INICIAL;
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(null);
    const [drawer, setDrawer] = useState(false);
    const [enviando, setEnviando] = useState(false);
    const [modal, setModal] = useState(null);       // personalización (opciones)
    const [detalle, setDetalle] = useState(null);   // bottom sheet de producto
    const [enviado, setEnviado] = useState(null);
    const [busqueda, setBusqueda] = useState('');
    const [soloFavoritos, setSoloFavoritos] = useState(false);
    const [vuelo, setVuelo] = useState(null);       // miniatura volando al carrito

    // Favoritos (persistidos en localStorage)
    const [favoritos, setFavoritos] = useState(() => {
        try {
            const guardado = JSON.parse(localStorage.getItem('qr-favoritos') || '[]');
            return new Set(Array.isArray(guardado) ? guardado : []);
        } catch {
            return new Set();
        }
    });

    const { items, agregar, restar, quitar, reemplazar, limpiar, cantidadTotal, totalUsd } = useCarrito();
    const refCarrito = useRef(null);

    // Cantidad acumulada por producto (sumando sus variantes personalizadas)
    const cantidadDe = (id) =>
        items.filter((it) => it.producto.id === id).reduce((acc, it) => acc + it.cantidad, 0);

    // El menú ya no se pide a mano al backend: `services/menuCliente.js`
    // decide la fuente (Cloud Firestore primero, backend local de respaldo)
    // y aquí sólo se aplica el resultado.
    const aplicarMenu = (data) => {
        const lista = data?.categorias ?? [];
        setCategorias(lista);
        setTasas(data?.tasas ?? []);
        // Se conserva la categoría elegida si sigue existiendo (un cambio
        // en el menú no debe devolver al cliente al principio).
        setCatActiva((c) => (c != null && lista.some((x) => x.id === c) ? c : (lista[0]?.id ?? null)));
    };

    useEffect(() => {
        let activo = true;

        cargarMenu()
            .then((data) => {
                if (!activo) return;
                aplicarMenu(data);
                setError(null);
            })
            .catch((e) => { if (activo) setError(e.message); })
            .finally(() => { if (activo) setCargando(false); });

        // Tiempo real: si el dueño cambia un precio en la tablet, el menú
        // abierto se actualiza sin recargar. Un fallo del listener no borra
        // lo ya pintado (el menú del backend local no se puede «escuchar»).
        const desuscribir = escucharMenu(
            (data) => { if (activo) aplicarMenu(data); },
            () => {}
        );

        return () => { activo = false; desuscribir?.(); };
    }, []);

    const catActual = categorias.find((c) => c.id === catActiva);
    const tipo = tipoConfiguracion(catActual?.nombre);
    const productos = useMemo(() => catActual?.productos ?? [], [catActual]);

    // Filtro por búsqueda y/o favoritos
    const filtrados = useMemo(() => {
        const q = busqueda.trim().toLowerCase();
        return productos.filter((p) => {
            const coincideBusqueda =
                !q || `${p.nombre} ${p.descripcion ?? ''}`.toLowerCase().includes(q);
            const coincideFavorito = !soloFavoritos || favoritos.has(p.id);
            return coincideBusqueda && coincideFavorito;
        });
    }, [productos, busqueda, soloFavoritos, favoritos]);

    const alternarFavorito = (id) => {
        setFavoritos((prev) => {
            const nuevo = new Set(prev);
            if (nuevo.has(id)) nuevo.delete(id);
            else nuevo.add(id);
            try {
                localStorage.setItem('qr-favoritos', JSON.stringify([...nuevo]));
            } catch { /* sin almacenamiento disponible */ }
            return nuevo;
        });
    };

    // ─── Animación "flying to cart" ──────────────────────────
    // El destino es el botón del carrito de la cabecera (antes era la barra
    // flotante inferior). Si todavía no está montado, cae al borde superior.
    const volar = (producto, desde) => {
        if (!desde) return;
        const centro = refCarrito.current
            ? (() => {
                  const r = refCarrito.current.getBoundingClientRect();
                  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
              })()
            : { x: window.innerWidth - 40, y: 40 };
        setVuelo({ id: Date.now(), producto, desde, hasta: centro });
    };

    // Botón + : si el producto pide personalización (por su categoría o por
    // sus propios grupos) abre el modal; si no —una bebida, una picada—
    // agrega directo y dispara el vuelo al carrito.
    const alAgregar = (producto, desde = null) => {
        if (requiereOpciones(producto, tipo)) {
            setDetalle(null);
            setModal({ producto, tipo, initial: null, cantidadInicial: 1, modo: 'agregar' });
            return;
        }
        agregar(producto);
        volar(producto, desde);
    };

    // Editar modificadores/notas de un ítem ya agregado
    const alEditar = (item) => {
        if (!item?.tipo) return;
        setModal({
            producto: item.producto,
            tipo: item.tipo,
            initial: { modificadores: item.modificadores, notas: item.notas },
            cantidadInicial: item.cantidad,
            modo: 'editar',
            claveVieja: item.clave,
        });
    };

    const alConfirmarModal = (producto, opciones, cantidad, desde = null) => {
        const opcionesConTipo = { ...opciones, tipo: modal?.tipo ?? null };
        if (modal?.modo === 'editar' && modal.claveVieja) {
            reemplazar(modal.claveVieja, producto, opcionesConTipo, cantidad);
        } else {
            agregar(producto, opcionesConTipo, cantidad);
            volar(producto, desde);
        }
        setModal(null);
    };

    const enviarPedido = async () => {
        if (items.length === 0 || enviando) return;
        setEnviando(true);
        setError(null);
        try {
            const payload = {
                // La mesa viene fijada por el QR. `identificacionPedido` manda
                // `mesa_id` cuando el servidor la confirmó y `numero` cuando
                // la mesa es provisional (servidor caído): así el pedido
                // llega aunque `mesa_id` no se conozca todavía.
                ...identificacionPedido(mesa, qr.token),
                items: items.map((it) => {
                    const notas = construirNotas(it);
                    return notas
                        ? { producto_id: it.producto.id, cantidad: it.cantidad, notas }
                        : { producto_id: it.producto.id, cantidad: it.cantidad };
                }),
            };
            const nombre = cliente.trim();
            if (nombre) payload.cliente = nombre;

            const res = await api.post('/autopedido/comanda', payload);
            setEnviado({ orden: res.orden, cantidad: items.length, totalUsd });
            limpiar();
            setDrawer(false);
        } catch (e) {
            setError(e.message);
        } finally {
            setEnviando(false);
        }
    };

    // ─── Confirmación del pedido ──────────────────────────────
    if (enviado) {
        const nombre = cliente.trim();
        return (
            <div className="exito">
                <div className="exito-icono anim-pop">✅</div>
                <h1 className="anim-fadeUp">¡Pedido enviado!</h1>
                <p className="exito-mesa">Mesa {enviado.orden.mesa_numero}</p>
                {nombre ? <p className="exito-cliente anim-fadeUp">¡Gracias, {nombre}!</p> : null}
                <p className="exito-detalle">
                    {enviado.cantidad} ítem(s) · <strong>{formatear(convertir(enviado.totalUsd, moneda, tasas), moneda)}</strong>
                </p>
                <p className="exito-nota">Un mesero te llevará tu pedido en un momento. ¡Gracias!</p>
                <button type="button" className="btn-secundario" onClick={() => setEnviado(null)}>
                    Pedir algo más
                </button>
            </div>
        );
    }

    // ─── Menú digital ─────────────────────────────────────────
    return (
        <div className="app menu-entra">
            <header className="menu-cabecera">
                <div className="menu-cabecera-fila">
                    <div>
                        <h1>{NOMBRE_RESTAURANTE}</h1>
                        <p className="menu-cabecera-mesa">
                            {cargando ? 'Cargando…' : etiquetaMesa(mesa)}
                        </p>
                    </div>
                    <div className="menu-cabecera-acciones">
                        <button
                            type="button"
                            className={`btn-corazon ${soloFavoritos ? 'btn-corazon-activo' : ''}`}
                            onClick={() => setSoloFavoritos((v) => !v)}
                            aria-label={soloFavoritos ? 'Mostrar todo el menú' : 'Mostrar solo favoritos'}
                        >
                            <Heart size={20} fill={soloFavoritos ? 'currentColor' : 'none'} />
                        </button>

                        {/* Acceso al pedido: reemplaza a la barra flotante de abajo */}
                        <motion.button
                            ref={refCarrito}
                            type="button"
                            className={`btn-carrito ${cantidadTotal > 0 ? 'btn-carrito-lleno' : ''}`}
                            onClick={() => setDrawer(true)}
                            whileTap={{ scale: 0.9 }}
                            aria-label={cantidadTotal > 0
                                ? `Ver mi pedido: ${cantidadTotal} ítem(s)`
                                : 'Ver mi pedido'}
                        >
                            <ShoppingBag size={20} />
                            {cantidadTotal > 0 ? (
                                <motion.span
                                    className="btn-carrito-badge"
                                    initial={{ scale: 0.4, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    aria-hidden="true"
                                >
                                    {cantidadTotal}
                                </motion.span>
                            ) : null}
                        </motion.button>
                    </div>
                </div>

                <div className="menu-buscar">
                    <Search size={17} aria-hidden="true" />
                    <input
                        type="search"
                        value={busqueda}
                        onChange={(e) => setBusqueda(e.target.value)}
                        placeholder="Buscar en el menú…"
                        enterKeyHint="search"
                        aria-label="Buscar en el menú"
                    />
                </div>

                <nav className="menu-chips" aria-label="Categorías del menú">
                    {categorias.map((c) => {
                        const activa = catActiva === c.id;
                        return (
                            <button
                                key={c.id}
                                type="button"
                                className={`chip-tab ${activa ? 'chip-tab-activo' : ''}`}
                                onClick={() => setCatActiva(c.id)}
                            >
                                {activa ? (
                                    <motion.span
                                        layoutId="chip-pill"
                                        className="chip-pill"
                                        transition={springChips}
                                    />
                                ) : null}
                                <span className="chip-texto">{c.nombre}</span>
                            </button>
                        );
                    })}
                </nav>
            </header>

            {error && !drawer ? (
                <div className="error-caja">
                    <p className="error">{error}</p>
                </div>
            ) : null}

            <main className="productos-grid" id="menu-productos">
                {cargando ? (
                    <p className="cargando">Cargando el menú…</p>
                ) : filtrados.length === 0 ? (
                    <p className="cargando">
                        {busqueda || soloFavoritos
                            ? 'No hay productos que coincidan.'
                            : 'No hay productos en esta categoría.'}
                    </p>
                ) : (
                    <AnimatePresence initial={false}>
                        {filtrados.map((p) => (
                            <ProductCard
                                key={p.id}
                                producto={p}
                                moneda={moneda}
                                tasas={tasas}
                                cantidad={cantidadDe(p.id)}
                                favorito={favoritos.has(p.id)}
                                onAlternarFavorito={alternarFavorito}
                                onAbrirDetalle={setDetalle}
                            />
                        ))}
                    </AnimatePresence>
                )}
            </main>

            <CartDrawer
                abierto={drawer}
                items={items}
                conteo={cantidadTotal}
                totalUsd={totalUsd}
                moneda={moneda}
                tasas={tasas}
                mesa={mesa}
                enviando={enviando}
                error={error}
                onCerrar={() => setDrawer(false)}
                onRestar={restar}
                onSumar={(it) => agregar(it.producto, { modificadores: it.modificadores, notas: it.notas, tipo: it.tipo })}
                onQuitar={quitar}
                onEditar={alEditar}
                onEnviar={enviarPedido}
            />

            <ProductDetailModal
                abierto={detalle != null}
                producto={detalle}
                moneda={moneda}
                tasas={tasas}
                onCerrar={() => setDetalle(null)}
                onAgregar={alAgregar}
            />

            <ProductOptionsModal
                abierto={modal != null}
                producto={modal?.producto ?? null}
                tipo={modal?.tipo ?? null}
                moneda={moneda}
                tasas={tasas}
                initial={modal?.initial ?? null}
                cantidadInicial={modal?.cantidadInicial ?? 1}
                modo={modal?.modo ?? 'agregar'}
                onCerrar={() => setModal(null)}
                onConfirmar={alConfirmarModal}
            />

            {vuelo ? (
                <FlyingItemAnimation
                    key={vuelo.id}
                    vuelo={vuelo}
                    onDone={() => setVuelo(null)}
                />
            ) : null}
        </div>
    );
}