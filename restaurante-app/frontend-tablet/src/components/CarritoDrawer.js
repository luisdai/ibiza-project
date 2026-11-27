// ============================================================
//  components/CarritoDrawer.js — resumen de pedido estilo
//  "Mensajes de Instagram Web".
//  - Colapsado: cápsula flotante con ícono + badge, total a pagar,
//    mini avatares de los últimos productos y etiqueta. Los acentos
//    son dorados, a juego con el menú; los colores salen del tema.
//  - Expandido: panel que se desliza hacia arriba con la lista de
//    la orden, controles por ítem (+ / − / papelera), edición de
//    detalles y pie fijo con desglose + "Enviar a Cocina".
//  Animaciones con el driver JS en web (sin useNativeDriver en web)
//  para evitar errores de consola en Expo Web.
// ============================================================
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, Platform, Animated, Easing, useWindowDimensions } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCartStore } from '../store/useCartStore';
import { useAppStore } from '../store/useAppStore';
import { agruparPorPersona } from '../utils/documentoTicket.mjs';
import { etiquetaDePersona } from '../utils/personas.mjs';
import { formatear, convertir, deBase } from '../utils/moneda';
import { FUENTE, COLOR } from '../theme';
import { ANCHO_NAV } from './NavBar';

const NATIVE_DRIVER = Platform.OS !== 'web';

// Miniatura (ícono + color) según el nombre del producto. Heurística
// equivalente a la de las tarjetas del menú, para los avatares y filas.
const ICONO_PRODUCTO = (nombre = '') => {
    const n = nombre.toLowerCase();
    // Cócteles primero: sus nombres/ingredientes (limón, fresa…) también
    // aparecen en los sabores de hooka, así que hay que resolverlos antes.
    if (n.includes('coctel') || n.includes('cocktail') || n.includes('mojito') ||
        n.includes('margarita') || n.includes('cerveza') || n.includes('ron') ||
        n.includes('vodka') || n.includes('whisky') || n.includes('tequila') ||
        n.includes('alcohol') || n.includes('licor')) {
        return { icono: 'glass-mug-variant', color: '#dc2626', fondo: '#fde8e8' };
    }
    if (n.includes('hooka') || n.includes('narguile') || n.includes('cachimba') ||
        n.includes('menta') || n.includes('sandía') || n.includes('manzana') ||
        n.includes('uva') || n.includes('limón') || n.includes('fresa')) {
        return { icono: 'water-pipe', color: '#7c3aed', fondo: '#ede9fe' };
    }
    if (n.includes('coca') || n.includes('agua') || n.includes('jugo') ||
        n.includes('sprite') || n.includes('pepsi') || n.includes('hit') ||
        n.includes('refresco')) {
        return { icono: 'bottle-soda-classic', color: '#0369a1', fondo: '#e0f2fe' };
    }
    if (n.includes('parrill') || n.includes('carne') || n.includes('pollo') ||
        n.includes('chorizo') || n.includes('costilla') || n.includes('chuleta') ||
        n.includes('arepa')) {
        return { icono: 'grill', color: '#b45309', fondo: '#fef3c7' };
    }
    return { icono: 'silverware-fork-knife', color: '#475569', fondo: '#f1f5f9' };
};

