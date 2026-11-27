// ============================================================
//  components/Numpad.js — teclado numérico táctil del login PIN
//  Teclas CIRCULARES, dígitos grandes, borrar y Entrar.
//
//  Las teclas tienen tamaño fijo (no `flex: 1`): si se estiran dejan de
//  ser círculos y se vuelven píldoras. La fila va centrada.
//
//  `variante`:
//    · 'claro'  — sobre fondo claro (el PIN del administrador, dentro del
//                 modal de autorización). Es la de siempre.
//    · 'oscuro' — sobre el velo de la foto del login: teclas translúcidas
//                 claras y dígitos en blanco fijo. No sigue al tema, porque
//                 el fondo es oscuro en los dos temas.
// ============================================================
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FUENTE, COLOR } from '../theme';

// Tamaño de la tecla (círculo) y separación entre ellas.
const TECLA = 80;
const HUECO = 14;

const FILAS = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['⌫', '0', 'OK'],
];

export default function Numpad({
    onDigit,
    onDelete,
    onEnter,
    enterLabel = 'OK',
    disabledEnter = false,
    variante = 'claro',
}) {
    const oscuro = variante === 'oscuro';
    // Tinta de las teclas: en claro el color del tema, en oscuro blanco.
    const tinta = oscuro ? '#ffffff' : COLOR.loginTitulo;

    return (
        <View style={styles.numpad} accessibilityRole="keyboard">
            {FILAS.map((fila, fi) => (
                <View key={fi} style={styles.fila}>
                    {fila.map((tecla) => {
                        if (tecla === '⌫') {
                            return (
                                <Pressable
                                    key={tecla}
                                    style={({ pressed }) => [
                                        styles.tecla,
                                        oscuro && styles.teclaOscura,
                                        pressed && (oscuro ? styles.presionadaOscura : styles.presionada),
                                    ]}
                                    onPress={onDelete}
                                    accessibilityLabel="Borrar dígito"
                                >
                                    <MaterialCommunityIcons name="backspace-outline" size={30} color={tinta} />
                                </Pressable>
                            );
                        }
                        if (tecla === 'OK') {
                            return (
                                <Pressable
                                    key={tecla}
                                    style={({ pressed }) => [
                                        styles.tecla,
                                        styles.teclaOK,
                                        oscuro && styles.teclaOKOscura,
                                        disabledEnter && styles.deshabilitada,
                                        pressed && !disabledEnter && (oscuro ? styles.presionadaOscura : styles.presionada),
                                    ]}
                                    onPress={onEnter}
                                    disabled={disabledEnter}
                                    accessibilityLabel={enterLabel}
                                >
                                    <Text style={[styles.teclaTexto, styles.teclaOKTexto, styles.teclaEntrarTexto]}>
                                        {enterLabel}
                                    </Text>
                                </Pressable>
                            );
                        }
                        return (
                            <Pressable
                                key={tecla}
                                style={({ pressed }) => [
                                    styles.tecla,
                                    oscuro && styles.teclaOscura,
                                    pressed && (oscuro ? styles.presionadaOscura : styles.presionada),
                                ]}
                                onPress={() => onDigit(tecla)}
                                accessibilityLabel={`Tecla ${tecla}`}
                            >
                                <Text style={[styles.teclaTexto, oscuro && styles.teclaTextoOscuro]}>{tecla}</Text>
                            </Pressable>
                        );
                    })}
                </View>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    numpad: {
        width: '100%',
        maxWidth: 430,
        alignSelf: 'center',
    },
    // La fila centra sus tres círculos (el ancho lo pone cada tecla).
    fila: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: HUECO,
        marginBottom: HUECO,
    },
    // Círculo: mismo ancho y alto, radio = mitad.
    tecla: {
        width: TECLA,
        height: TECLA,
        borderRadius: TECLA / 2,
        backgroundColor: COLOR.loginTecla,
        borderWidth: 1,
        borderColor: COLOR.loginTeclaBorde,
        alignItems: 'center',
        justifyContent: 'center',
    },
    teclaOscura: {
        backgroundColor: 'rgba(255, 255, 255, 0.14)',
        borderColor: 'rgba(255, 255, 255, 0.45)',
    },
    presionada: {
        backgroundColor: '#e3e8f1',
        transform: [{ scale: 0.95 }],
    },
    presionadaOscura: {
        backgroundColor: 'rgba(255, 255, 255, 0.32)',
        transform: [{ scale: 0.95 }],
    },
    teclaOK: {
        backgroundColor: COLOR.loginEntrar,
        borderColor: COLOR.loginEntrar,
    },
    // «Entrar» sobre la foto: verde de la marca translúcido, para que se vea
    // como la tecla que cierra el PIN sin depender del tema.
    teclaOKOscura: {
        backgroundColor: 'rgba(15, 118, 110, 0.92)',
        borderColor: 'rgba(94, 234, 212, 0.75)',
    },
    teclaOKTexto: {
        color: '#ffffff',
    },
    // «Entrar» es una palabra dentro de un círculo: va más chica que un
    // dígito para que no se salga.
    teclaEntrarTexto: {
        fontSize: 17,
        letterSpacing: 0.5,
    },
    deshabilitada: {
        opacity: 0.4,
    },
    teclaTexto: {
        fontSize: 30,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.loginTitulo,
    },
    teclaTextoOscuro: {
        color: '#ffffff',
    },
});
