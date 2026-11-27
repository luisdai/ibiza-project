// ============================================================
//  components/CartDrawer.jsx — pedido actual minimalista
//  Barra flotante OSCURA estilo iOS en la parte inferior
//  ("Ver Pedido • $18.93") que se despliega hacia arriba en un
//  panel con la lista, controles, edición de detalles, desglose
//  y envío a cocina. Animaciones 100% CSS → compatibles con
//  cualquier navegador móvil, sin `useNativeDriver`.
// ============================================================
import { formatear, convertir } from '../utils/moneda';
import { iconoProducto } from '../utils/pedido';

export default function CartDrawer({
    abierto, items, conteo, totalUsd, moneda, tasas, mesa,
    enviando, error, onCerrar, onRestar, onSumar, onQuitar, onEditar, onEnviar,
}) {
    const total = formatear(convertir(totalUsd, moneda, tasas), moneda);

    return (
        <>
            {/* ── Panel desplegable (la barra colapsada es FloatingCartBar) ── */}
            <div className={`drawer-fondo ${abierto ? 'drawer-fondo-visible' : ''}`} onClick={onCerrar} aria-hidden={!abierto}>
                <div className={`drawer ${abierto ? 'drawer-visible' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
                    <div className="drawer-cabecera">
                        <div>
                            <h2>Resumen de la Orden</h2>
                            <p className="drawer-sub">
                                {mesa?.numero ? `Mesa ${mesa.numero} · ` : ''}
                                {conteo} ítem{conteo === 1 ? '' : 's'}
                            </p>
                        </div>
                        <div className="drawer-botones">
                            <button type="button" className="btn-cerrar" onClick={onCerrar} aria-label="Minimizar">–</button>
                            <button type="button" className="btn-cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button>
                        </div>
                    </div>

                    <div className="drawer-items">
                        {items.length === 0 ? (
                            <p className="drawer-vacio">Tu pedido está vacío.</p>
                        ) : (
                            items.map((it) => {
                                const ic = iconoProducto(it.producto.nombre);
                                const editable = !!it.tipo;
                                return (
                                    <div className="drawer-item" key={it.clave}>
                                        <span className="drawer-item-icono" style={{ backgroundColor: ic.fondo }}>{ic.emoji}</span>
                                        <div
                                            className="drawer-item-info"
                                            onClick={editable ? () => onEditar(it) : undefined}
                                            role={editable ? 'button' : undefined}
                                            tabIndex={editable ? 0 : -1}
                                        >
                                            <span className="drawer-item-nombre">{it.producto.nombre}</span>
                                            {it.modificadores?.length > 0 ? (
                                                <span className="drawer-item-mods">
                                                    {it.modificadores.map((g) => `${g.nombre}: ${(g.opciones ?? []).join(', ')}`).join(' · ')}
                                                </span>
                                            ) : null}
                                            {it.notas ? <span className="drawer-item-notas">📝 {it.notas}</span> : null}
                                            {editable ? <span className="drawer-item-editar">✏️ Editar detalles</span> : null}
                                            <span className="drawer-item-precio">
                                                {formatear(convertir(it.producto.precio_usd, moneda, tasas), moneda)} c/u
                                            </span>
                                        </div>
                                        <div className="drawer-item-controles">
                                            <button type="button" className="btn-accion" onClick={() => onRestar(it.clave)} aria-label="Restar">−</button>
                                            <span className="cantidad">{it.cantidad}</span>
                                            <button type="button" className="btn-accion" onClick={() => onSumar(it)} aria-label="Sumar">+</button>
                                            <button type="button" className="btn-accion btn-quitar" onClick={() => onQuitar(it.clave)} aria-label="Eliminar">🗑</button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {error ? <p className="error">{error}</p> : null}

                    <div className="drawer-desglose">
                        <div className="desglose-fila">
                            <span>Subtotal</span>
                            <strong>{total}</strong>
                        </div>
                        <div className="desglose-fila desglose-total">
                            <span>Total</span>
                            <strong>{total}</strong>
                        </div>
                    </div>

                    <button
                        type="button"
                        className="btn-enviar"
                        disabled={items.length === 0 || enviando}
                        onClick={onEnviar}
                    >
                        {enviando ? 'Enviando…' : '✓ Confirmar / Enviar a Cocina'}
                    </button>
                </div>
            </div>
        </>
    );
}