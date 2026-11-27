// ============================================================
//  components/TicketPreviewModal.js — vista previa del ticket
//
//  Se muestra cuando NO hay impresora física (o está la Impresora
//  Virtual / Demo activada): en vez de fallar, el ticket aparece en
//  pantalla con el mismo ancho y formato que saldría en el papel
//  (texto monoespaciado, ancho de 32 columnas de una térmica de 58 mm).
//
//  Uso:
//      <TicketPreviewModal
//          visible={!!ticket}
//          titulo="Ticket de prueba"
//          texto={ticket}
//          onClose={() => setTicket(null)}
//      />
// ============================================================
import React from 'react';
import { Modal, View, Text, Pressable, ScrollView } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';

export default function TicketPreviewModal({
    visible,
    texto,
    titulo = 'Vista previa del ticket',
    nota = 'No hay impresora física: este es el ticket tal como saldría en el papel.',
    onClose,
}) {
    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.fondo}>
                <View style={styles.tarjeta}>
                    <View style={styles.cabecera}>
                        <View style={styles.iconoCaja}>
                            <MaterialCommunityIcons name="printer-eye" size={22} color={COLOR.marca} />
                        </View>
                        <View style={styles.cabeceraTexto}>
                            <Text style={styles.titulo}>{titulo}</Text>
                            <Text style={styles.nota}>{nota}</Text>
                        </View>
                        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Cerrar">
                            <MaterialCommunityIcons name="close" size={26} color={COLOR.gris} />
                        </Pressable>
                    </View>

                    <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContenido}>
                        <Text style={styles.preview} selectable>{texto ?? ''}</Text>
                    </ScrollView>

                    <Pressable style={styles.boton} onPress={onClose}>
                        <Text style={styles.botonTexto}>Entendido</Text>
                    </Pressable>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: 'rgba(15,23,42,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
    },
    tarjeta: {
        width: '100%',
        maxWidth: 520,
        maxHeight: '88%',
        backgroundColor: '#ffffff',
        borderRadius: 22,
        padding: 20,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        marginBottom: 14,
    },
    iconoCaja: {
        width: 42,
        height: 42,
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
    nota: {
        fontSize: 13,
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
    },
    scroll: { maxHeight: 420 },
    scrollContenido: { paddingBottom: 6 },
    // El papel: 32 columnas de monoespaciado, como una térmica de 58 mm
    preview: {
        fontFamily: 'monospace',
        fontSize: 12,
        lineHeight: 17,
        color: COLOR.textoMedio,
        backgroundColor: COLOR.fondo,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: COLOR.borde,
        padding: 14,
    },
    boton: {
        marginTop: 16,
        height: 50,
        borderRadius: 14,
        backgroundColor: COLOR.marca,
        alignItems: 'center',
        justifyContent: 'center',
    },
    botonTexto: {
        color: '#ffffff',
        fontSize: 16,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
    },
});
