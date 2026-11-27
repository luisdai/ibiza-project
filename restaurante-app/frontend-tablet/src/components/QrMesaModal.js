// ============================================================
//  components/QrMesaModal.js — Código QR del menú cliente
//  100% OFFLINE: el QR se dibuja en la tablet, sin internet. Lleva el
//  diseño de la casa (puntos blancos sobre negro y el logo en el centro,
//  ver utils/qrMarca.mjs); si por lo que sea no se pudiera armar, cae al QR
//  cuadrado de siempre y, en nativo, al servicio api.qrserver.com. La URL de
//  la mesa la construye TablesScreen según el host activo. Incluye imprimir
//  el QR en la impresora térmica (comando QR nativo ESC/POS por Bluetooth).
// ============================================================
import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, Modal, ActivityIndicator, Image, Platform, Share, Linking, Alert, TextInput } from 'react-native';
import { StyleSheet } from '../estilos';
import { QRCodeSVG } from 'qrcode.react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import printerManager from '../services/bluetooth';
import { FUENTE, COLOR, PAPEL } from '../theme';
import {
    matrizQr,
    caminoPuntos,
    caminoOjos,
    cajaDelLogo,
    recuadroDelLogo,
    totalConMargen,
    MARGEN,
    NEGRO,
    BLANCO,
} from '../utils/qrMarca.mjs';

// Logo de la marca: el mismo de la factura y el login (el centro del QR).
const LOGO = require('../../assets/logo-ibiza.png');

// La dirección del logo, para poder ponerlo DENTRO del SVG del QR.
// En web (la tablet corre el build web) el require ya devuelve `{ uri }`;
// en nativo hay que preguntárselo a `Image.resolveAssetSource`.
function uriDeLogo(modulo) {
    if (!modulo) return null;
    if (typeof modulo === 'string') return modulo;
    if (typeof modulo.uri === 'string') return modulo.uri;
    try {
        return Image.resolveAssetSource(modulo)?.uri ?? null;
    } catch (e) {
        return null;
    }
}

// Respaldo nativo: URL de la imagen del QR generada por el servicio
// público (solo se usa si no estamos en web; en web el QR lo dibuja la
// propia app, sin internet). `data` va codificada para que los caracteres
// raros de la URL de la mesa (p. ej. `?mesa=B-1`) no rompan la query del
// servicio.
function urlQrCliente(urlMesa) {
    return `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(urlMesa)}`;
}

