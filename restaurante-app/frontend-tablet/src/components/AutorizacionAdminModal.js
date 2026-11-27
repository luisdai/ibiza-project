// ============================================================
//  components/AutorizacionAdminModal.js — PIN del administrador
//
//  Cuando un mesero quiere hacer algo sensible (modificar/cancelar una
//  cuenta) la app le pide el PIN del administrador. El PIN no se guarda
//  ni cambia la sesión: se cambia por una autorización de vida corta
//  (`POST /auth/autorizacion`) que viaja en el header X-Autorizacion.
//
//  Uso:
//      <AutorizacionAdminModal
//          visible={pidiendoPin}
//          onClose={() => setPidiendoPin(false)}
//          onAutorizado={(autorizacion) => { ... }}
//      />
// ============================================================
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, Pressable, ActivityIndicator } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import Numpad from './Numpad';
import { FUENTE, COLOR } from '../theme';

const LARGO_PIN = 4;

export default function AutorizacionAdminModal({
    visible,
    onClose,
    onAutorizado,
    titulo = 'Autorización del administrador',
    detalle = 'Pídele su PIN al administrador para continuar.',
}) {
    const [pin, setPin] = useState('');
    const [cargando, setCargando] = useState(false);
    const [error, setError] = useState(null);

    useEffect(() => {
        if (visible) {
            setPin('');
            setError(null);
            setCargando(false);
        }
    }, [visible]);

    const digito = (d) => {
        if (cargando) return;
        setError(null);
        setPin((p) => (p.length >= LARGO_PIN ? p : p + d));
    };

    const borrar = () => setPin((p) => p.slice(0, -1));

    const confirmar = async () => {
        if (pin.length !== LARGO_PIN || cargando) return;
        setCargando(true);
        setError(null);
        try {
            const { data } = await api.post('/auth/autorizacion', { pin });
            setPin('');
            onAutorizado(data.autorizacion, data.admin);
        } catch (e) {
            // PIN equivocado o usuario sin rol admin → mensaje claro y la
            // acción original se queda detenida (no se cancela nada).
            const status = e?.response?.status;
            setError(status === 401 || status === 403
                ? 'PIN inválido'
                : mensajeError(e, 'No se pudo autorizar'));
            setPin('');
        } finally {
            setCargando(false);
        }
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.overlay}>
                <View style={styles.tarjeta}>
                    <View style={styles.cabecera}>
                        <View style={styles.iconoCaja}>
                            <MaterialCommunityIcons name="shield-key-outline" size={24} color={COLOR.marca} />
                        </View>
                        <View style={styles.cabeceraTexto}>
                            <Text style={styles.titulo}>{titulo}</Text>
                            <Text style={styles.detalle}>{detalle}</Text>
                        </View>
                        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Cerrar">
                            <MaterialCommunityIcons name="close" size={26} color={COLOR.gris} />
                        </Pressable>
                    </View>

                    {/* Mismo indicador de 4 puntos que el login */}
                    <View style={styles.puntos} accessibilityLabel={`PIN de ${pin.length} dígitos`}>
                        {[0, 1, 2, 3].map((i) => (
                            <View key={i} style={[styles.punto, i < pin.length && styles.puntoLleno]} />
                        ))}
                    </View>

                    {error ? (
                        <View style={styles.errorCaja}>
                            <MaterialCommunityIcons name="alert-circle" size={18} color={COLOR.rojoAcento} />
                            <Text style={styles.errorTexto}>{error}</Text>
                        </View>
                    ) : null}

                    {cargando ? (
                        <ActivityIndicator size="large" color={COLOR.marca} style={styles.cargando} />
                    ) : (
                        <Numpad
                            onDigit={digito}
                            onDelete={borrar}
                            onEnter={confirmar}
                            enterLabel="Autorizar"
                            disabledEnter={pin.length !== LARGO_PIN}
                        />
                    )}
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(15,23,42,0.5)',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
    },
    tarjeta: {
        width: '100%',
        maxWidth: 520,
        backgroundColor: '#ffffff',
        borderRadius: 22,
        paddingHorizontal: 22,
        paddingTop: 18,
        paddingBottom: 24,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        marginBottom: 16,
    },
    iconoCaja: {
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: COLOR.marcaSuave,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cabeceraTexto: { flex: 1 },
    titulo: {
        fontSize: 19,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    detalle: {
        fontSize: 14,
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
    },
    puntos: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 14,
        marginBottom: 16,
    },
    punto: {
        width: 18,
        height: 18,
        borderRadius: 9,
        backgroundColor: COLOR.loginPunto,
        borderWidth: 1,
        borderColor: '#c3ccd8',
    },
    puntoLleno: {
        backgroundColor: COLOR.marcaOscuro,
        borderColor: COLOR.marcaOscuro,
    },
    errorCaja: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: '#fef2f2',
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        marginBottom: 12,
    },
    errorTexto: {
        color: '#b91c1c',
        fontSize: 14,
        fontFamily: FUENTE.semibold,
        fontWeight: '600',
        flexShrink: 1,
    },
    cargando: { paddingVertical: 40 },
});
