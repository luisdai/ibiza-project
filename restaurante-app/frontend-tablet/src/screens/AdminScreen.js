// ============================================================
//  screens/AdminScreen.js — Reporte de ventas del día
// ============================================================
import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, ScrollView } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { useAuthStore } from '../store/useAuthStore';
import { useAppStore } from '../store/useAppStore';
import NavBar, { ANCHO_NAV } from '../components/NavBar';
import CierreModal from '../components/CierreModal';
import UserAvatar from '../components/UserAvatar';
import { formatear, convertir } from '../utils/moneda';
import { FUENTE, COLOR } from '../theme';

// Acento sutil por moneda para las tarjetas del resumen
const COLORES_MONEDA = { USD: '#0f766e', COP: '#d97706', VES: '#7c3aed' };

// "USD 17.272,25" / "COP 68.500.000" / "VES 620.500,00":
// separador de miles (.) y decimales (,) con la cantidad de
// decimales según la moneda (COP sin decimales).
function formatearPorMoneda(monto, codigo) {
    const n = Number(monto) || 0;
    const decimales = codigo === 'COP' ? 0 : 2;
    const texto = n.toLocaleString('es-VE', {
        minimumFractionDigits: decimales,
        maximumFractionDigits: decimales,
    });
    return `${codigo} ${texto}`;
}

