// ============================================================
//  components/PrintModal.js — impresión de comanda/factura
//  Muestra los tickets separados (BAR / PARRILLA) con su vista
//  previa y el botón [Imprimir]. La impresora se vincula en
//  Configuración (Gestión de Impresoras Térmicas) y se usa la
//  que esté guardada en el estado global.
//
//  Desde la cola de impresión: «Imprimir en Bar y Parrilla» reparte los
//  ítems por área, encola un ticket en la impresora de cada área y CIERRA
//  EL MODAL AL INSTANTE. El papel sale en segundo plano, de uno en uno
//  (services/impresoraService.js), porque el canal Bluetooth es único y
//  dos conexiones simultáneas bloquean la antena de la tablet.
// ============================================================
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import ImpresoraService from '../services/impresoraService';
import { usePrinterStore } from '../store/usePrinterStore';
import { useImpresorasStore } from '../store/useImpresorasStore';
import { useColaImpresionStore } from '../store/useColaImpresionStore';
import { avisoSinImpresora, filasVinculacion, ETIQUETAS_AREA } from '../utils/colaImpresion.mjs';
import { FUENTE, COLOR } from '../theme';

const COLORES = { bar: '#0f766e', parrilla: '#c2410c' };

// Por qué un ticket no llegó a la cola (sin impresora en esa área). Se
// muestra EN PANTALLA: en la versión web `Alert.alert` no dibuja nada.
function motivoDelEnvio(resumen) {
    const partes = [];
    const aviso = avisoSinImpresora(resumen?.sinImpresora);
    if (aviso) partes.push(aviso);
    if (resumen?.vistaPrevia?.length) {
        const nombres = resumen.vistaPrevia.map((a) => ETIQUETAS_AREA[a] ?? a).join(' y ');
        partes.push(`En ${nombres} la impresora es la Virtual: el ticket queda en la vista previa de arriba.`);
    }
    return partes.join(' ') || 'No se pudo enviar el ticket a la impresora.';
}

