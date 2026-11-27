// ============================================================
//  components/FacturaModal.js — papel del cliente
//
//  Muestra el documento como saldrá en el papel (con el logo de la
//  marca), intenta imprimirlo solo y deja reimprimir. Sirve para los DOS
//  documentos (ver utils/documentoTicket.mjs):
//
//   · FACTURA — se abre al confirmarse el cobro.
//   · CUENTA  — se abre cuando el mesero pide «Imprimir cuenta» desde la
//     tarjeta de la mesa, para que el cliente vea qué llevó y cuánto va.
//
//  Los dos son de la cuenta completa: NO incluyen la división entre
//  comensales (ver utils/factura.js). Cancelar una cuenta no imprime nada,
//  así que este modal nunca se abre por una cancelación.
//
//  No usa Alert.alert a propósito: en la versión web (react-native-web)
//  es una llamada vacía, así que el resultado de la impresión se avisa
//  dentro del propio modal.
// ============================================================
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, ActivityIndicator, Image } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import printerManager from '../services/bluetooth';
import { reportarError } from '../services/reporteErrores';
import { formatear } from '../utils/moneda';
import { abonosDocumento, etiquetaTotal, tituloDocumento, esCuenta, normalizarAncho, agruparPorPersona } from '../utils/documentoTicket.mjs';
import { usePrinterStore } from '../store/usePrinterStore';
import { FUENTE, COLOR } from '../theme';

// Relación de aspecto del logo de la marca (1824×774, ver LoginScreen)
const LOGO_ASPECTO = 1824 / 774;
const LOGO = require('../../assets/logo-ibiza.png');

// Importe SIN símbolo de moneda para la columna IMPORTE: en el papel solo
// salen los números (el símbolo va en la columna de al lado o en el total).
const importe = (monto, moneda) => formatear(monto, moneda).replace(/^[^\d-]+/, '');

