// ============================================================
//  screens/LoginScreen.js — login por PIN con teclado táctil
//
//  Pantalla de entrada: la FOTO de Ibiza al atardecer de fondo
//  (assets/login-fondo.png) con un velo oscuro encima, para que la marca y
//  las teclas —que son claras— se lean siempre. El velo es lo que hace que
//  funcione con cualquier foto: los colores de esta pantalla NO siguen al
//  tema (van fijos en claro) porque el fondo es oscuro en los dos temas.
//
//  Aquí no se escribe el nombre del restaurante: lo dice el logo.
//  Sólo se usa esta pantalla; el teclado es `components/Numpad` con la
//  variante oscura (el mismo componente sirve el PIN del administrador,
//  que va sobre fondo claro).
// ============================================================
import React, { useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, KeyboardAvoidingView, Platform, Image } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { useAuthStore } from '../store/useAuthStore';
import Numpad from '../components/Numpad';
import { NOMBRE_RESTAURANTE } from '../config';
// COLOR no se usa a propósito: esta pantalla va fija en claro (ver arriba).
import { FUENTE } from '../theme';

// Relación de aspecto de assets/logo-ibiza.png, que ya viene recortado al
// contenido real con scripts/recortar-logo.js (1824×774 ≈ 2.36:1).
const LOGO_ASPECTO = 1824 / 774;
const ANCHO_LOGO = 300;

// Logo de la marca (assets/logo-ibiza.png). Es RGBA, así que se apoya
// directamente sobre la foto sin caja ni fondo propio.
const LOGO = require('../../assets/logo-ibiza.png');

// Foto de fondo: la bahía de Ibiza al atardecer (assets/login-fondo.png).
const FONDO = require('../../assets/login-fondo.png');

export default function LoginScreen() {
    const [pin, setPin] = useState('');
    const [cargando, setCargando] = useState(false);
    const [error, setError] = useState(null);
    const setAuth = useAuthStore((s) => s.setAuth);

    // El PIN es de 4 dígitos exactos (igual que en el backend).
    const LARGO_PIN = 4;

    const digito = (d) => {
        if (cargando) return;
        setError(null);
        setPin((p) => (p.length >= LARGO_PIN ? p : p + d));
    };

    const borrar = () => setPin((p) => p.slice(0, -1));

    const puedeEntrar = pin.length === LARGO_PIN && !cargando;

    const entrar = async () => {
        if (!puedeEntrar) return;
        setCargando(true);
        setError(null);
        try {
            const { data } = await api.post('/auth/pin', { pin });
            setAuth(data.token, data.usuario);
            setPin('');
        } catch (e) {
            setError(mensajeError(e));
            setPin('');
        } finally {
            setCargando(false);
        }
    };

    return (
        <KeyboardAvoidingView
            style={styles.fondo}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
            {/* La foto cubre toda la pantalla y el velo la oscurece: el
                contenido de encima es claro y se lee sobre cualquier zona. */}
            <Image
                source={FONDO}
                style={styles.foto}
                resizeMode="cover"
                accessibilityLabel="Bahía de Ibiza al atardecer"
            />
            <View style={styles.velo} />

            <View style={styles.centro}>
                <Image
                    source={LOGO}
                    style={styles.logo}
                    resizeMode="contain"
                    accessibilityLabel={NOMBRE_RESTAURANTE}
                />
                <Text style={styles.sub}>{cargando ? 'Verificando…' : 'Ingresa tu PIN'}</Text>

                {/* Indicador de PIN */}
                <View style={styles.puntos} accessibilityLabel={`PIN de ${pin.length} dígitos`}>
                    {[0, 1, 2, 3].map((i) => (
                        <View key={i} style={[styles.punto, i < pin.length && styles.puntoLleno]} />
                    ))}
                </View>

                {error ? (
                    <View style={styles.errorCaja}>
                        <MaterialCommunityIcons name="alert-circle" size={20} color="#fca5a5" />
                        <Text style={styles.errorTexto}>{error}</Text>
                    </View>
                ) : null}

                {cargando ? (
                    <ActivityIndicator size="large" color="#5eead4" style={styles.cargando} />
                ) : null}

                <Numpad
                    onDigit={digito}
                    onDelete={borrar}
                    onEnter={entrar}
                    enterLabel="Entrar"
                    disabledEnter={!puedeEntrar}
                    variante="oscuro"
                />
            </View>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        // Debajo de la foto (mientras carga) va un azul noche de la propia
        // imagen: sin él se vería el fondo claro del tema un instante.
        backgroundColor: '#0b0f14',
    },
    // La foto ocupa todo el contenedor (react-native-web no estira una
    // imagen sola, así que se le dan las cuatro anclas y el alto/ancho).
    foto: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: '100%',
        height: '100%',
    },
    // El velo: la capa negra que pide el diseño. Deja entrever las luces de
    // la bahía pero oscurece lo suficiente para que el logo y las teclas
    // claras se lean sin depender de lo que caiga detrás.
    velo: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(3, 7, 14, 0.62)',
    },
    centro: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
        paddingVertical: 28,
        maxWidth: 540,
        width: '100%',
        alignSelf: 'center',
    },
    // El PNG ya está recortado al contenido, así que la caja se ajusta a su
    // relación de aspecto: sin fondo, sombra ni espacio sobrante.
    // Se fijan ancho y alto explícitos porque en la web `aspectRatio` no
    // manda cuando la imagen no tiene alto propio (usa el del PNG original).
    logo: {
        width: ANCHO_LOGO,
        height: Math.round(ANCHO_LOGO / LOGO_ASPECTO),
        marginBottom: 10,
    },
    // Todo lo de esta pantalla va en claro FIJO (no sigue al tema): encima
    // de la foto oscura, un color de tema claro sería tinta oscura.
    sub: {
        fontSize: 17,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: 'rgba(255, 255, 255, 0.88)',
        marginTop: 6,
        marginBottom: 28,
    },
    puntos: {
        flexDirection: 'row',
        gap: 14,
        marginBottom: 30,
    },
    punto: {
        width: 18,
        height: 18,
        borderRadius: 9,
        backgroundColor: 'rgba(255, 255, 255, 0.18)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.55)',
    },
    puntoLleno: {
        backgroundColor: 'rgba(255, 255, 255, 0.95)',
        borderColor: 'rgba(255, 255, 255, 0.95)',
    },
    errorCaja: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: 'rgba(185, 28, 28, 0.35)',
        borderWidth: 1,
        borderColor: 'rgba(254, 202, 202, 0.45)',
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        marginBottom: 20,
        maxWidth: '100%',
    },
    errorTexto: {
        color: 'rgba(255, 226, 226, 0.96)',
        fontSize: 15,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        flexShrink: 1,
    },
    cargando: {
        marginBottom: 20,
    },
});