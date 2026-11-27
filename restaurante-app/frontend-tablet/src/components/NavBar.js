// ============================================================
//  components/NavBar.js — barra lateral de navegación
//
//  Antes era una píldora flotante al pie de la pantalla; ahora es un
//  riel fijo al costado IZQUIERDO (logo arriba, secciones al centro y
//  «Salir» abajo), que es como se navega en una tablet de mostrador.
//
//  Al cambiar de categoría los ítems entran EN CASCADA: uno detrás de
//  otro, de arriba abajo. Así el ojo sigue el recorrido del cambio en
//  vez de ver un salto seco. La cascada se dispara cada vez que la
//  pantalla gana foco (`useFocusEffect`), que es justo el instante en
//  que el usuario acaba de tocar otra categoría.
//
//  ⚠️ Las pantallas que la usan tienen que reservar su ancho: ponen
//  `paddingLeft: ANCHO_NAV` en el estilo de su contenedor raíz. Si no,
//  el contenido queda debajo del riel.
//
//  Los colores salen del tema (claro/oscuro), no hay literales aquí.
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, Pressable, Text, View } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { FUENTE, COLOR } from '../theme';
import {
    DURACION_MS,
    OPACIDAD_INICIAL,
    entradaDeItem,
    esperaMaximaItem,
    retrasoDeItem,
} from '../utils/cascadaNav.mjs';

// En web (react-native-web) no existe el driver nativo: se usa el driver JS
// para evitar warnings/bloqueos. En Android/iOS se usa el nativo.
const NATIVE_DRIVER = Platform.OS !== 'web';

// Logo de la marca (RGBA, ya recortado al dibujo).
const LOGO = require('../../assets/logo-ibiza.png');

// Ancho del riel, en píxeles. Lo usan las pantallas para dejarle el sitio.
export const ANCHO_NAV = 104;

export const NAV_ITEMS = [
    { clave: 'mesas', etiqueta: 'Mesas', icono: 'table-chair' },
    { clave: 'menu', etiqueta: 'Menú', icono: 'silverware-fork-knife' },
    { clave: 'reportes', etiqueta: 'Reportes', icono: 'chart-bar', soloAdmin: true },
    { clave: 'config', etiqueta: 'Config', icono: 'cog-outline', soloAdmin: true },
    { clave: 'salir', etiqueta: 'Salir', icono: 'logout' },
];

function ItemNav({ item, activo, onPresionar, orden, disparo }) {
    const seleccionado = activo === item.clave;
    const progreso = useRef(new Animated.Value(0)).current;

    // La cascada se rearma completa en cada `disparo` (cada foco). El 0
    // inicial significa «todavía sin foco»: ahí no hay nada que animar.
    useEffect(() => {
        if (!disparo) return undefined;
        progreso.setValue(0);
        const retraso = retrasoDeItem(orden);
        const anim = Animated.timing(progreso, {
            toValue: 1,
            duration: DURACION_MS,
            delay: retraso,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        });
        anim.start();

        // Red de seguridad: si no llegan frames (pestaña en segundo plano,
        // hilo ocupado), el ítem se pone en su sitio igual en vez de quedar
        // a media entrada.
        const red = setTimeout(() => progreso.setValue(1), esperaMaximaItem(orden));

        return () => {
            anim.stop();
            clearTimeout(red);
        };
    }, [disparo, orden, progreso]);

    // La sección activa entra de más lejos y desde más chica: es la que
    // «aterriza» al final de la ola.
    const entrada = entradaDeItem(seleccionado);

    return (
        <Animated.View
            style={{
                opacity: progreso.interpolate({
                    inputRange: [0, 1],
                    outputRange: [OPACIDAD_INICIAL, 1],
                }),
                transform: [
                    {
                        translateX: progreso.interpolate({
                            inputRange: [0, 1],
                            outputRange: [-entrada.desliz, 0],
                        }),
                    },
                    {
                        scale: progreso.interpolate({
                            inputRange: [0, 1],
                            outputRange: [entrada.escala, 1],
                        }),
                    },
                ],
            }}
        >
            <Pressable
                onPress={() => onPresionar(item.clave)}
                style={({ pressed }) => [
                    styles.item,
                    seleccionado && styles.itemActivo,
                    pressed && styles.presionado,
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: seleccionado }}
                accessibilityLabel={item.etiqueta}
            >
                <MaterialCommunityIcons
                    name={item.icono}
                    size={24}
                    color={seleccionado ? COLOR.oroOscuro : COLOR.gris}
                />
                <Text style={[styles.etiqueta, seleccionado && styles.etiquetaActiva]} numberOfLines={1}>
                    {item.etiqueta}
                </Text>
            </Pressable>
        </Animated.View>
    );
}

export default function NavBar({ activo, onPresionar, esAdmin = false }) {
    const items = NAV_ITEMS.filter((i) => !i.soloAdmin || esAdmin);
    const secciones = items.filter((i) => i.clave !== 'salir');
    const salida = items.find((i) => i.clave === 'salir');

    // Sube en cada foco de la pantalla: es la señal que rearma la cascada.
    const [disparo, setDisparo] = useState(0);
    useFocusEffect(
        useCallback(() => {
            setDisparo((n) => n + 1);
        }, [])
    );

    return (
        <View style={styles.riel} accessibilityRole="tablist">
            <View style={styles.marca}>
                <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityLabel="IBIZA Restaurante" />
            </View>

            <View style={styles.secciones}>
                {secciones.map((item, indice) => (
                    <ItemNav
                        key={item.clave}
                        item={item}
                        activo={activo}
                        onPresionar={onPresionar}
                        orden={indice}
                        disparo={disparo}
                    />
                ))}
            </View>

            <View style={styles.pie}>
                {salida ? (
                    <ItemNav
                        item={salida}
                        activo={activo}
                        onPresionar={onPresionar}
                        orden={secciones.length}
                        disparo={disparo}
                    />
                ) : null}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    riel: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: ANCHO_NAV,
        backgroundColor: COLOR.superficie,
        borderRightWidth: 1,
        borderRightColor: COLOR.borde,
        paddingHorizontal: 10,
        paddingTop: 16,
        paddingBottom: 18,
        justifyContent: 'space-between',
        zIndex: 30,
        elevation: 10,
        shadowColor: '#000',
        shadowOpacity: 0.07,
        shadowRadius: 14,
        shadowOffset: { width: 4, height: 0 },
    },
    marca: {
        alignItems: 'center',
        paddingBottom: 14,
        marginBottom: 6,
        borderBottomWidth: 1,
        borderBottomColor: COLOR.borde,
    },
    logo: {
        width: 74,
        height: 32,
    },
    secciones: {
        flex: 1,
        justifyContent: 'center',
        gap: 8,
    },
    pie: {
        borderTopWidth: 1,
        borderTopColor: COLOR.borde,
        paddingTop: 10,
    },
    item: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        paddingVertical: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'transparent',
    },
    itemActivo: {
        backgroundColor: COLOR.oroSuave,
        borderColor: COLOR.oroClaro,
    },
    presionado: {
        opacity: 0.7,
        transform: [{ scale: 0.97 }],
    },
    etiqueta: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        textAlign: 'center',
    },
    etiquetaActiva: {
        color: COLOR.oroOscuro,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
});
