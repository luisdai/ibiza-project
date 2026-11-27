import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { StyleSheet } from './src/estilos';
import { registerRootComponent } from 'expo';

// ⚠️ PRIMERA importación del bundle: instala manejadores globales y un
// watchdog ANTES de que se evalúe App.js (y todo su grafo de plugins
// nativos). Es la red de seguridad contra la pantalla blanca.
import { instalarRedDeSeguridad } from './src/bootstrapSeguro';
import ErrorBoundary from './src/components/ErrorBoundary';
// Importar el tema ANTES que App: al evaluarse envuelve `StyleSheet.create`
// (ver el comentario en src/theme.js), así que todo estilo creado después
// —incluido el de la pantalla de respaldo de abajo— sigue al tema activo.
import { aplicarTema } from './src/theme';

// Doble seguro: el módulo ya se auto-instala al importarse.
instalarRedDeSeguridad();

// ─── Tema guardado, aplicado ANTES del primer render ─────────
// Se lee el almacén persistido a mano (zustand todavía no cargó) para
// que la tablet abra en oscuro sin el destello blanco de un frame.
function temaGuardado() {
    try {
        const crudo = globalThis.localStorage?.getItem('ibizi_app_config');
        const tema = crudo ? JSON.parse(crudo)?.state?.tema : null;
        return tema === 'oscuro' ? 'oscuro' : 'claro';
    } catch {
        return 'claro';
    }
}

aplicarTema(temaGuardado());

// ─── Carga protegida de App ──────────────────────────────────
// Si CUALQUIER módulo del grafo de App lanza al evaluarse (un plugin
// nativo ausente, la conexión con la IP del servidor, una librería que
// no soporta el WebView), se captura aquí y se renderiza una vista de
// respaldo. La app nunca se queda en blanco y React sigue mostrando UI.
let App = null;
let errorCargaApp = null;
try {
    // require (no import) para poder envolverlo en try/catch.
    // eslint-disable-next-line global-require
    const modulo = require('./App');
    App = modulo?.default ?? modulo ?? null;
} catch (e) {
    errorCargaApp = e;
    console.warn('[bootstrap] No se pudo cargar App:', e?.message ?? e);
}

const estilos = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: '#f0fbfb',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    titulo: {
        fontSize: 22,
        fontWeight: '900',
        color: '#0f766e',
        textAlign: 'center',
    },
    texto: {
        fontSize: 15,
        color: '#475569',
        textAlign: 'center',
        marginTop: 10,
        marginBottom: 24,
    },
    boton: {
        backgroundColor: '#0f766e',
        borderRadius: 12,
        paddingHorizontal: 28,
        paddingVertical: 14,
    },
    botonTexto: {
        color: '#ffffff',
        fontSize: 15,
        fontWeight: '800',
    },
});

function recargarApp() {
    try {
        if (typeof location !== 'undefined' && typeof location.reload === 'function') {
            location.reload();
            return;
        }
    } catch {
        /* noop */
    }
    try {
        // En build nativa de Expo se recarga el bundle.
        // eslint-disable-next-line global-require
        const Updates = require('expo-updates');
        Updates?.reloadAsync?.().catch?.(() => {});
    } catch {
        /* sin expo-updates: no hay nada más que hacer */
    }
}

// Vista de respaldo mínima (solo primitivas de RN: no depende de temas,
// iconos ni plugins, así que siempre puede renderizar).
function PantallaDeRespaldo() {
    return (
        <View style={estilos.fondo}>
            <Text style={estilos.titulo}>No se pudo iniciar la aplicación</Text>
            <Text style={estilos.texto}>
                {errorCargaApp?.message
                    ? `Detalle: ${String(errorCargaApp.message).slice(0, 200)}`
                    : 'La app encontró un problema al arrancar.'}
            </Text>
            <Pressable style={estilos.boton} onPress={recargarApp} accessibilityLabel="Reintentar">
                <Text style={estilos.botonTexto}>Reintentar</Text>
            </Pressable>
        </View>
    );
}

// ErrorBoundary global: si cualquier error escapa del árbol de React
// (render, efectos), se muestra un aviso amigable con botón de reintentar
// en vez de una pantalla en blanco (WSOD). App.js por su parte renderiza
// su pantalla base (logo + spinner) en el primer render, antes de
// cualquier promesa o código de red.
function Root() {
    if (!App) return <PantallaDeRespaldo />;
    return (
        <ErrorBoundary>
            <App />
        </ErrorBoundary>
    );
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Root);
