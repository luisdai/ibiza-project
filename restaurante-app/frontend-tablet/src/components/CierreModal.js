// ============================================================
//  components/CierreModal.js — papel del CIERRE DEL DÍA
//
//  Se abre solo al cerrar la caja (Panel → Caja → «Cerrar caja») y
//  también al reimprimir un cierre del historial. Muestra el cierre tal
//  como saldrá en el papel e intenta imprimirlo de inmediato; deja
//  reimprimir si la impresora estaba apagada.
//
//  El texto sale de utils/cierreTicket.mjs (módulo puro probado con
//  node --test): la vista previa y el papel no pueden decir cosas
//  distintas. El banner de resultado funciona igual sin Alert.alert
//  (que en la web es una llamada vacía).
// ============================================================
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import printerManager from '../services/bluetooth';
import { reportarError } from '../services/reporteErrores';
import { textoCierre } from '../utils/cierreTicket.mjs';
import { normalizarAncho } from '../utils/documentoTicket.mjs';
import { usePrinterStore } from '../store/usePrinterStore';
import { NOMBRE_RESTAURANTE } from '../config';
import { FUENTE, COLOR } from '../theme';

export default function CierreModal({ visible, cierre: cierreRecibido, onClose }) {
    const [imprimiendo, setImprimiendo] = useState(false);
    const [resultado, setResultado] = useState(null);
    // El documento se queda fijo mientras el modal se cierra: sin esto se
    // vería un papel en blanco en la animación de salida.
    const [ultimo, setUltimo] = useState(cierreRecibido);
    useEffect(() => {
        if (cierreRecibido) setUltimo(cierreRecibido);
    }, [cierreRecibido]);
    const cierre = cierreRecibido ?? ultimo;

    // Ancho del papel elegido en Configuración → Impresión (la misma
    // impresora que la factura): la vista previa dibuja el ancho real.
    const { anchoPapel } = usePrinterStore();
    const ancho = normalizarAncho(anchoPapel);

    // Al papel se le pone el nombre del negocio para que la cabecera
    // coincida con la impresión real.
    const documento = cierre ? { ...cierre, negocio: NOMBRE_RESTAURANTE } : null;
    const texto = documento ? textoCierre(documento, { ancho }) : '';

    const imprimir = async () => {
        if (!documento) return;
        setImprimiendo(true);
        try {
            const r = await printerManager.imprimirCierre(documento);
            setResultado(r);
        } catch (e) {
            reportarError('cierre:modal', e, { cierre: documento?.id ?? null });
            setResultado({ impreso: false, modo: 'error', error: String(e?.message ?? e) });
        } finally {
            setImprimiendo(false);
        }
    };

    // Al abrir: limpia el resultado anterior e imprime de una vez. El admin
    // acaba de cerrar la caja (o pidió reimprimir), así que el papel debe
    // salir sin un toque extra.
    useEffect(() => {
        if (!visible) return;
        setResultado(null);
        imprimir();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, cierre?.id]);

    let aviso = null;
    if (imprimiendo) {
        aviso = { icono: 'printer-settings', color: COLOR.marca, fondo: COLOR.marcaSuave, texto: 'Enviando el cierre del día a la impresora…' };
    } else if (resultado?.impreso) {
        aviso = { icono: 'check-circle', color: '#16a34a', fondo: '#f0fdf4', texto: 'Cierre enviado a la impresora.' };
    } else if (resultado?.modo === 'virtual') {
        aviso = { icono: 'monitor', color: '#b45309', fondo: '#fffbeb', texto: 'Impresora Virtual activa: el cierre se ve aquí (no sale papel).' };
    } else if (resultado?.modo === 'preview') {
        aviso = { icono: 'printer-off', color: '#b45309', fondo: '#fffbeb', texto: 'La impresora está vinculada pero sin conexión. Enciéndela y toca Reimprimir.' };
    } else if (resultado?.modo === 'error') {
        aviso = { icono: 'alert-circle', color: '#dc2626', fondo: '#fef2f2', texto: `No se pudo imprimir: ${resultado.error ?? 'error desconocido'}` };
    }

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.fondo}>
                <View style={styles.contenedor}>
                    <View style={styles.cabecera}>
                        <View style={styles.cabeceraTexto}>
                            <Text style={styles.titulo}>Cierre del día</Text>
                            <Text style={styles.subtitulo}>
                                {cierre?.id != null ? `Cierre #${cierre.id}` : 'Cierre de caja'}
                                {cierre?.cerrado_en ? ` · ${cierre.cerrado_en}` : ''}
                            </Text>
                        </View>
                        <Pressable onPress={onClose} style={styles.cerrar} accessibilityLabel="Cerrar cierre">
                            <MaterialCommunityIcons name="close" size={28} color={COLOR.texto} />
                        </Pressable>
                    </View>

                    {aviso ? (
                        <View style={[styles.aviso, { backgroundColor: aviso.fondo }]}>
                            {imprimiendo ? (
                                <ActivityIndicator color={aviso.color} />
                            ) : (
                                <MaterialCommunityIcons name={aviso.icono} size={20} color={aviso.color} />
                            )}
                            <Text style={[styles.avisoTexto, { color: aviso.color }]}>{aviso.texto}</Text>
                        </View>
                    ) : null}

                    {/* El papel: cómo saldrá el cierre por la impresora */}
                    <ScrollView style={styles.papelScroll} contentContainerStyle={styles.papel}>
                        <Text style={styles.papelTexto}>{texto}</Text>
                    </ScrollView>

                    <View style={styles.botones}>
                        <Pressable onPress={onClose} style={styles.botonSecundario} disabled={imprimiendo}>
                            <Text style={styles.botonSecundarioTexto}>Cerrar</Text>
                        </Pressable>
                        <Pressable
                            onPress={imprimir}
                            style={[styles.botonImprimir, imprimiendo && styles.deshabilitado]}
                            disabled={imprimiendo}
                            accessibilityLabel="Reimprimir cierre del día"
                        >
                            {imprimiendo ? (
                                <ActivityIndicator color="#ffffff" />
                            ) : (
                                <>
                                    <MaterialCommunityIcons name="printer" size={22} color="#ffffff" />
                                    <Text style={styles.botonImprimirTexto}>Reimprimir cierre</Text>
                                </>
                            )}
                        </Pressable>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const MONO = { fontFamily: 'monospace' };

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.6)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    contenedor: {
        width: '94%',
        maxWidth: 620,
        maxHeight: '94%',
        backgroundColor: '#ffffff',
        borderRadius: 20,
        padding: 20,
    },
    cabecera: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
    },
    cabeceraTexto: { flexShrink: 1 },
    titulo: {
        fontSize: 24,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    subtitulo: {
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
    },
    cerrar: { padding: 6 },
    aviso: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        marginTop: 14,
    },
    avisoTexto: {
        flexShrink: 1,
        fontSize: 14,
        fontFamily: FUENTE.semibold,
        fontWeight: '600',
    },
    papelScroll: { marginTop: 14 },
    papel: {
        backgroundColor: '#ffffff',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        borderStyle: 'dashed',
        padding: 16,
    },
    papelTexto: {
        ...MONO,
        fontSize: 13,
        lineHeight: 19,
        color: COLOR.texto,
    },
    botones: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 18,
    },
    botonSecundario: {
        flex: 1,
        height: 56,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#0f766e',
        alignItems: 'center',
        justifyContent: 'center',
    },
    botonSecundarioTexto: {
        color: COLOR.marca,
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonImprimir: {
        flex: 1.5,
        height: 56,
        borderRadius: 14,
        backgroundColor: '#0f172a',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    botonImprimirTexto: {
        color: '#ffffff',
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    deshabilitado: { opacity: 0.6 },
});
