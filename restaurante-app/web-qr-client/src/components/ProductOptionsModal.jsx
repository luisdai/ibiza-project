// ============================================================
//  components/ProductOptionsModal.jsx — personalización de producto
//  Misma lógica/opciones que la tablet (parrillas, cócteles y hooka,
//  más los grupos propios de cada producto), notas y cantidad. Las
//  bebidas ya no abren este recuadro (ver `utils/pedido.js`).
//  Se usa también para EDITAR un ítem ya agregado (initial/modo).
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { gruposDe } from '../utils/pedido';
import { formatear, convertir } from '../utils/moneda';

export default function ProductOptionsModal({
    abierto,
    producto,
    tipo,
    moneda,
    tasas,
    initial = null,
    cantidadInicial = 1,
    modo = 'agregar',
    onCerrar,
    onConfirmar,
}) {
    const [seleccion, setSeleccion] = useState({});
    const [notas, setNotas] = useState('');
    const [cantidad, setCantidad] = useState(1);

    // Los grupos propios del producto mandan; si no tiene, los del tipo de su
    // categoría. Es la misma decisión que toma MenuPage para saber si hay que
    // abrir este recuadro, así que no pueden discrepar.
    const grupos = useMemo(() => gruposDe(producto, tipo), [producto, tipo]);
    const precio = producto ? formatear(convertir(producto.precio_usd, moneda, tasas), moneda) : '';

    // Clave estable para reiniciar el formulario al abrir con otro producto/ítem
    const claveApertura = abierto
        ? `${producto?.id ?? ''}|${JSON.stringify(initial ?? null)}|${cantidadInicial}`
        : null;

    useEffect(() => {
        if (!abierto) return;
        const inicial = {};
        for (const g of gruposDe(producto, tipo)) {
            const previo = (initial?.modificadores ?? []).find((m) => m.nombre === g.nombre);
            inicial[g.nombre] = previo ? [...(previo.opciones ?? [])] : (g.multiple ? [] : [g.opciones[0]]);
        }
        setSeleccion(inicial);
        setNotas(initial?.notas ?? '');
        setCantidad(cantidadInicial > 0 ? cantidadInicial : 1);
    }, [claveApertura]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!abierto) return null;

    const alternar = (nombre, opcion, multiple) => {
        setSeleccion((prev) => {
            const actual = prev[nombre] ?? [];
            if (!multiple) return { ...prev, [nombre]: [opcion] };
            return {
                ...prev,
                [nombre]: actual.includes(opcion)
                    ? actual.filter((o) => o !== opcion)
                    : [...actual, opcion],
            };
        });
    };

    const confirmar = (e) => {
        if (!producto) return;
        const modificadores = grupos
            .map((g) => ({ nombre: g.nombre, opciones: seleccion[g.nombre] ?? [] }))
            .filter((g) => g.opciones.length > 0);
        // 4º argumento: origen (centro del botón) para la animación de vuelo al carrito
        const r = e?.currentTarget?.getBoundingClientRect?.();
        const desde = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        onConfirmar(producto, { modificadores, notas: notas.trim() }, cantidad, desde);
    };

    return (
        <div className="modal-fondo" onClick={onCerrar}>
            <div className="modal-sheet modal-entra" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
                <div className="modal-cabecera">
                    <div className="modal-titulos">
                        {modo === 'editar' ? <span className="modal-badge">Editando ítem</span> : null}
                        <h2 className="modal-titulo">{producto?.nombre ?? 'Personalizar producto'}</h2>
                        <span className="modal-precio">{precio}</span>
                    </div>
                    <button type="button" className="btn-cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button>
                </div>

                <div className="modal-cuerpo">
                    {grupos.map((g) => (
                        <div className="opcion-grupo" key={g.nombre}>
                            <h3 className="opcion-titulo">{g.nombre}</h3>
                            <p className="opcion-ayuda">{g.multiple ? 'Puedes elegir varias' : 'Elige una opción'}</p>
                            <div className="opcion-chips">
                                {g.opciones.map((op) => {
                                    const activa = (seleccion[g.nombre] ?? []).includes(op);
                                    return (
                                        <button
                                            key={op}
                                            type="button"
                                            className={`opcion-chip ${activa ? 'opcion-chip-activo' : ''}`}
                                            onClick={() => alternar(g.nombre, op, g.multiple)}
                                        >
                                            {op}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}

                    <div className="opcion-grupo">
                        <h3 className="opcion-titulo">Notas / Observaciones</h3>
                        <textarea
                            className="notas-input"
                            value={notas}
                            onChange={(e) => setNotas(e.target.value)}
                            maxLength={200}
                            rows={3}
                            placeholder="Ej. Salsa aparte, sin sal, bien caliente…"
                        />
                    </div>

                    <div className="cantidad-fila">
                        <span className="cantidad-label">Cantidad</span>
                        <div className="stepper">
                            <button type="button" className="btn-accion" onClick={() => setCantidad((c) => Math.max(1, c - 1))} aria-label="Disminuir">−</button>
                            <span className="cantidad">{cantidad}</span>
                            <button type="button" className="btn-accion" onClick={() => setCantidad((c) => Math.min(20, c + 1))} aria-label="Aumentar">+</button>
                        </div>
                    </div>
                </div>

                <div className="modal-pie">
                    <button type="button" className="btn-secundario" onClick={onCerrar}>Cancelar</button>
                    <button type="button" className="btn-principal" onClick={confirmar}>
                        {modo === 'editar'
                            ? 'Guardar cambios'
                            : `Agregar ${cantidad > 1 ? `${cantidad} ` : ''}al pedido`}
                    </button>
                </div>
            </div>
        </div>
    );
}
