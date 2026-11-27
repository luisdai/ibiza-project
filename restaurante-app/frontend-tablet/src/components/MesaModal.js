// ============================================================
//  components/MesaModal.js — Modal de detalles de mesa
//  Integra PersonSelector para selección de capacidad con
//  microinteracción estilo WhatsApp.
// ============================================================
import React, { useState, useEffect, useRef } from 'react';
import { View, Text, Pressable, Modal, Animated, Dimensions, TouchableWithoutFeedback, ActivityIndicator } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import PersonSelector from './PersonSelector';
import { FUENTE, COLOR } from '../theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const ESTADOS_BASE = {
    libre: { label: 'Libre', icon: 'check-circle' },
    ocupada: { label: 'Ocupada', icon: 'clock-outline' },
    reservada: { label: 'Reservada', icon: 'calendar-check' },
    inactiva: { label: 'Inactiva', icon: 'minus-circle' },
};

const COLORES_DEFAULT = {
    libre: { color: '#16a34a', bgColor: '#f0fdf4' },
    ocupada: { color: '#f97316', bgColor: '#fff7ed' },
    reservada: { color: '#1e3a8a', bgColor: '#93c5fd' },
    inactiva: { color: '#9ca3af', bgColor: '#f9fafb' },
};

export default function MesaModal({
    visible,
    mesa,
    onClose,
    onSeleccionar,
    onIniciarPedido,
    onImprimirCuenta
}) {
    const [capacidadSeleccionada, setCapacidadSeleccionada] = useState(null);
    // Mientras se trae la cuenta del servidor y se manda a la impresora, el
    // botón no se puede tocar dos veces (saldrían dos papeles iguales).
    const [pidiendoCuenta, setPidiendoCuenta] = useState(false);
    const scaleAnim = useRef(new Animated.Value(0.3)).current;
    const opacityAnim = useRef(new Animated.Value(0)).current;
    const coloresMesas = useAppStore((s) => s.coloresMesas);

    useEffect(() => {
        if (visible) {
            setCapacidadSeleccionada(null);
            setPidiendoCuenta(false);
            Animated.parallel([
                Animated.spring(scaleAnim, {
                    toValue: 1,
                    friction: 5,
                    tension: 40,
                    useNativeDriver: true,
                }),
                Animated.timing(opacityAnim, {
                    toValue: 1,
                    duration: 200,
                    useNativeDriver: true,
                }),
            ]).start();
        } else {
            Animated.parallel([
                Animated.spring(scaleAnim, {
                    toValue: 0.3,
                    friction: 5,
                    tension: 40,
                    useNativeDriver: true,
                }),
                Animated.timing(opacityAnim, {
                    toValue: 0,
                    duration: 150,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [visible]);

    if (!mesa) return null;

    const estadoBase = ESTADOS_BASE[mesa.estado] || ESTADOS_BASE.inactiva;
    const coloresEstado = coloresMesas[mesa.estado] || COLORES_DEFAULT[mesa.estado] || COLORES_DEFAULT.inactiva;
    const estado = { ...estadoBase, ...coloresEstado };
    const ocupada = mesa.estado === 'ocupada';

    // Callback del PersonSelector
    const handlePersonSelect = (count) => {
        setCapacidadSeleccionada(count);
    };

    const handleIniciarPedido = () => {
        if (onIniciarPedido && capacidadSeleccionada) {
            onIniciarPedido(mesa, capacidadSeleccionada);
        }
    };

    const handleSeleccionar = () => {
        if (onSeleccionar) {
            onSeleccionar(mesa, capacidadSeleccionada || 4);
        }
    };

    // La CUENTA del cliente: un papel aparte de la factura, para que el
    // comensal vea cuánto lleva pedido antes de pagar. El armado y la
    // impresión los hace TablesScreen (necesita la orden completa).
    const handleImprimirCuenta = async () => {
        if (!onImprimirCuenta || pidiendoCuenta) return;
        setPidiendoCuenta(true);
        try {
            await onImprimirCuenta(mesa);
        } finally {
            setPidiendoCuenta(false);
        }
    };

    return (
        <Modal
            visible={visible}
            transparent
            animationType="none"
            onRequestClose={onClose}
        >
            <TouchableWithoutFeedback onPress={onClose}>
                <View style={styles.overlay}>
                    <TouchableWithoutFeedback>
                        <Animated.View
                            style={[
                                styles.modal,
                                {
                                    transform: [{ scale: scaleAnim }],
                                    opacity: opacityAnim,
                                }
                            ]}
                        >
                            {/* Header con estado */}
                            <View style={[styles.header, { backgroundColor: estado.color }]}>
                                <View style={styles.headerContent}>
                                    <View style={styles.headerLeft}>
                                        <MaterialCommunityIcons
                                            name={estado.icon}
                                            size={28}
                                            color="#ffffff"
                                        />
                                        <View style={styles.headerInfo}>
                                            <Text style={styles.numeroMesa}>
                                                {/* Los taburetes de barra ya se llaman B1, B2… */}
                                                {/^\d/.test(String(mesa.numero)) ? `T${mesa.numero}` : mesa.numero}
                                            </Text>
                                            <Text style={styles.estadoTexto}>{estado.label}</Text>
                                        </View>
                                    </View>
                                    <Pressable
                                        onPress={onClose}
                                        style={styles.botonCerrar}
                                        accessibilityLabel="Cerrar"
                                    >
                                        <MaterialCommunityIcons
                                            name="close"
                                            size={24}
                                            color="#ffffff"
                                        />
                                    </Pressable>
                                </View>
                            </View>

                            {/* Contenido del modal */}
                            <View style={styles.contenido}>
                                {/* Información de la mesa */}
                                <View style={styles.infoSeccion}>
                                    <View style={styles.infoItem}>
                                        <MaterialCommunityIcons
                                            name="map-marker"
                                            size={20}
                                            color={COLOR.gris}
                                        />
                                        <Text style={styles.infoLabel}>Área:</Text>
                                        <Text style={styles.infoValor}>{mesa.area_nombre}</Text>
                                    </View>

                                    {ocupada && mesa.total_acumulado_usd > 0 && (
                                        <View style={styles.infoItem}>
                                            <MaterialCommunityIcons
                                                name="cash"
                                                size={20}
                                                color={COLOR.gris}
                                            />
                                            <Text style={styles.infoLabel}>Total:</Text>
                                            <Text style={[styles.infoValor, { color: estado.color }]}>
                                                ${mesa.total_acumulado_usd?.toFixed(2)}
                                            </Text>
                                        </View>
                                    )}
                                </View>

                                {/* Selector de personas (solo para mesas libres) */}
                                {!ocupada && (
                                    <PersonSelector
                                        onSelectPeople={handlePersonSelect}
                                        defaultSelection={null}
                                    />
                                )}

                                {/* Cuenta del cliente (sólo si la mesa está ocupada):
                                    un papel para que vea qué llevó y cuánto va, ANTES
                                    de pagar. Es distinto de la factura del cobro. */}
                                {ocupada && onImprimirCuenta ? (
                                    <Pressable
                                        style={[
                                            styles.botonCuenta,
                                            pidiendoCuenta && styles.botonDeshabilitado
                                        ]}
                                        onPress={handleImprimirCuenta}
                                        disabled={pidiendoCuenta}
                                        accessibilityLabel="Imprimir la cuenta del cliente"
                                    >
                                        {pidiendoCuenta ? (
                                            <ActivityIndicator size="small" color={COLOR.marca} />
                                        ) : (
                                            <MaterialCommunityIcons
                                                name="printer-outline"
                                                size={20}
                                                color={COLOR.marca}
                                            />
                                        )}
                                        <Text style={styles.botonCuentaTexto}>
                                            {pidiendoCuenta ? 'Preparando la cuenta…' : 'Imprimir cuenta'}
                                        </Text>
                                    </Pressable>
                                ) : null}

                                {/* Acciones */}
                                <View style={styles.acciones}>
                                    {ocupada ? (
                                        <>
                                            <Pressable
                                                style={[styles.boton, styles.botonSecundario]}
                                                onPress={onClose}
                                            >
                                                <Text style={styles.botonSecundarioTexto}>Cerrar</Text>
                                            </Pressable>
                                            <Pressable
                                                style={[styles.boton, styles.botonPrimario]}
                                                onPress={handleSeleccionar}
                                            >
                                                <MaterialCommunityIcons
                                                    name="cash-register"
                                                    size={20}
                                                    color="#ffffff"
                                                />
                                                <Text style={styles.botonPrimarioTexto}>Cobrar</Text>
                                            </Pressable>
                                        </>
                                    ) : (
                                        <>
                                            <Pressable
                                                style={[styles.boton, styles.botonSecundario]}
                                                onPress={onClose}
                                            >
                                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                                            </Pressable>
                                            <Pressable
                                                style={[
                                                    styles.boton,
                                                    styles.botonPrimario,
                                                    !capacidadSeleccionada && styles.botonDeshabilitado
                                                ]}
                                                onPress={handleIniciarPedido}
                                                disabled={!capacidadSeleccionada}
                                            >
                                                <MaterialCommunityIcons
                                                    name="plus-circle"
                                                    size={20}
                                                    color="#ffffff"
                                                />
                                                <Text style={styles.botonPrimarioTexto}>
                                                    {capacidadSeleccionada
                                                        ? `Abrir Mesa (${capacidadSeleccionada} personas)`
                                                        : 'Selecciona cantidad'
                                                    }
                                                </Text>
                                            </Pressable>
                                        </>
                                    )}
                                </View>
                            </View>
                        </Animated.View>
                    </TouchableWithoutFeedback>
                </View>
            </TouchableWithoutFeedback>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modal: {
        width: Math.min(SCREEN_WIDTH - 40, 420),
        backgroundColor: COLOR.blanco,
        borderRadius: 24,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOpacity: 0.25,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: 10 },
        elevation: 10,
    },
    header: {
        padding: 20,
    },
    headerContent: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    headerInfo: {
        gap: 2,
    },
    numeroMesa: {
        fontSize: 28,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: '#ffffff',
    },
    estadoTexto: {
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: 'rgba(255, 255, 255, 0.9)',
    },
    botonCerrar: {
        padding: 8,
        borderRadius: 20,
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
    },
    contenido: {
        padding: 20,
    },
    infoSeccion: {
        gap: 12,
        marginBottom: 16,
    },
    infoItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 8,
        paddingHorizontal: 12,
        backgroundColor: '#f8fafc',
        borderRadius: 12,
    },
    infoLabel: {
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    infoValor: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
        flex: 1,
    },
    acciones: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 12,
    },
    // Botón de la cuenta del cliente: ancho completo y en el color de la
    // marca, porque es la acción de consulta (no cobra ni cierra nada).
    botonCuenta: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 14,
        marginTop: 16,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: COLOR.marca,
        backgroundColor: '#f0fdfa',
    },
    botonCuentaTexto: {
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.marcaOscuro,
    },
    boton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 14,
        borderRadius: 12,
    },
    botonPrimario: {
        backgroundColor: COLOR.marca,
    },
    botonSecundario: {
        backgroundColor: '#f1f5f9',
    },
    botonDeshabilitado: {
        opacity: 0.5,
    },
    botonPrimarioTexto: {
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#ffffff',
    },
    botonSecundarioTexto: {
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
});
