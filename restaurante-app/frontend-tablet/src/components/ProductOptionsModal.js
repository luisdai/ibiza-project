// ============================================================
//  components/ProductOptionsModal.js — personalización de producto
//  Los grupos salen de `utils/pedido.mjs` (por producto, o por el
//  tipo de su categoría), más cantidad y notas del cliente, antes de
//  agregar el ítem a la comanda.
// ============================================================
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, TextInput } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { formatear, convertir } from '../utils/moneda';
import { gruposDe } from '../utils/pedido.mjs';
import { FUENTE, COLOR } from '../theme';

export default function ProductOptionsModal({
    visible,
    producto,
    tipo,
    moneda,
    tasasMap,
    onClose,
    onConfirm,
    initial = null,        // { modificadores, notas } para prellenar en edición
    cantidadInicial = 1,   // cantidad por defecto (p. ej. la del ítem en el carrito)
    modo = 'agregar',      // 'agregar' | 'editar'
}) {
    const [seleccion, setSeleccion] = useState({});
    const [notas, setNotas] = useState('');
    const [cantidad, setCantidad] = useState(1);

    // Los grupos propios del producto mandan; si no tiene, los del tipo de
    // su categoría. Es la misma decisión que toma la pantalla para saber si
    // hay que abrir este recuadro, así que no pueden discrepar.
    const grupos = useMemo(() => gruposDe(producto, tipo), [producto, tipo]);
    const precio = producto ? convertir(producto.precio_usd, moneda, tasasMap) : null;

    // Clave estable para reiniciar el formulario al abrir con otro producto/ítem
    const claveApertura = visible ? `${producto?.id ?? ''}|${JSON.stringify(initial ?? null)}|${cantidadInicial}` : null;

    // Al abrir el modal se restablecen las opciones: en edición se prellenan
    // con lo ya elegido; al agregar, con valores por defecto rápidos.
    useEffect(() => {
        if (!visible) return;
        const inicial = {};
        for (const g of grupos) {
            const previo = (initial?.modificadores ?? []).find((m) => m.nombre === g.nombre);
            inicial[g.nombre] = previo ? [...(previo.opciones ?? [])] : (g.multiple ? [] : [g.opciones[0]]);
        }
        setSeleccion(inicial);
        setNotas(initial?.notas ?? '');
        setCantidad(cantidadInicial > 0 ? cantidadInicial : 1);
    }, [claveApertura]); // eslint-disable-line react-hooks/exhaustive-deps

    const alternar = (nombre, opcion, multiple) => {
        setSeleccion((prev) => {
            const actual = prev[nombre] ?? [];
            if (!multiple) return { ...prev, [nombre]: [opcion] };
            return {
                ...prev,
                [nombre]: actual.includes(opcion) ? actual.filter((o) => o !== opcion) : [...actual, opcion],
            };
        });
    };

    const confirmar = () => {
        if (!producto) return;
        const modificadores = grupos
            .map((g) => ({ nombre: g.nombre, opciones: seleccion[g.nombre] ?? [] }))
            .filter((g) => g.opciones.length > 0);
        onConfirm(producto, { modificadores, notas: notas.trim() }, cantidad);
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.fondo}>
                <View style={styles.contenedor}>
                    {/* Cabecera */}
                    <View style={styles.cabecera}>
                        <View style={styles.cabeceraInfo}>
                            {modo === 'editar' && (
                                <Text style={styles.badgeEditar}>Editando ítem del pedido</Text>
                            )}
                            <Text style={styles.titulo} numberOfLines={1}>
                                {producto?.nombre ?? 'Personalizar producto'}
                            </Text>
                            <Text style={styles.precio}>
                                {precio != null ? formatear(precio, moneda) : ''}
                            </Text>
                        </View>
                        <Pressable onPress={onClose} style={styles.cerrar} accessibilityLabel="Cerrar">
                            <MaterialCommunityIcons name="close" size={26} color={COLOR.texto} />
                        </Pressable>
                    </View>

                    <ScrollView style={styles.lista} contentContainerStyle={styles.listaContenido}>
                        {grupos.map((g) => (
                            <View key={g.nombre} style={styles.grupo}>
                                <Text style={styles.grupoTitulo}>{g.nombre}</Text>
                                <Text style={styles.grupoAyuda}>
                                    {g.multiple ? 'Puedes elegir varias opciones' : 'Elige una opción'}
                                </Text>
                                <View style={styles.opciones}>
                                    {g.opciones.map((op) => {
                                        const activa = (seleccion[g.nombre] ?? []).includes(op);
                                        return (
                                            <Pressable
                                                key={op}
                                                onPress={() => alternar(g.nombre, op, g.multiple)}
                                                style={[styles.chip, activa && styles.chipActivo]}
                                            >
                                                <Text style={[styles.chipTexto, activa && styles.chipTextoActivo]}>
                                                    {op}
                                                </Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                            </View>
                        ))}

                        {/* Notas / observaciones del cliente */}
                        <View style={styles.grupo}>
                            <Text style={styles.grupoTitulo}>Notas / Observaciones del cliente</Text>
                            <TextInput
                                style={styles.notasInput}
                                value={notas}
                                onChangeText={setNotas}
                                placeholder="Ej. Salsa aparte, sin sal, bien caliente…"
                                placeholderTextColor={COLOR.grisClaro}
                                multiline
                                maxLength={200}
                                accessibilityLabel="Notas del cliente"
                            />
                        </View>

                        {/* Cantidad */}
                        <View style={styles.cantidadFila}>
                            <Text style={styles.cantidadLabel}>Cantidad</Text>
                            <View style={styles.stepper}>
                                <Pressable
                                    onPress={() => setCantidad((c) => Math.max(1, c - 1))}
                                    style={styles.botonStepper}
                                    accessibilityLabel="Disminuir cantidad"
                                >
                                    <MaterialCommunityIcons name="minus" size={20} color={COLOR.texto} />
                                </Pressable>
                                <Text style={styles.cantidad}>{cantidad}</Text>
                                <Pressable
                                    onPress={() => setCantidad((c) => Math.min(20, c + 1))}
                                    style={styles.botonStepper}
                                    accessibilityLabel="Aumentar cantidad"
                                >
                                    <MaterialCommunityIcons name="plus" size={20} color={COLOR.texto} />
                                </Pressable>
                            </View>
                        </View>
                    </ScrollView>

                    {/* Pie */}
                    <View style={styles.pie}>
                        <Pressable onPress={onClose} style={styles.cancelar} accessibilityLabel="Cancelar">
                            <Text style={styles.cancelarTexto}>Cancelar</Text>
                        </Pressable>
                        <Pressable onPress={confirmar} style={styles.confirmar} accessibilityLabel={modo === 'editar' ? 'Guardar cambios' : 'Agregar a la comanda'}>
                            <Text style={styles.confirmarTexto}>
                                {modo === 'editar'
                                    ? 'Guardar cambios'
                                    : `Agregar ${cantidad > 1 ? `${cantidad} ` : ''}a la comanda`}
                            </Text>
                        </Pressable>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    contenedor: {
        width: '94%',
        maxWidth: 680,
        maxHeight: '88%',
        backgroundColor: '#ffffff',
        borderRadius: 22,
        padding: 20,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 8,
    },
    cabeceraInfo: {
        flex: 1,
    },
    badgeEditar: {
        alignSelf: 'flex-start',
        backgroundColor: COLOR.marcaClaro,
        color: COLOR.marcaOscuro,
        fontSize: 12,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 3,
        marginBottom: 6,
        overflow: 'hidden',
    },
    titulo: {
        fontSize: 24,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    precio: {
        fontSize: 18,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.rojo,
        marginTop: 2,
    },
    cerrar: {
        padding: 6,
    },
    lista: {
        flexGrow: 0,
    },
    listaContenido: {
        paddingBottom: 12,
    },
    grupo: {
        marginTop: 14,
    },
    grupoTitulo: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    grupoAyuda: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
        marginBottom: 8,
    },
    opciones: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#f1f5f9',
        borderRadius: 999,
        paddingHorizontal: 16,
        paddingVertical: 9,
        borderWidth: 1.5,
        borderColor: '#e8edf4',
    },
    chipActivo: {
        backgroundColor: COLOR.rojo,
        borderColor: COLOR.rojo,
    },
    chipTexto: {
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#334155',
    },
    chipTextoActivo: {
        color: COLOR.blanco,
    },
    notasInput: {
        marginTop: 8,
        minHeight: 76,
        backgroundColor: '#f8fafc',
        borderRadius: 14,
        borderWidth: 1.5,
        borderColor: COLOR.borde,
        paddingHorizontal: 14,
        paddingVertical: 10,
        fontSize: 15,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.texto,
        textAlignVertical: 'top',
    },
    cantidadFila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 18,
    },
    cantidadLabel: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    stepper: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    botonStepper: {
        width: 42,
        height: 42,
        borderRadius: 12,
        backgroundColor: '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
    },
    cantidad: {
        fontSize: 22,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
        minWidth: 32,
        textAlign: 'center',
    },
    pie: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 16,
        borderTopWidth: 1,
        borderTopColor: '#e2e8f0',
        paddingTop: 16,
    },
    cancelar: {
        flex: 1,
        height: 58,
        borderRadius: 14,
        backgroundColor: '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelarTexto: {
        color: '#334155',
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    confirmar: {
        flex: 2,
        height: 58,
        borderRadius: 14,
        backgroundColor: COLOR.rojo,
        alignItems: 'center',
        justifyContent: 'center',
    },
    confirmarTexto: {
        color: COLOR.blanco,
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
});