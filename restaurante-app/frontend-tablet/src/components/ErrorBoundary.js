// ============================================================
//  components/ErrorBoundary.js — red de seguridad de la UI
//  Si cualquier componente lanza durante el render, en vez de una
//  pantalla en blanco (White Screen of Death) se muestra un aviso
//  amigable con opción de reintentar.
// ============================================================
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';

export default class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    componentDidCatch(error, info) {
        console.warn('[ErrorBoundary] Error capturado:', error, info);
    }

    render() {
        if (this.state.error) {
            return (
                <View style={styles.fondo}>
                    <MaterialCommunityIcons name="alert-decagram-outline" size={54} color={COLOR.rojo} />
                    <Text style={styles.titulo}>Algo salió mal</Text>
                    <Text style={styles.mensaje}>
                        La app encontró un problema inesperado. Toca el botón para volver a intentarlo.
                    </Text>
                    <Pressable
                        style={styles.boton}
                        onPress={() => this.setState({ error: null })}
                        accessibilityLabel="Reintentar"
                    >
                        <Text style={styles.botonTexto}>Reintentar</Text>
                    </Pressable>
                </View>
            );
        }
        return this.props.children;
    }
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: '#ffffff',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    titulo: {
        fontSize: 22,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
        marginTop: 14,
    },
    mensaje: {
        fontSize: 15,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        textAlign: 'center',
        marginTop: 10,
        marginBottom: 24,
    },
    boton: {
        backgroundColor: COLOR.marca,
        borderRadius: 12,
        paddingHorizontal: 28,
        paddingVertical: 14,
    },
    botonTexto: {
        color: '#ffffff',
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
});