export default function FacturaModal({ visible, factura: facturaRecibida, onClose }) {
    const [imprimiendo, setImprimiendo] = useState(false);
    const [resultado, setResultado] = useState(null);
    // El documento se queda fijo mientras el modal se cierra: al hacer
    // `setFactura(null)` la animación de salida sigue mostrando el modal un
    // instante, y sin esto se vería un papel en blanco («Cuenta #-») en el
    // desvanecido, tanto en la web como en la APK.
    const [ultimo, setUltimo] = useState(facturaRecibida);
    useEffect(() => {
        if (facturaRecibida) setUltimo(facturaRecibida);
    }, [facturaRecibida]);
    const factura = facturaRecibida ?? ultimo;

    // Ancho del papel elegido en Configuración → Impresión: la vista previa
    // de aquí dibuja el MISMO ancho que saldrá por la impresora (48 columnas
    // en la térmica de 80 mm, 32 en la de 58 mm).
    const { anchoPapel } = usePrinterStore();
    const ancho = normalizarAncho(anchoPapel);

    const imprimir = async () => {
        if (!factura) return;
        setImprimiendo(true);
        try {
            const r = await printerManager.imprimirFactura(factura);
            setResultado(r);
        } catch (e) {
            // imprimirFactura ya devuelve errores como resultado; esto cubre
            // un fallo inesperado (p. ej. al reconectar) para que el modal
            // nunca se quede colgado y quede traza en el servidor.
            reportarError('factura:modal', e, { cuenta: factura?.numero ?? null });
            setResultado({ impreso: false, modo: 'error', error: String(e?.message ?? e) });
        } finally {
            setImprimiendo(false);
        }
    };

    // Al abrir: limpia el resultado anterior e imprime de una vez. El
    // mesero acaba de pedir el papel (cobro confirmado o «Imprimir
    // cuenta»), así que debe salir sin pedir un toque extra; si quiere
    // otra copia, reimprime.
    useEffect(() => {
        if (!visible) return;
        setResultado(null);
        imprimir();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, factura?.numero]);

    const t = factura?.totales ?? {};
    const items = factura?.items ?? [];
    // Si la cuenta se dividió por persona, los ítems se muestran agrupados.
    const dividido = items.some((i) => i.persona != null);
    // «la cuenta» (pre-cuenta) o «la factura» (pago ya confirmado): los
    // rótulos del papel y de esta pantalla salen del tipo del documento.
    const cuenta = esCuenta(factura);
    const rotulo = cuenta ? 'la cuenta' : 'la factura';

    // Aviso del estado de impresión (sin Alert: funciona en web y en la APK)
    let aviso = null;
    if (imprimiendo) {
        aviso = { icono: 'printer-settings', color: '#0f766e', fondo: COLOR.marcaSuave, texto: `Enviando ${rotulo} a la impresora…` };
    } else if (resultado?.impreso) {
        aviso = { icono: 'check-circle', color: '#16a34a', fondo: '#f0fdf4', texto: `${cuenta ? 'Cuenta enviada' : 'Factura enviada'} a la impresora.` };
    } else if (resultado?.modo === 'virtual') {
        aviso = { icono: 'monitor', color: '#b45309', fondo: '#fffbeb', texto: `Impresora Virtual activa: ${rotulo} se ve aquí en pantalla (no sale papel).` };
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
                            <Text style={styles.titulo}>
                                {cuenta ? 'Cuenta del cliente' : 'Factura de la cuenta'}
                            </Text>
                            <Text style={styles.subtitulo}>
                                Cuenta #{factura?.numero ?? '-'} · Mesa {factura?.mesa ?? '-'}
                                {cuenta ? ' · para revisar antes de pagar' : ''}
                            </Text>
                        </View>
                        <Pressable onPress={onClose} style={styles.cerrar} accessibilityLabel="Cerrar factura">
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

                    {/* El papel: cómo saldrá la factura por la impresora */}
                    <ScrollView style={styles.papelScroll} contentContainerStyle={styles.papel}>
                        {factura?.logo ? (
                            <Image
                                source={LOGO}
                                style={styles.logo}
                                resizeMode="contain"
                                accessibilityLabel="Logo IBIZA"
                            />
                        ) : null}

                        <Text style={styles.negocio}>{String(factura?.negocio ?? '').toUpperCase()}</Text>
                        <Text style={styles.tipoDocumento}>{tituloDocumento(factura)}</Text>

                        <Text style={styles.separador}>{'='.repeat(ancho)}</Text>
                        <Text style={styles.dato}>Cuenta: #{factura?.numero ?? '-'}</Text>
                        <Text style={styles.dato}>
                            Mesa: {factura?.mesa ?? '-'}{factura?.area ? ` (${factura.area})` : ''}
                        </Text>
                        {factura?.mesero ? <Text style={styles.dato}>Atendido por: {factura.mesero}</Text> : null}
                        {factura?.fecha ? <Text style={styles.dato}>Fecha: {factura.fecha}</Text> : null}
                        <Text style={styles.separador}>{'-'.repeat(ancho)}</Text>
                        <View style={styles.filaColumnas}>
                            <Text style={styles.columnaIzq}>CANT DESCRIPCION</Text>
                            <Text style={styles.columnaDer}>IMPORTE</Text>
                        </View>
                        <Text style={styles.separador}>{'-'.repeat(ancho)}</Text>

                        {agruparPorPersona(items, factura?.nombres ?? null).map((grupo, gi) => (
                            <View key={gi}>
                                {dividido ? (
                                    <View style={styles.grupoFila}>
                                        <Text style={styles.grupoTitulo}>
                                            {grupo.compartido
                                                ? 'Compartido'
                                                : (grupo.nombre ?? `Persona ${grupo.persona}`)}
                                        </Text>
                                        <Text style={styles.grupoSubtotal}>
                                            {grupo.subtotal_cop != null
                                                ? `${importe(grupo.subtotal_cop, 'COP')} COP`
                                                : `${importe(grupo.subtotal_usd, 'USD')} USD`}
                                        </Text>
                                    </View>
                                ) : null}
                                {grupo.items.map((it, idx) => {
                            // La factura va en PESOS (la moneda del menú); los
                            // documentos viejos caen al importe en dólares.
                            const enPesos = it.subtotal_cop != null;
                            const unitario = it.precio_unitario_cop ?? it.precio_unitario_usd ?? null;
                            return (
                                <View key={idx}>
                                    <View style={styles.filaItem}>
                                        <Text style={styles.itemNombre} numberOfLines={1}>
                                            {it.cantidad}x {it.nombre}
                                        </Text>
                                        <Text style={styles.itemImporte}>
                                            {enPesos ? importe(it.subtotal_cop, 'COP') : importe(it.subtotal_usd, 'USD')}
                                        </Text>
                                    </View>
                                    {it.cantidad > 1 && unitario != null ? (
                                        <Text style={styles.itemDetalle}>
                                            {it.cantidad} x {enPesos ? importe(unitario, 'COP') : importe(unitario, 'USD')}
                                        </Text>
                                    ) : null}
                                </View>
                            );
                                })}
                            </View>
                        ))}

                        <Text style={styles.separador}>{'-'.repeat(ancho)}</Text>
                        <View style={styles.filaTotal}>
                            <Text style={styles.totalLabel}>{etiquetaTotal(factura)}</Text>
                            <Text style={styles.totalValor}>
                                {t.total_cop != null
                                    ? `${importe(t.total_cop, 'COP')} COP`
                                    : `${importe(t.total_usd ?? 0, 'USD')} USD`}
                            </Text>
                        </View>
                        {t.total_cop != null ? (
                            <View style={styles.filaColumnas}>
                                <Text style={styles.columnaIzq}>  en USD</Text>
                                <Text style={styles.columnaDer}>{importe(t.total_usd ?? 0, 'USD')}</Text>
                            </View>
                        ) : null}
                        {t.total_ves != null ? (
                            <View style={styles.filaColumnas}>
                                <Text style={styles.columnaIzq}>  en Bs.</Text>
                                <Text style={styles.columnaDer}>{importe(t.total_ves, 'VES')}</Text>
                            </View>
                        ) : null}

                        {/* En la cuenta, si ya hubo abonos: qué se pagó y qué falta */}
                        {abonosDocumento(factura).map((fila, idx) => (
                            <View key={idx} style={styles.filaColumnas}>
                                <Text style={styles.columnaIzq}>{fila.izquierda}</Text>
                                <Text style={styles.columnaDer}>{fila.derecha}</Text>
                            </View>
                        ))}
                        <Text style={styles.separador}>{'='.repeat(ancho)}</Text>

                        {String(factura?.mensaje ?? '').split('\n').map((l, i) => (
                            <Text key={i} style={styles.mensaje}>{l.toUpperCase()}</Text>
                        ))}
                    </ScrollView>

                    <View style={styles.botones}>
                        <Pressable onPress={onClose} style={styles.botonSecundario} disabled={imprimiendo}>
                            <Text style={styles.botonSecundarioTexto}>Cerrar</Text>
                        </Pressable>
                        <Pressable
                            onPress={imprimir}
                            style={[styles.botonImprimir, imprimiendo && styles.deshabilitado]}
                            disabled={imprimiendo}
                            accessibilityLabel={cuenta ? 'Reimprimir cuenta' : 'Reimprimir factura'}
                        >
                            {imprimiendo ? (
                                <ActivityIndicator color="#ffffff" />
                            ) : (
                                <>
                                    <MaterialCommunityIcons name="printer" size={22} color="#ffffff" />
                                    <Text style={styles.botonImprimirTexto}>
                                        {cuenta ? 'Reimprimir cuenta' : 'Reimprimir factura'}
                                    </Text>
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
    papelScroll: {
        marginTop: 14,
    },
    papel: {
        backgroundColor: '#ffffff',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        borderStyle: 'dashed',
        padding: 16,
        alignItems: 'stretch',
    },
    logo: {
        alignSelf: 'center',
        width: 220,
        height: 220 / LOGO_ASPECTO,
        marginBottom: 10,
    },
    negocio: {
        ...MONO,
        textAlign: 'center',
        fontSize: 16,
        fontWeight: '700',
        color: COLOR.texto,
    },
    tipoDocumento: {
        ...MONO,
        textAlign: 'center',
        fontSize: 13,
        color: COLOR.textoSuave,
        marginBottom: 6,
    },
    separador: {
        ...MONO,
        fontSize: 12,
        color: '#94a3b8',
    },
    dato: {
        ...MONO,
        fontSize: 13,
        color: COLOR.texto,
        lineHeight: 19,
    },
    filaColumnas: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    columnaIzq: {
        ...MONO,
        fontSize: 13,
        color: COLOR.texto,
    },
    columnaDer: {
        ...MONO,
        fontSize: 13,
        color: COLOR.texto,
    },
    filaItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 8,
    },
    itemNombre: {
        ...MONO,
        flexShrink: 1,
        fontSize: 13,
        color: COLOR.texto,
        lineHeight: 19,
    },
    itemImporte: {
        ...MONO,
        fontSize: 13,
        color: COLOR.texto,
    },
    itemDetalle: {
        ...MONO,
        fontSize: 12,
        color: COLOR.gris,
        marginLeft: 14,
    },
    // ─── Agrupación por persona (cuenta dividida) ───
    grupoFila: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 8,
        borderTopWidth: 1,
        borderTopColor: '#e2e8f0',
        paddingTop: 6,
    },
    grupoTitulo: {
        ...MONO,
        fontSize: 12,
        fontWeight: '700',
        color: COLOR.marca,
    },
    grupoSubtotal: {
        ...MONO,
        fontSize: 12,
        fontWeight: '700',
        color: COLOR.texto,
    },
    filaTotal: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    totalLabel: {
        ...MONO,
        fontSize: 17,
        fontWeight: '700',
        color: COLOR.texto,
    },
    totalValor: {
        ...MONO,
        fontSize: 20,
        fontWeight: '900',
        color: COLOR.marcaOscuro,
    },
    mensaje: {
        ...MONO,
        textAlign: 'center',
        fontSize: 13,
        fontWeight: '700',
        color: COLOR.marcaOscuro,
        lineHeight: 19,
        marginTop: 6,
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