export default function QrMesaModal({ visible, mesa, urlCliente, onClose }) {
    const [cargando, setCargando] = useState(false);
    const [errorImg, setErrorImg] = useState(false);

    const esWeb = Platform.OS === 'web';

    // El QR de la casa: puntos redondos, ojos de esquinas redondeadas y el
    // logo en el centro. Se arma aquí mismo y sin internet; si el enlace no
    // cupiera en un QR, `qrMarca` queda en null y el modal usa el QR cuadrado
    // de siempre (mismo enlace, otro dibujo).
    const qrMarca = useMemo(() => {
        if (!visible || !esWeb || !urlCliente) return null;
        try {
            const { lado, celdas } = matrizQr(urlCliente);
            const caja = cajaDelLogo(lado);
            return {
                total: totalConMargen(lado),
                puntos: caminoPuntos(celdas, { caja }),
                ojos: caminoOjos(lado),
                logo: recuadroDelLogo(lado),
            };
        } catch (e) {
            return null;
        }
    }, [visible, esWeb, urlCliente]);

    // El logo va dentro del SVG como imagen: hay que darle su dirección.
    const uriLogo = useMemo(() => uriDeLogo(LOGO), []);

    const uriQr = useMemo(
        () => (visible && mesa && urlCliente ? urlQrCliente(urlCliente) : null),
        [visible, mesa, urlCliente]
    );

    const imprimirQr = async () => {
        if (!urlCliente) return;
        const r = await printerManager.imprimirQr(urlCliente);
        if (r.impreso) {
            Alert.alert('Impreso', 'Código QR enviado a la impresora térmica.');
        } else if (r.modo === 'preview') {
            Alert.alert('Vista previa', 'Sin impresora conectada: el QR se imprime en la mesa con el comando nativo de la impresora.\n\nURL: ' + urlCliente);
        } else {
            Alert.alert('Error de impresión', r.error ?? 'No se pudo imprimir el QR.');
        }
    };

    const copiarEnlace = async () => {
        if (!urlCliente) return;
        try {
            if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(urlCliente);
                Alert.alert('Enlace copiado', 'El enlace del menú de la mesa está en el portapapeles.');
            } else if (Platform.OS === 'web') {
                Alert.alert('Copiar enlace', urlCliente);
            } else {
                await Share.share({ message: urlCliente });
            }
        } catch (e) {
            Alert.alert('Error', 'No se pudo copiar el enlace.');
        }
    };

    const abrirMenuCliente = () => {
        if (!urlCliente) return;
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
            window.open(urlCliente, '_blank');
        } else {
            Linking.openURL(urlCliente).catch(() =>
                Alert.alert('Error', 'No se pudo abrir el menú del cliente.')
            );
        }
    };

    if (!mesa) return null;

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.overlay}>
                <View style={styles.modal}>
                    {/* Encabezado */}
                    <View style={styles.header}>
                        <View style={styles.headerIcono}>
                            <MaterialCommunityIcons name="qrcode" size={26} color={COLOR.blanco} />
                        </View>
                        <View style={styles.headerInfo}>
                            <Text style={styles.headerTitulo}>Código QR de la mesa</Text>
                            <Text style={styles.headerSub}>
                                Mesa T{mesa.numero} · {mesa.area_nombre || 'Salón'}
                            </Text>
                        </View>
                        <Pressable onPress={onClose} style={styles.botonCerrar} accessibilityLabel="Cerrar">
                            <MaterialCommunityIcons name="close" size={22} color={COLOR.gris} />
                        </Pressable>
                    </View>

                    {/* Cuerpo */}
                    <View style={styles.contenido}>
                        {/* QR generado en el centro de la tarjeta */}
                        <View style={[styles.qrCaja, qrMarca && styles.qrCajaNegra]}>
                            {qrMarca ? (
                                /* El QR de la casa: blanco sobre negro con el
                                   logo en el centro (se dibuja aquí, sin
                                   internet). El hueco del logo ya viene
                                   borrado: por eso no se tapa con un cuadro */
                                <svg
                                    viewBox={`0 0 ${qrMarca.total} ${qrMarca.total}`}
                                    width={250}
                                    height={250}
                                    role="img"
                                    aria-label={`Código QR del menú de la mesa ${mesa.numero}`}
                                >
                                    {/* Fondo negro: es el «blanco» del QR y,
                                        además, el margen que necesita el lector */}
                                    <rect width={qrMarca.total} height={qrMarca.total} fill={NEGRO} />
                                    <g transform={`translate(${MARGEN} ${MARGEN})`}>
                                        {/* Puntos de las celdas con dato */}
                                        <path d={qrMarca.puntos} fill={BLANCO} />
                                        {/* Los tres ojos: el agujero sale con
                                            fill-rule evenodd (el punto central
                                            cuenta como impar y sí se pinta) */}
                                        <path d={qrMarca.ojos} fill={BLANCO} fillRule="evenodd" />
                                        {uriLogo ? (
                                            <image
                                                href={uriLogo}
                                                x={qrMarca.logo.x}
                                                y={qrMarca.logo.y}
                                                width={qrMarca.logo.ancho}
                                                height={qrMarca.logo.alto}
                                                preserveAspectRatio="xMidYMid meet"
                                            />
                                        ) : null}
                                    </g>
                                </svg>
                            ) : esWeb && urlCliente ? (
                                /* Respaldo: el QR cuadrado de siempre, con el
                                   mismo enlace, si el de la casa no se pudo armar */
                                <QRCodeSVG
                                    value={urlCliente}
                                    size={250}
                                    level="M"
                                    fgColor="#0f172a"
                                    bgColor="#ffffff"
                                    style={styles.qrImagen}
                                    aria-label={`Código QR del menú de la mesa ${mesa.numero}`}
                                />
                            ) : uriQr ? (
                                /* Respaldo nativo (requiere internet) */
                                <Image
                                    source={{ uri: uriQr }}
                                    style={styles.qrImagen}
                                    resizeMode="contain"
                                    onLoadStart={() => { setCargando(true); setErrorImg(false); }}
                                    onLoad={() => setCargando(false)}
                                    onError={() => { setCargando(false); setErrorImg(true); }}
                                    accessibilityLabel={`Código QR del menú de la mesa ${mesa.numero}`}
                                />
                            ) : null}
                            {!esWeb && cargando ? (
                                <View style={styles.qrOverlay}>
                                    <ActivityIndicator size="large" color={COLOR.marca} />
                                </View>
                            ) : null}
                            {!esWeb && errorImg && !cargando ? (
                                <View style={styles.qrOverlay}>
                                    <View style={styles.errorCaja}>
                                        <MaterialCommunityIcons name="alert-circle-outline" size={28} color={COLOR.rojoFuerte} />
                                        <Text style={styles.errorTexto}>
                                            No se pudo generar el QR.{'\n'}Revisa la conexión a internet.
                                        </Text>
                                    </View>
                                </View>
                            ) : null}
                        </View>

                        <Text style={styles.ayuda}>
                            El cliente escanea este código para ver el menú y pedir desde su mesa.
                        </Text>

                        {/* Enlace directo (seleccionable para copiar a mano) */}
                        {urlCliente ? (
                            <View style={styles.enlaceCaja}>
                                <TextInput
                                    value={urlCliente}
                                    editable={false}
                                    selectTextOnFocus
                                    multiline
                                    style={styles.enlaceTexto}
                                />
                            </View>
                        ) : null}

                        {/* Acciones */}
                        <View style={styles.acciones}>
                            <Pressable style={[styles.boton, styles.botonSecundario]} onPress={copiarEnlace}>
                                <MaterialCommunityIcons name="content-copy" size={18} color={COLOR.texto} />
                                <Text style={styles.botonSecundarioTexto}>Copiar Enlace</Text>
                            </Pressable>
                            <Pressable style={[styles.boton, styles.botonPrimario]} onPress={abrirMenuCliente}>
                                <MaterialCommunityIcons name="open-in-new" size={18} color={COLOR.blanco} />
                                <Text style={styles.botonPrimarioTexto}>Probar Menú</Text>
                            </Pressable>
                        </View>

                        {/* Imprimir el QR en la impresora térmica (para pegarlo en la mesa) */}
                        <Pressable style={styles.botonImprimirQr} onPress={imprimirQr}>
                            <MaterialCommunityIcons name="printer" size={18} color={COLOR.texto} />
                            <Text style={styles.botonImprimirQrTexto}>Imprimir QR (térmica)</Text>
                        </Pressable>
                    </View>
                </View>
            </View>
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
        shadowColor: '#000',
        shadowOpacity: 0.25,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: 10 },
        elevation: 10,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 18,
        backgroundColor: COLOR.marca,
    },
    headerIcono: {
        width: 44,
        height: 44,
        borderRadius: 14,
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerInfo: {
        flex: 1,
        gap: 2,
    },
    headerTitulo: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.blanco,
    },
    headerSub: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: 'rgba(255, 255, 255, 0.85)',
    },
    botonCerrar: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    contenido: {
        padding: 20,
        alignItems: 'center',
    },
    // El QR se imprime/sube a la mesa: el recuadro se queda claro en los
    // dos temas para que el código se lea igual (ver PAPEL en theme.js).
    qrCaja: {
        width: 260,
        height: 260,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: PAPEL.borde,
        backgroundColor: PAPEL.fondo,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    qrImagen: {
        width: 250,
        height: 250,
    },
    // El QR de la casa es negro de borde a borde: la caja se pinta igual para
    // que el negro siga hasta el marco (más margen para el lector).
    qrCajaNegra: {
        backgroundColor: '#000000',
        borderColor: '#000000',
    },
    qrOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    errorCaja: {
        alignItems: 'center',
        gap: 8,
        padding: 16,
    },
    errorTexto: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#b91c1c',
        textAlign: 'center',
    },
    ayuda: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        textAlign: 'center',
        marginBottom: 12,
        paddingHorizontal: 10,
    },
    enlaceCaja: {
        width: '100%',
        backgroundColor: '#f8fafc',
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        marginBottom: 16,
    },
    enlaceTexto: {
        fontSize: 12,
        fontFamily: FUENTE.regular,
        color: COLOR.textoSuave,
    },
    acciones: {
        flexDirection: 'row',
        gap: 12,
        width: '100%',
        marginBottom: 10,
    },
    botonImprimirQr: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        width: '100%',
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: COLOR.borde,
        backgroundColor: '#fafafa',
    },
    botonImprimirQrTexto: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    boton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 13,
        borderRadius: 12,
    },
    botonPrimario: {
        backgroundColor: COLOR.marca,
    },
    botonSecundario: {
        backgroundColor: '#f1f5f9',
    },
    botonPrimarioTexto: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.blanco,
    },
    botonSecundarioTexto: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
});