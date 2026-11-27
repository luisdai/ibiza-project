// ============================================================
//  components/MenuAdminModal.js — el bloque del usuario, como puerta
//
//  En el mapa de mesas, el bloque de arriba a la derecha (avatar, nombre y
//  rol) es la puerta de administración: al tocarlo el dueño entra al
//  Inventario o cierra la sesión. El mesero no lo ve: para él el bloque
//  sigue cerrando la sesión de un toque, que es lo que necesita.
//
//  Se monta SÓLO mientras está abierto (ver TablesScreen): en web un Modal
//  que sigue montado con visible={false} deja el velo oscuro pegado si su
//  animación de salida no llega.
// ============================================================
import React from 'react';
import { View, Text, Pressable, Modal } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';
import UserAvatar from './UserAvatar';

// Cada opción es una fila: icono, título y una línea que dice qué hace.
function Opcion({ icono, titulo, detalle, onPress, peligro = false, etiqueta }) {
    return (
        <Pressable onPress={onPress} style={styles.opcion} accessibilityLabel={etiqueta ?? titulo}>
            <View style={[styles.opcionIcono, peligro && styles.opcionIconoPeligro]}>
                <MaterialCommunityIcons name={icono} size={20} color={peligro ? COLOR.rojoOscuro : COLOR.marca} />
            </View>
            <View style={styles.opcionTexto}>
                <Text style={[styles.opcionTitulo, peligro && styles.opcionTituloPeligro]}>{titulo}</Text>
                <Text style={styles.opcionDetalle}>{detalle}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={COLOR.gris} />
        </Pressable>
    );
}

export default function MenuAdminModal({ visible, usuario, onInventario, onConfig, onSalir, onCerrar }) {
    if (!visible) return null;
    return (
        <Modal visible transparent animationType="fade" onRequestClose={onCerrar}>
            <Pressable style={styles.overlay} onPress={onCerrar} accessibilityLabel="Cerrar administración">
                {/* El panel no cierra al tocarlo: sólo el velo */}
                <Pressable style={styles.modal} onPress={() => {}}>
                    <View style={styles.cabecera}>
                        <UserAvatar nombre={usuario?.nombre} uri={usuario?.avatar} size={48} />
                        <View style={styles.cabeceraTexto}>
                            <Text style={styles.nombre} numberOfLines={1}>{usuario?.nombre ?? 'Administrador'}</Text>
                            <Text style={styles.rol}>Administración</Text>
                        </View>
                    </View>

                    <Opcion
                        icono="package-variant-closed"
                        titulo="Inventario"
                        detalle="Existencias del local: carga, entradas y conteos"
                        onPress={onInventario}
                        etiqueta="Inventario"
                    />
                    <Opcion
                        icono="tune-variant"
                        titulo="Configuración"
                        detalle="Impresoras, menú, seguridad y red"
                        onPress={onConfig}
                        etiqueta="Configuración"
                    />
                    <Opcion
                        icono="logout"
                        titulo="Cerrar sesión"
                        detalle="Salir de esta tablet"
                        onPress={onSalir}
                        peligro
                        etiqueta="Cerrar sesión"
                    />
                </Pressable>
            </Pressable>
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
        maxWidth: 420,
        backgroundColor: COLOR.blanco,
        borderRadius: 24,
        overflow: 'hidden',
        paddingVertical: 8,
        shadowColor: '#000',
        shadowOpacity: 0.25,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: 10 },
        elevation: 10,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 18,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderBottomColor: COLOR.borde,
    },
    cabeceraTexto: { flex: 1 },
    nombre: { fontSize: 17, fontWeight: '700', fontFamily: FUENTE.bold, color: COLOR.texto },
    rol: { fontSize: 12, fontFamily: FUENTE.medium, color: COLOR.gris, marginTop: 2 },

    opcion: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 18,
        paddingVertical: 14,
    },
    opcionIcono: {
        width: 40,
        height: 40,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLOR.marcaSuave,
    },
    opcionIconoPeligro: { backgroundColor: COLOR.rojoSuave },
    opcionTexto: { flex: 1 },
    opcionTitulo: { fontSize: 15, fontWeight: '700', fontFamily: FUENTE.bold, color: COLOR.texto },
    opcionTituloPeligro: { color: COLOR.rojoOscuro },
    opcionDetalle: { fontSize: 12, fontFamily: FUENTE.medium, color: COLOR.gris, marginTop: 2 },
});
