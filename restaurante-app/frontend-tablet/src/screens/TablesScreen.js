// ============================================================
//  screens/TablesScreen.js — Mapa de Salón con vista dividida
//  Muestra ambas áreas (Afuera / Adentro) lado a lado
//  con división visual de colores y sin botones de moneda.
// ============================================================
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, RefreshControl, Alert, ActivityIndicator } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { useAuthStore } from '../store/useAuthStore';
import { useAppStore } from '../store/useAppStore';
import { useCartStore } from '../store/useCartStore';
import MesaCard from '../components/MesaCard';
import MesaModal from '../components/MesaModal';
import QrMesaModal from '../components/QrMesaModal';
import MenuAdminModal from '../components/MenuAdminModal';
import UserAvatar from '../components/UserAvatar';
import CobroModal from '../components/CobroModal';
import ExitoPagoModal from '../components/ExitoPagoModal';
import FacturaModal from '../components/FacturaModal';
import NavBar, { ANCHO_NAV } from '../components/NavBar';
import AvisoSinConexion from '../components/AvisoSinConexion';
import ScreenTransition from '../components/ScreenTransition';
import { TIEMPO_REFRESCO_MESAS_MS, getApiUrl } from '../config';
import { armarFactura, armarCuenta } from '../utils/factura';
import { enlaceQrDeMesa } from '../utils/enlaceQr.mjs';
import { reportarError } from '../services/reporteErrores';
import { FUENTE, COLOR } from '../theme';

// Ojo: el logo de la marca ya no va aquí — lo dibuja el riel lateral
// (components/NavBar.js), que está en todas las pantallas. Tenerlo también
// en esta cabecera dejaba dos logos pegados uno al lado del otro.

// Host actual: en web es el hostname del navegador (la IP del PC);
// en la tablet nativa se deduce de la URL del backend (misma máquina).
function hostnameCliente() {
    if (typeof window !== 'undefined' && window.location?.hostname) {
        return window.location.hostname;
    }
    return String(getApiUrl()).replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
}

// Enlace del QR de la mesa. La lógica vive en `utils/enlaceQr.mjs` (puro y con
// pruebas, `npm test`):
//   · URL https (Firebase) → se usa tal cual, SIN puerto
//   · IP/host de la red local → http + puerto (8092 por defecto)
// y el orden de fuentes es: menú público del servidor → dirección de esta
// tablet → host que sirve la app. La vista previa de Configuración usa la
// MISMA función, así que no pueden discrepar.
function urlClienteDeMesa(mesa) {
    const { menuUrlPublica, qrHost, qrPuerto } = useAppStore.getState();
    return enlaceQrDeMesa(mesa, {
        menuUrlPublica,
        qrHost,
        qrPuerto,
        hostLocal: hostnameCliente(),
    });
}

// Colores para cada área (el orden en pantalla lo manda areas.posicion:
// primero Interior a la izquierda y luego Jardín a la derecha).
const COLORES_AREA = {
    1: { accent: '#22c55e', bg: '#f0fdf4', label: '🌿 Jardín' },   // Jardín
    2: { accent: '#3b82f6', bg: '#eff6ff', label: '🏠 Interior' },  // Interior
    3: { accent: '#b45309', bg: '#fffbeb', label: '🍸 Barra' },     // Barra
};

// Ícono por nombre de área (el id puede variar entre instalaciones).
const ICONO_AREA = {
    'Interior': 'home',
    'Jardín':   'flower',
    'Barra':    'glass-cocktail',
};

// Color por NOMBRE de área: los ids dependen del orden de inserción en
// cada instalación, el nombre no.
const COLOR_POR_NOMBRE = {
    'Interior': '#3b82f6',
    'Jardín':   '#22c55e',
    'Barra':    '#b45309',
};

function colorDeArea(area) {
    const porNombre = COLOR_POR_NOMBRE[area?.nombre];
    if (porNombre) return { accent: porNombre };
    return COLORES_AREA[area?.id] || COLORES_AREA[1];
}

// La barra no va como columna al lado del salón: se dibuja abajo, con su
// mostrador y sus taburetes.
const esAreaBarra = (area) => String(area?.nombre ?? '').trim().toLowerCase() === 'barra';

