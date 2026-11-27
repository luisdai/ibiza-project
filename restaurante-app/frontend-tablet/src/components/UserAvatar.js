// ============================================================
//  components/UserAvatar.js — Avatar circular del usuario
//  Muestra imagen de perfil o iniciales como fallback.
// ============================================================
import React from 'react';
import { View, Text, Image } from 'react-native';
import { StyleSheet } from '../estilos';
import { FUENTE } from '../theme';

// Colores de fondo por defecto para avatares sin imagen
const AVATAR_COLORS = [
    '#0f766e', '#7c3aed', '#dc2626', '#d97706', '#2563eb',
    '#059669', '#9333ea', '#e11d48', '#ea580c', '#0284c7',
];

function getColor(nombre) {
    if (!nombre) return AVATAR_COLORS[0];
    let hash = 0;
    for (let i = 0; i < nombre.length; i++) {
        hash = nombre.charCodeAt(i) + ((hash << 5) - hash);
    }
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getIniciales(nombre) {
    if (!nombre) return '?';
    const partes = nombre.trim().split(/\s+/);
    if (partes.length === 1) return partes[0].charAt(0).toUpperCase();
    return (partes[0].charAt(0) + partes[partes.length - 1].charAt(0)).toUpperCase();
}

export default function UserAvatar({ nombre, uri, size = 44, style }) {
    const bgColor = getColor(nombre);
    const iniciales = getIniciales(nombre);
    const fontSize = size * 0.38;

    return (
        <View style={[styles.container, { width: size, height: size, borderRadius: size / 2 }, style]}>
            {uri ? (
                <Image
                    source={{ uri }}
                    style={[styles.image, { width: size, height: size, borderRadius: size / 2 }]}
                    resizeMode="cover"
                />
            ) : (
                <View style={[styles.fallback, { backgroundColor: bgColor, width: size, height: size, borderRadius: size / 2 }]}>
                    <Text style={[styles.iniciales, { fontSize }]}>{iniciales}</Text>
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        overflow: 'hidden',
    },
    image: {
        width: '100%',
        height: '100%',
    },
    fallback: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    iniciales: {
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#ffffff',
    },
});
