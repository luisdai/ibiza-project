// ============================================================
//  components/AvisoSinConexion.js — aviso de conexión
//
//  Franja que se ve bajo la cabecera del mapa de mesas:
//
//   - CONECTADO con pedidos en cola → ámbar: "enviando N pedidos".
//   - SIN CONEXIÓN → rojo suave: "sin conexión (IP) · N pedidos
//     guardados", con [Reintentar] y [Cambiar IP].
//
//  Sin conexión la app sigue funcionando: las comandas se guardan en la
//  tablet y se envían solas cuando el servidor vuelve.
// ============================================================
import React, { useState } from 'react';
import { View, Text, Pressable, ActivityIndicator } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useServerStore } from '../store/useServerStore';
import { useOfflineStore } from '../store/useOfflineStore';
import { usarServidorGuardado } from '../services/conexion';
import { vaciarCola } from '../services/offline';
import { FUENTE, COLOR } from '../theme';

export default function AvisoSinConexion({ onCambiarIp }) {
    const estado = useServerStore((s) => s.estado);
    const modoLocal = useServerStore((s) => s.modoLocal);
    const ip = useServerStore((s) => s.ip);
    const pendientes = useOfflineStore((s) => s.pendientes);
    const sincronizando = useOfflineStore((s) => s.sincronizando);
    const [reintentando, setReintentando] = useState(false);

    const sinConexion = modoLocal || estado === 'sin_conexion';

    const reintentar = async () => {
        if (reintentando) return;
        setReintentando(true);
        const ok = await usarServidorGuardado({ tiempoMs: 2500 });
        if (ok) await vaciarCola().catch(() => {});
        setReintentando(false);
    };

    // Conectado y sin nada pendiente: no hay nada que avisar.
    if (!sinConexion && !pendientes) return null;

    if (!sinConexion) {
        return (
            <View style={[styles.barra, styles.ambar]}>
                <ActivityIndicator size="small" color={COLOR.ambarOscuro} />
                <Text style={[styles.texto, { color: '#92400e' }]}>
                    {sincronizando ? 'Enviando pedidos guardados…' : `${pendientes} ${pendientes === 1 ? 'pedido guardado' : 'pedidos guardados'} por enviar al servidor`}
                </Text>
            </View>
        );
    }

    return (
        <View style={[styles.barra, styles.rojo]}>
            <MaterialCommunityIcons name="cloud-off-outline" size={20} color={COLOR.rojoProfundo} />
            <Text style={[styles.texto, { color: '#991b1b' }]}>
                Sin conexión con el servidor{ip ? ` (${ip})` : ''}
                {pendientes ? ` · ${pendientes} ${pendientes === 1 ? 'pedido guardado' : 'pedidos guardados'}` : ''}
                {' · los pedidos siguen funcionando'}
            </Text>
            {onCambiarIp ? (
                <Pressable onPress={onCambiarIp} style={styles.boton}>
                    <MaterialCommunityIcons name="pencil-outline" size={16} color={COLOR.rojoProfundo} />
                    <Text style={[styles.botonTexto, { color: '#991b1b' }]}>Cambiar IP</Text>
                </Pressable>
            ) : null}
            <Pressable onPress={reintentar} style={styles.boton} disabled={reintentando}>
                {reintentando ? (
                    <ActivityIndicator size="small" color={COLOR.rojoProfundo} />
                ) : (
                    <MaterialCommunityIcons name="refresh" size={16} color={COLOR.rojoProfundo} />
                )}
                <Text style={[styles.botonTexto, { color: '#991b1b' }]}>Reintentar</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    barra: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 9,
        marginHorizontal: 16,
        marginBottom: 8,
        borderRadius: 12,
    },
    rojo: { backgroundColor: '#fee2e2', borderWidth: 1, borderColor: '#fca5a5' },
    ambar: { backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d' },
    texto: { flex: 1, fontSize: 12.5, fontFamily: FUENTE.medium, fontWeight: '500' },
    boton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        backgroundColor: '#ffffff',
    },
    botonTexto: { fontSize: 12, fontFamily: FUENTE.bold, fontWeight: '700' },
});
