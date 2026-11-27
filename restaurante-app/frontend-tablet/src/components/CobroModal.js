// ============================================================
//  components/CobroModal.js — Cobro por abonos en varias monedas.
//  Muestra el saldo pendiente, permite abonar una parte (bolívares,
//  pesos o dólares) y cerrar la cuenta con el pago que la cubra.
//  También permite cancelar la cuenta y liberar la mesa.
//
//  CANCELAR NO IMPRIME NADA. Al cancelar, la cuenta se borra y la mesa
//  queda libre: el cliente no pagó, así que no hay factura que darle. El
//  único papel que sale de aquí es el del cobro confirmado, y lo dispara
//  TablesScreen (ver alPagar → FacturaModal). La cuenta del cliente (para
//  saber cuánto lleva pedido) se pide desde el mapa de mesas, no al
//  cancelar: ver `armarCuenta` en utils/factura.js.
//
//  MODIFICAR UNA LÍNEA (restarle unidades a un «x2» o quitarla entera porque
//  «este plato no lo pedimos») se hace tocando el producto en la lista: abre
//  un panel con las dos opciones. Es una modificación de la cuenta, así que
//  un mesero necesita el PIN del administrador, igual que para cancelarla.
//  El total lo recalcula el servidor y la cuenta sigue abierta aunque se
//  quede sin ítems.
// ============================================================
import React, { useMemo, useState } from 'react';
import { Modal, View, Text, Pressable, TextInput, ScrollView, ActivityIndicator } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { useAuthStore } from '../store/useAuthStore';
import AutorizacionAdminModal from './AutorizacionAdminModal';
import { formatear, convertir, aBase, aUsd, deBase, redondear, MONEDA_BASE } from '../utils/moneda';
import { conImportes } from '../utils/personas.mjs';
import { agruparPorPersona } from '../utils/documentoTicket.mjs';
import { FUENTE, COLOR } from '../theme';

// Monedas disponibles
const MONEDAS = ['USD', 'COP', 'VES'];

// Tolerancia de medio centavo (igual que el backend): el redondeo no
// debe obligar a teclear un monto mayor al saldo.
const TOLERANCIA = 0.005;

