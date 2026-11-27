// ============================================================
//  screens/ConfigIpScreen.js — conectar la tablet con el servidor
//
//  Es la PRIMERA pantalla cuando la tablet todavía no sabe dónde está
//  el backend. El mesero escribe la IP del equipo donde corre el
//  sistema; al pulsar «Conectar y guardar»:
//
//    1. se normaliza lo escrito (IP, IP:puerto, URL del túnel),
//    2. se prueba /health contra esa dirección,
//    3. si responde, se guarda y la app pasa sola al Login (queda
//       memorizado: en el próximo arranque entra directo, sin escanear),
//    4. si no responde, se explica el motivo y se puede buscar sola en
//       la red o seguir trabajando sin conexión (pedidos en cola).
//
//  También se usa desde Configuración → «Cambiar la IP del servidor».
// ============================================================
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, ScrollView, Alert } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { autoDescubrir, urlApiDesdeIp, redNativa, guardarIp, probarServidor, PUERTO_API } from '../services/serverDiscovery';
import { conectarCon, modoLocal, normalizarServidor, ultimaDireccionConocida } from '../services/conexion';
import { setApiUrl } from '../config';
import { NOMBRE_RESTAURANTE } from '../config';
import { useServerStore } from '../store/useServerStore';
import { useOfflineStore } from '../store/useOfflineStore';
import { actualizarPendientes } from '../services/offline';
import { FUENTE, COLOR } from '../theme';