export default function TablesScreen({ navigation }) {
    const [areas, setAreas] = useState([]);
    const [mesas, setMesas] = useState([]);
    const [cargando, setCargando] = useState(true);
    const [refrescando, setRefrescando] = useState(false);
    const [error, setError] = useState(null);
    const [ordenCobro, setOrdenCobro] = useState(null);
    const [exitoPago, setExitoPago] = useState(null);
    // Papel para el cliente: la FACTURA al confirmarse el cobro o la
    // CUENTA (pre-cuenta) cuando el mesero la pide desde la mesa. Cancelar
    // una cuenta no imprime nada.
    const [factura, setFactura] = useState(null);
    // Factura del cobro recién confirmado: se guarda aquí y se muestra en
    // cuanto se cierra la pantalla de éxito (el check), para que no se
    // solapen los dos modales y el papel salga después de "¡Pago Realizado!".
    const [facturaPendiente, setFacturaPendiente] = useState(null);
    const [mesaSeleccionada, setMesaSeleccionada] = useState(null);
    const [mesaQr, setMesaQr] = useState(null);
    // Puerta de administración: se abre desde el bloque del usuario.
    const [menuAdmin, setMenuAdmin] = useState(false);

    const { usuario, logout } = useAuthStore();
    // El rol manda: el mesero sólo ve Mesas y Menú (pedir). Reportes y
    // Configuración ni se dibujan en la barra ni se pueden navegar.
    const esAdmin = usuario?.rol === 'admin';
    const { moneda, tasasMap, setTasas } = useAppStore();
    const setMenuUrlPublica = useAppStore((s) => s.setMenuUrlPublica);
    const setContexto = useCartStore((s) => s.setContexto);
    const limpiarCarrito = useCartStore((s) => s.limpiar);

    const cargar = useCallback(
        async (silencioso = false) => {
            try {
                const [areasRes, mesasRes, tasasRes] = await Promise.all([
                    api.get('/areas'),
                    api.get('/mesas'),
                    api.get('/tasas'),
                ]);
                setAreas(areasRes.data.areas);
                setMesas(mesasRes.data.mesas);
                setTasas(tasasRes.data.tasas);
                setError(null);
            } catch (e) {
                if (!silencioso) setError(mensajeError(e));
            } finally {
                setCargando(false);
                setRefrescando(false);
            }
        },
        [setTasas]
    );

    useEffect(() => {
        cargar();
        const intervalo = setInterval(() => cargar(true), TIEMPO_REFRESCO_MESAS_MS);
        return () => clearInterval(intervalo);
    }, [cargar]);

    // URL pública del menú (Firebase Hosting): la publica el servidor, así
    // que todas las tablets imprimen el mismo QR sin configurar ninguna. Si
    // el servidor no la tiene puesta o no responde, los QR siguen saliendo
    // con la IP local (nada se rompe).
    useEffect(() => {
        let vivo = true;
        api.get('/config/menu')
            .then(({ data }) => { if (vivo) setMenuUrlPublica(data?.menu_url || ''); })
            .catch(() => { /* sin servidor: QR con la IP local */ });
        return () => { vivo = false; };
    }, [setMenuUrlPublica]);

    const alTocarMesa = (mesa) => {
        setMesaSeleccionada(mesa);
    };

    const alCerrarModal = () => {
        setMesaSeleccionada(null);
    };

    const alVerQr = (mesa) => {
        setMesaQr(mesa);
    };

    // Los comensales elegidos se guardan en la cuenta: sirven para dividirla
    // en partes iguales al cobrar (ver CobroModal).
    const alIniciarPedido = async (mesa, capacidad) => {
        try {
            const { data } = await api.post('/ordenes', {
                mesa_id: mesa.id,
                personas: capacidad || null,
            });
            setContexto({ id: mesa.id, numero: mesa.numero, area_nombre: mesa.area_nombre }, data.orden.id);
            setMesaSeleccionada(null);
            // Si la mesa ya tenía cuenta abierta (aunque figure libre, sin
            // ítems), el menú recupera sus comensales y sus nombres.
            navigation.navigate('Menu', {
                mesa,
                ordenId: data.orden.id,
                capacidad: capacidad ?? data.orden.personas ?? undefined,
                nombres: data.orden.nombres ?? undefined,
            });
        } catch (e) {
            Alert.alert('Error', mensajeError(e));
        }
    };

    const alCobrar = async (mesa, capacidad) => {
        try {
            if (mesa.estado === 'ocupada' || mesa.total_acumulado_usd > 0) {
                const det = await api.get(`/mesas/${mesa.id}`);
                if (det.data.orden_abierta) {
                    const ord = await api.get(`/ordenes/${det.data.orden_abierta.id}`);
                    setOrdenCobro({ ...ord.data.orden, mesa });
                    setMesaSeleccionada(null);
                    return;
                }
            }
        } catch (e) {
            Alert.alert('Error', mensajeError(e));
        }
    };

    // Agrupar mesas por área
    const mesasPorArea = {};
    areas.forEach((a) => {
        mesasPorArea[a.id] = mesas.filter((m) => m.area_id === a.id);
    });

    // El salón (Interior + Jardín) va en columnas; la barra, debajo.
    const areasSalon = areas.filter((a) => !esAreaBarra(a));
    const areasBarra = areas.filter(esAreaBarra);

    const enNavBar = (clave) => {
        // Reportes y Configuración son del administrador; para el mesero ni
        // siquiera existen esas pantallas (ver App.js), así que se corta
        // aquí en vez de intentar navegar a una ruta inexistente.
        if ((clave === 'reportes' || clave === 'config') && !esAdmin) {
            Alert.alert('Acceso restringido', 'Solo el administrador puede abrir esta sección.');
            return;
        }
        switch (clave) {
            case 'menu':
                // Se puede ojear el menú sin mesa; al tocar un producto la
                // pantalla avisa que hay que elegir la mesa primero.
                navigation.navigate('Menu', { mesa: null, ordenId: null });
                break;
            case 'reportes':
                navigation.navigate('Admin');
                break;
            case 'config':
                navigation.navigate('Config');
                break;
            case 'salir':
                logout();
                break;
            default:
                break;
        }
    };

    // Pago confirmado: cierra el modal de cobro, reinicia la mesa y
    // muestra la pantalla de éxito (el check). El modal de éxito se cierra
    // solo a los ~2.5 s y ENTONCES sale la factura para imprimir.
    const alPagar = (data) => {
        const orden = ordenCobro;
        const mesa = orden?.mesa;
        setOrdenCobro(null);
        limpiarCarrito();
        cargar(true);

        // La factura del cliente se imprime al cerrar la cuenta, igual que
        // al cancelarla. Se arma aquí, con la orden todavía en memoria (la
        // que se acaba de pagar), y se muestra al cerrarse el check.
        let armada = null;
        try {
            const f = armarFactura({ orden, mesa, usuario });
            // Una cuenta sin ítems no genera papel: no hay nada que facturar.
            armada = (f.items?.length ?? 0) > 0 ? f : null;
        } catch (e) {
            reportarError('factura:armado-pago', e, { cuenta: orden?.id ?? null });
        }
        setFacturaPendiente(armada);

        setExitoPago({
            monto: data.pago?.monto_total,
            moneda: data.pago?.moneda,
            mesaNumero: mesa?.numero,
            cuentaId: data.pago?.orden_id,
        });
    };

    // Al cerrarse el check (solo o con un toque): recién ahí se abre la
    // factura, que intenta imprimirse sola y deja reimprimir.
    const cerrarExitoPago = () => {
        setExitoPago(null);
        if (facturaPendiente) {
            setFactura(facturaPendiente);
            setFacturaPendiente(null);
        }
    };

    // Abono parcial aceptado: la cuenta sigue abierta con saldo pendiente.
    // El modal ya actualizó su resumen, aquí solo se refresca el mapa de mesas.
    const alAbonar = () => {
        cargar(true);
    };

    // Se quitó un ítem desde el modal de cobro: la API devuelve la cuenta ya
    // recalculada (total, saldo y reparto), así que se reemplaza lo que el
    // modal tiene en pantalla. Se refresca también el mapa de mesas porque
    // el total de la mesa cambió — y la mesa queda libre si fue el último
    // ítem.
    const alCambiarCuenta = (ordenActualizada) => {
        if (!ordenActualizada) return;
        setOrdenCobro((prev) => (prev ? { ...prev, ...ordenActualizada } : prev));
        cargar(true);
    };

    // Cancelación confirmada desde el modal de cobro: la cuenta sale del
    // mapa y la mesa vuelve a quedar libre. NO se imprime nada: el cliente
    // no pagó, así que no hay factura que darle.
    const alCancelarCuenta = () => {
        setOrdenCobro(null);
        limpiarCarrito();
        cargar(true);
    };

    // «Imprimir cuenta» desde la tarjeta de la mesa: se trae la orden
    // abierta (con sus ítems y, si hubo, sus abonos) y se manda el papel de
    // la CUENTA a la impresora. Es un documento aparte de la factura: la
    // factura sale cuando el cobro se confirma (ver alPagar).
    const alImprimirCuenta = async (mesa) => {
        try {
            const det = await api.get(`/mesas/${mesa.id}`);
            if (!det.data.orden_abierta) {
                Alert.alert('Sin cuenta abierta', `La mesa ${mesa.numero} todavía no tiene pedidos.`);
                return;
            }
            const ord = await api.get(`/ordenes/${det.data.orden_abierta.id}`);
            const cuenta = armarCuenta({ orden: ord.data.orden, mesa, usuario });
            // Una cuenta sin ítems no tiene nada que mostrar: no se imprime.
            if (!(cuenta.items?.length > 0)) {
                Alert.alert('Sin pedidos', `La mesa ${mesa.numero} todavía no ha pedido nada.`);
                return;
            }
            setMesaSeleccionada(null);
            setFactura(cuenta);
        } catch (e) {
            Alert.alert('Error', mensajeError(e));
        }
    };

    const agregarItemsACuenta = () => {
        const mesa = ordenCobro?.mesa;
        const ordenId = ordenCobro?.id;
        // Se lleva la cantidad de comensales de la cuenta para que el menú
        // siga mostrando el selector «Pedir para» al agregar más ítems.
        const capacidad = ordenCobro?.personas ?? undefined;
        // Los nombres de los comensales se llevan al menú para que los chips
        // digan «Miguel» y no «Persona 1» aunque el menú se monte de nuevo.
        const nombres = ordenCobro?.nombres ?? undefined;
        setOrdenCobro(null);
        if (mesa && ordenId) {
            setContexto({ id: mesa.id, numero: mesa.numero, area_nombre: mesa.area_nombre }, ordenId);
            navigation.navigate('Menu', { mesa, ordenId, capacidad, nombres });
        }
    };

    return (
        <ScreenTransition>
            <View style={styles.fondo}>
            {/* Cabecera: sólo el bloque del usuario, alineado a la derecha */}
            <View style={styles.cabecera}>
                <View style={styles.usuario}>
                    {/* El bloque del usuario es la puerta: el admin entra al
                        Inventario (y a Configuración) desde aquí; el mesero
                        sigue cerrando la sesión de un toque, que es lo que
                        necesita en medio del servicio. */}
                    <Pressable
                        onPress={() => (esAdmin ? setMenuAdmin(true) : logout())}
                        style={styles.usuarioPerfil}
                        accessibilityLabel={esAdmin ? 'Administración' : 'Cerrar sesión'}
                    >
                        <UserAvatar nombre={usuario?.nombre} uri={usuario?.avatar} size={44} />
                        <View style={styles.usuarioInfo}>
                            <Text style={styles.usuarioNombre}>{usuario?.nombre}</Text>
                            <Text style={[styles.rolTexto, usuario?.rol === 'admin' && styles.rolAdminTexto]}>
                                {usuario?.rol === 'admin' ? 'Administrador' : 'Mesero'}
                            </Text>
                        </View>
                    </Pressable>
                </View>
            </View>

            {/* Estado de la conexión: avisa de la cola de pedidos y deja
                cambiar la IP del servidor sin salir del mapa de mesas. */}
            <AvisoSinConexion onCambiarIp={() => navigation.navigate('Servidor')} />

            {error && !cargando ? (
                <View style={styles.errorCaja}>
                    <Text style={styles.errorTexto}>{error}</Text>
                    <Pressable onPress={() => { setCargando(true); cargar(); }} style={styles.reintentar}>
                        <Text style={styles.reintentarTexto}>Reintentar</Text>
                    </Pressable>
                </View>
            ) : null}

            {cargando ? (
                <View style={styles.cargando}>
                    <ActivityIndicator size="large" color={COLOR.marca} />
                </View>
            ) : (
                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    refreshControl={
                        <RefreshControl refreshing={refrescando} onRefresh={() => { setRefrescando(true); cargar(true); }} />
                    }
                >
                    <View style={styles.splitContainer}>
                        {areasSalon.map((area, idx) => {
                            const colores = colorDeArea(area);
                            const mesasArea = mesasPorArea[area.id] || [];

                            return (
                                <React.Fragment key={area.id}>
                                    {/* Separador entre áreas */}
                                    {idx > 0 && <View style={styles.divider} />}

                                    {/* Sección de área */}
                                    <View style={[styles.areaSeccion, { flex: 1 }]}>
                                        {/* Header del área */}
                                        <View style={[styles.areaHeader, { backgroundColor: colores.accent + '20' }]}>
                                            <View style={[styles.areaIcono, { backgroundColor: colores.accent }]}>
                                                <MaterialCommunityIcons
                                                    name={ICONO_AREA[area.nombre] || 'table-furniture'}
                                                    size={18}
                                                    color="#ffffff"
                                                />
                                            </View>
                                            <View style={styles.areaInfo}>
                                                <Text style={[styles.areaNombre, { color: colores.accent }]}>
                                                    {area.nombre}
                                                </Text>
                                                <Text style={styles.areaCount}>
                                                    {mesasArea.length} mesas
                                                </Text>
                                            </View>
                                        </View>

                                        {/* Grid de mesas del área */}
                                        <View style={styles.floorplan}>
                                            {mesasArea.length === 0 ? (
                                                <Text style={styles.vacio}>Sin mesas</Text>
                                            ) : (
                                                mesasArea.map((item) => (
                                                    <MesaCard
                                                        key={String(item.id)}
                                                        mesa={item}
                                                        moneda={moneda}
                                                        tasasMap={tasasMap}
                                                        onPress={() => alTocarMesa(item)}
                                                        onVerQr={alVerQr}
                                                        // El interior usa mesas redondas, como la barra.
                                                        forma={String(area.nombre).trim().toLowerCase() === 'interior' ? 'redonda' : 'mesa'}
                                                    />
                                                ))
                                            )}
                                        </View>
                                    </View>
                                </React.Fragment>
                            );
                        })}
                    </View>

                    {/* ─── Barra: debajo del salón, con mostrador y taburetes ─── */}
                    {areasBarra.map((area) => {
                        const colores = colorDeArea(area);
                        const mesasArea = mesasPorArea[area.id] || [];

                        return (
                            <View key={area.id} style={styles.barraSeccion}>
                                <View style={[styles.areaHeader, { backgroundColor: colores.accent + '20' }]}>
                                    <View style={[styles.areaIcono, { backgroundColor: colores.accent }]}>
                                        <MaterialCommunityIcons
                                            name={ICONO_AREA[area.nombre] || 'glass-cocktail'}
                                            size={18}
                                            color="#ffffff"
                                        />
                                    </View>
                                    <View style={styles.areaInfo}>
                                        <Text style={[styles.areaNombre, { color: colores.accent }]}>
                                            {area.nombre}
                                        </Text>
                                        <Text style={styles.areaCount}>
                                            {mesasArea.length} {mesasArea.length === 1 ? 'taburete' : 'taburetes'}
                                        </Text>
                                    </View>
                                </View>

                                {/* Mostrador: el trazo largo de la barra. Los taburetes
                                    se colocan justo debajo, del lado del cliente. */}
                                <View style={styles.mostrador} />

                                <View style={styles.barraAsientos}>
                                    {mesasArea.length === 0 ? (
                                        <Text style={styles.vacio}>Sin taburetes</Text>
                                    ) : (
                                        mesasArea.map((item) => (
                                            <MesaCard
                                                key={String(item.id)}
                                                mesa={item}
                                                moneda={moneda}
                                                tasasMap={tasasMap}
                                                onPress={() => alTocarMesa(item)}
                                                onVerQr={alVerQr}
                                                forma="barra"
                                            />
                                        ))
                                    )}
                                </View>
                            </View>
                        );
                    })}
                </ScrollView>
            )}

            {/* Nav-bar flotante */}
            <NavBar activo="mesas" esAdmin={esAdmin} onPresionar={enNavBar} />

            {/* Modal de detalles de mesa */}
            <MesaModal
                visible={mesaSeleccionada != null}
                mesa={mesaSeleccionada}
                onClose={alCerrarModal}
                onIniciarPedido={alIniciarPedido}
                onSeleccionar={alCobrar}
                onImprimirCuenta={alImprimirCuenta}
            />

            {/* Código QR del menú cliente de la mesa */}
            <QrMesaModal
                visible={mesaQr != null}
                mesa={mesaQr}
                urlCliente={mesaQr ? urlClienteDeMesa(mesaQr) : null}
                onClose={() => setMesaQr(null)}
            />

            {/* Cobro con calculadora de vuelto */}
            <CobroModal
                visible={ordenCobro != null}
                onClose={() => setOrdenCobro(null)}
                orden={ordenCobro}
                onPagado={alPagar}
                onParcial={alAbonar}
                onAgregarItems={agregarItemsACuenta}
                onCancelado={alCancelarCuenta}
                onOrdenActualizada={alCambiarCuenta}
            />

            {/* Papel del cliente: la factura del cobro confirmado o la
                cuenta que se pidió desde la mesa. Se abre solo, intenta
                imprimir y deja reimprimir */}
            <FacturaModal
                visible={factura != null}
                factura={factura}
                onClose={() => setFactura(null)}
            />

            {/* Éxito del pago: check animado, se cierra solo */}
            <ExitoPagoModal
                visible={exitoPago != null}
                monto={exitoPago?.monto}
                moneda={exitoPago?.moneda}
                mesaNumero={exitoPago?.mesaNumero}
                cuentaId={exitoPago?.cuentaId}
                onCerrar={cerrarExitoPago}
            />

            {/* Bloque del usuario (arriba a la derecha) → Inventario,
                Configuración o cerrar sesión. Sólo existe para el admin. */}
            <MenuAdminModal
                visible={esAdmin && menuAdmin}
                usuario={usuario}
                onInventario={() => { setMenuAdmin(false); navigation.navigate('Inventario'); }}
                onConfig={() => { setMenuAdmin(false); navigation.navigate('Config'); }}
                onSalir={() => { setMenuAdmin(false); logout(); }}
                onCerrar={() => setMenuAdmin(false)}
            />
            </View>
        </ScreenTransition>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: COLOR.fondo,
        // Le deja el sitio a la barra lateral (NavBar).
        paddingLeft: ANCHO_NAV,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 10,
    },
    usuario: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    usuarioPerfil: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: '#f1f5f9',
        borderRadius: 999,
        paddingVertical: 4,
        paddingLeft: 4,
        paddingRight: 14,
    },
    usuarioInfo: {
        gap: 1,
    },
    usuarioNombre: {
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#0f172a',
    },
    rolTexto: {
        fontSize: 11,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#64748b',
    },
    rolAdminTexto: {
        color: '#d97706',
    },
    // ─── Vista dividida ──────────────────────────────────────
    scrollContent: {
        paddingBottom: 120,
    },
    splitContainer: {
        flexDirection: 'row',
        paddingHorizontal: 12,
    },
    divider: {
        width: 3,
        backgroundColor: '#e2e8f0',
        marginVertical: 10,
        borderRadius: 2,
    },
    areaSeccion: {
        paddingTop: 4,
    },
    areaHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginHorizontal: 8,
        marginBottom: 12,
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 14,
    },
    areaIcono: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    areaInfo: {
        flex: 1,
    },
    areaNombre: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    areaCount: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    floorplan: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        paddingHorizontal: 8,
        gap: 12,
    },
    // ─── Barra (abajo del salón) ─────────────────────────────
    barraSeccion: {
        marginTop: 22,
        marginHorizontal: 14,
    },
    // Mostrador: la barra propiamente dicha, un trazo largo y redondeado.
    mostrador: {
        height: 28,
        borderRadius: 14,
        backgroundColor: '#fde68a',
        borderWidth: 1.5,
        borderColor: '#d97706',
        marginHorizontal: 8,
        marginBottom: 12,
        shadowColor: '#000',
        shadowOpacity: 0.12,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 },
        elevation: 3,
    },
    barraAsientos: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'flex-start',
        gap: 10,
        paddingHorizontal: 8,
    },
    cargando: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    vacio: {
        textAlign: 'center',
        color: COLOR.gris,
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        paddingVertical: 30,
        width: '100%',
    },
    errorCaja: {
        marginHorizontal: 20,
        marginVertical: 8,
        backgroundColor: '#fef2f2',
        borderRadius: 12,
        padding: 14,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    errorTexto: {
        color: '#b91c1c',
        fontSize: 15,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        flex: 1,
        paddingRight: 10,
    },
    reintentar: {
        backgroundColor: '#b91c1c',
        borderRadius: 10,
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    reintentarTexto: {
        color: COLOR.blanco,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
});
