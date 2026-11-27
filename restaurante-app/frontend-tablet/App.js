// ============================================================
//  App.js — punto de entrada de la Tablet (Expo / React Native)
//  Navegación: Login (sin sesión) ↔ Mesero (Mapa/Menú/Panel)
// ============================================================
import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, createNavigationContainerRef, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, Inter_900Black } from '@expo-google-fonts/inter';

import { useAuthStore } from './src/store/useAuthStore';
import { useAppStore } from './src/store/useAppStore';
import { useServerStore } from './src/store/useServerStore';
import { useOfflineStore } from './src/store/useOfflineStore';
import { usarServidorGuardado } from './src/services/conexion';
import { vaciarCola, resumenCola } from './src/services/offline';
import { useServerSync } from './src/services/serverSync';
import { useActualizacionStore } from './src/store/useActualizacionStore';
import { usePrinterStore } from './src/store/usePrinterStore';
import { useImpresorasStore } from './src/store/useImpresorasStore';
import { useColaImpresionStore } from './src/store/useColaImpresionStore';
import ImpresoraService from './src/services/impresoraService';
import { avisarAppLista, buscarActualizacion, compararVersiones } from './src/services/actualizacion';
import { buscarActualizacionNube } from './src/services/actualizacionNube';
import ErrorBoundary from './src/components/ErrorBoundary';
import PantallaSincronizando from './src/components/PantallaSincronizando';
import LoginScreen from './src/screens/LoginScreen';
import TablesScreen from './src/screens/TablesScreen';
import MenuScreen from './src/screens/MenuScreen';
import AdminScreen from './src/screens/AdminScreen';
import ConfigScreen from './src/screens/ConfigScreen';
import ConfigIpScreen from './src/screens/ConfigIpScreen';
import ProductosScreen from './src/screens/ProductosScreen';
import InventarioScreen from './src/screens/InventarioScreen';
import { COLOR, aplicarTema } from './src/theme';

const Stack = createNativeStackNavigator();

// Tema del navegador: react-navigation pinta el fondo de las pantallas y
// de las transiciones. Se usan las mismas variables CSS que el resto de la
// app, así que sigue al tema activo sin re-renderizar nada.
const TEMA_NAVEGACION = {
    ...DefaultTheme,
    colors: {
        ...DefaultTheme.colors,
        primary: COLOR.marca,
        background: COLOR.fondo,
        card: COLOR.fondo,
        text: COLOR.texto,
        border: COLOR.borde,
        notification: COLOR.oro,
    },
};

// Referencia global al navegador (útil para debug/inspección)
export const navigationRef = createNavigationContainerRef();

