// ============================================================
//  components/PantallaSincronizando.js — carga inicial fluida
//  Muestra una animación limpia mientras la app busca el servidor
//  local. No muestra errores bloqueantes: el reintento es automático.
// ============================================================
import React, { useEffect, useRef } from 'react';
import { View, Text, Animated, Easing } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useServerStore } from '../store/useServerStore';
import { NOMBRE_RESTAURANTE } from '../config';
import { FUENTE, COLOR } from '../theme';

export default function PantallaSincronizando() {
    const estado = useServerStore((s) => s.estado);
    const ip = useServerStore((s) => s.ip);
    const subred = useServerStore((s) => s.subred);
    const probados = useServerStore((s) => s.probados);
    const total = useServerStore((s) => s.total);

    // Animación de pulso del ícono (rotación suave + escala)
    const giro = useRef(new Animated.Value(0)).current;
    const pulso = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        const a = Animated.loop(
            Animated.timing(giro, {
                toValue: 1,
                duration: 1600,
                easing: Easing.inOut(Easing.quad),
                useNativeDriver: false,
            })
        );
        const b = Animated.loop(
            Animated.sequence([
                Animated.timing(pulso, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: false }),
                Animated.timing(pulso, { toValue: 0, duration: 900, easing: Easing.in(Easing.quad), useNativeDriver: false }),
            ])
        );
        a.start();
        b.start();
        return () => { a.stop(); b.stop(); };
    }, [giro, pulso]);

    const rotacion = giro.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
    const escala = pulso.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] });
    const opacidad = pulso.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });

    return (
        <View style={styles.fondo}>
            <View style={styles.logo}>
                <MaterialCommunityIcons name="silverware-fork-knife" size={52} color={COLOR.marcaOscuro} />
            </View>
            <Text style={styles.nombre}>{NOMBRE_RESTAURANTE}</Text>

            <Animated.View
                style={[
                    styles.radar,
                    { transform: [{ rotate: rotacion }, { scale: escala }], opacity: opacidad },
                ]}
            >
                <MaterialCommunityIcons name="radar" size={46} color={COLOR.marca} />
            </Animated.View>

            <Text style={styles.mensaje}>Conectando con el servidor…</Text>

            {estado === 'sin_conexion' ? (
                <Text style={styles.submensaje}>
                    El servidor no respondió. Puedes seguir tomando pedidos: se guardan y se envían solos.
                </Text>
            ) : null}

            {subred ? (
                <Text style={styles.progreso}>
                    {estado === 'sin_conexion' ? 'Buscando' : 'Verificando'} en {subred}
                    {total ? ` · ${Math.min(probados, total)}/${total} IPs` : ''}
                </Text>
            ) : ip ? (
                <Text style={styles.progreso}>Servidor detectado en {ip}</Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: COLOR.loginFondo,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    logo: {
        width: 104,
        height: 104,
        borderRadius: 26,
        backgroundColor: COLOR.loginLogoFondo,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
        shadowColor: '#000',
        shadowOpacity: 0.08,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 5 },
        elevation: 3,
    },
    nombre: {
        fontSize: 28,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.loginTitulo,
        textAlign: 'center',
        marginBottom: 36,
    },
    radar: {
        marginBottom: 26,
    },
    mensaje: {
        fontSize: 17,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.loginSub,
        textAlign: 'center',
    },
    submensaje: {
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        textAlign: 'center',
        marginTop: 10,
    },
    progreso: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.grisClaro,
        textAlign: 'center',
        marginTop: 14,
    },
});