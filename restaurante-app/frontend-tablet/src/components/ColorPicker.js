// ============================================================
//  components/ColorPicker.js — Selector de colores para admin
//  Permite elegir colores predefinidos o personalizados.
// ============================================================
import React, { useState, useRef, useEffect } from 'react';
import { View, Text, Pressable, Animated, Modal, TextInput, TouchableWithoutFeedback } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';

// Paleta de colores predefinidos
const COLORES_PREDEFINIDOS = [
    '#16a34a', '#22c55e', '#4ade80', // Verdes
    '#f97316', '#fb923c', '#fdba74', // Naranjas
    '#2563eb', '#3b82f6', '#60a5fa', // Azules
    '#ef4444', '#f87171', '#fca5a5', // Rojos
    '#8b5cf6', '#a78bfa', '#c4b5fd', // Violetas
    '#ec4899', '#f472b6', '#f9a8d4', // Rosas
    '#64748b', '#94a3b8', '#cbd5e1', // Grises
    '#0f172a', '#334155', '#475569', // Oscuros
];

export default function ColorPicker({ 
    visible, 
    colorActual, 
    onSeleccionar, 
    onCerrar,
    titulo = 'Seleccionar color'
}) {
    const [colorCustom, setColorCustom] = useState(colorActual || '#000000');
    const scaleAnim = useRef(new Animated.Value(0.8)).current;
    const opacityAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        setColorCustom(colorActual || '#000000');
    }, [colorActual, visible]);

    useEffect(() => {
        if (visible) {
            Animated.parallel([
                Animated.spring(scaleAnim, {
                    toValue: 1,
                    friction: 5,
                    tension: 40,
                    useNativeDriver: true,
                }),
                Animated.timing(opacityAnim, {
                    toValue: 1,
                    duration: 150,
                    useNativeDriver: true,
                }),
            ]).start();
        } else {
            Animated.parallel([
                Animated.spring(scaleAnim, {
                    toValue: 0.8,
                    friction: 5,
                    useNativeDriver: true,
                }),
                Animated.timing(opacityAnim, {
                    toValue: 0,
                    duration: 100,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [visible]);

    if (!visible) return null;

    return (
        <Modal
            visible={visible}
            transparent
            animationType="none"
            onRequestClose={onCerrar}
        >
            <TouchableWithoutFeedback onPress={onCerrar}>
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
                            <View style={styles.header}>
                                <Text style={styles.titulo}>{titulo}</Text>
                                <Pressable onPress={onCerrar} style={styles.botonCerrar}>
                                    <MaterialCommunityIcons name="close" size={22} color="#ffffff" />
                                </Pressable>
                            </View>

                            <View style={styles.contenido}>
                                {/* Vista previa del color */}
                                <View style={styles.vistaPrevia}>
                                    <View style={[styles.colorPreview, { backgroundColor: colorCustom }]} />
                                    <Text style={styles.colorHex}>{colorCustom}</Text>
                                </View>

                                {/* Colores predefinidos */}
                                <Text style={styles.seccionTitulo}>Colores predefinidos</Text>
                                <View style={styles.grid}>
                                    {COLORES_PREDEFINIDOS.map((color) => (
                                        <Pressable
                                            key={color}
                                            style={[
                                                styles.colorBoton,
                                                { backgroundColor: color },
                                                colorCustom === color && styles.colorBotonSeleccionado
                                            ]}
                                            onPress={() => setColorCustom(color)}
                                        >
                                            {colorCustom === color && (
                                                <MaterialCommunityIcons 
                                                    name="check" 
                                                    size={18} 
                                                    color="#ffffff" 
                                                />
                                            )}
                                        </Pressable>
                                    ))}
                                </View>

                                {/* Input de color personalizado */}
                                <Text style={styles.seccionTitulo}>Color personalizado (HEX)</Text>
                                <View style={styles.inputFila}>
                                    <TextInput
                                        style={styles.input}
                                        value={colorCustom}
                                        onChangeText={setColorCustom}
                                        placeholder="#000000"
                                        placeholderTextColor={COLOR.grisClaro}
                                        maxLength={7}
                                        autoCapitalize="none"
                                    />
                                    <View style={[styles.colorInputPreview, { backgroundColor: colorCustom }]} />
                                </View>

                                {/* Botones */}
                                <View style={styles.acciones}>
                                    <Pressable 
                                        style={[styles.boton, styles.botonSecundario]}
                                        onPress={onCerrar}
                                    >
                                        <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                                    </Pressable>
                                    <Pressable 
                                        style={[styles.boton, styles.botonPrimario]}
                                        onPress={() => onSeleccionar(colorCustom)}
                                    >
                                        <MaterialCommunityIcons name="check" size={18} color="#ffffff" />
                                        <Text style={styles.botonPrimarioTexto}>Aplicar</Text>
                                    </Pressable>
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
        width: '100%',
        maxWidth: 380,
        backgroundColor: COLOR.blanco,
        borderRadius: 20,
        overflow: 'hidden',
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        backgroundColor: COLOR.marca,
    },
    titulo: {
        fontSize: 18,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#ffffff',
    },
    botonCerrar: {
        padding: 6,
        borderRadius: 16,
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
    },
    contenido: {
        padding: 16,
    },
    vistaPrevia: {
        alignItems: 'center',
        marginBottom: 20,
    },
    colorPreview: {
        width: 80,
        height: 80,
        borderRadius: 40,
        borderWidth: 4,
        borderColor: COLOR.borde,
        marginBottom: 8,
    },
    colorHex: {
        fontSize: 16,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    seccionTitulo: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.gris,
        marginBottom: 10,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 20,
    },
    colorBoton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: 'transparent',
    },
    colorBotonSeleccionado: {
        borderColor: COLOR.texto,
        transform: [{ scale: 1.1 }],
    },
    inputFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 20,
    },
    input: {
        flex: 1,
        height: 44,
        borderWidth: 2,
        borderColor: COLOR.borde,
        borderRadius: 12,
        paddingHorizontal: 14,
        fontSize: 16,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
    },
    colorInputPreview: {
        width: 44,
        height: 44,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: COLOR.borde,
    },
    acciones: {
        flexDirection: 'row',
        gap: 10,
    },
    boton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 12,
        borderRadius: 10,
    },
    botonPrimario: {
        backgroundColor: COLOR.marca,
    },
    botonSecundario: {
        backgroundColor: '#f1f5f9',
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