// Se usa de dos formas: suelta (primer arranque, sin navegador) o dentro
// del navegador (Configuración → «Cambiar la IP del servidor»).
export default function ConfigIpScreen({ navigation, onListo, onCancelar }) {
    const estado = useServerStore((s) => s.estado);
    const pendientes = useOfflineStore((s) => s.pendientes);

    // Al conectar desde el navegador se vuelve a la pantalla anterior una
    // vez que la conexión quedó guardada.
    const listo = onListo ?? (navigation?.canGoBack?.() ? () => navigation.goBack() : undefined);
    const cancelar = onCancelar ?? (navigation?.canGoBack?.() ? () => navigation.goBack() : undefined);

    const [ip, setIp] = useState('');
    const [probando, setProbando] = useState(false);
    const [mensaje, setMensaje] = useState(null);     // { tipo: 'ok'|'error', texto }
    const [buscando, setBuscando] = useState(false);
    const [progreso, setProgreso] = useState(null);    // { subred, probados, total }
    const [red, setRed] = useState(null);              // diagnóstico de la tablet

    // Precarga: la última dirección usada (o la del equipo que sirve la
    // app por HTTP) y el diagnóstico de red para saber qué IP escribir.
    useEffect(() => {
        let vivo = true;
        (async () => {
            const ultima = await ultimaDireccionConocida();
            if (vivo && ultima) setIp(ultima);
            try {
                const { ips, activas } = await redNativa();
                if (!vivo) return;
                const subredes = [...new Set([...activas, ...ips].map((x) => String(x).split('.').slice(0, 3).join('.')))];
                // Calcular IPs probables del servidor en la misma subred
                const sugerencias = [];
                // IP conocida del servidor (siempre primera)
                const IP_SERVIDOR = '173.10.33.11';
                sugerencias.push(IP_SERVIDOR);
                for (const subred of subredes) {
                    // El gateway (.1) suele ser el router, probar .2 y .3 también
                    for (const sufijo of [1, 2, 3, 10, 100]) {
                        const cand = `${subred}.${sufijo}`;
                        if (!sugerencias.includes(cand)) sugerencias.push(cand);
                    }
                }
                setRed({ ips, activas, subredes, sugerencias });
            } catch { /* sin diagnóstico */ }
            actualizarPendientes();
        })();
        return () => { vivo = false; };
    }, []);

    const conectar = async () => {
        if (probando) return;
        setProbando(true);
        setMensaje(null);
        const r = await conectarCon(ip, { metodo: 'manual' });
        setProbando(false);
        if (r.ok) {
            setMensaje({ tipo: 'ok', texto: `Conectado con ${r.host}. Entrando…` });
            listo?.();
        } else {
            setMensaje({ tipo: 'error', texto: r.error });
        }
    };

    const buscar = async () => {
        if (buscando) return;
        setBuscando(true);
        setMensaje(null);

        // 1) Intentar primero con las IPs sugeridas de la subred (rápido)
        if (red?.sugerencias?.length) {
            setProgreso({ subred: 'IPs sugeridas', probados: 0, total: red.sugerencias.length });

            for (let i = 0; i < red.sugerencias.length; i++) {
                const sug = red.sugerencias[i];
                setProgreso({ subred: 'IPs sugeridas', probados: i + 1, total: red.sugerencias.length });
                const url = `http://${sug}:${PUERTO_API}/api/v1`;
                try {
                    const vivo = await probarServidor(url, 800);
                    if (vivo) {
                        guardarIp(url);
                        setApiUrl(url);
                        useServerStore.getState().setServidor(sug, url, 'sugerida');
                        setBuscando(false);
                        setMensaje({ tipo: 'ok', texto: `Servidor encontrado en ${sug}. Entrando…` });
                        listo?.();
                        return;
                    }
                } catch { /* siguiente */ }
            }
        }

        // 2) Auto-descubrimiento completo (escaneo de subredes)
        const r = await autoDescubrir({
            onSubred: (s) => setProgreso({ subred: s, probados: 0, total: 0 }),
            onProgreso: (p, t) => setProgreso((prev) => ({ subred: prev?.subred ?? '', probados: p, total: t })),
        });
        setBuscando(false);
        if (r?.encontrado) {
            const n = normalizarServidor(r.ip);
            if (n.ok) {
                guardarIp(n.url);
                setApiUrl(n.url);
                useServerStore.getState().setServidor(n.host, n.url, r.metodo ?? 'escaneo');
                setMensaje({ tipo: 'ok', texto: `Servidor encontrado en ${n.host}. Entrando…` });
                listo?.();
                return;
            }
        }
        setMensaje({
            tipo: 'error',
            texto: 'No se encontró el servidor en esta red. Revisa que el equipo esté encendido y en la misma Wi-Fi o hotspot que la tablet.',
        });
    };

    // Seguir sin servidor: la app entra igual y los pedidos quedan en cola.
    const seguirSinConexion = () => {
        if (ip) {
            const n = normalizarServidor(ip);
            if (n.ok) {
                // Se guarda la dirección aunque no responda: es la que se
                // reintentará en segundo plano.
                guardarIp(n.url);
                setApiUrl(n.url);
                useServerStore.getState().setServidor(n.host, n.url, 'guardada');
            }
        }
        modoLocal('sin_respuesta');
        listo?.();
    };

    const sugerida = red?.subredes?.[0];

    return (
        <View style={styles.fondo}>
            <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
                <View style={styles.logo}>
                    <MaterialCommunityIcons name="server-network" size={46} color={COLOR.marcaOscuro} />
                </View>
                <Text style={styles.nombre}>{NOMBRE_RESTAURANTE}</Text>
                <Text style={styles.titulo}>Conectar con el servidor</Text>
                <Text style={styles.sub}>
                    Escribe la IP del equipo donde corre el sistema (el que tiene el backend encendido).
                </Text>

                <View style={styles.tarjeta}>
                    <Text style={styles.etiqueta}>Dirección del servidor</Text>
                    <TextInput
                        style={styles.entrada}
                        value={ip}
                        onChangeText={setIp}
                        placeholder="192.168.43.50"
                        placeholderTextColor={COLOR.grisClaro}
                        keyboardType="numbers-and-punctuation"
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!probando}
                        onSubmitEditing={conectar}
                        accessibilityLabel="Dirección del servidor"
                    />
                    <Text style={styles.ayuda}>
                        Solo la IP (el puerto 4000 se agrega solo). También acepta
                        {' '}192.168.43.50:4000 o una dirección del túnel.
                    </Text>

                    {mensaje ? (
                        <View style={[styles.aviso, mensaje.tipo === 'ok' ? styles.avisoOk : styles.avisoError]}>
                            <MaterialCommunityIcons
                                name={mensaje.tipo === 'ok' ? 'check-circle' : 'alert-circle'}
                                size={18}
                                color={mensaje.tipo === 'ok' ? '#065f46' : '#991b1b'}
                            />
                            <Text style={[styles.avisoTexto, { color: mensaje.tipo === 'ok' ? '#065f46' : '#991b1b' }]}>
                                {mensaje.texto}
                            </Text>
                        </View>
                    ) : null}

                    <Pressable style={[styles.boton, probando && styles.botonDeshabilitado]} onPress={conectar} disabled={probando}>
                        {probando ? (
                            <ActivityIndicator color={COLOR.blanco} />
                        ) : (
                            <>
                                <MaterialCommunityIcons name="lan-connect" size={20} color={COLOR.blanco} />
                                <Text style={styles.botonTexto}>Conectar y guardar</Text>
                            </>
                        )}
                    </Pressable>

                    <Pressable style={styles.botonSecundario} onPress={buscar} disabled={buscando}>
                        {buscando ? (
                            <ActivityIndicator color={COLOR.marca} />
                        ) : (
                            <>
                                <MaterialCommunityIcons name="radar" size={20} color={COLOR.marca} />
                                <Text style={styles.botonSecundarioTexto}>Buscar automáticamente en la red</Text>
                            </>
                        )}
                    </Pressable>

                    {buscando && progreso ? (
                        <Text style={styles.progreso}>
                            {progreso.subred ? `Buscando en ${progreso.subred}` : 'Preparando…'}
                            {progreso.total ? ` · ${Math.min(progreso.probados, progreso.total)}/${progreso.total} IPs` : ''}
                        </Text>
                    ) : null}

                    <Pressable style={styles.enlace} onPress={seguirSinConexion}>
                        <MaterialCommunityIcons name="cloud-off-outline" size={18} color={COLOR.gris} />
                        <Text style={styles.enlaceTexto}>
                            Continuar sin conexión (los pedidos quedan en cola)
                            {pendientes ? ` · ${pendientes} pendientes` : ''}
                        </Text>
                    </Pressable>
                </View>

                {/* Sugerencias rápidas: IPs probables en la subred de la tablet */}
                {red?.sugerencias?.length > 0 && !probando && !mensaje && (
                    <View style={styles.tarjeta}>
                        <Text style={styles.etiqueta}>IPs probables en tu red</Text>
                        <Text style={styles.ayuda}>
                            La tablet detectó la subred {red.subredes?.[0]}.x — toca una para probar:
                        </Text>
                        <View style={styles.sugerencias}>
                            {red.sugerencias.slice(0, 8).map((sug) => (
                                <Pressable
                                    key={sug}
                                    style={styles.botonSugerencia}
                                    onPress={() => { setIp(sug); }}
                                >
                                    <Text style={styles.botonSugerenciaTexto}>{sug}</Text>
                                </Pressable>
                            ))}
                        </View>
                    </View>
                )}

                {/* Diagnóstico: saber en qué red quedó la tablet es lo que
                    permite escribir la IP correcta a la primera. */}
                <View style={styles.diag}>
                    <Text style={styles.diagTitulo}>Red de esta tablet</Text>
                    {red ? (
                        <>
                            <Text style={styles.diagLinea}>
                                {red.activas?.length ? `IP activa: ${red.activas.join(', ')}` : 'IP activa: no detectada'}
                            </Text>
                            <Text style={styles.diagLinea}>
                                {red.subredes?.length ? `Subred: ${red.subredes.join(', ')}.x` : 'Subred: no detectada'}
                            </Text>
                            {sugerida ? (
                                <Text style={styles.diagAyuda}>
                                    El servidor debe estar en la red {sugerida}.x (habitualmente {sugerida}.1 o {sugerida}.2).
                                </Text>
                            ) : null}
                        </>
                    ) : (
                        <Text style={styles.diagLinea}>Comprobando…</Text>
                    )}
                    {estado === 'sin_conexion' ? (
                        <Text style={styles.diagAviso}>Sin conexión: seguimos con los pedidos en cola.</Text>
                    ) : null}
                </View>

                {cancelar ? (
                    <Pressable style={styles.cancelar} onPress={cancelar}>
                        <Text style={styles.cancelarTexto}>Volver sin cambiar nada</Text>
                    </Pressable>
                ) : null}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    fondo: { flex: 1, backgroundColor: COLOR.loginFondo },
    scroll: { padding: 28, alignItems: 'center', paddingBottom: 40 },
    logo: {
        width: 92, height: 92, borderRadius: 24, backgroundColor: COLOR.loginLogoFondo,
        alignItems: 'center', justifyContent: 'center', marginTop: 8, marginBottom: 12,
    },
    nombre: { fontSize: 22, fontFamily: FUENTE.black, fontWeight: '900', color: COLOR.loginTitulo },
    titulo: { fontSize: 18, fontFamily: FUENTE.bold, fontWeight: '700', color: COLOR.texto, marginTop: 18 },
    sub: {
        fontSize: 13, fontFamily: FUENTE.regular, color: COLOR.loginSub,
        textAlign: 'center', marginTop: 6, maxWidth: 460,
    },
    tarjeta: {
        width: '100%', maxWidth: 520, backgroundColor: COLOR.blanco, borderRadius: 18,
        padding: 18, marginTop: 18, gap: 10,
        shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3,
    },
    etiqueta: { fontSize: 13, fontFamily: FUENTE.semibold, fontWeight: '600', color: COLOR.textoSuave },
    entrada: {
        borderWidth: 1.5, borderColor: COLOR.borde, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 12,
        fontSize: 18, fontFamily: FUENTE.semibold, color: COLOR.texto, backgroundColor: '#fbfdff',
    },
    ayuda: { fontSize: 11.5, fontFamily: FUENTE.regular, color: COLOR.gris, lineHeight: 16 },
    aviso: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 10 },
    avisoOk: { backgroundColor: '#d1fae5' },
    avisoError: { backgroundColor: '#fee2e2' },
    avisoTexto: { flex: 1, fontSize: 12.5, fontFamily: FUENTE.medium, fontWeight: '500' },
    boton: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: COLOR.marca, borderRadius: 14, height: 52,
    },
    botonDeshabilitado: { opacity: 0.7 },
    botonTexto: { color: COLOR.blanco, fontSize: 16, fontFamily: FUENTE.extrabold, fontWeight: '800' },
    botonSecundario: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        borderWidth: 1.5, borderColor: COLOR.marca, borderRadius: 14, height: 48,
    },
    botonSecundarioTexto: { color: COLOR.marca, fontSize: 14.5, fontFamily: FUENTE.bold, fontWeight: '700' },
    progreso: { fontSize: 12, fontFamily: FUENTE.medium, color: COLOR.gris, textAlign: 'center' },
    enlace: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
    enlaceTexto: { fontSize: 12.5, fontFamily: FUENTE.medium, color: COLOR.gris, textAlign: 'center' },
    diag: {
        width: '100%', maxWidth: 520, marginTop: 16, padding: 14,
        backgroundColor: '#ffffff', borderRadius: 14, borderWidth: 1, borderColor: COLOR.borde, gap: 4,
    },
    diagTitulo: { fontSize: 12.5, fontFamily: FUENTE.bold, fontWeight: '700', color: COLOR.texto },
    diagLinea: { fontSize: 12, fontFamily: FUENTE.regular, color: COLOR.gris },
    diagAyuda: { fontSize: 11.5, fontFamily: FUENTE.medium, color: COLOR.marca, marginTop: 2 },
    diagAviso: { fontSize: 12, fontFamily: FUENTE.semibold, color: COLOR.rojoOscuro, marginTop: 4 },
    cancelar: { marginTop: 16, paddingVertical: 8 },
    cancelarTexto: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.gris, textDecorationLine: 'underline' },
    sugerencias: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    botonSugerencia: {
        paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10,
        borderWidth: 1.5, borderColor: COLOR.marca, backgroundColor: '#f0fdfa',
    },
    botonSugerenciaTexto: { fontSize: 14, fontFamily: FUENTE.semibold, color: COLOR.marca },
});