export default function AdminScreen({ navigation }) {
    const { usuario, logout } = useAuthStore();
    const { moneda, tasasMap } = useAppStore();
    const [reporte, setReporte] = useState(null);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(null);
    // Cierre de caja
    const [caja, setCaja] = useState(null);
    const [cierres, setCierres] = useState([]);
    const [confirmandoCierre, setConfirmandoCierre] = useState(false);
    const [cerrando, setCerrando] = useState(false);
    const [avisoCaja, setAvisoCaja] = useState(null);
    const [errorCaja, setErrorCaja] = useState(null);
    // Cierre del día que se muestra/imprenta (al cerrar y al reimprimir)
    const [cierreImpreso, setCierreImpreso] = useState(null);
    // Venta desplegada en la lista de ventas del día
    const [ventaAbierta, setVentaAbierta] = useState(null);

    // Despliega lo que se vendió en esa cuenta (ítems y abonos).
    const alternarVenta = async (venta) => {
        if (ventaAbierta?.id === venta.id) {
            setVentaAbierta(null);
            return;
        }
        setVentaAbierta({ id: venta.id, cargando: true, items: [], abonos: [] });
        try {
            const { data } = await api.get(`/ordenes/${venta.id}`);
            setVentaAbierta({
                id: venta.id,
                cargando: false,
                items: data.orden.items || [],
                abonos: data.orden.cuenta?.abonos || [],
            });
        } catch (e) {
            setVentaAbierta({ id: venta.id, cargando: false, items: [], abonos: [], error: mensajeError(e) });
        }
    };

    // "Mesa 7 · Jardín" / "Barra B3"
    const etiquetaMesa = (item) =>
        item.area_nombre === 'Barra'
            ? `Barra ${item.numero}`
            : `Mesa ${item.numero} · ${item.area_nombre}`;

    const cargar = () => {
        api.get('/ordenes/reporte-dia')
            .then(({ data }) => setReporte(data.reporte))
            .catch((e) => setError(mensajeError(e)))
            .finally(() => setCargando(false));

        api.get('/caja/pendiente')
            .then(({ data }) => setCaja(data.pendiente))
            .catch((e) => setErrorCaja(mensajeError(e)));

        api.get('/caja/cierres?limite=5')
            .then(({ data }) => setCierres(data.cierres))
            .catch(() => {});
    };

    useEffect(cargar, []);

    const cerrarCaja = async () => {
        if (cerrando) return;
        setCerrando(true);
        setErrorCaja(null);
        try {
            const { data } = await api.post('/caja/cierre', {});
            setAvisoCaja(data.mensaje);
            setConfirmandoCierre(false);
            cargar();
            // Al cerrar sale el papel del cierre completo del día (el POST
            // ya devuelve el detalle: cuentas, productos y totales).
            setCierreImpreso(data.cierre);
        } catch (e) {
            setErrorCaja(mensajeError(e));
            setConfirmandoCierre(false);
        } finally {
            setCerrando(false);
        }
    };

    // Reimprime un cierre del historial: se pide su detalle y se abre el
    // modal, que imprime solo (igual que al cerrar la caja).
    const reimprimirCierre = async (id) => {
        setErrorCaja(null);
        try {
            const { data } = await api.get(`/caja/cierres/${id}`);
            setCierreImpreso(data.cierre);
        } catch (e) {
            setErrorCaja(mensajeError(e));
        }
    };

    const enNavBar = (clave) => {
        switch (clave) {
            case 'mesas':
                // Directo al mapa (Reportes también se abre desde el menú).
                navigation.navigate('Tables');
                break;
            case 'menu':
                // Igual que en Configuración: faltaba el caso y el riel no
                // llevaba al menú desde Reportes.
                navigation.navigate('Menu', { mesa: null, ordenId: null });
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

    return (
        <View style={styles.fondo}>
            <View style={styles.cabecera}>
                <Pressable onPress={() => navigation.goBack()} style={styles.volver} accessibilityLabel="Volver">
                    <MaterialCommunityIcons name="arrow-left" size={28} color={COLOR.texto} />
                </Pressable>
                <View style={styles.cabeceraInfo}>
                    <Text style={styles.titulo}>Panel</Text>
                    <View style={styles.usuarioLinea}>
                        <UserAvatar nombre={usuario?.nombre} uri={usuario?.avatar} size={24} />
                        <Text style={styles.usuarioNombre}>{usuario?.nombre}</Text>
                    </View>
                </View>
            </View>

            <ScrollView contentContainerStyle={styles.scroll}>
                {/* Sección de reporte del día */}
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="chart-bar" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>Reporte del Día</Text>
                    </View>

                    {cargando ? (
                        <View style={styles.centro}>
                            <ActivityIndicator size="large" color={COLOR.marca} />
                        </View>
                    ) : error ? (
                        <View style={styles.centro}>
                            <Text style={styles.error}>{error}</Text>
                        </View>
                    ) : reporte ? (
                        <>
                            {/* Resumen general */}
                            <View style={styles.resumenFila}>
                                <View style={styles.resumenItem}>
                                    <Text style={styles.resumenValor}>{reporte.total_ordenes}</Text>
                                    <Text style={styles.resumenLabel}>Órdenes totales</Text>
                                </View>
                                <View style={styles.resumenItem}>
                                    <Text style={[styles.resumenValor, { color: '#16a34a' }]}>{reporte.ordenes_pagadas}</Text>
                                    <Text style={styles.resumenLabel}>Pagadas</Text>
                                </View>
                                <View style={styles.resumenItem}>
                                    <Text style={[styles.resumenValor, { color: '#dc2626' }]}>{reporte.ordenes_canceladas}</Text>
                                    <Text style={styles.resumenLabel}>Canceladas</Text>
                                </View>
                                <View style={styles.resumenItem}>
                                    <Text style={[styles.resumenValor, { color: '#d97706' }]}>{reporte.ordenes_abiertas}</Text>
                                    <Text style={styles.resumenLabel}>Abiertas</Text>
                                </View>
                            </View>

                            {/* Total vendido por moneda (USD / COP / VES) */}
                            <View style={styles.totalesFila}>
                                {['USD', 'COP', 'VES'].map((codigo) => (
                                    <View
                                        key={codigo}
                                        style={[styles.totalCard, { borderTopColor: COLORES_MONEDA[codigo] }]}
                                    >
                                        <Text
                                            style={styles.totalCardValor}
                                            numberOfLines={1}
                                            adjustsFontSizeToFit
                                            minimumFontScale={0.65}
                                        >
                                            {formatearPorMoneda(reporte.total_vendido_por_moneda?.[codigo] ?? 0, codigo)}
                                        </Text>
                                        <Text style={styles.totalCardLabel}>Total vendido</Text>
                                    </View>
                                ))}
                            </View>

                            {/* Por método de pago */}
                            {Object.keys(reporte.por_metodo).length > 0 && (
                                <View style={styles.porMetodo}>
                                    <Text style={styles.porMetodoTitle}>Por método de pago</Text>
                                    {Object.entries(reporte.por_metodo).map(([metodo, datos]) => (
                                        <View key={metodo} style={styles.metodoFila}>
                                            <Text style={styles.metodoNombre}>{metodo.charAt(0).toUpperCase() + metodo.slice(1)}</Text>
                                            <Text style={styles.metodoInfo}>
                                                {datos.cantidad} cobros · {formatear(convertir(datos.total_usd ?? datos.total, moneda, tasasMap), moneda)}
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            )}

                            {/* ── Caja: cierre e historial ── */}
                            <View style={styles.cajaCaja}>
                                <View style={styles.cajaCabecera}>
                                    <MaterialCommunityIcons name="cash-register" size={20} color={COLOR.marca} />
                                    <Text style={styles.cajaTitulo}>Caja</Text>
                                </View>

                                {avisoCaja ? (
                                    <View style={styles.cajaAviso}>
                                        <MaterialCommunityIcons name="check-circle" size={18} color={COLOR.verde} />
                                        <Text style={styles.cajaAvisoTexto}>{avisoCaja}</Text>
                                    </View>
                                ) : null}

                                {caja && caja.cobros > 0 ? (
                                    <>
                                        <Text style={styles.cajaResumen}>
                                            {caja.cobros} {caja.cobros === 1 ? 'cobro' : 'cobros'} sin cerrar
                                            {' · '}{caja.ordenes} {caja.ordenes === 1 ? 'cuenta' : 'cuentas'}
                                        </Text>
                                        <Text style={styles.cajaMonto}>{formatear(convertir(caja.total_usd, moneda, tasasMap), moneda)}</Text>
                                        <Text style={styles.cajaDetalle}>
                                            USD {formatearPorMoneda(caja.total_por_moneda.USD, 'USD').replace('USD ', '')}
                                            {' · '}COP {formatearPorMoneda(caja.total_por_moneda.COP, 'COP').replace('COP ', '')}
                                            {' · '}VES {formatearPorMoneda(caja.total_por_moneda.VES, 'VES').replace('VES ', '')}
                                        </Text>

                                        {confirmandoCierre ? (
                                            <View style={styles.cajaConfirmar}>
                                                <Text style={styles.cajaConfirmarTexto}>
                                                    ¿Cerrar la caja con estos {caja.cobros} cobros? Quedarán guardados en el historial.
                                                </Text>
                                                <View style={styles.cajaBotones}>
                                                    <Pressable
                                                        onPress={() => setConfirmandoCierre(false)}
                                                        style={styles.cajaBotonSecundario}
                                                        disabled={cerrando}
                                                    >
                                                        <Text style={styles.cajaBotonSecundarioTexto}>Volver</Text>
                                                    </Pressable>
                                                    <Pressable
                                                        onPress={cerrarCaja}
                                                        style={styles.cajaBotonPrimario}
                                                        disabled={cerrando}
                                                    >
                                                        {cerrando
                                                            ? <ActivityIndicator color="#ffffff" />
                                                            : <Text style={styles.cajaBotonPrimarioTexto}>Sí, cerrar caja</Text>}
                                                    </Pressable>
                                                </View>
                                            </View>
                                        ) : (
                                            <Pressable onPress={() => setConfirmandoCierre(true)} style={[styles.cajaBotonPrimario, styles.cajaBotonAncho]}>
                                                <MaterialCommunityIcons name="lock-check" size={18} color="#ffffff" />
                                                <Text style={styles.cajaBotonPrimarioTexto}>Cerrar caja</Text>
                                            </Pressable>
                                        )}
                                    </>
                                ) : (
                                    <Text style={styles.cajaAlDia}>Caja al día: no hay cobros por cerrar.</Text>
                                )}

                                {cierres.length > 0 ? (
                                    <View style={styles.cajaHistorial}>
                                        <Text style={styles.cajaHistorialTitulo}>Últimos cierres</Text>
                                        {cierres.map((c) => (
                                            <View key={c.id} style={styles.cajaCierreFila}>
                                                <View style={styles.cajaCierreInfo}>
                                                    <Text style={styles.cajaCierreFecha}>#{c.id} · {c.cerrado_en}</Text>
                                                    <Text style={styles.cajaCierreDetalle}>
                                                        {c.cobros} cobros · COP {formatearPorMoneda(c.total_cop, 'COP').replace('COP ', '')}
                                                        {' · '}VES {formatearPorMoneda(c.total_ves, 'VES').replace('VES ', '')}
                                                    </Text>
                                                </View>
                                                <Text style={styles.cajaCierreTotal}>{formatear(c.total_usd, 'USD')}</Text>
                                                <Pressable
                                                    onPress={() => reimprimirCierre(c.id)}
                                                    style={styles.cajaCierreBoton}
                                                    accessibilityLabel={`Reimprimir el cierre #${c.id}`}
                                                >
                                                    <MaterialCommunityIcons name="printer" size={20} color={COLOR.marca} />
                                                </Pressable>
                                            </View>
                                        ))}
                                    </View>
                                ) : null}

                                {errorCaja ? <Text style={styles.error}>{errorCaja}</Text> : null}
                            </View>

                            {/* Ventas del día: lo cobrado desde el último cierre de caja */}
                            <View style={styles.ventas}>
                                <View style={styles.ventasCabecera}>
                                    <Text style={styles.ultimasTitle}>Ventas del día</Text>
                                    <Text style={styles.ventasDesde}>
                                        {reporte.ultimo_cierre_en
                                            ? `desde el cierre de las ${String(reporte.ultimo_cierre_en).slice(11, 16)}`
                                            : `desde las ${String(reporte.desde || '').slice(11, 16)}`}
                                    </Text>
                                </View>

                                {(reporte.ventas || []).length === 0 ? (
                                    <Text style={styles.ventasVacio}>
                                        Aún no hay ventas en este periodo. Al cerrar la caja el contador
                                        vuelve a 0 y empieza de nuevo con la próxima venta.
                                    </Text>
                                ) : (
                                    (reporte.ventas || []).slice().reverse().map((item) => {
                                        const abierta = ventaAbierta?.id === item.id;
                                        return (
                                            <View key={item.id} style={styles.ventaBloque}>
                                                <Pressable
                                                    style={[styles.fila, styles.filaVenta]}
                                                    onPress={() => alternarVenta(item)}
                                                    accessibilityLabel={`Ver lo vendido en ${etiquetaMesa(item)}`}
                                                >
                                                    <View style={styles.filaInfo}>
                                                        <Text style={styles.filaMesa}>{etiquetaMesa(item)}</Text>
                                                        <Text style={styles.filaOrden}>
                                                            #{item.id} · {item.mesero || 'Sin mesero'} · {item.ultimo_cobro_en}
                                                            {item.estado === 'abierta' ? ' · cuenta abierta' : ''}
                                                        </Text>
                                                    </View>
                                                    <View style={styles.filaStatus}>
                                                        <View style={[styles.estadoDot, { backgroundColor: item.cobros > 1 ? '#0ea5e9' : '#16a34a' }]} />
                                                        <Text style={styles.filaTotal}>
                                                            {formatear(convertir(item.pagado_usd, moneda, tasasMap), moneda)}
                                                        </Text>
                                                        <MaterialCommunityIcons
                                                            name={abierta ? 'chevron-up' : 'chevron-down'}
                                                            size={18}
                                                            color={COLOR.gris}
                                                        />
                                                    </View>
                                                </Pressable>

                                                {/* Detalle de lo vendido en esa mesa */}
                                                {abierta ? (
                                                    <View style={styles.ventaDetalle}>
                                                        {ventaAbierta.cargando ? (
                                                            <ActivityIndicator size="small" color={COLOR.marca} />
                                                        ) : null}
                                                        {ventaAbierta.error ? (
                                                            <Text style={styles.error}>{ventaAbierta.error}</Text>
                                                        ) : null}

                                                        {!ventaAbierta.cargando && ventaAbierta.items.length === 0 && !ventaAbierta.error ? (
                                                            <Text style={styles.ventasVacio}>
                                                                Esta cuenta se cobró sin ítems registrados.
                                                            </Text>
                                                        ) : null}

                                                        {ventaAbierta.items.map((it) => (
                                                            <View key={`it-${it.id}`} style={styles.ventaItemFila}>
                                                                <Text style={styles.ventaItemCantidad}>{it.cantidad}×</Text>
                                                                <Text style={styles.ventaItemNombre} numberOfLines={2}>
                                                                    {it.nombre}
                                                                </Text>
                                                                <Text style={styles.ventaItemImporte}>
                                                                    {formatear(convertir(it.subtotal_usd, moneda, tasasMap), moneda)}
                                                                </Text>
                                                            </View>
                                                        ))}

                                                        {ventaAbierta.items.length > 0 ? (
                                                            <View style={styles.ventaTotalesFila}>
                                                                <Text style={styles.ventaTotalesTexto}>
                                                                    {ventaAbierta.items.length}{' '}
                                                                    {ventaAbierta.items.length === 1 ? 'producto' : 'productos'}
                                                                </Text>
                                                                <Text style={styles.ventaTotalesTexto}>
                                                                    Vendido {formatear(convertir(item.total_usd, moneda, tasasMap), moneda)}
                                                                </Text>
                                                            </View>
                                                        ) : null}

                                                        {ventaAbierta.abonos.length > 0 ? (
                                                            <View style={styles.ventaAbonos}>
                                                                <Text style={styles.ventaAbonosTitulo}>Cobros recibidos</Text>
                                                                {ventaAbierta.abonos.map((a) => (
                                                                    <View key={`ab-${a.id}`} style={styles.ventaAbonoFila}>
                                                                        <MaterialCommunityIcons name="cash-check" size={14} color={COLOR.verde} />
                                                                        <Text style={styles.ventaAbonoTexto}>
                                                                            {a.persona ? `Persona ${a.persona} · ` : ''}
                                                                            {a.metodo || 'efectivo'} · {a.creado_en}
                                                                        </Text>
                                                                        <Text style={styles.ventaAbonoMonto}>
                                                                            {formatearPorMoneda(a.monto, a.moneda)}
                                                                        </Text>
                                                                    </View>
                                                                ))}
                                                            </View>
                                                        ) : null}
                                                    </View>
                                                ) : null}
                                            </View>
                                        );
                                    })
                                )}
                            </View>
                        </>
                    ) : (
                        <Text style={styles.vacio}>No hay datos para hoy.</Text>
                    )}
                </View>
            </ScrollView>

            {/* Papel del cierre del día: sale al cerrar la caja y al
                reimprimir un cierre del historial. */}
            <CierreModal
                visible={!!cierreImpreso}
                cierre={cierreImpreso}
                onClose={() => setCierreImpreso(null)}
            />

            {/* Nav-bar flotante */}
            <NavBar
                activo="reportes"
                esAdmin={usuario?.rol === 'admin'}
                onPresionar={enNavBar}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    // ─── Caja ─────────────────────────────────────────────────
    cajaCaja: {
        marginTop: 18,
        backgroundColor: '#f8fafc',
        borderRadius: 14,
        padding: 16,
        gap: 6,
    },
    cajaCabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 4,
    },
    cajaTitulo: {
        fontSize: 18,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    cajaResumen: {
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    cajaMonto: {
        fontSize: 26,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.marca,
    },
    cajaDetalle: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#475569',
    },
    cajaAlDia: {
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#16a34a',
    },
    cajaAviso: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: '#f0fdf4',
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        marginBottom: 4,
    },
    cajaAvisoTexto: {
        flex: 1,
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#166534',
    },
    cajaConfirmar: {
        marginTop: 8,
        backgroundColor: '#fff7ed',
        borderRadius: 12,
        padding: 12,
        gap: 10,
    },
    cajaConfirmarTexto: {
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#9a3412',
    },
    cajaBotones: {
        flexDirection: 'row',
        gap: 10,
    },
    cajaBotonSecundario: {
        flex: 1,
        height: 48,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#e2e8f0',
        alignItems: 'center',
        justifyContent: 'center',
    },
    cajaBotonSecundarioTexto: {
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    cajaBotonPrimario: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 8,
        height: 50,
        borderRadius: 12,
        backgroundColor: COLOR.marca,
        alignItems: 'center',
        justifyContent: 'center',
        flex: 1,
    },
    // Botón de ancho completo. Antes llevaba `flex: 0`, que en el layout de
    // columna deja la altura en 0 px: el fondo verde no se veía y solo
    // quedaba el texto blanco flotando (el "botón en blanco").
    cajaBotonAncho: {
        flexGrow: 0,
        flexShrink: 0,
        flexBasis: 'auto',
        alignSelf: 'stretch',
        width: '100%',
        height: 52,
        minHeight: 52,
    },
    cajaBotonPrimarioTexto: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#ffffff',
    },
    cajaHistorial: {
        marginTop: 12,
        borderTopWidth: 1,
        borderTopColor: '#e2e8f0',
        paddingTop: 10,
        gap: 8,
    },
    cajaHistorialTitulo: {
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#334155',
    },
    cajaCierreFila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    cajaCierreInfo: { flex: 1 },
    cajaCierreFecha: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#334155',
    },
    cajaCierreDetalle: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    cajaCierreTotal: {
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    cajaCierreBoton: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
    },
    fondo: {
        flex: 1,
        backgroundColor: '#f8fafc',
        // Le deja el sitio a la barra lateral (NavBar).
        paddingLeft: ANCHO_NAV,
    },
    scroll: {
        paddingBottom: 120,
    },
    cabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 10,
    },
    volver: {
        padding: 8,
        backgroundColor: '#e2e8f0',
        borderRadius: 12,
    },
    cabeceraInfo: {
        flex: 1,
    },
    titulo: {
        fontSize: 24,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    usuarioLinea: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 2,
    },
    usuarioNombre: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.gris,
    },
    seccion: {
        backgroundColor: '#ffffff',
        marginHorizontal: 16,
        marginTop: 16,
        borderRadius: 16,
        padding: 16,
        borderWidth: 1,
        borderColor: '#e2e8f0',
    },
    seccionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 4,
    },
    seccionTitulo: {
        fontSize: 18,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        flex: 1,
    },
    seccionSubtitulo: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginBottom: 16,
    },
    resetBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 6,
        backgroundColor: '#f1f5f9',
        borderRadius: 8,
    },
    resetBtnTexto: {
        fontSize: 12,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.gris,
    },
    estadoFila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f5f9',
    },
    estadoInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        flex: 1,
    },
    estadoLabel: {
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    coloresFila: {
        flexDirection: 'row',
        gap: 8,
    },
    colorBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
    },
    centro: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 20,
    },
    error: {
        color: '#b91c1c',
        fontSize: 16,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
    },
    vacio: {
        textAlign: 'center',
        color: COLOR.gris,
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        paddingVertical: 20,
    },
    resumenFila: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        marginBottom: 16,
        paddingVertical: 12,
        backgroundColor: '#f8fafc',
        borderRadius: 12,
    },
    resumenItem: {
        alignItems: 'center',
    },
    resumenValor: {
        fontSize: 24,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    resumenLabel: {
        fontSize: 11,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        marginTop: 2,
    },
    totalesFila: {
        flexDirection: 'row',
        gap: 10,
        marginBottom: 16,
    },
    totalCard: {
        flex: 1,
        backgroundColor: '#ffffff',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        borderTopWidth: 3,
        paddingVertical: 14,
        paddingHorizontal: 8,
        alignItems: 'center',
    },
    totalCardValor: {
        fontSize: 16,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
        textAlign: 'center',
    },
    totalCardLabel: {
        fontSize: 11,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        marginTop: 4,
    },
    porMetodo: {
        marginBottom: 16,
    },
    porMetodoTitle: {
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        marginBottom: 8,
    },
    metodoFila: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f5f9',
    },
    metodoNombre: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    metodoInfo: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    ultimasOrdenes: {
        marginTop: 8,
    },
    ultimasTitle: {
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        marginBottom: 8,
    },
    // ─── Ventas del día (lista desplegable) ──────────────────
    ventas: {
        marginTop: 20,
    },
    ventasCabecera: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 8,
    },
    ventasDesde: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        marginBottom: 8,
    },
    ventasVacio: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        fontStyle: 'italic',
    },
    ventaBloque: {
        marginBottom: 10,
    },
    filaVenta: {
        marginBottom: 0,
    },
    ventaDetalle: {
        backgroundColor: '#ffffff',
        borderWidth: 1,
        borderColor: '#e2e8f0',
        borderTopWidth: 0,
        borderBottomLeftRadius: 12,
        borderBottomRightRadius: 12,
        padding: 12,
        gap: 6,
    },
    ventaItemFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    ventaItemCantidad: {
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.marca,
        minWidth: 26,
    },
    ventaItemNombre: {
        flex: 1,
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
    },
    ventaItemImporte: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    ventaTotalesFila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderTopWidth: 1,
        borderTopColor: '#e2e8f0',
        marginTop: 4,
        paddingTop: 8,
    },
    ventaTotalesTexto: {
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    ventaAbonos: {
        marginTop: 4,
        borderTopWidth: 1,
        borderTopColor: '#e2e8f0',
        paddingTop: 8,
        gap: 4,
    },
    ventaAbonosTitulo: {
        fontSize: 12,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.gris,
    },
    ventaAbonoFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    ventaAbonoTexto: {
        flex: 1,
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    ventaAbonoMonto: {
        fontSize: 12,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: '#16a34a',
    },
    fila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#f8fafc',
        borderRadius: 12,
        padding: 14,
        marginBottom: 10,
    },
    filaInfo: {
        flex: 1,
        paddingRight: 10,
    },
    filaMesa: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    filaOrden: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
    },
    filaStatus: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    estadoDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
    },
    filaTotal: {
        fontSize: 18,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.marca,
    },
});