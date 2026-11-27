// ============================================================
//  components/MonedaSelector.js — selector rápido USD/VES/COP
// ============================================================
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { StyleSheet } from '../estilos';
import { MONEDAS } from '../utils/moneda';
import { FUENTE, COLOR } from '../theme';

export default function MonedaSelector({ value, onChange, compact = false }) {
    return (
        <View style={[styles.fila, compact && styles.compact]}>
            {MONEDAS.map((m) => {
                const activo = value === m;
                return (
                    <Pressable
                        key={m}
                        onPress={() => onChange(m)}
                        style={({ pressed }) => [
                            styles.boton,
                            compact && styles.botonCompact,
                            activo && styles.activo,
                            pressed && styles.presionada,
                        ]}
                        accessibilityLabel={`Moneda ${m}`}
                        accessibilityState={{ selected: activo }}
                    >
                        <Text style={[styles.texto, compact && styles.textoCompact, activo && styles.textoActivo]}>
                            {m}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    fila: {
        flexDirection: 'row',
        gap: 10,
    },
    compact: {
        gap: 8,
    },
    boton: {
        flex: 1,
        height: 58,
        borderRadius: 14,
        backgroundColor: '#f1f5f9',
        borderWidth: 2,
        borderColor: '#e2e8f0',
        alignItems: 'center',
        justifyContent: 'center',
    },
    botonCompact: {
        height: 44,
        borderRadius: 10,
    },
    activo: {
        backgroundColor: COLOR.marca,
        borderColor: COLOR.marca,
    },
    presionada: {
        opacity: 0.8,
    },
    texto: {
        fontSize: 22,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#334155',
    },
    textoCompact: {
        fontSize: 17,
    },
    textoActivo: {
        color: '#ffffff',
    },
});