export default function PrintModal({ visible, tickets, onClose }) {
    const { dispositivo, conectado } = usePrinterStore();
    const { areas } = useImpresorasStore();
    const { pendientes } = useColaImpresionStore();
    const [mensaje, setMensaje] = useState(null); // { tipo: 'ok' | 'aviso', texto }

    useEffect(() => {
        if (visible) setMensaje(null);
    }, [visible]);

    // Reparto de impresoras por área, para que el mesero vea a dónde va
    // cada ticket antes de dispararlo.
    const vinculacion = filasVinculacion(areas, dispositivo);

    // Botón principal: filtra los ítems por BAR y PARRILLA, encola un
    // ticket por área y cierra el modal SIN esperar la impresión.
    const imprimirBarYParrilla = () => {
        if (!tickets?.length) return;
        const resumen = ImpresoraService.imprimirComanda(tickets);

        if (resumen.encolados === 0) {
            // Nada salió: en vez de cerrar en silencio, se explica aquí.
            setMensaje({ tipo: 'aviso', texto: motivoDelEnvio(resumen) });
            return;
        }
        // Se cierra de inmediato: la cola sigue sola en segundo plano.
        onClose();
    };

    // Botón de una sola fila: encola ese ticket (misma cola, sin bloquear)
    // y deja el modal abierto por si falta imprimir el otro.
    const imprimirUno = (ticket) => {
        const resumen = ImpresoraService.imprimirTicketPorArea(ticket.destino, ticket);
        if (resumen.encolados === 0) {
            setMensaje({ tipo: 'aviso', texto: motivoDelEnvio(resumen) });
            return;
        }
        const area = ETIQUETAS_AREA[ticket.destino] ?? ticket.destino;
        setMensaje({ tipo: 'ok', texto: `Ticket de ${area} en cola: sale en cuanto la impresora esté libre.` });
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.fondo}>
                <View style={styles.contenedor}>
                    <View style={styles.cabecera}>
                        <View style={styles.cabeceraTexto}>
                            <Text style={styles.titulo}>Impresión de comanda</Text>
                            <Text style={styles.subtitulo}>
                                {tickets?.length ?? 0} ticket(s) · {dispositivo
                                    ? conectado ? `impresora: ${dispositivo.nombre}` : `vinculada: ${dispositivo.nombre}`
                                    : 'sin impresora vinculada · vista previa'}
                                {pendientes > 0 ? ` · ${pendientes} en cola` : ''}
                            </Text>
                            {/* Impresora de cada área con su MAC: es la forma de
                                comprobar que las dos JAL-1258 quedaron bien
                                vinculadas antes de mandar la comanda. */}
                            <View style={styles.vinculacion}>
                                {vinculacion.map((f) => (
                                    <Text key={f.area} style={styles.vinculacionTexto} numberOfLines={1}>
                                        {`${f.titulo}: ${f.nombre ?? 'sin impresora'}`}
                                        {f.mac ? ` · ${f.mac}` : ''}
                                        {f.heredada ? ' (la vinculada)' : ''}
                                    </Text>
                                ))}
                            </View>
                        </View>
                        <Pressable onPress={onClose} style={styles.cerrar} accessibilityLabel="Cerrar impresión">
                            <MaterialCommunityIcons name="close" size={26} color={COLOR.texto} />
                        </Pressable>
                    </View>

                    {/* Ticket a Bar y Parrilla: reparte por área, encola y
                        cierra. No se espera la respuesta (procesando aparte). */}
                    <Pressable
                        style={[styles.botonTodo, !tickets?.length && styles.botonTodoInactivo]}
                        onPress={imprimirBarYParrilla}
                        disabled={!tickets?.length}
                        accessibilityLabel="Imprimir en Bar y Parrilla"
                    >
                        <MaterialCommunityIcons name="printer" size={20} color="#ffffff" />
                        <Text style={styles.botonTodoTexto}>Imprimir en Bar y Parrilla</Text>
                        {tickets?.length ? (
                            <View style={styles.botonTodoCuenta}>
                                <Text style={styles.botonTodoCuentaTexto}>{tickets.length}</Text>
                            </View>
                        ) : null}
                    </Pressable>

                    {mensaje ? (
                        <View style={[styles.mensaje, mensaje.tipo === 'ok' && styles.mensajeOk]}>
                            <MaterialCommunityIcons
                                name={mensaje.tipo === 'ok' ? 'check-circle' : 'information-outline'}
                                size={16}
                                color={mensaje.tipo === 'ok' ? '#166534' : '#92400e'}
                            />
                            <Text style={styles.mensajeTexto}>{mensaje.texto}</Text>
                        </View>
                    ) : null}

                    {/* Tickets */}
                    <ScrollView style={styles.tickets} contentContainerStyle={{ gap: 14 }}>
                        {(tickets ?? []).map((t, idx) => (
                            <View key={`${t.destino}-${idx}`} style={styles.ticket}>
                                <View style={styles.ticketCabecera}>
                                    <View style={[styles.badge, { backgroundColor: COLORES[t.destino] ?? '#334155' }]}>
                                        <Text style={styles.badgeTexto}>{t.destino.toUpperCase()}</Text>
                                    </View>
                                    <Text style={styles.ticketTitulo}>{t.titulo}</Text>
                                    <Pressable
                                        style={styles.botonImprimir}
                                        onPress={() => imprimirUno(t)}
                                        accessibilityLabel={`Imprimir ticket de ${t.destino}`}
                                    >
                                        <MaterialCommunityIcons name="printer" size={18} color="#ffffff" />
                                        <Text style={styles.botonImprimirTexto}>Imprimir</Text>
                                    </Pressable>
                                </View>
                                <Text style={styles.preview}>{t.texto}</Text>
                            </View>
                        ))}
                        {!tickets || tickets.length === 0 ? (
                            <Text style={styles.vacio}>No hay tickets para imprimir.</Text>
                        ) : null}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.6)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    contenedor: {
        width: '94%',
        maxWidth: 680,
        maxHeight: '92%',
        backgroundColor: '#ffffff',
        borderRadius: 20,
        padding: 20,
    },
    cabecera: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
    },
    cabeceraTexto: {
        flex: 1,
    },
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
    vinculacion: {
        marginTop: 4,
    },
    vinculacionTexto: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    cerrar: { padding: 6 },
    // Botón principal: manda el pedido a las dos impresoras y cierra
    botonTodo: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        marginTop: 14,
        backgroundColor: '#0f172a',
        borderRadius: 12,
        paddingVertical: 14,
    },
    botonTodoInactivo: {
        opacity: 0.5,
    },
    botonTodoTexto: {
        color: '#ffffff',
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonTodoCuenta: {
        minWidth: 24,
        borderRadius: 12,
        backgroundColor: COLOR.oro,
        paddingHorizontal: 8,
        paddingVertical: 2,
        alignItems: 'center',
    },
    botonTodoCuentaTexto: {
        color: '#0f172a',
        fontSize: 13,
        fontWeight: '900',
        fontFamily: FUENTE.black,
    },
    mensaje: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        backgroundColor: '#fffbeb',
    },
    mensajeOk: { backgroundColor: '#f0fdf4' },
    mensajeTexto: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#334155',
    },
    tickets: {
        marginTop: 16,
    },
    ticket: {
        backgroundColor: '#f8fafc',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        padding: 14,
    },
    ticketCabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 10,
    },
    badge: {
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 4,
    },
    badgeTexto: {
        color: '#ffffff',
        fontWeight: '900',
        fontFamily: FUENTE.black,
        fontSize: 13,
        letterSpacing: 1,
    },
    ticketTitulo: {
        flex: 1,
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    botonImprimir: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#0f172a',
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    botonImprimirTexto: {
        color: '#ffffff',
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        fontSize: 14,
    },
    preview: {
        fontFamily: 'monospace',
        fontSize: 12,
        lineHeight: 17,
        color: COLOR.textoMedio,
        backgroundColor: COLOR.superficie,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        padding: 12,
    },
    vacio: {
        textAlign: 'center',
        color: COLOR.gris,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        padding: 20,
    },
});