export default function App() {
    const token = useAuthStore((s) => s.token);
    const sesionHidratada = useAuthStore((s) => s.hidratado);
    // Tema claro/oscuro elegido en Configuración. El valor real de los
    // colores vive en las variables CSS del documento, así que basta con
    // reescribirlas cuando cambia (no hay que repintar pantallas).
    const tema = useAppStore((s) => s.tema);

    useEffect(() => {
        aplicarTema(tema);
    }, [tema]);

    // El rol decide qué pantallas EXISTEN para esta sesión. El mesero se
    // queda con Mesas y Menú (pedir); Reportes, Configuración, catálogo y
    // cambio de servidor ni siquiera se registran en el navegador, así que
    // no hay forma de llegar a ellos desde la interfaz.
    const esAdmin = useAuthStore((s) => s.usuario?.rol === 'admin');

    // Recupera la sesión guardada: sin servidor la tablet debe entrar
    // igual al mapa de mesas (si no, volvería al Login y no habría forma
    // de iniciar sesión sin red).
    useEffect(() => {
        useAuthStore.getState().hidratar().catch(() => {});
    }, []);

    // Red de seguridad: si por cualquier motivo la hidratación de la sesión
    // no termina (almacenamiento bloqueado, promesa colgada), se continúa
    // igualmente. Sin esto la app se quedaría para siempre en el indicador
    // de carga y parecería "colgada".
    useEffect(() => {
        const t = setTimeout(() => {
            try {
                const s = useAuthStore.getState();
                if (!s.hidratado) useAuthStore.setState({ hidratado: true });
            } catch { /* noop */ }
        }, 3000);
        return () => clearTimeout(t);
    }, []);

    // Auto-descubrimiento del servidor: reintenta cada 3 s hasta conectar.
    // El hook está blindado con try/catch y nunca lanza (ver serverSync.js).
    const { estado: estadoServidor } = useServerSync();

    // ─── Actualización OTA del bundle web (solo en la APK) ─────
    // Primero se avisa al plugin que el bundle arrancó bien (si no, una
    // actualización recién aplicada se revierte sola). Después, con un
    // pequeño respiro para no competir con el arranque, se pregunta al
    // servidor si hay una versión nueva. Nada de esto se espera: si no
    // hay servidor, la app abre igual y el modo offline sigue intacto.
    useEffect(() => {
        avisarAppLista().catch(() => {});
        const t = setTimeout(() => {
            buscarActualizacion().catch(() => {});
            // Segundo camino: la versión publicada en Supabase (APK/EXE).
            // Si no hay nube configurada o no hay nada nuevo, termina en
            // silencio; si falla, también.
            buscarActualizacionNube().catch(() => {});
        }, 1200);
        return () => clearTimeout(t);
    }, []);

    // Si la app arrancó sin servidor, se reintenta el chequeo cuando el
    // auto-descubrimiento logre conectarse (así una tablet que estaba
    // apagada en la red tampoco se queda sin la actualización).
    useEffect(() => {
        if (estadoServidor !== 'conectado') return;
        buscarActualizacion().catch(() => {});
        buscarActualizacionNube().catch(() => {});
    }, [estadoServidor]);

    // Tipografía sans-serif (Inter). Si las fuentes fallan, se continúa con
    // la fuente del sistema en vez de quedarse colgado en una pantalla blanca.
    const [fuentesCargadas, errorFuentes] = useFonts({
        Inter_400Regular,
        Inter_500Medium,
        Inter_600SemiBold,
        Inter_700Bold,
        Inter_800ExtraBold,
        Inter_900Black,
    });

    // Timeout de seguridad: si después de 4 segundos las fuentes no
    // cargaron (WebView nativo sin soporte de @expo-google-fonts),
    // se continúa con la fuente del sistema para no dejar la app en
    // pantalla blanca.
    const [timeoutFuentes, setTimeoutFuentes] = useState(false);
    useEffect(() => {
        const t = setTimeout(() => setTimeoutFuentes(true), 4000);
        return () => clearTimeout(t);
    }, []);
    const fuentesListas = fuentesCargadas || errorFuentes || timeoutFuentes;

    // ─── Pantalla base inmediata ─────────────────────────────
    // El primer render SIEMPRE dibuja un contenedor básico con indicador,
    // antes de depender de cualquier promesa o código asíncrono de red.
    if (!fuentesListas || !sesionHidratada) {
        return (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLOR.loginFondo }}>
                <ActivityIndicator size="large" color={COLOR.marca} />
            </View>
        );
    }

    // Primer arranque (no hay ninguna dirección guardada): se pide la IP
    // del servidor. Al conectarse, la app entra sola.
    if (estadoServidor === 'pide_ip') {
        return (
            <ErrorBoundary>
                <ConfigIpScreen />
            </ErrorBoundary>
        );
    }

    // Probando la última dirección conocida (rápido, sin escanear).
    if (estadoServidor === 'verificando') {
        return (
            <ErrorBoundary>
                <PantallaSincronizando />
            </ErrorBoundary>
        );
    }

    // 'conectado' entra normal; 'sin_conexion' entra en MODO LOCAL: se
    // puede seguir tomando pedidos (quedan en cola) mientras la app
    // reintenta la conexión en segundo plano.

    return (
        <ErrorBoundary>
            <NavigationContainer ref={navigationRef} theme={TEMA_NAVEGACION}>
                <StatusBar style={tema === 'oscuro' ? 'light' : 'dark'} />
                <Stack.Navigator
                    screenOptions={{
                        headerShown: false,
                        // Transiciones nativas suaves entre pantallas
                        animation: 'slide_from_right',
                        animationDuration: 350,
                        animationMatchesGesture: true,
                    }}
                >
                    {token ? (
                        <>
                            {/* Comunes: el mesero pide aquí */}
                            <Stack.Screen name="Tables" component={TablesScreen} />
                            <Stack.Screen name="Menu" component={MenuScreen} />

                            {esAdmin ? (
                                <>
                                    <Stack.Screen name="Admin" component={AdminScreen} />
                                    <Stack.Screen name="Config" component={ConfigScreen} />
                                    {/* Cambiar la IP del servidor a mano (Config) */}
                                    <Stack.Screen
                                        name="Servidor"
                                        component={ConfigIpScreen}
                                        options={{ animation: 'slide_from_bottom' }}
                                    />
                                    {/* Menú editable: precios, nombres y productos nuevos */}
                                    <Stack.Screen name="Productos" component={ProductosScreen} />
                                    {/* Inventario: existencias que bajan solas al pedir */}
                                    <Stack.Screen name="Inventario" component={InventarioScreen} />
                                </>
                            ) : null}
                        </>
                    ) : (
                        <Stack.Screen name="Login" component={LoginScreen} />
                    )}
                </Stack.Navigator>
            </NavigationContainer>
        </ErrorBoundary>
    );
}

// Exposición para debugging en el Preview de desarrollo.
globalThis.__app = {
    useAuthStore,
    useAppStore,
    useServerStore,
    useOfflineStore,
    useActualizacionStore,
    // Impresión: estado de las dos impresoras (Bar / Parrilla), la cola en
    // segundo plano y el servicio que la mueve.
    usePrinterStore,
    useImpresorasStore,
    useColaImpresionStore,
    ImpresoraService,
    navigationRef,
    usarServidorGuardado,
    vaciarCola,
    resumenCola,
    buscarActualizacion,
    buscarActualizacionNube,
    compararVersiones,
};