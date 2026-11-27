// ============================================================
//  components/RenombrarPersonaModal.js — el nombre del comensal
//
//  Se abre desde el chip de la persona en el menú («Persona 3» →
//  «Miguel»). El nombre se guarda en la CUENTA, así que lo ven el mapa
//  de mesas, el reparto del cobro y la factura.
//
//  Aquí también se puede quitar la persona, pero sólo la última y sólo
//  si no tiene pedidos: si tuviera que desaparecer alguien de en medio,
//  los ítems de los demás cambiarían de número. El servidor lo vuelve a
//  comprobar (no se puede bajar de la persona más alta que ya pidió).
//
//  OJO: este recuadro se MONTA al abrirlo y se DESMONTA al cerrarlo (ver
//  MenuScreen), no se queda esperando con `visible={false}`. Un Modal de
//  react-native-web cierra su animación de salida cuando termina el
//  `animationend` del CSS; si la app no está pintando (WebView dormido,
//  mucha carga), el evento no llega y el velo oscuro se queda tapando la
//  pantalla. Desmontando no depende de ninguna animación.
//  El nombre con el que abre se lee UNA vez, al montar.
// ============================================================
import React, { useState } from 'react';
import { Modal, View, Text, Pressable, TextInput } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';
import { MAX_NOMBRE } from '../utils/personas.mjs';

export default function RenombrarPersonaModal({
    numero,                    // persona que se está editando (1..N)
    nombre = null,             // el que tiene ahora (null = «Persona N»)
    guardando = false,
    error = null,              // del servidor, si el cambio no se pudo guardar
    puedeQuitar = false,       // ¿se puede quitar esta persona?
    motivoNoQuitar = null,     // por qué no (se muestra al lado del botón)
    onGuardar,
    onQuitar,
    onClose,
}) {
    // El nombre con el que abre: el recuadro se monta al abrirlo, así que
    // no hace falta ningún efecto que lo reinicie.
    const [texto, setTexto] = useState(nombre ?? '');

    const enviar = () => {
        if (guardando) return;
        onGuardar?.(texto.trim());
    };

    return (
        <Modal transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.fondo}>
                <View style={styles.contenedor}>
                    <View style={styles.cabecera}>
                        <View style={styles.medallon}>
                            <MaterialCommunityIcons name="account-edit" size={22} color={COLOR.oroOscuro} />
                        </View>
                        <View style={styles.cabeceraInfo}>
                            <Text style={styles.titulo}>¿Quién es la persona {numero}?</Text>
                            <Text style={styles.ayuda}>
                                El nombre se ve en el pedido, en la factura y al dividir la cuenta.
                            </Text>
                        </View>
                        <Pressable onPress={onClose} style={styles.cerrar} accessibilityLabel="Cerrar">
                            <MaterialCommunityIcons name="close" size={24} color={COLOR.texto} />
                        </Pressable>
                    </View>

                    <TextInput
                        style={styles.campo}
                        value={texto}
                        onChangeText={setTexto}
                        placeholder={`Persona ${numero}`}
                        placeholderTextColor={COLOR.grisClaro}
                        maxLength={MAX_NOMBRE}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={enviar}
                        accessibilityLabel={`Nombre de la persona ${numero}`}
                    />
                    <Text style={styles.contador}>{texto.length}/{MAX_NOMBRE}</Text>

                    {error ? (
                        <View style={styles.errorCaja}>
                            <MaterialCommunityIcons name="alert-circle" size={16} color={COLOR.rojo} />
                            <Text style={styles.errorTexto}>{error}</Text>
                        </View>
                    ) : null}

                    <View style={styles.acciones}>
                        {puedeQuitar ? (
                            <Pressable
                                onPress={() => onQuitar?.()}
                                disabled={guardando}
                                style={styles.botonQuitar}
                                accessibilityLabel={`Quitar persona ${numero}`}
                            >
                                <MaterialCommunityIcons name="account-minus" size={18} color={COLOR.rojo} />
                                <Text style={styles.botonQuitarTexto}>Quitar</Text>
                            </Pressable>
                        ) : motivoNoQuitar ? (
                            <Text style={styles.motivo} numberOfLines={2}>{motivoNoQuitar}</Text>
                        ) : null}

                        <View style={styles.accionesDerecha}>
                            <Pressable onPress={onClose} style={styles.botonSecundario} accessibilityLabel="Cancelar">
                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                            </Pressable>
                            <Pressable
                                onPress={enviar}
                                disabled={guardando}
                                style={[styles.botonPrincipal, guardando && styles.botonDeshabilitado]}
                                accessibilityLabel="Guardar nombre"
                            >
                                <Text style={styles.botonPrincipalTexto}>
                                    {guardando ? 'Guardando…' : 'Guardar'}
                                </Text>
                            </Pressable>
                        </View>
                    </View>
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
        padding: 24,
    },
    contenedor: {
        width: '100%',
        maxWidth: 520,
        backgroundColor: COLOR.superficie,
        borderRadius: 22,
        padding: 20,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        marginBottom: 14,
    },
    medallon: {
        width: 40,
        height: 40,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLOR.oroSuave,
    },
    cabeceraInfo: {
        flex: 1,
    },
    titulo: {
        fontSize: 20,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    ayuda: {
        fontSize: 12.5,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 3,
    },
    cerrar: {
        padding: 4,
    },
    campo: {
        borderWidth: 1.5,
        borderColor: COLOR.borde,
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 17,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
        backgroundColor: COLOR.fondoApp,
    },
    contador: {
        alignSelf: 'flex-end',
        marginTop: 4,
        fontSize: 11.5,
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    errorCaja: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
        padding: 10,
        borderRadius: 12,
        backgroundColor: COLOR.rojoSuave,
    },
    errorTexto: {
        flex: 1,
        fontSize: 12.5,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.rojo,
    },
    acciones: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        marginTop: 16,
    },
    accionesDerecha: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginLeft: 'auto',
    },
    botonQuitar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: COLOR.rojoSuave,
        backgroundColor: COLOR.rojoSuave,
    },
    botonQuitarTexto: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.rojo,
    },
    motivo: {
        flexShrink: 1,
        maxWidth: '45%',
        fontSize: 11.5,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    botonSecundario: {
        paddingHorizontal: 16,
        paddingVertical: 11,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: COLOR.borde,
    },
    botonSecundarioTexto: {
        fontSize: 14.5,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    botonPrincipal: {
        paddingHorizontal: 20,
        paddingVertical: 11,
        borderRadius: 12,
        backgroundColor: COLOR.oro,
    },
    botonDeshabilitado: {
        opacity: 0.6,
    },
    botonPrincipalTexto: {
        fontSize: 14.5,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.oroTexto,
    },
});
