// ============================================================
//  components/ScreenTransition.js — Animación de entrada suave
//  Fundido + leve desplazamiento vertical al ganar foco.
//  Se reproduce en cada focus (montaje inicial y al volver de
//  otra pantalla) para que la navegación se sienta más fluida,
//  tanto en la web como en Android/iOS.
// ============================================================
import React, { useCallback, useRef } from 'react';
import { Animated, Easing, Platform } from 'react-native';
import { StyleSheet } from '../estilos';
import { useFocusEffect } from '@react-navigation/native';

// En web (react-native-web) no existe el driver nativo: se usa el driver JS
// para evitar warnings/bloqueos. En Android/iOS se usa el nativo.
const NATIVE_DRIVER = Platform.OS !== 'web';

export default function ScreenTransition({
    children,
    distance = 24,   // px que recorre el contenido
    duration = 320,  // ms de la animación
    style,
}) {
    const progreso = useRef(new Animated.Value(0)).current;

    useFocusEffect(
        useCallback(() => {
            progreso.setValue(0);
            const anim = Animated.timing(progreso, {
                toValue: 1,
                duration,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: NATIVE_DRIVER,
            });
            anim.start();
            return () => anim.stop();
        }, [progreso, duration])
    );

    return (
        <Animated.View
            style={[
                styles.flex,
                style,
                {
                    opacity: progreso,
                    transform: [
                        {
                            translateY: progreso.interpolate({
                                inputRange: [0, 1],
                                outputRange: [distance, 0],
                            }),
                        },
                    ],
                },
            ]}
        >
            {children}
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
});