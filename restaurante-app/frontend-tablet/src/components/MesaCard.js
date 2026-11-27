// ============================================================
//  components/MesaCard.js — Mesa visual tipo Floorplan 2D
//  Dimensión compacta, sillas decorativas, formas variadas.
//  Solo visual: no toca lógica ni handlers.
// ============================================================
import React, { useRef } from 'react';
import { View, Text, Pressable, Animated } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { deBase, convertir, formatear } from '../utils/moneda';
import { useAppStore } from '../store/useAppStore';
import { FUENTE, COLOR } from '../theme';

// ─── Colores por defecto (fallback) ─────────────────────────
const COLORES_DEFAULT = {
    libre:     { color: '#94a3b8', bg: '#ffffff',  border: '#d1d5db' },
    ocupada:   { color: '#ffffff', bg: '#FF6B4A',  border: '#FF6B4A' },
    reservada: { color: '#1e3a8a', bg: '#93c5fd',  border: '#3b82f6' },
    inactiva:  { color: '#9ca3af', bg: '#e5e7eb',  border: '#d1d5db' },
};

// ─── Silla decorativa (position: absolute) ──────────────────
function Silla({ position, color }) {
    const size = 14;
    const styleMap = {
        top:    { top: -18, left: '50%', marginLeft: -size / 2 },
        bottom: { bottom: -18, left: '50%', marginLeft: -size / 2 },
        left:   { left: -18, top: '50%', marginTop: -size / 2 },
        right:  { right: -18, top: '50%', marginTop: -size / 2 },
    };
    return (
        <View
            style={[
                styles.silla,
                { backgroundColor: color },
                styleMap[position],
            ]}
        />
    );
}

// `forma`:
//   'mesa'    → tarjeta cuadrada con 4 sillas (jardín)
//   'redonda' → mesa redonda con 4 sillas (interior), misma silueta que la
//               barra pero tamaño de mesa
//   'barra'   → taburete redondo con UNA silla (barra). Las sillas se dibujan
//               con el MISMO componente y el mismo tamaño (14 px) que en el
//               resto del salón, como se pidió.
export default function MesaCard({ mesa, moneda, tasasMap, onPress, onVerQr, forma = 'mesa' }) {
    const coloresMesas = useAppStore((s) => s.coloresMesas);
    const estado = mesa.estado || 'libre';
    const esBarra = forma === 'barra';
    const esRedonda = forma === 'redonda';

    const fallback = COLORES_DEFAULT[estado] || COLORES_DEFAULT.libre;
    const custom = coloresMesas[estado] || {};
    const bgColor = custom.bgColor || fallback.bg;
    const txtColor = custom.color || fallback.color;
    const isOcupada = estado === 'ocupada' || estado === 'reservada';
    const isLibre = estado === 'libre';

    // El acumulado de la mesa se muestra desde su importe en pesos (la
    // cuenta se lleva en pesos): así dos monedas distintas no se mezclan
    // en el redondeo.
    const total = mesa.total_acumulado_cop != null
        ? deBase(mesa.total_acumulado_cop, moneda, tasasMap)
        : convertir(mesa.total_acumulado_usd, moneda, tasasMap);

    const scaleAnim = useRef(new Animated.Value(1)).current;
    const handlePressIn = () => {
        Animated.spring(scaleAnim, { toValue: 0.92, friction: 3, useNativeDriver: true }).start();
    };
    const handlePressOut = () => {
        Animated.spring(scaleAnim, { toValue: 1, friction: 3, useNativeDriver: true }).start();
    };

    // Color de las sillas: misma tonalidad que la mesa pero más suave
    const sillaColor = isOcupada ? bgColor + '99' : '#d1d5db';

    return (
        <Animated.View style={{ transform: [{ scale: scaleAnim }], margin: 10 }}>
            <Pressable
                style={[
                    styles.mesa,
                    esRedonda && styles.mesaRedonda,
                    esBarra && styles.mesaBarra,
                    { backgroundColor: bgColor },
                    isLibre && styles.mesaLibre,
                ]}
                onPress={onPress}
                onPressIn={handlePressIn}
                onPressOut={handlePressOut}
                accessibilityLabel={esBarra ? `Barra ${mesa.numero}, ${estado}` : `Mesa ${mesa.numero}, ${estado}`}
            >
                {/* Sillas decorativas (en la barra, un solo taburete al frente) */}
                <Silla position="top"    color={sillaColor} />
                {!esBarra && (
                    <>
                        <Silla position="bottom" color={sillaColor} />
                        <Silla position="left"   color={sillaColor} />
                        <Silla position="right"  color={sillaColor} />
                    </>
                )}

                {/* Badge de estado */}
                {isOcupada && (
                    <View style={styles.badge}>
                        <MaterialCommunityIcons name="check" size={10} color="#fff" />
                    </View>
                )}

                {/* Botón Ver QR del menú cliente */}
                {onVerQr && (
                    <Pressable
                        style={styles.botonQr}
                        onPress={() => onVerQr(mesa)}
                        hitSlop={6}
                        accessibilityLabel={`Ver QR del menú de la mesa ${mesa.numero}`}
                    >
                        <MaterialCommunityIcons name="qrcode" size={15} color={COLOR.marcaOscuro} />
                    </Pressable>
                )}

                {/* Número de mesa (en la barra el número ya viene como "B1") */}
                <Text style={[styles.numero, esBarra && styles.numeroBarra, { color: txtColor }]}>
                    {esBarra ? mesa.numero : `T${mesa.numero}`}
                </Text>

                {/* Info ocupada */}
                {estado === 'ocupada' && total > 0 && (
                    <>
                        <View style={styles.infoFila}>
                            <MaterialCommunityIcons name="cash" size={11} color={txtColor} />
                            <Text style={[styles.infoTexto, { color: txtColor }]}>
                                {formatear(total, moneda)}
                            </Text>
                        </View>
                        <View style={styles.infoFila}>
                            <MaterialCommunityIcons name="clock-outline" size={11} color={txtColor} />
                            <Text style={[styles.infoTexto, { color: txtColor }]}>0:10h</Text>
                        </View>
                    </>
                )}
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    mesa: {
        width: 110,
        height: 110,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
        borderWidth: 1,
        borderColor: '#d1d5db',
        shadowColor: '#000',
        shadowOpacity: 0.1,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 4,
    },
    mesaLibre: {
        shadowOpacity: 0.06,
        elevation: 2,
        borderColor: '#9ca3af',
    },
    // Mesa redonda del interior: mismo tamaño que las cuadradas, silueta
    // circular como el taburete de la barra.
    mesaRedonda: {
        borderRadius: 55,
    },
    // Taburete de barra: redondo y algo más pequeño que una mesa
    mesaBarra: {
        width: 84,
        height: 84,
        borderRadius: 42,
    },
    numeroBarra: {
        fontSize: 18,
    },
    silla: {
        position: 'absolute',
        width: 14,
        height: 14,
        borderRadius: 7,
    },
    badge: {
        position: 'absolute',
        top: 6,
        right: 6,
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: '#22c55e',
        alignItems: 'center',
        justifyContent: 'center',
    },
    botonQr: {
        position: 'absolute',
        top: 6,
        left: 6,
        width: 26,
        height: 26,
        borderRadius: 13,
        backgroundColor: 'rgba(255, 255, 255, 0.92)',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
        elevation: 3,
    },
    numero: {
        fontSize: 22,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    infoFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        marginTop: 2,
    },
    infoTexto: {
        fontSize: 11,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
    },
});
