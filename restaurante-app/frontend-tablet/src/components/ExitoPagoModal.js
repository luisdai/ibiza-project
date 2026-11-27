// ============================================================
//  components/ExitoPagoModal.js — pantalla de éxito de cobro
//  Muestra una animación limpia de check verde ("Pago Realizado")
//  con el monto cobrado y la mesa/cuenta. Se cierra solo después
//  de ~2.5 s y la mesa vuelve a su estado disponible.
// ============================================================
import React, { useEffect, useRef } from 'react';
import { Modal, View, Text, Animated, Easing } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';

const DURACION_TOTAL_MS = 2600;

export default function ExitoPagoModal({ visible, monto, moneda, mesaNumero, cuentaId, onCerrar }) {
    const escalaCirculo = useRef(new Animated.Value(0)).current;
    const escalaCheck = useRef(new Animated.Value(0)).current;
    const opacidadTexto = useRef(new Animated.Value(0)).current;
    const translateTexto = useRef(new Animated.Value(18)).current;
    const temporizador = useRef(null);

    useEffect(() => {
        if (visible) {
            // Reinicia valores
            escalaCirculo.setValue(0);
            escalaCheck.setValue(0);
            opacidadTexto.setValue(0);
            translateTexto.setValue(18);

            // 1) El círculo verde hace spring hacia adentro
            // 2) El check hace pop (spring más tenso) + textos aparecen
            Animated.sequence([
                Animated.spring(escalaCirculo, {
                    toValue: 1,
                    useNativeDriver: true,
                    friction: 6,
                    tension: 60,
                }),
                Animated.parallel([
                    Animated.spring(escalaCheck, {
                        toValue: 1,
                        useNativeDriver: true,
                        friction: 4,
                        tension: 90,
                    }),
                    Animated.timing(opacidadTexto, {
                        toValue: 1,
                        duration: 350,
                        useNativeDriver: true,
                        easing: Easing.out(Easing.quad),
                    }),
                    Animated.timing(translateTexto, {
                        toValue: 0,
                        duration: 350,
                        useNativeDriver: true,
                        easing: Easing.out(Easing.quad),
                    }),
                ]),
            ]).start();

            // Auto-cierre: reinicia el estado de la mesa a disponible
            temporizador.current = setTimeout(onCerrar, DURACION_TOTAL_MS);
        }
        return () => clearTimeout(temporizador.current);
    }, [visible, escalaCirculo, escalaCheck, opacidadTexto, translateTexto, onCerrar]);

    const detalle = [
        monto != null && moneda ? `Monto cobrado: ${monto} ${moneda}` : null,
        mesaNumero != null ? `Mesa #${mesaNumero}` : null,
        cuentaId != null ? `Cuenta #${cuentaId}` : null,
    ].filter(Boolean).join(' · ');

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onCerrar}>
            <View style={styles.fondo}>
                <View style={styles.tarjeta}>
                    {/* Círculo verde con el check animado */}
                    <Animated.View style={[styles.circuloWrap, { transform: [{ scale: escalaCirculo }] }]}>
                        <View style={styles.circulo}>
                            <Animated.View style={{ transform: [{ scale: escalaCheck }] }}>
                                <MaterialCommunityIcons name="check" size={64} color="#ffffff" />
                            </Animated.View>
                        </View>
                    </Animated.View>

                    {/* Textos con fade + slide */}
                    <Animated.View
                        style={{
                            opacity: opacidadTexto,
                            transform: [{ translateY: translateTexto }],
                            alignItems: 'center',
                            paddingHorizontal: 8,
                        }}
                    >
                        <Text style={styles.titulo}>¡Pago Realizado con Éxito!</Text>
                        {detalle ? <Text style={styles.detalle}>{detalle}</Text> : null}
                    </Animated.View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    tarjeta: {
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 28,
        paddingVertical: 40,
        paddingHorizontal: 36,
        maxWidth: 460,
        width: '86%',
    },
    circuloWrap: {
        marginBottom: 22,
    },
    circulo: {
        width: 108,
        height: 108,
        borderRadius: 54,
        backgroundColor: '#16a34a',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#16a34a',
        shadowOpacity: 0.45,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 8 },
        elevation: 8,
    },
    titulo: {
        fontSize: 24,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
        textAlign: 'center',
    },
    detalle: {
        fontSize: 15,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        textAlign: 'center',
        marginTop: 10,
    },
});