// `nombres`: los nombres de los comensales (índice 0 = persona 1), para que
// la cabecera de cada grupo diga «Miguel» y no «Persona 1».
export default function CarritoDrawer({ mesa, onEnviar, enviando = false, onEditarItem, nombres = [] }) {
    const { items, agregar, restar, quitar, cantidadTotal, totalBase } = useCartStore();
    const { moneda, tasasMap } = useAppStore();

    const [expandido, setExpandido] = useState(false);
    const animEntrada = useRef(new Animated.Value(0)).current;   // cápsula (0 oculta → 1 visible)
    const animExpansion = useRef(new Animated.Value(0)).current; // panel (0 colapsado → 1 expandido)

    // Altura máxima del panel en píxeles (los % no resuelven bien dentro de
    // un contenedor absoluto de altura automática).
    const { height: altoPantalla } = useWindowDimensions();
    const altoPanel = Math.max(300, Math.round(altoPantalla * 0.66));

    const conteo = cantidadTotal();
    const visible = conteo > 0;
    // El importe del pedido se lleva en pesos (moneda base) y se muestra en
    // la moneda activa; las equivalencias salen de ese mismo importe.
    const total = totalBase();
    const totalEnMoneda = deBase(total, moneda, tasasMap);
    const recientes = items.slice(-3);
    // ¿La cuenta se está dividiendo por comensal? Entonces la lista se
    // agrupa por persona con su subtotal.
    const dividido = items.some((i) => i.persona != null);

    // Fade + Slide Up al aparecer la cápsula (primer producto agregado)
    useEffect(() => {
        const a = Animated.timing(animEntrada, {
            toValue: visible ? 1 : 0,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        });
        a.start();
        return () => a.stop();
    }, [visible, animEntrada]);

    // Si el carrito queda vacío, forzar el colapso del panel
    useEffect(() => {
        if (!visible && expandido) setExpandido(false);
    }, [visible, expandido]);

    // Slide Up al abrir / Slide Down al colapsar
    const alternar = () => {
        const objetivo = !expandido;
        setExpandido(objetivo);
        Animated.timing(animExpansion, {
            toValue: objetivo ? 1 : 0,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        }).start();
    };

    return (
        <View style={styles.envoltura} pointerEvents="box-none">
            {/* ── Estado colapsado: cápsula flotante ── */}
            <Animated.View
                style={[
                    styles.capsulaPos,
                    {
                        opacity: animEntrada,
                        transform: [
                            { translateY: animEntrada.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
                        ],
                    },
                ]}
                pointerEvents={visible && !expandido ? 'box-none' : 'none'}
            >
                <Animated.View
                    style={{
                        opacity: animExpansion.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
                    }}
                >
                    <Pressable onPress={alternar} style={styles.capsula} accessibilityRole="button" accessibilityLabel="Ver orden">
                        {/* Ícono de carrito + badge rojo con la cantidad */}
                        <View style={styles.iconoCaja}>
                            <MaterialCommunityIcons name="cart" size={22} color={COLOR.texto} />
                            <View style={styles.badge}>
                                <Text style={styles.badgeTexto}>{conteo}</Text>
                            </View>
                        </View>

                        {/* Etiqueta + total */}
                        <View style={styles.capsulaTexto}>
                            <Text style={styles.capsulaEtiqueta}>Pedido actual</Text>
                            <Text style={styles.capsulaTotal}>{formatear(totalEnMoneda, moneda)}</Text>
                        </View>

                        {/* Avatares de los últimos productos (círculos solapados) */}
                        <View style={styles.avatares}>
                            {recientes.map((item, idx) => {
                                const ic = ICONO_PRODUCTO(item.producto?.nombre);
                                return (
                                    <View
                                        key={item.clave}
                                        style={[
                                            styles.avatar,
                                            { backgroundColor: ic.fondo, marginLeft: idx === 0 ? 0 : -12 },
                                        ]}
                                    >
                                        <MaterialCommunityIcons name={ic.icono} size={14} color={ic.color} />
                                    </View>
                                );
                            })}
                        </View>

                        <MaterialCommunityIcons name="chevron-up" size={20} color={COLOR.gris} />
                    </Pressable>
                </Animated.View>
            </Animated.View>

            {/* ── Estado expandido: panel deslizable hacia arriba ── */}
            <Animated.View
                style={[
                    styles.panelPos,
                    {
                        opacity: animExpansion,
                        transform: [
                            { translateY: animExpansion.interpolate({ inputRange: [0, 1], outputRange: [90, 0] }) },
                        ],
                    },
                ]}
                pointerEvents={expandido ? 'auto' : 'none'}
            >
                <View style={[styles.panel, { maxHeight: altoPanel }]}>
                    {/* Encabezado */}
                    <View style={styles.cabecera}>
                        <View style={styles.cabeceraInfo}>
                            <Text style={styles.titulo}>Resumen de la Orden</Text>
                            <Text style={styles.subtitulo}>
                                {mesa?.numero
                                    ? `Mesa ${mesa.numero} · ${conteo} ítem${conteo === 1 ? '' : 's'}`
                                    : `${conteo} ítem${conteo === 1 ? '' : 's'}`}
                            </Text>
                        </View>
                        <View style={styles.cabeceraBotones}>
                            <Pressable onPress={alternar} style={styles.botonCabecera} accessibilityLabel="Minimizar" accessibilityRole="button">
                                <MaterialCommunityIcons name="minus" size={20} color={COLOR.texto} />
                            </Pressable>
                            <Pressable onPress={alternar} style={styles.botonCabecera} accessibilityLabel="Cerrar" accessibilityRole="button">
                                <MaterialCommunityIcons name="close" size={20} color={COLOR.texto} />
                            </Pressable>
                        </View>
                    </View>

                    {/* Lista de la orden */}
                    <ScrollView style={styles.lista} contentContainerStyle={styles.listaContenido}>
                        {/* Cuando la mesa se dividió por personas, los ítems se
                            agrupan y cada grupo muestra su subtotal. */}
                        {agruparPorPersona(items).map((grupo) => (
                            <View key={String(grupo.persona ?? 'compartido')}>
                                {dividido ? (
                                    <View style={styles.grupoCabecera}>
                                        <Text style={styles.grupoTitulo}>
                                            {grupo.compartido
                                                ? 'Compartido'
                                                : etiquetaDePersona(nombres, grupo.persona)}
                                        </Text>
                                        <Text style={styles.grupoSubtotal}>
                                            {/* El subtotal del grupo sale del MISMO importe base que
                                                el total del pedido (pesos del menú), porque los ítems
                                                del carrito traen el producto, no un subtotal ya hecho. */}
                                            {formatear(
                                                deBase(
                                                    grupo.items.reduce(
                                                        (a, it) => a + (Number(it.producto?.precio_cop) || 0) * it.cantidad,
                                                        0
                                                    ),
                                                    moneda,
                                                    tasasMap
                                                ),
                                                moneda
                                            )}
                                        </Text>
                                    </View>
                                ) : null}
                                {grupo.items.map((item) => {
                            const ic = ICONO_PRODUCTO(item.producto?.nombre);
                            const editable = !!item.tipo;
                            return (
                                <View key={item.clave} style={styles.fila}>
                                    <View style={[styles.miniatura, { backgroundColor: ic.fondo }]}>
                                        <MaterialCommunityIcons name={ic.icono} size={18} color={ic.color} />
                                    </View>

                                    <Pressable
                                        style={styles.filaInfo}
                                        onPress={editable ? () => onEditarItem?.(item) : undefined}
                                        disabled={!editable}
                                        accessibilityRole={editable ? 'button' : undefined}
                                        accessibilityLabel={editable ? `Editar ${item.producto?.nombre ?? 'producto'}` : item.producto?.nombre}
                                    >
                                        <Text style={styles.filaNombre} numberOfLines={2}>
                                            {item.producto?.nombre ?? 'Producto'}
                                        </Text>
                                        {item.modificadores?.length > 0 && (
                                            <Text style={styles.filaModificadores} numberOfLines={2}>
                                                {item.modificadores
                                                    .map((g) => `${g.nombre}: ${(g.opciones ?? []).join(', ')}`)
                                                    .join(' · ')}
                                            </Text>
                                        )}
                                        {item.notas ? (
                                            <Text style={styles.filaNotas} numberOfLines={1}>📝 {item.notas}</Text>
                                        ) : null}
                                        {editable && (
                                            <Text style={styles.filaEditar}>✏️ Editar detalles</Text>
                                        )}
                                        <Text style={styles.filaPrecio}>
                                            {formatear(convertir(item.producto?.precio_usd, moneda, tasasMap), moneda)} c/u
                                        </Text>
                                    </Pressable>

                                    {/* Controles por ítem */}
                                    <View style={styles.controles}>
                                        <Pressable onPress={() => restar(item.clave)} style={styles.botonControl} accessibilityLabel={`Restar ${item.producto?.nombre ?? 'producto'}`} accessibilityRole="button">
                                            <MaterialCommunityIcons name="minus" size={18} color={COLOR.texto} />
                                        </Pressable>
                                        <Text style={styles.cantidad}>{item.cantidad}</Text>
                                        <Pressable
                                            onPress={() => agregar(item.producto, {
                                                modificadores: item.modificadores,
                                                notas: item.notas,
                                                tipo: item.tipo,
                                                persona: item.persona ?? null,
                                            })}
                                            style={styles.botonControl}
                                            accessibilityLabel={`Sumar ${item.producto?.nombre ?? 'producto'}`}
                                            accessibilityRole="button"
                                        >
                                            <MaterialCommunityIcons name="plus" size={18} color={COLOR.texto} />
                                        </Pressable>
                                        <Pressable
                                            onPress={() => quitar(item.clave)}
                                            style={[styles.botonControl, styles.botonQuitar]}
                                            accessibilityLabel={`Quitar ${item.producto?.nombre ?? 'producto'}`}
                                            accessibilityRole="button"
                                        >
                                            <MaterialCommunityIcons name="trash-can-outline" size={18} color={COLOR.rojo} />
                                        </Pressable>
                                    </View>
                                </View>
                            );
                                })}
                            </View>
                        ))}
                        {items.length === 0 && (
                            <Text style={styles.vacio}>El carrito está vacío.</Text>
                        )}
                    </ScrollView>

                    {/* Pie fijo: desglose + enviar */}
                    <View style={styles.pie}>
                        <View style={styles.desglose}>
                            <View style={styles.desgloseFila}>
                                <Text style={styles.desgloseEtiqueta}>Subtotal</Text>
                                <Text style={styles.desgloseValor}>{formatear(totalEnMoneda, moneda)}</Text>
                            </View>
                            <View style={styles.desgloseFila}>
                                <Text style={styles.desgloseEtiqueta}>Tasa de cambio</Text>
                                <Text style={styles.desgloseValor}>
                                    {tasasMap[moneda] != null ? `1 USD = ${tasasMap[moneda]} ${moneda}` : '—'}
                                </Text>
                            </View>
                            <View style={styles.desgloseFila}>
                                <Text style={styles.desgloseEtiqueta}>Total USD / Bs.</Text>
                                <Text style={styles.desgloseValor}>
                                    {formatear(deBase(total, 'USD', tasasMap), 'USD')} · {formatear(deBase(total, 'VES', tasasMap), 'VES')}
                                </Text>
                            </View>
                        </View>
                        <Pressable
                            onPress={onEnviar}
                            disabled={items.length === 0 || enviando}
                            style={({ pressed }) => [
                                styles.enviar,
                                (items.length === 0 || enviando) && styles.enviarDeshabilitado,
                                pressed && styles.presionada,
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel="Confirmar y enviar a cocina"
                        >
                            <MaterialCommunityIcons name="send" size={20} color={COLOR.oroTexto} />
                            <Text style={styles.enviarTexto}>
                                {enviando ? 'Enviando…' : 'Confirmar / Enviar a Cocina'}
                            </Text>
                        </Pressable>
                    </View>
                </View>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    // Contenedor a pantalla completa solo para posicionar los hijos absolutos
    // y quedar por encima de las tarjetas. `box-none` deja pasar los toques.
    // Empieza después de la barra lateral (NavBar) para que la cápsula quede
    // centrada en el menú y no debajo del riel.
    envoltura: {
        position: 'absolute',
        top: 0,
        left: ANCHO_NAV,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        zIndex: 100,
        elevation: 12,
    },
    // ─── Cápsula colapsada ───
    capsulaPos: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 22,
        alignItems: 'center',
    },
    capsula: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: COLOR.superficie,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: COLOR.borde,
        paddingLeft: 8,
        paddingRight: 16,
        paddingVertical: 8,
        shadowColor: '#000',
        shadowOpacity: 0.18,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
        elevation: 10,
    },
    iconoCaja: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
    },
    badge: {
        position: 'absolute',
        top: -4,
        right: -4,
        minWidth: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: COLOR.oro,
        borderWidth: 2,
        borderColor: COLOR.superficie,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 4,
    },
    badgeTexto: {
        color: COLOR.oroTexto,
        fontSize: 11,
        fontWeight: '900',
        fontFamily: FUENTE.black,
    },
    capsulaTexto: {
        alignItems: 'flex-start',
    },
    capsulaEtiqueta: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    capsulaTotal: {
        fontSize: 18,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    avatares: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 4,
    },
    avatar: {
        width: 30,
        height: 30,
        borderRadius: 15,
        borderWidth: 2,
        borderColor: COLOR.superficie,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // ─── Panel expandido ───
    panelPos: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 20,
        alignItems: 'center',
    },
    panel: {
        width: '94%',
        maxWidth: 560,
        flexShrink: 1,
        backgroundColor: COLOR.superficie,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: COLOR.borde,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOpacity: 0.22,
        shadowRadius: 22,
        shadowOffset: { width: 0, height: 8 },
        elevation: 14,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
        paddingTop: 16,
        paddingBottom: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f5f9',
    },
    cabeceraInfo: {
        flex: 1,
    },
    titulo: {
        fontSize: 20,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    subtitulo: {
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        marginTop: 2,
    },
    cabeceraBotones: {
        flexDirection: 'row',
        gap: 8,
    },
    botonCabecera: {
        width: 38,
        height: 38,
        borderRadius: 12,
        backgroundColor: '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
    },
    lista: {
        flexGrow: 0,
        flexShrink: 1,
    },
    listaContenido: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        paddingBottom: 12,
    },
    fila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f5f9',
    },
    miniatura: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    filaInfo: {
        flex: 1,
        paddingRight: 6,
    },
    filaNombre: {
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    filaModificadores: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.rojoOscuro,
        marginTop: 2,
    },
    filaNotas: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        fontStyle: 'italic',
        color: COLOR.ambarOscuro,
        marginTop: 2,
    },
    filaEditar: {
        fontSize: 11,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.marca,
        marginTop: 3,
    },
    filaPrecio: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 3,
    },
    controles: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    botonControl: {
        width: 34,
        height: 34,
        borderRadius: 10,
        backgroundColor: '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
    },
    botonQuitar: {
        backgroundColor: '#fef2f2',
    },
    cantidad: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        minWidth: 24,
        textAlign: 'center',
    },
    vacio: {
        textAlign: 'center',
        color: COLOR.gris,
        fontSize: 15,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        paddingVertical: 28,
    },
    // ─── Agrupación por persona (cuenta dividida) ───
    grupoCabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 12,
        paddingBottom: 4,
    },
    grupoTitulo: {
        fontSize: 13,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.marca,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    grupoSubtotal: {
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    pie: {
        borderTopWidth: 1,
        borderTopColor: '#e2e8f0',
        padding: 14,
        backgroundColor: COLOR.blanco,
    },
    desglose: {
        backgroundColor: '#f8fafc',
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 10,
        gap: 6,
        marginBottom: 12,
    },
    desgloseFila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
    },
    desgloseEtiqueta: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    desgloseValor: {
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        flexShrink: 1,
        textAlign: 'right',
    },
    enviar: {
        height: 58,
        borderRadius: 16,
        backgroundColor: COLOR.oro,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
    },
    enviarDeshabilitado: {
        opacity: 0.4,
    },
    enviarTexto: {
        color: COLOR.oroTexto,
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    presionada: {
        opacity: 0.85,
    },
});