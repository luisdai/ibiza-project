// ============================================================
//  components/PersonSelector.js — Selección de cantidad de personas
//  Microinteracción estilo WhatsApp:
//  - Bounce elástico en el círculo indicador
//  - Trazado progresivo del checkmark (mock sin SVG)
//  - Bloqueo de clics durante animación
//  - Callback onSelectPeople(count) tras ~350ms
// ============================================================
import React, { useRef, useState, useEffect } from 'react';
import { View, Text, Pressable, Animated, Easing } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';

// Opciones de comensales
const OPCIONES = [1, 2, 3, 4, 5, 6];

// ─── Componente Check animado (mock SVG con View + Opacity) ──
function AnimatedCheck({ visible, color = '#ffffff' }) {
    const scaleAnim = useRef(new Animated.Value(0)).current;
    const opacityAnim = useRef(new Animated.Value(0)).current;
    const rotateAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (visible) {
            // Secuencia: escala + rotación + opacidad
            Animated.sequence([
                Animated.parallel([
                    Animated.spring(scaleAnim, {
                        toValue: 1.2,
                        friction: 4,
                        tension: 120,
                        useNativeDriver: true,
                    }),
                    Animated.timing(rotateAnim, {
                        toValue: 1,
                        duration: 200,
                        easing: Easing.out(Easing.cubic),
                        useNativeDriver: true,
                    }),
                    Animated.timing(opacityAnim, {
                        toValue: 1,
                        duration: 100,
                        useNativeDriver: true,
                    }),
                ]),
                Animated.spring(scaleAnim, {
                    toValue: 1,
                    friction: 5,
                    tension: 80,
                    useNativeDriver: true,
                }),
            ]).start();
        } else {
            Animated.parallel([
                Animated.timing(scaleAnim, {
                    toValue: 0,
                    duration: 150,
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

    const rotation = rotateAnim.interpolate({
        inputRange: [0, 1],
        outputRange: ['-45deg', '0deg'],
    });

    if (!visible) return null;

    return (
        <Animated.View
            style={[
                styles.checkContainer,
                {
                    transform: [{ scale: scaleAnim }, { rotate: rotation }],
                    opacity: opacityAnim,
                },
            ]}
        >
            <MaterialCommunityIcons name="check-bold" size={18} color={color} />
        </Animated.View>
    );
}

// ─── Componente Opción de persona ─────────────────────────────
function OpcionPersona({ cantidad, seleccionada, onPress, bloqueado, index }) {
    const scaleAnim = useRef(new Animated.Value(1)).current;
    const isAnimating = useRef(false);

    // Efecto bounce cuando se selecciona
    useEffect(() => {
        if (seleccionada) {
            isAnimating.current = true;

            // Resetear escala antes de iniciar bounce
            scaleAnim.setValue(1);

            // Secuencia de bounce estilo WhatsApp
            Animated.sequence([
                // Primer rebote: crecer
                Animated.spring(scaleAnim, {
                    toValue: 1.25,
                    friction: 3,
                    tension: 150,
                    useNativeDriver: true,
                }),
                // Segundo rebote: encoger
                Animated.spring(scaleAnim, {
                    toValue: 0.9,
                    friction: 4,
                    tension: 100,
                    useNativeDriver: true,
                }),
                // Tercer rebote: estabilizar
                Animated.spring(scaleAnim, {
                    toValue: 1,
                    friction: 5,
                    tension: 80,
                    useNativeDriver: true,
                }),
            ]).start(() => {
                isAnimating.current = false;
            });
        } else {
            // Resetear animación cuando se deselecciona
            isAnimating.current = false;
            scaleAnim.setValue(1);
        }
    }, [seleccionada]);

    const handlePressIn = () => {
        if (!bloqueado) {
            Animated.spring(scaleAnim, {
                toValue: 0.92,
                friction: 3,
                useNativeDriver: true,
            }).start();
        }
    };

    const handlePressOut = () => {
        if (!bloqueado) {
            Animated.spring(scaleAnim, {
                toValue: seleccionada ? 1 : 1,
                friction: 3,
                useNativeDriver: true,
            }).start();
        }
    };

    // Colores directos (sin interpolación animada) para que se apliquen inmediatamente
    const backgroundColor = seleccionada ? '#0f766e' : '#f1f5f9';
    const borderColor = seleccionada ? '#0f766e' : '#e2e8f0';
    const textColor = seleccionada ? '#ffffff' : '#334155';

    // Número de sillas (decorativo)
    const numSillas = Math.min(cantidad, 4); // Máximo 4 sillas visuales

    return (
        <Animated.View
            style={[
                styles.opcionWrapper,
                {
                    transform: [{ scale: scaleAnim }],
                },
            ]}
        >
            <Pressable
                style={[
                    styles.opcion,
                    { backgroundColor, borderColor },
                    bloqueado && styles.opcionBloqueada,
                ]}
                onPress={() => onPress(cantidad)}
                onPressIn={handlePressIn}
                onPressOut={handlePressOut}
                disabled={bloqueado}
                accessibilityLabel={`${cantidad} personas`}
            >
                {/* Check animado */}
                <AnimatedCheck visible={seleccionada} color="#ffffff" />

                {/* Número de personas */}
                <Text style={[styles.numeroPersonas, { color: textColor }]}>
                    {cantidad}
                </Text>

                {/* Sillas decorativas */}
                <View style={styles.sillasFila}>
                    {Array.from({ length: numSillas }).map((_, i) => (
                        <View
                            key={i}
                            style={[
                                styles.sillaMini,
                                { backgroundColor: seleccionada ? 'rgba(255,255,255,0.4)' : '#cbd5e1' },
                            ]}
                        />
                    ))}
                </View>

                {/* Texto "persona(s)" */}
                <Text style={[styles.personaTexto, { color: seleccionada ? 'rgba(255,255,255,0.9)' : '#64748b' }]}>
                    {cantidad === 1 ? 'persona' : 'personas'}
                </Text>
            </Pressable>
        </Animated.View>
    );
}

// ─── Componente Principal ──────────────────────────────────────
export default function PersonSelector({ onSelectPeople, defaultSelection = null }) {
    const [seleccion, setSeleccion] = useState(defaultSelection);
    const [bloqueado, setBloqueado] = useState(false);

    const handleSelect = (count) => {
        if (bloqueado) return;

        // Si ya está seleccionada la misma opción, no hacer nada
        if (seleccion === count) return;

        // Bloquear brevemente para evitar doble clic durante animación
        setBloqueado(true);
        setSeleccion(count);

        // Desbloquear después de la animación (~400ms) para permitir cambiar
        setTimeout(() => {
            setBloqueado(false);
            if (onSelectPeople) {
                onSelectPeople(count);
            }
        }, 400);
    };

    return (
        <View style={styles.container}>
            <Text style={styles.titulo}>¿Cuántas personas?</Text>
            <Text style={styles.subtitulo}>Selecciona la cantidad de comensales</Text>

            <View style={styles.grid}>
                {OPCIONES.map((cant, index) => (
                    <OpcionPersona
                        key={cant}
                        cantidad={cant}
                        seleccionada={seleccion === cant}
                        onPress={handleSelect}
                        bloqueado={bloqueado}
                        index={index}
                    />
                ))}
            </View>

            {/* Indicador visual de selección */}
            {seleccion && (
                <Animated.View style={styles.indicador}>
                    <MaterialCommunityIcons name="account-group" size={18} color={COLOR.marca} />
                    <Text style={styles.indicadorTexto}>
                        {seleccion} {seleccion === 1 ? 'persona seleccionada' : 'personas seleccionadas'}
                    </Text>
                </Animated.View>
            )}
        </View>
    );
}

// ─── Estilos ──────────────────────────────────────────────────
const styles = StyleSheet.create({
    container: {
        padding: 16,
    },
    titulo: {
        fontSize: 20,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        marginBottom: 4,
    },
    subtitulo: {
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginBottom: 20,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 12,
        justifyContent: 'center',
    },
    opcionWrapper: {
        width: 100,
    },
    opcion: {
        width: 100,
        height: 110,
        borderRadius: 18,
        borderWidth: 2,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
    },
    opcionBloqueada: {
        opacity: 0.7,
    },
    // ─── Check animado ──────────────────────────────────────
    checkContainer: {
        position: 'absolute',
        top: 8,
        right: 8,
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.2)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    // ─── Número ─────────────────────────────────────────────
    numeroPersonas: {
        fontSize: 32,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        marginBottom: 4,
    },
    // ─── Sillas decorativas ─────────────────────────────────
    sillasFila: {
        flexDirection: 'row',
        gap: 4,
        marginBottom: 4,
    },
    sillaMini: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
    // ─── Texto ──────────────────────────────────────────────
    personaTexto: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
    },
    // ─── Indicador ──────────────────────────────────────────
    indicador: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 20,
        paddingVertical: 10,
        paddingHorizontal: 16,
        backgroundColor: '#f0fdfa',
        borderRadius: 12,
        alignSelf: 'center',
    },
    indicadorTexto: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.marca,
    },
});