export default function CobroModal({
    visible,
    onClose,
    orden,
    onPagado,
    onParcial,
    onAgregarItems,
    onCancelado,
    // La cuenta cambió (se quitó un ítem): el padre refresca lo que muestra.
    onOrdenActualizada,
}) {
    const { moneda, tasasMap, setMoneda } = useAppStore();
    const usuario = useAuthStore((s) => s.usuario);
    // El mesero NO puede modificar/cancelar una cuenta sin el PIN del
    // administrador; el admin lo hace directo.
    const esAdmin = usuario?.rol === 'admin';
    const [monto, setMonto] = useState('');
    const [cargando, setCargando] = useState(false);
    const [error, setError] = useState(null);
    const [cuenta, setCuenta] = useState(null);
    // Comensal cuya parte se está cobrando (para dividir la cuenta)
    const [personaSel, setPersonaSel] = useState(null);
    // Confirmación de cancelación en línea: Alert.alert no existe en la
    // versión web (react-native-web la implementa vacía), así que la
    // confirmación vive dentro del propio modal y funciona igual en
    // navegador y en la APK.
    const [confirmandoCancelar, setConfirmandoCancelar] = useState(false);
    // PIN del administrador para autorizar la cancelación (meseros)
    const [pidiendoPin, setPidiendoPin] = useState(false);
    // Línea cuya modificación se está autorizando ({ item, unidades })
    const [pidiendoPinItem, setPidiendoPinItem] = useState(null);
    // Línea que se está modificando en el panel de abajo
    const [itemAQuitar, setItemAQuitar] = useState(null);

    // Reinicia el estado cada vez que se abre el modal
    React.useEffect(() => {
        if (visible) {
            setMonto('');
            setError(null);
            setCargando(false);
            setConfirmandoCancelar(false);
            setPidiendoPin(false);
            setPidiendoPinItem(null);
            setItemAQuitar(null);
            setPersonaSel(null);
            setCuenta(orden?.cuenta || null);
        }
    }, [visible, orden?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const totalUsd = orden?.totales?.total_usd ?? 0;
    // Importe de la cuenta en pesos (la moneda del negocio)
    const totalCop = orden?.totales?.total_cop ?? null;
    const pagadoUsd = cuenta?.pagado_usd ?? 0;
    const saldoUsd = cuenta ? cuenta.saldo_usd : totalUsd;
    const saldoCop = cuenta?.saldo_cop ?? null;
    const abonos = cuenta?.abonos || [];
    const reparto = cuenta?.reparto || null;
    // Nombre de cada comensal (índice 0 = persona 1): la cuenta dice
    // «Miguel» donde no hay nombre dice «Persona 2».
    const nombres = orden?.nombres ?? null;
    const nombreDePersona = (n) => nombres?.[n - 1] || `Persona ${n}`;

    // Muestra un importe en la moneda activa a partir de su valor en pesos
    // (exacto). Si no hay importe en pesos, se cae a la conversión del dólar.
    const enMoneda = (montoCop, montoUsd) => {
        const enBase = montoCop != null ? deBase(montoCop, moneda, tasasMap) : null;
        return enBase != null ? enBase : convertir(montoUsd, moneda, tasasMap);
    };

    const totalEnMoneda = enMoneda(totalCop, totalUsd);

    // Saldo pendiente expresado en la moneda seleccionada. En pesos manda el
    // saldo exacto de la cuenta (el servidor ya lo entrega en pesos), así el
    // cajero teclea lo que ve y la cuenta cierra sin centavos colgando.
    const saldoEnMoneda = useMemo(
        () => {
            if (moneda === MONEDA_BASE && saldoCop != null) return saldoCop;
            const delServidor = cuenta?.saldo_por_moneda?.[moneda];
            if (delServidor != null) return delServidor;
            return convertir(saldoUsd, moneda, tasasMap);
        },
        [cuenta?.saldo_por_moneda, moneda, saldoCop, saldoUsd, tasasMap]
    );

    const montoNum = Number.parseFloat(String(monto).replace(',', '.'));
    const montoValido = Number.isFinite(montoNum) && montoNum > 0;
    const cubre = montoValido && saldoEnMoneda != null && montoNum + TOLERANCIA >= saldoEnMoneda;
    const vuelto = cubre ? redondear(montoNum - saldoEnMoneda) : 0;
    const faltante = montoValido && saldoEnMoneda != null && !cubre
        ? redondear(saldoEnMoneda - montoNum)
        : null;

    // Lo que este pago abonaría a la cuenta (en USD, para la vista)
    const abonoUsd = !montoValido
        ? 0
        : cubre
            ? saldoUsd
            : (aUsd(montoNum, moneda, tasasMap) ?? 0);
    // …y en pesos, que es la moneda de la cuenta
    const saldoBaseCop = saldoCop ?? aBase(saldoUsd, 'USD', tasasMap) ?? 0;
    const abonoBaseCop = !montoValido
        ? 0
        : cubre
            ? saldoBaseCop
            : (aBase(montoNum, moneda, tasasMap) ?? 0);
    const restanteBaseCop = Math.max(redondear(saldoBaseCop - abonoBaseCop, 0), 0);

    const puedeConfirmar =
        montoValido && saldoEnMoneda != null && (cubre || abonoUsd > 0) && !cargando;

    const pagoExacto = () => setMonto(saldoEnMoneda != null ? String(saldoEnMoneda) : '');

    // Al tocar una persona se precarga lo que le toca pagar en la moneda
    // activa y la lista de productos pasa a mostrar SÓLO lo suyo. Volver a
    // tocar a la misma persona quita el filtro: se ven otra vez todos los
    // productos de la cuenta (con cada comensal en su bloque).
    const elegirPersona = (p) => {
        if (p.pagada) return;
        if (personaSel === p.persona) {
            setPersonaSel(null);
            setMonto('');
            return;
        }
        setPersonaSel(p.persona);
        // El pendiente en pesos (si viene) es exacto; si no, se convierte.
        const montoPersona = enMoneda(p.pendiente_cop, p.pendiente_usd);
        if (montoPersona != null) setMonto(String(montoPersona));
    };

    const confirmar = async () => {
        if (!puedeConfirmar) return;
        setCargando(true);
        setError(null);
        try {
            const { data } = await api.post(`/ordenes/${orden.id}/pagar`, {
                moneda,
                monto_recibido: montoNum,
                parcial: !cubre,
                persona: personaSel,
            });
            // Si el pago cubrió el saldo, la cuenta quedó cerrada
            if (data.orden_estado === 'pagada' || (data.cuenta?.saldo_usd ?? 0) <= 0) {
                onPagado(data);
                return;
            }
            // Abono parcial: se queda en el modal con el nuevo saldo
            setCuenta(data.cuenta);
            setMonto('');
            setPersonaSel(null);
            if (onParcial) onParcial(data);
        } catch (e) {
            setError(mensajeError(e));
        } finally {
            setCargando(false);
        }
    };

    // `autorizacion` es el token que devuelve el PIN del administrador.
    // El backend exige admin o ese token para cancelar una cuenta.
    const cancelarOrden = async (autorizacion) => {
        setCargando(true);
        setError(null);
        try {
            const config = autorizacion
                ? { headers: { 'X-Autorizacion': autorizacion } }
                : undefined;
            await api.post(`/ordenes/${orden.id}/cancelar`, {}, config);

            // A propósito NO se arma ni se imprime ningún documento: la
            // cuenta se canceló sin cobrar, así que el cliente no lleva
            // papel (antes salía una «factura» de algo que nadie pagó).
            // `onCancelado` sólo refresca el mapa de mesas.
            if (onCancelado) onCancelado();
        } catch (e) {
            setError(mensajeError(e));
            setConfirmandoCancelar(false);
            setCargando(false);
        }
    };

    const confirmarCancelar = () => {
        if (cargando) return;
        // Sin PIN del administrador, un mesero no puede modificar la cuenta.
        if (!esAdmin) {
            setPidiendoPin(true);
            return;
        }
        return cancelarOrden();
    };

    const alAutorizar = (autorizacion) => {
        setPidiendoPin(false);
        cancelarOrden(autorizacion);
    };

    // ─── Modificar una línea: restar unidades o quitarla ────
    // Es UNA sola operación para el servidor: «quitar N unidades de esta
    // línea» (sin cantidad, sale entera; con cantidad=1, un «x2» baja a
    // «x1»). El servidor devuelve la cuenta entera ya recalculada (total,
    // saldo y reparto), así que aquí no se resta nada a mano, y el
    // inventario que esa línea había descontado vuelve solo. `autorizacion`
    // es el token del PIN del administrador cuando quien modifica es un
    // mesero.
    const quitarDeCuenta = async (item, unidades, autorizacion) => {
        if (cargando) return;
        setCargando(true);
        setError(null);
        try {
            const { data } = await api.delete(`/ordenes/${orden.id}/items/${item.id}`, {
                params: { cantidad: unidades },
                ...(autorizacion ? { headers: { 'X-Autorizacion': autorizacion } } : {}),
            });

            setCuenta(data.orden?.cuenta ?? null);
            setItemAQuitar(null);
            // El monto tecleado y el comensal elegido eran para el total
            // viejo: con la cuenta más chica ya no significan lo mismo.
            setMonto('');
            setPersonaSel(null);
            if (onOrdenActualizada) onOrdenActualizada(data.orden);
        } catch (e) {
            setError(mensajeError(e));
            setItemAQuitar(null);
        } finally {
            setCargando(false);
        }
    };

    // Se tocó «restar» o «quitar»: el administrador lo hace directo, el
    // mesero pasa por el PIN del administrador.
    const pedirQuitar = (item, unidades) => {
        if (cargando) return;
        if (!esAdmin) {
            setPidiendoPinItem({ item, unidades });
            setItemAQuitar(null);
            return;
        }
        return quitarDeCuenta(item, unidades);
    };

    const alAutorizarQuitar = (autorizacion) => {
        const pendiente = pidiendoPinItem;
        setPidiendoPinItem(null);
        if (pendiente) quitarDeCuenta(pendiente.item, pendiente.unidades, autorizacion);
    };

    const nombreDeItem = (item) => item?.nombre_producto || item?.nombre || 'producto';

    // Lo que va a quedar en la cuenta con esa opción (en la moneda activa),
    // para que el cajero lo vea ANTES de tocar: el total de verdad lo
    // manda el servidor al confirmar.
    const totalSiRestan = (item, unidades) => {
        if (!item) return null;
        const linea = item.cantidad ?? 1;
        const unitCop = item.precio_unitario_cop
            ?? (linea ? (item.subtotal_cop ?? 0) / linea : null);
        const unitUsd = item.precio_unitario_usd
            ?? (linea ? (item.subtotal_usd ?? 0) / linea : 0);
        return redondear(Math.max(totalEnMoneda - enMoneda(unitCop * unidades, unitUsd * unidades), 0));
    };

    // Cómo se nombra la acción que está esperando el PIN: restar una unidad
    // o sacar la línea entera.
    const accionDeQuitar = ({ item, unidades }) => (unidades >= (item?.cantidad ?? 1)
        ? `Quitar «${nombreDeItem(item)}»`
        : `Restar ${unidades} unidad de «${nombreDeItem(item)}»`);

    // Los productos de la orden, con el importe de cada uno ya resuelto
    // (los ítems guardados traen subtotal; los del carrito, sólo el unitario).
    const items = conImportes(orden?.items || orden?.detalles || []);

    // Los productos POR COMENSAL: al abrir se ven todos, cada comensal en su
    // bloque con su subtotal («Miguel», «Persona 2», «Compartido»); si se
    // toca a alguien en los chips, sólo se ve la cuenta de esa persona.
    const gruposProductos = agruparPorPersona(items, orden?.nombres ?? null).filter(
        (g) => personaSel == null || g.persona === personaSel
    );
    // ¿Hay que titular los bloques? Sí cuando la cuenta se dividió por
    // comensales; con una cuenta de toda la mesa (sin personas) la lista va
    // corrida, como siempre.
    const repartido = personaSel != null || items.some((it) => it.persona != null);
    const tituloGrupo = (g) => (g.compartido ? 'Compartido' : nombreDePersona(g.persona));

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.fondo}>
                <View style={styles.contenedor}>
                    {/* Cabecera */}
                    <View style={styles.cabecera}>
                        <View>
                            <Text style={styles.titulo}>Cobrar mesa {orden?.mesa_numero}</Text>
                            <Text style={styles.subtitulo}>Cuenta #{orden?.id}</Text>
                        </View>
                        <Pressable onPress={onClose} style={styles.cerrar} accessibilityLabel="Cerrar">
                            <MaterialCommunityIcons name="close" size={28} color={COLOR.texto} />
                        </Pressable>
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false}>
                        {/* Resumen de la cuenta: abonado y saldo pendiente.
                            El TOTAL no se repite aquí: lo que el cajero
                            necesita de un vistazo es cuánto FALTA, y el
                            total ya se ve en el desglose de productos. */}
                        <View style={styles.resumenCaja}>
                            {pagadoUsd > 0 ? (
                                <View style={styles.resumenFila}>
                                    <Text style={styles.resumenLabel}>Ya abonado</Text>
                                    <Text style={[styles.resumenValor, styles.resumenAbonado]}>
                                        − {formatear(enMoneda(cuenta?.pagado_cop, pagadoUsd), moneda)}
                                    </Text>
                                </View>
                            ) : null}
                            <View style={[styles.resumenFila, styles.resumenSaldoFila]}>
                                <Text style={styles.resumenSaldoLabel}>Saldo pendiente</Text>
                                <Text style={styles.resumenSaldoValor}>
                                    {saldoEnMoneda == null ? '—' : formatear(saldoEnMoneda, moneda)}
                                </Text>
                            </View>
                        </View>

                        {/* División de la cuenta entre los comensales */}
                        {reparto ? (
                            <>
                                <Text style={styles.label}>
                                    Dividir la cuenta · {reparto.personas} personas
                                    {reparto.por_cargo
                                        ? ' · por lo pedido'
                                        : ` · cuota ${formatear(reparto.cuota_usd, 'USD')}`}
                                </Text>
                                <View style={styles.personasGrid}>
                                    {reparto.por_persona.map((p) => (
                                        <Pressable
                                            key={p.persona}
                                            onPress={() => elegirPersona(p)}
                                            disabled={p.pagada}
                                            style={[
                                                styles.personaChip,
                                                p.pagada && styles.personaChipPagada,
                                                personaSel === p.persona && styles.personaChipActiva,
                                            ]}
                                            accessibilityLabel={`${nombreDePersona(p.persona)}, ${p.pagada ? 'pagada' : 'pendiente'}`}
                                        >
                                            <View style={styles.personaChipFila}>
                                                {p.pagada ? (
                                                    <MaterialCommunityIcons name="check-circle" size={16} color={COLOR.verde} />
                                                ) : (
                                                    <MaterialCommunityIcons name="account" size={16} color={COLOR.marcaAcento} />
                                                )}
                                                <Text style={[styles.personaChipTexto, p.pagada && styles.personaChipTextoPagada]} numberOfLines={1}>
                                                    {nombreDePersona(p.persona)}
                                                </Text>
                                            </View>
                                            <Text style={[styles.personaChipMonto, p.pagada && styles.personaChipTextoPagada]}>
                                                {p.pagada
                                                    ? 'pagada'
                                                    : formatear(convertir(p.pendiente_usd, moneda, tasasMap), moneda)}
                                            </Text>
                                        </Pressable>
                                    ))}
                                </View>
                                <Text style={styles.personasNota}>
                                    {reparto.pagadas} de {reparto.personas} pagaron. Toca a un comensal para cargar su
                                    parte y ver sólo sus productos (tócalo otra vez para ver todos).
                                </Text>
                            </>
                        ) : null}

                        {/* Abonos ya registrados */}
                        {abonos.length > 0 ? (
                            <>
                                <Text style={styles.label}>Abonos registrados</Text>
                                <View style={styles.itemsCaja}>
                                    {abonos.map((a) => (
                                        <View key={a.id} style={styles.itemFila}>
                                            <View style={styles.itemInfo}>
                                                <MaterialCommunityIcons
                                                    name="cash-check"
                                                    size={20}
                                                    color={COLOR.verde}
                                                />
                                                <Text style={styles.itemNombre}>
                                                    {a.persona ? `${nombreDePersona(a.persona)} · ` : ''}
                                                    {formatear(a.monto, a.moneda)} · {a.metodo}
                                                </Text>
                                            </View>
                                            <Text style={styles.abonoUsd}>≈ {formatear(a.monto_usd, 'USD')}</Text>
                                        </View>
                                    ))}
                                </View>
                            </>
                        ) : null}

                        {/* Selección de moneda (muestra lo que resta en cada una) */}
                        <Text style={styles.label}>Pagar en</Text>
                        <View style={styles.monedasGrid}>
                            {MONEDAS.map((m) => (
                                <Pressable
                                    key={m}
                                    style={[styles.monedaBtn, moneda === m && styles.monedaBtnActivo]}
                                    onPress={() => setMoneda(m)}
                                >
                                    <Text style={[styles.monedaBtnTexto, moneda === m && styles.monedaBtnTextoActivo]}>
                                        {m}
                                    </Text>
                                    <Text style={[styles.monedaBtnMonto, moneda === m && styles.monedaBtnMontoActivo]}>
                                        {formatear(
                                            cuenta?.saldo_por_moneda?.[m] ?? convertir(saldoUsd, m, tasasMap),
                                            m
                                        )}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>

                        {/* Productos pedidos: al abrir salen TODOS, cada
                            comensal en su bloque con su subtotal; si se toca
                            a alguien en los chips, sólo salen los suyos.
                            Tocar una línea (o su papelera) abre el panel para
                            restarle unidades o quitarla de la cuenta. */}
                        {items.length > 0 ? (
                            <>
                                <View style={styles.productosCabecera}>
                                    <Text style={[styles.label, styles.productosTitulo]}>
                                        {personaSel
                                            ? `Productos de ${nombreDePersona(personaSel)}`
                                            : 'Productos'}
                                    </Text>
                                    {personaSel ? (
                                        <Pressable
                                            onPress={() => setPersonaSel(null)}
                                            style={styles.verTodo}
                                            accessibilityLabel="Ver los productos de todos"
                                        >
                                            <MaterialCommunityIcons
                                                name="account-multiple"
                                                size={16}
                                                color="#0f766e"
                                            />
                                            <Text style={styles.verTodoTexto}>Ver todos</Text>
                                        </Pressable>
                                    ) : null}
                                </View>
                                <View style={styles.itemsCaja}>
                                    {gruposProductos.length === 0 ? (
                                        <Text style={styles.grupoVacio}>
                                            {nombreDePersona(personaSel)} no pidió productos propios:
                                            su parte se reparte entre los demás.
                                        </Text>
                                    ) : null}
                                    {gruposProductos.map((grupo) => (
                                        <View key={grupo.persona ?? 'compartido'} style={styles.grupoCaja}>
                                            {repartido ? (
                                                <View style={styles.grupoCabecera}>
                                                    <Text style={styles.grupoTitulo}>
                                                        {tituloGrupo(grupo)}
                                                    </Text>
                                                    <Text style={styles.grupoSubtotal}>
                                                        {formatear(
                                                            enMoneda(grupo.subtotal_cop, grupo.subtotal_usd),
                                                            moneda
                                                        )}
                                                    </Text>
                                                </View>
                                            ) : null}
                                            {grupo.items.map((item, idx) => {
                                                // El mismo producto puede estar pedido en dos
                                                // grupos («Persona 1» y «Compartido»): las
                                                // etiquetas llevan el grupo delante para que
                                                // cada línea se pueda nombrar sin ambigüedad.
                                                const quien = tituloGrupo(grupo);
                                                const contenido = (
                                                    <>
                                                        <View style={styles.itemInfo}>
                                                            <Text style={styles.itemCantidad}>x{item.cantidad}</Text>
                                                            <View style={styles.itemTextos}>
                                                                <Text style={styles.itemNombre}>
                                                                    {nombreDeItem(item)}
                                                                </Text>
                                                                {item.notas ? (
                                                                    <Text style={styles.itemNotas} numberOfLines={1}>
                                                                        📝 {item.notas}
                                                                    </Text>
                                                                ) : null}
                                                            </View>
                                                        </View>
                                                        <Text style={styles.itemPrecio}>
                                                            {formatear(
                                                                enMoneda(item.subtotal_cop, item.subtotal_usd),
                                                                moneda
                                                            )}
                                                        </Text>
                                                    </>
                                                );
                                                return (
                                                    <View key={item.id ?? idx} style={styles.itemFila}>
                                                        {/* La línea entera (y la papelera) abren el
                                                            mismo panel: restar unidades o quitarla. */}
                                                        <Pressable
                                                            onPress={() => setItemAQuitar(item)}
                                                            style={styles.itemToca}
                                                            accessibilityLabel={`Restar ${nombreDeItem(item)} de la cuenta (${quien})`}
                                                        >
                                                            {contenido}
                                                        </Pressable>
                                                        <Pressable
                                                            onPress={() => setItemAQuitar(item)}
                                                            style={styles.itemQuitar}
                                                            disabled={cargando}
                                                            accessibilityLabel={`Quitar ${nombreDeItem(item)} de la cuenta (${quien})`}
                                                        >
                                                            <MaterialCommunityIcons
                                                                name="trash-can-outline"
                                                                size={20}
                                                                color={COLOR.rojoAcento}
                                                            />
                                                        </Pressable>
                                                    </View>
                                                );
                                            })}
                                        </View>
                                    ))}
                                </View>
                            </>
                        ) : (
                            // Sin ítems la cuenta sigue abierta (por ejemplo si
                            // se acaba de quitar el último): se dice, para que
                            // no parezca que el modal se quedó a medias.
                            <Text style={styles.sinItems}>
                                La cuenta se quedó sin productos. Puedes agregar productos o cancelarla.
                            </Text>
                        )}

                        {/* Monto recibido */}
                        <Text style={styles.label}>
                            {personaSel
                                ? `Pago de ${nombreDePersona(personaSel)}`
                                : cubre ? 'Monto recibido' : 'Monto del abono'}
                        </Text>
                        <View style={styles.montoFila}>
                            <TextInput
                                style={styles.input}
                                value={monto}
                                onChangeText={setMonto}
                                keyboardType="decimal-pad"
                                placeholder="0.00"
                                placeholderTextColor={COLOR.grisClaro}
                                accessibilityLabel="Monto recibido"
                            />
                            <Pressable onPress={pagoExacto} style={styles.exacto}>
                                <Text style={styles.exactoTexto}>Exacto</Text>
                            </Pressable>
                        </View>

                        {/* Totales / vuelto / abono parcial */}
                        <View style={styles.vueltoCaja}>
                            <View style={styles.vueltoFila}>
                                <Text style={styles.vueltoLabel}>Saldo a cubrir</Text>
                                <Text style={styles.vueltoMonto}>
                                    {saldoEnMoneda == null ? '—' : formatear(saldoEnMoneda, moneda)}
                                </Text>
                            </View>
                            {cubre ? (
                                <View style={styles.vueltoFila}>
                                    <Text style={styles.vueltoLabel}>Vuelto</Text>
                                    <Text style={[styles.vueltoMonto, styles.vueltoOk]}>
                                        {formatear(vuelto, moneda)}
                                    </Text>
                                </View>
                            ) : (
                                <>
                                    <View style={styles.vueltoFila}>
                                        <Text style={styles.vueltoLabel}>Abono parcial</Text>
                                        <Text style={[styles.vueltoMonto, styles.vueltoAbono]}>
                                            {montoValido ? formatear(montoNum, moneda) : '—'}
                                        </Text>
                                    </View>
                                    <View style={styles.vueltoFila}>
                                        <Text style={styles.vueltoLabel}>Quedará pendiente</Text>
                                        <Text style={styles.vueltoMonto}>
                                            {montoValido
                                                ? `${formatear(restanteBaseCop, 'COP')} · ${formatear(deBase(restanteBaseCop, 'USD', tasasMap), 'USD')}`
                                                : '—'}
                                        </Text>
                                    </View>
                                    {faltante != null ? (
                                        <View style={styles.vueltoFila}>
                                            <Text style={styles.vueltoLabel}>Faltan</Text>
                                            <Text style={[styles.vueltoMonto, styles.vueltoMal]}>
                                                {formatear(faltante, moneda)}
                                            </Text>
                                        </View>
                                    ) : null}
                                </>
                            )}
                        </View>

                        {error ? <Text style={styles.error}>{error}</Text> : null}
                    </ScrollView>

                    {/* Modificar una línea: restar unidades o quitarla de la
                        cuenta (en línea, sin Alert: Alert.alert no existe en
                        el build web). */}
                    {itemAQuitar ? (
                        <View style={styles.panelItem}>
                            <Text style={styles.panelItemTitulo}>
                                Restar {nombreDeItem(itemAQuitar)} de la cuenta
                            </Text>
                            <Text style={styles.panelItemDetalle}>
                                La cuenta lleva x{itemAQuitar.cantidad} ·{' '}
                                {formatear(enMoneda(itemAQuitar.subtotal_cop, itemAQuitar.subtotal_usd), moneda)}.
                                Al restar se recalcula el total de la mesa.
                            </Text>
                            {!esAdmin && (
                                <View style={styles.avisoAdmin}>
                                    <MaterialCommunityIcons name="shield-key-outline" size={18} color={COLOR.marca} />
                                    <Text style={styles.avisoAdminTexto}>
                                        Para modificar la orden necesitas el PIN del administrador.
                                    </Text>
                                </View>
                            )}
                            <View style={styles.accionesItem}>
                                {itemAQuitar.cantidad > 1 ? (
                                    <Pressable
                                        onPress={() => pedirQuitar(itemAQuitar, 1)}
                                        style={styles.botonRestar}
                                        disabled={cargando}
                                        accessibilityLabel={`Restar una unidad de ${nombreDeItem(itemAQuitar)}`}
                                    >
                                        <View style={styles.botonItemFila}>
                                            <MaterialCommunityIcons name="minus-circle-outline" size={20} color="#0f766e" />
                                            <Text style={styles.botonRestarTexto}>Restar 1 unidad</Text>
                                        </View>
                                        <Text style={styles.botonItemNota}>
                                            Queda x{itemAQuitar.cantidad - 1} · cuenta{' '}
                                            {formatear(totalSiRestan(itemAQuitar, 1), moneda)}
                                        </Text>
                                    </Pressable>
                                ) : null}
                                <Pressable
                                    onPress={() => pedirQuitar(itemAQuitar, itemAQuitar.cantidad)}
                                    style={styles.botonQuitar}
                                    disabled={cargando}
                                    accessibilityLabel={`Quitar ${nombreDeItem(itemAQuitar)} de la cuenta`}
                                >
                                    {cargando ? (
                                        <ActivityIndicator color="#ffffff" />
                                    ) : (
                                        <>
                                            <View style={styles.botonItemFila}>
                                                <MaterialCommunityIcons name="trash-can-outline" size={20} color="#ffffff" />
                                                <Text style={styles.botonQuitarTexto}>
                                                    {itemAQuitar.cantidad > 1
                                                        ? `Quitar las ${itemAQuitar.cantidad} de la cuenta`
                                                        : 'Quitar de la cuenta'}
                                                </Text>
                                            </View>
                                            <Text style={styles.botonItemNotaClaro}>
                                                Cuenta {formatear(totalSiRestan(itemAQuitar, itemAQuitar.cantidad), moneda)}
                                            </Text>
                                        </>
                                    )}
                                </Pressable>
                                <Pressable
                                    onPress={() => setItemAQuitar(null)}
                                    style={styles.botonVolverItem}
                                    disabled={cargando}
                                >
                                    <Text style={styles.botonVolverItemTexto}>Volver</Text>
                                </Pressable>
                            </View>
                            {error ? <Text style={styles.error}>{error}</Text> : null}
                        </View>
                    ) : confirmandoCancelar ? (
                        <View style={styles.confirmarCaja}>
                            <Text style={styles.confirmarTitulo}>
                                ¿Cancelar la cuenta #{orden?.id} de la mesa {orden?.mesa_numero}?
                            </Text>
                            <Text style={styles.confirmarDetalle}>
                                La cuenta se elimina del mapa y la mesa queda libre.
                                Al cancelar no se imprime nada: el cliente no pagó, así que no
                                sale factura.
                                {abonos.length > 0
                                    ? ` Ya hay ${formatear(pagadoUsd, 'USD')} abonados que permanecerán en el historial de reportes.`
                                    : ''}
                            </Text>
                            {!esAdmin && (
                                <View style={styles.avisoAdmin}>
                                    <MaterialCommunityIcons name="shield-key-outline" size={18} color={COLOR.marca} />
                                    <Text style={styles.avisoAdminTexto}>
                                        Para modificar la orden necesitas el PIN del administrador.
                                    </Text>
                                </View>
                            )}
                            <View style={styles.botonesFila}>
                                <Pressable
                                    onPress={() => setConfirmandoCancelar(false)}
                                    style={styles.botonSecundario}
                                    disabled={cargando}
                                >
                                    <Text style={styles.botonSecundarioTexto}>Volver</Text>
                                </Pressable>
                                <Pressable
                                    onPress={confirmarCancelar}
                                    style={styles.botonCancelarSolido}
                                    disabled={cargando}
                                    accessibilityLabel="Confirmar cancelar cuenta"
                                >
                                    {cargando ? (
                                        <ActivityIndicator color="#ffffff" />
                                    ) : (
                                        <>
                                            <MaterialCommunityIcons name="trash-can-outline" size={22} color="#ffffff" />
                                            <Text style={styles.botonCancelarSolidoTexto}>Sí, cancelar cuenta</Text>
                                        </>
                                    )}
                                </Pressable>
                            </View>
                            {error ? <Text style={styles.error}>{error}</Text> : null}
                        </View>
                    ) : (
                        <>
                            {/* Botones */}
                            <View style={styles.botonesFila}>
                                <Pressable
                                    onPress={() => setConfirmandoCancelar(true)}
                                    style={styles.botonCancelar}
                                    accessibilityLabel="Cancelar cuenta"
                                >
                                    <MaterialCommunityIcons name="trash-can-outline" size={22} color={COLOR.rojoAcento} />
                                    <Text style={styles.botonCancelarTexto}>Cancelar cuenta</Text>
                                </Pressable>
                                <Pressable onPress={onAgregarItems} style={styles.botonSecundario}>
                                    <MaterialCommunityIcons name="plus" size={22} color={COLOR.marcaAcento} />
                                    <Text style={styles.botonSecundarioTexto}>Agregar productos</Text>
                                </Pressable>
                            </View>

                            <Pressable
                                style={({ pressed }) => [
                                    styles.botonConfirmar,
                                    !puedeConfirmar && styles.deshabilitado,
                                    pressed && styles.presionada,
                                ]}
                                onPress={confirmar}
                                disabled={!puedeConfirmar}
                            >
                                {cargando ? (
                                    <ActivityIndicator color="#ffffff" />
                                ) : (
                                    <Text style={styles.botonConfirmarTexto}>
                                        {cubre
                                            ? (personaSel ? `Cobrar a la persona ${personaSel}` : 'Confirmar cobro')
                                            : 'Registrar abono'}
                                    </Text>
                                )}
                            </Pressable>
                        </>
                    )}
                </View>
            </View>

            {/* PIN del administrador: solo para meseros que modifican la orden
                (cancelarla o quitarle un ítem) */}
            <AutorizacionAdminModal
                visible={pidiendoPin || pidiendoPinItem != null}
                onClose={() => {
                    setPidiendoPin(false);
                    setPidiendoPinItem(null);
                }}
                onAutorizado={(autorizacion) => (
                    pidiendoPinItem ? alAutorizarQuitar(autorizacion) : alAutorizar(autorizacion)
                )}
                titulo="Modificar la orden"
                detalle={pidiendoPinItem
                    ? `${accionDeQuitar(pidiendoPinItem)} de la cuenta de la mesa ${orden?.mesa_numero ?? ''} necesita la autorización de un administrador.`
                    : `Cancelar la cuenta de la mesa ${orden?.mesa_numero ?? ''} necesita la autorización de un administrador.`}
            />
        </Modal>
    );
}

const styles = StyleSheet.create({
    avisoAdmin: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: COLOR.marcaSuave,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        marginTop: 12,
    },
    avisoAdminTexto: {
        flexShrink: 1,
        color: COLOR.marcaOscuro,
        fontSize: 14,
        fontFamily: FUENTE.semibold,
        fontWeight: '600',
    },
    fondo: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    contenedor: {
        width: '94%',
        maxWidth: 720,
        maxHeight: '92%',
        backgroundColor: '#ffffff',
        borderRadius: 20,
        padding: 22,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        marginBottom: 14,
    },
    titulo: {
        fontSize: 26,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    subtitulo: {
        fontSize: 15,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
    },
    cerrar: { padding: 6 },
    // ─── Resumen de la cuenta ─────────────────────────────────
    resumenCaja: {
        backgroundColor: '#f0fdfa',
        borderRadius: 14,
        padding: 16,
        gap: 8,
    },
    resumenFila: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    resumenLabel: {
        fontSize: 15,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: '#475569',
    },
    resumenValor: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    resumenAbonado: {
        color: '#16a34a',
    },
    resumenSaldoFila: {
        borderTopWidth: 1,
        borderTopColor: '#99f6e4',
        paddingTop: 8,
        marginTop: 2,
    },
    resumenSaldoLabel: {
        fontSize: 16,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#0f766e',
    },
    resumenSaldoValor: {
        fontSize: 26,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: '#0f766e',
    },
    // ─── Monedas ──────────────────────────────────────────────
    monedasGrid: {
        flexDirection: 'row',
        gap: 10,
        marginBottom: 10,
    },
    monedaBtn: {
        flex: 1,
        backgroundColor: '#f8fafc',
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#e2e8f0',
        padding: 12,
        alignItems: 'center',
    },
    monedaBtnActivo: {
        borderColor: '#0f766e',
        backgroundColor: '#f0fdfa',
    },
    monedaBtnTexto: {
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#334155',
    },
    monedaBtnTextoActivo: {
        color: '#0f766e',
    },
    monedaBtnMonto: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        marginTop: 4,
        textAlign: 'center',
    },
    monedaBtnMontoActivo: {
        color: '#0f766e',
    },
    // ─── Items / abonos ───────────────────────────────────────
    itemsCaja: {
        backgroundColor: '#f8fafc',
        borderRadius: 12,
        padding: 12,
        marginBottom: 10,
        gap: 8,
    },
    itemFila: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: '#e2e8f0',
    },
    itemInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flex: 1,
    },
    // La parte de la izquierda de la fila (cantidad, nombre y precio): es lo
    // que se toca para restarle unidades o quitarla de la cuenta.
    itemToca: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    // La nota va DEBAJO del nombre, no al lado: son dos líneas de texto y en
    // una fila se comían el ancho del precio.
    itemTextos: {
        flex: 1,
    },
    itemNotas: {
        fontSize: 12,
        fontFamily: FUENTE.medium,
        fontWeight: '500',
        color: COLOR.gris,
        marginTop: 1,
    },
    // Botón de quitar el ítem de la cuenta
    itemQuitar: {
        padding: 6,
        borderRadius: 10,
    },
    sinItems: {
        fontSize: 14,
        fontFamily: FUENTE.medium,
        fontWeight: '500',
        color: COLOR.gris,
        backgroundColor: '#f8fafc',
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 10,
    },
    // ─── Productos por comensal ───────────────────────────────
    // «Productos» a la izquierda y, si se está viendo a una persona, el
    // atajo para volver a verlos todos a la derecha.
    productosCabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    productosTitulo: {
        flexShrink: 1,
    },
    verTodo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 10,
        backgroundColor: '#f0fdfa',
        borderWidth: 1,
        borderColor: '#99f6e4',
        marginTop: 6,
        marginBottom: 8,
    },
    verTodoTexto: {
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#0f766e',
    },
    // El bloque de UN comensal: su nombre (o «Compartido») con el subtotal de
    // lo que pidió, y debajo sus productos.
    grupoCaja: {
        gap: 2,
    },
    grupoCabecera: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 8,
        paddingTop: 4,
        paddingBottom: 3,
        borderBottomWidth: 1,
        borderBottomColor: '#cbd5e1',
    },
    grupoTitulo: {
        flexShrink: 1,
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.marcaAcento,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    grupoSubtotal: {
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#334155',
    },
    grupoVacio: {
        fontSize: 13,
        fontFamily: FUENTE.medium,
        fontWeight: '500',
        color: COLOR.gris,
        paddingVertical: 4,
    },
    itemCantidad: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#0f766e',
        backgroundColor: '#f0fdfa',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
        overflow: 'hidden',
    },
    itemNombre: {
        fontSize: 15,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#334155',
        flex: 1,
    },
    itemPrecio: {
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    abonoUsd: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#16a34a',
    },
    // ─── Labels & Inputs ──────────────────────────────────────
    label: {
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#334155',
        marginTop: 14,
        marginBottom: 8,
    },
    montoFila: {
        flexDirection: 'row',
        gap: 10,
        alignItems: 'center',
    },
    input: {
        flex: 1,
        height: 60,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#cbd5e1',
        fontSize: 28,
        fontWeight: '800',
        paddingHorizontal: 16,
        color: '#0f172a',
        backgroundColor: '#ffffff',
    },
    exacto: {
        height: 60,
        paddingHorizontal: 20,
        borderRadius: 14,
        backgroundColor: '#e2e8f0',
        alignItems: 'center',
        justifyContent: 'center',
    },
    exactoTexto: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    // ─── División entre personas ──────────────────────────────
    personasGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    personaChip: {
        minWidth: 110,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#e2e8f0',
        backgroundColor: '#f8fafc',
    },
    personaChipActiva: {
        borderColor: '#0f766e',
        backgroundColor: '#f0fdfa',
    },
    personaChipPagada: {
        borderColor: '#bbf7d0',
        backgroundColor: '#f0fdf4',
    },
    personaChipFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    personaChipTexto: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#334155',
    },
    personaChipTextoPagada: {
        color: '#16a34a',
    },
    personaChipMonto: {
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        marginTop: 2,
    },
    personasNota: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 8,
    },
    // ─── Totales ──────────────────────────────────────────────
    vueltoCaja: {
        marginTop: 14,
        backgroundColor: '#f8fafc',
        borderRadius: 14,
        padding: 16,
        gap: 10,
    },
    vueltoFila: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    vueltoLabel: {
        fontSize: 16,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: '#475569',
    },
    vueltoMonto: {
        fontSize: 24,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    vueltoOk: {
        color: '#16a34a',
    },
    vueltoAbono: {
        color: '#0f766e',
    },
    vueltoMal: {
        color: '#dc2626',
    },
    error: {
        color: '#dc2626',
        fontSize: 15,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        textAlign: 'center',
        marginTop: 10,
    },
    // ─── Botones ──────────────────────────────────────────────
    botonesFila: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 18,
    },
    botonCancelar: {
        flex: 1,
        height: 56,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#fecaca',
        backgroundColor: '#fef2f2',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    botonCancelarTexto: {
        color: '#dc2626',
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonCancelarSolido: {
        flex: 1.4,
        height: 56,
        borderRadius: 14,
        backgroundColor: '#dc2626',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    botonCancelarSolidoTexto: {
        color: '#ffffff',
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    // ─── Confirmación de cancelación ──────────────────────────
    confirmarCaja: {
        marginTop: 18,
        backgroundColor: '#fef2f2',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: '#fecaca',
        padding: 16,
    },
    confirmarTitulo: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#991b1b',
        marginBottom: 6,
    },
    confirmarDetalle: {
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: '#7f1d1d',
        marginBottom: 4,
    },
    // ─── Modificar una línea (restar unidades / quitarla) ─────
    panelItem: {
        marginTop: 18,
        backgroundColor: '#f8fafc',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        padding: 16,
    },
    panelItemTitulo: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        marginBottom: 6,
    },
    panelItemDetalle: {
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: '#475569',
    },
    accionesItem: {
        marginTop: 12,
        gap: 8,
    },
    botonItemFila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    botonRestar: {
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#0f766e',
        backgroundColor: '#f0fdfa',
        paddingVertical: 10,
        paddingHorizontal: 14,
        gap: 2,
    },
    botonRestarTexto: {
        color: '#0f766e',
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonItemNota: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: '#0f766e',
        textAlign: 'center',
    },
    botonQuitar: {
        borderRadius: 12,
        backgroundColor: '#dc2626',
        paddingVertical: 10,
        paddingHorizontal: 14,
        gap: 2,
    },
    botonQuitarTexto: {
        color: '#ffffff',
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonItemNotaClaro: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: '#fee2e2',
        textAlign: 'center',
    },
    botonVolverItem: {
        height: 48,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    botonVolverItemTexto: {
        color: '#475569',
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonSecundario: {
        flex: 1,
        height: 56,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#0f766e',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    botonSecundarioTexto: {
        color: COLOR.marca,
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonConfirmar: {
        marginTop: 12,
        height: 60,
        borderRadius: 14,
        backgroundColor: '#0f766e',
        alignItems: 'center',
        justifyContent: 'center',
    },
    deshabilitado: {
        opacity: 0.4,
    },
    presionada: {
        opacity: 0.85,
    },
    botonConfirmarTexto: {
        color: '#ffffff',
        fontSize: 19,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
});
