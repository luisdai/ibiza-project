// ============================================================
//  screens/MenuScreen.js — Toma de Pedidos
//  Buscador, chips de categoría fijos, tarjetas de producto con
//  foto cuadrada y acentos DORADOS de la marca (chips activos,
//  precio, botón de agregar, insignia "Más pedido") y nav-bar.
//  - La barra de categorías queda fija bajo el buscador (fuera del
//    scroll de la lista de productos).
//  - Las tarjetas y la insignia "Más pedido" se animan (FadeInDown /
//    Scale) cada vez que cambia la categoría.
//  - Los productos configurables (Parrillas, Cócteles, Narguiles, o los que
//    tengan grupos propios) abren ProductOptionsModal antes de agregarse.
//    Las BEBIDAS no: entran a la comanda con un solo toque (ver
//    `utils/pedido.mjs`).
//  - El resumen del pedido es un drawer flotante (CarritoDrawer)
//    estilo "Mensajes de Instagram Web": cápsula + panel desplegable.
//
//  Los colores salen de `theme.js` (variables del tema claro/oscuro):
//  aquí no hay ningún color escrito a mano.
// ============================================================
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, Pressable, ScrollView, Alert, ActivityIndicator, TextInput, Animated, Easing, Platform, Image, useWindowDimensions } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { useCartStore } from '../store/useCartStore';
import MonedaSelector from '../components/MonedaSelector';
import CarritoDrawer from '../components/CarritoDrawer';
import PrintModal from '../components/PrintModal';
import NavBar, { ANCHO_NAV } from '../components/NavBar';
import ScreenTransition from '../components/ScreenTransition';
import ProductOptionsModal from '../components/ProductOptionsModal';
import RenombrarPersonaModal from '../components/RenombrarPersonaModal';
import { formatear, convertir } from '../utils/moneda';
import { tipoConfiguracion, requiereOpciones, construirNotas } from '../utils/pedido.mjs';
import {
    MAX_PERSONAS,
    personasDesdeOrden,
    etiquetaDePersona,
    conNombre,
    agregarPersona,
    quitarUltimaPersona,
    tieneItems,
} from '../utils/personas.mjs';
import { useAuthStore } from '../store/useAuthStore';
import { getApiOrigen } from '../config';
import { leerCache, destinoImpresora, ticketsLocales } from '../services/offline';
import { FUENTE, COLOR } from '../theme';

// Driver de animación: en Expo Web (react-native-web) el driver nativo no
// aplica, se usa el driver JS para que las animaciones no se bloqueen.
const NATIVE_DRIVER = Platform.OS !== 'web';

// Estilo visual por categoría (fondo pastel + ícono para la "foto" del plato)
const INFO_CATEGORIA = (nombre = '') => {
    const n = nombre.toLowerCase();
    if (n.includes('alcohol') || n.includes('coctel') || n.includes('trago') || n.includes('licor') || n.includes('mojito')) {
        return { fondo: '#fde8e8', icono: 'glass-mug-variant', color: '#dc2626' };
    }
    if (n.includes('coca') || n.includes('agua') || n.includes('jugo') || n.includes('bebida')) {
        return { fondo: '#e0f2fe', icono: 'bottle-soda-classic', color: '#0369a1' };
    }
    if (n.includes('parrill') || n.includes('carne') || n.includes('pollo')) {
        return { fondo: '#fef3c7', icono: 'grill', color: '#b45309' };
    }
    return { fondo: '#f1f5f9', icono: 'silverware-fork-knife', color: '#475569' };
};

// La personalización (tipo de categoría, grupos y texto de las notas) vive en
// `utils/pedido.mjs`: el menú del cliente usa la misma lógica, así que acá no
// se duplica. Ver ahí por qué las BEBIDAS ya no piden «Sabor / Marca» ni
// «Hielo» y entran a la comanda de un solo toque.

// Lista de productos que se anima (FadeInDown) al montarse. Se le pasa una
// `key` con la categoría activa para que se re-monte (y re-anime) al cambiar.
function ListaCategorias({ children }) {
    const anim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        const a = Animated.timing(anim, {
            toValue: 1,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        });
        a.start();
        return () => a.stop();
    }, [anim]);

    return (
        <Animated.View
            style={[
                styles.listaAnimada,
                {
                    opacity: anim,
                    transform: [
                        { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
                    ],
                },
            ]}
        >
            {children}
        </Animated.View>
    );
}

// Tarjeta de producto con entrada animada (FadeInDown + Scale) y, en el
// primer producto de cada categoría, la insignia "Más pedido" con rebote.
function TarjetaProducto({ item, index, variantes, infoCat, moneda, tasasMap, tipo, onMas, onMenos }) {
    // Se decide POR PRODUCTO (y no por categoría): una bebida sin grupos
    // propios se agrega directo, con el ícono «+».
    const pideOpciones = requiereOpciones(item, tipo);
    const entrada = useRef(new Animated.Value(0)).current;
    const destaque = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        const t = Animated.timing(entrada, {
            toValue: 1,
            duration: 250,
            delay: Math.min(index, 8) * 35, // cascada sutil entre tarjetas
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        });
        t.start();
        return () => t.stop();
    }, [entrada, index]);

    useEffect(() => {
        if (index !== 0) return;
        const d = Animated.spring(destaque, {
            toValue: 1,
            friction: 6,
            tension: 140,
            delay: 180,
            useNativeDriver: NATIVE_DRIVER,
        });
        d.start();
        return () => d.stop();
    }, [destaque, index]);

    const total = variantes.reduce((acc, v) => acc + v.cantidad, 0);
    const esDestacado = index === 0;
    // Imagen local (p. ej. cócteles) o ícono de la categoría por defecto.
    // Se lee en caliente para que siga al servidor detectado. Una foto ya
    // publicada en la nube llega como URL completa (https://…) y se usa tal
    // cual: anteponerle el servidor la rompería.
    const imagen = item.imagen
        ? (/^https?:/i.test(item.imagen) ? item.imagen : `${getApiOrigen()}${item.imagen}`)
        : null;
    // Las fotos reales (.jpg) se muestran COMPLETAS dentro de un marco
    // CUADRADO: al ser cuadrado y no una franja ancha, una toma vertical
    // entra casi entera (antes se recortaba a una franja del vaso). Las
    // ilustraciones que genera el backend (.png) ya venían completas con el
    // fondo pastel de la categoría.
    const esFoto = imagen ? /\.jpe?g$/i.test(item.imagen) : false;

    return (
        <Animated.View
            style={[
                styles.producto,
                {
                    opacity: entrada,
                    transform: [
                        { translateY: entrada.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
                        { scale: entrada.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
                    ],
                },
            ]}
        >
            {/* "Foto" del plato: imagen local si existe, si no ícono de la categoría.
                Las ilustraciones generadas van sobre el pastel de la categoría,
                así el aire alrededor se lee como parte del diseño.
                La foto TAMBIÉN carga el producto (un toque = una unidad): es
                el blanco grande de la tarjeta y en la barra se pide mirando
                la foto. Para un producto con opciones abre el recuadro, igual
                que el botón «+». */}
            <Pressable
                onPress={onMas}
                style={({ pressed }) => [
                    styles.productoImagen,
                    { backgroundColor: esFoto ? COLOR.superficie : infoCat.fondo },
                    pressed && styles.productoImagenPulsada,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                    pideOpciones
                        ? `Personalizar ${item.nombre} desde la foto`
                        : `Sumar ${item.nombre} desde la foto`
                }
            >
                {imagen ? (
                    <Image
                        source={{ uri: imagen }}
                        style={styles.productoImagenFoto}
                        resizeMode="contain"
                        accessibilityLabel={`Foto de ${item.nombre}`}
                    />
                ) : (
                    <MaterialCommunityIcons name={infoCat.icono} size={68} color={infoCat.color} />
                )}
                {esDestacado && (
                    <Animated.View
                        style={[
                            styles.badgeDestacado,
                            {
                                opacity: destaque,
                                transform: [
                                    { scale: destaque.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                                ],
                            },
                        ]}
                    >
                        <MaterialCommunityIcons name="fire" size={12} color={COLOR.oroTexto} />
                        <Text style={styles.badgeDestacadoTexto}>Más pedido</Text>
                    </Animated.View>
                )}
            </Pressable>

            <View style={styles.productoInfo}>
                <Text style={styles.productoNombre} numberOfLines={2}>{item.nombre}</Text>
                {item.descripcion ? (
                    <Text style={styles.productoDescripcion} numberOfLines={2}>
                        {item.descripcion}
                    </Text>
                ) : null}
            </View>

            <View style={styles.productoPie}>
                <Text style={styles.productoPrecio}>
                    {formatear(convertir(item.precio_usd, moneda, tasasMap), moneda)}
                </Text>
                <View style={styles.productoAcciones}>
                    {total > 0 && (
                        <>
                            <Pressable onPress={onMenos} style={styles.botonMenos} accessibilityLabel={`Restar ${item.nombre}`}>
                                <MaterialCommunityIcons name="minus" size={20} color={COLOR.oroOscuro} />
                            </Pressable>
                            <View style={styles.badgeCantidad}>
                                <Text style={styles.cantidadTexto}>{total}</Text>
                            </View>
                        </>
                    )}
                    <Pressable
                        onPress={onMas}
                        style={styles.botonMas}
                        accessibilityLabel={pideOpciones ? `Personalizar ${item.nombre}` : `Agregar ${item.nombre}`}
                    >
                        <MaterialCommunityIcons
                            name={pideOpciones ? 'tune-variant' : 'plus'}
                            size={22}
                            color={COLOR.oroTexto}
                        />
                    </Pressable>
                </View>
            </View>
        </Animated.View>
    );
}

export default function MenuScreen({ navigation, route }) {
    const { mesa, ordenId: ordenInicial, capacidad, nombres: nombresIniciales } = route.params ?? {};

    const [categorias, setCategorias] = useState([]);
    const [catActiva, setCatActiva] = useState(null);
    const [busqueda, setBusqueda] = useState('');
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(null);
    const [enviando, setEnviando] = useState(false);
    const [tickets, setTickets] = useState(null);
    const [verImpresion, setVerImpresion] = useState(false);
    const [productoSeleccionado, setProductoSeleccionado] = useState(null);

    // Comensales de la cuenta: la mesa se abre con N personas (2+ divide la
    // cuenta) y el salón puede sumar más desde aquí con el «+». Cada ítem se
    // carga a la persona activa; sin personas (mesa de uno) van «de la mesa»
    // (persona null). Los nombres se guardan en la CUENTA, no en la pantalla:
    // se ven igual en el mapa de mesas, en el cobro y en la factura.
    const [personas, setPersonas] = useState(() => personasDesdeOrden(capacidad, nombresIniciales));
    const [personaActiva, setPersonaActiva] = useState(() => (personas.length > 0 ? 1 : null));
    // Persona cuyo nombre se está editando (null = recuadro cerrado)
    const [personaEditando, setPersonaEditando] = useState(null);
    const [guardandoPersona, setGuardandoPersona] = useState(false);
    const [errorPersona, setErrorPersona] = useState(null);

    const { moneda, tasasMap, setTasas, setMoneda } = useAppStore();
    const { usuario, logout } = useAuthStore();
    const { items, agregar, restar, reemplazar, setContexto, limpiar } = useCartStore();

    const ordenIdRef = useRef(ordenInicial ?? null);

    // Guarda los comensales y sus nombres en la cuenta abierta. Si todavía
    // no hay cuenta (se crea al enviar la primera comanda) no hay a quién
    // contárselo: los nombres viajan en ese primer POST. Devuelve true si
    // quedó guardado; si el servidor lo rechaza, la pantalla vuelve atrás.
    const guardarPersonas = async (siguientes) => {
        const previas = personas;
        setPersonas(siguientes);
        setErrorPersona(null);

        const ordenId = ordenIdRef.current;
        // Las cuentas sin servidor (id local «L…») no admiten el cambio.
        if (!ordenId || String(ordenId).startsWith('L')) return true;

        setGuardandoPersona(true);
        try {
            await api.patch(`/ordenes/${ordenId}/personas`, {
                personas: siguientes.length,
                nombres: siguientes,
            });
            return true;
        } catch (e) {
            setPersonas(previas);
            setErrorPersona(mensajeError(e));
            return false;
        } finally {
            setGuardandoPersona(false);
        }
    };

    // Mesa de uno: al dividir la cuenta nacen las personas 1 y 2 (una de
    // ellas se lleva lo que ya se haya pedido, según marque el salón).
    const alDividirCuenta = () => {
        setPersonaActiva(1);
        guardarPersonas([null, null]);
    };

    // «+» del selector: una persona más, que pasa a ser la activa
    const alAgregarPersona = () => {
        const siguientes = agregarPersona(personas);
        if (siguientes === personas) return; // ya está en el tope
        setPersonaActiva(siguientes.length);
        guardarPersonas(siguientes);
    };

    // Poner (o borrar) el nombre de la persona que se está editando
    const alGuardarNombre = async (texto) => {
        const siguientes = conNombre(personas, personaEditando, texto);
        if (await guardarPersonas(siguientes)) setPersonaEditando(null);
    };

    // Quitar la última persona (sólo si no tiene nada pedido)
    const alQuitarPersona = async () => {
        const siguientes = quitarUltimaPersona(personas);
        setPersonaActiva((activa) => (activa > siguientes.length ? siguientes.length : activa));
        if (await guardarPersonas(siguientes)) setPersonaEditando(null);
    };

    useEffect(() => {
        api.get('/menu')
            .then(({ data }) => {
                setCategorias(data.categorias);
                setCatActiva((c) => c ?? data.categorias[0]?.id ?? null);
                setTasas(data.tasas);
                setError(null);
            })
            .catch((e) => setError(mensajeError(e)))
            .finally(() => setCargando(false));

        // Al salir: limpiar carrito y cancelar orden vacía si no se agregaron items
        return () => {
            limpiar();
            const ordenId = ordenIdRef.current;
            // Si hay una orden abierta pero el carrito está vacío, cancelarla
            if (ordenId && items.length === 0) {
                api.post(`/ordenes/${ordenId}/cancelar-vacia`).catch(() => {});
            }
        };
    }, [setTasas, limpiar]);

    const catActual = categorias.find((c) => c.id === catActiva);
    const infoCat = INFO_CATEGORIA(catActual?.nombre);
    const tipoCat = tipoConfiguracion(catActual?.nombre);

    const productos = useMemo(() => {
        const base = categorias.find((c) => c.id === catActiva)?.productos ?? [];
        const q = busqueda.trim().toLowerCase();
        if (!q) return base;
        return base.filter(
            (p) => p.nombre.toLowerCase().includes(q) || (p.descripcion ?? '').toLowerCase().includes(q)
        );
    }, [categorias, catActiva, busqueda]);

    // Cuadrícula adaptable: 3 columnas en la tablet (tarjetas grandes, con la
    // foto cuadrada) y 2 cuando la ventana es estrecha. Antes en pantallas de
    // 1500 px o más entraban 4 columnas y las tarjetas quedaban pequeñas.
    const { width: anchoPantalla } = useWindowDimensions();
    const columnas = anchoPantalla >= 1080 ? 3 : 2;

    // Relleno de la última fila: sin esto, la tarjeta que queda sola se
    // estira a todo el ancho y rompe la cuadrícula.
    const filas = useMemo(() => {
        const huecos = (columnas - (productos.length % columnas)) % columnas;
        if (huecos === 0) return productos;
        return [...productos, ...Array.from({ length: huecos }, (_, i) => ({ id: `hueco-${i}`, __hueco: true }))];
    }, [productos, columnas]);

    const enviarComanda = async () => {
        if (items.length === 0 || enviando) return;
        if (!mesa?.id) {
            Alert.alert('Error', 'No hay una mesa seleccionada para enviar la comanda.');
            return;
        }
        setEnviando(true);
        try {
            let ordenId = ordenIdRef.current;
            if (!ordenId) {
                // Los comensales y sus nombres se guardan al nacer la cuenta
                const { data } = await api.post('/ordenes', {
                    mesa_id: mesa.id,
                    personas: personas.length || null,
                    nombres: personas.length ? personas : undefined,
                });
                ordenId = data.orden.id;
                ordenIdRef.current = ordenId;
                setContexto({ id: mesa.id, numero: mesa.numero, area_nombre: mesa.area_nombre }, ordenId);
            }
            // Se envían las notas con los modificadores seleccionados para que
            // queden en el resumen de la cuenta y en el ticket de impresión.
            // Solo se incluye la clave `notas` cuando hay contenido: el backend
            // rechaza `notas` con tipo distinto a texto (incluido null).
            const itemsEnviados = items.map((i) => {
                const notas = construirNotas(i);
                return {
                    producto_id: i.producto.id,
                    cantidad: i.cantidad,
                    ...(notas ? { notas } : {}),
                    // A quién se le carga el ítem (para dividir por lo pedido)
                    ...(i.persona != null ? { persona: i.persona } : {}),
                };
            });
            const itemsParaTicket = items.map((i) => ({
                nombre: i.producto.nombre,
                cantidad: i.cantidad,
                notas: construirNotas(i) || null,
                impresora: destinoImpresora(i.producto.id, leerCache('/menu')),
            }));
            await api.post(`/ordenes/${ordenId}/items`, { items: itemsEnviados });
            limpiar();

            // Genera los tickets separados (BAR/PARRILLA) y abre la impresión.
            // La impresión nunca bloquea el flujo: si falla, la comanda ya quedó registrada.
            try {
                // Cuenta abierta sin servidor (id local): el pedido quedó en
                // la cola de la tablet, así que los tickets se arman aquí
                // mismo para que la cocina reciba el papel por Bluetooth.
                if (String(ordenId).startsWith('L')) {
                    setTickets(ticketsLocales({ mesaNumero: mesa.numero, lineas: itemsParaTicket }));
                    setVerImpresion(true);
                } else {
                    const { data } = await api.post('/impresion/comanda', {
                        orden_id: ordenId,
                        items: itemsEnviados,
                    });
                    setTickets(data.tickets);
                    setVerImpresion(true);
                }
            } catch (e) {
                console.warn('Error generando tickets de impresión:', e);
                // Último recurso sin servidor: tickets locales.
                try {
                    const locales = ticketsLocales({ mesaNumero: mesa.numero, lineas: itemsParaTicket });
                    if (locales.length) {
                        setTickets(locales);
                        setVerImpresion(true);
                        return;
                    }
                } catch { /* sin tickets */ }
                Alert.alert('Comanda enviada', `Pedido registrado en la mesa ${mesa.numero}.`);
                navigation.goBack();
            }
        } catch (e) {
            Alert.alert('Error', mensajeError(e));
        } finally {
            setEnviando(false);
        }
    };

    const enNavBar = (clave) => {
        switch (clave) {
            case 'mesas':
                // Navegación directa (no `goBack`): el menú también se abre
                // desde Reportes o Configuración, y ahí volver atrás dejaba al
                // usuario en esa pantalla en vez de en el mapa de mesas.
                navigation.navigate('Tables');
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

    // Botón + de una tarjeta: si el producto pide personalización (por su
    // categoría o por sus propios grupos) abre el modal; si no —una bebida,
    // una picada— entra directo a la comanda.
    const alMas = (item) => {
        // Sin mesa no hay dónde cargar el pedido: se avisa en vez de agregarlo
        // a un carrito que después no se podría enviar.
        if (!mesa?.id) {
            Alert.alert(
                'Selecciona la mesa primero',
                'Abre el mapa de Mesas, toca la mesa y elige cuántas personas son para tomar el pedido.'
            );
            return;
        }
        const tipo = tipoConfiguracion(catActual?.nombre);
        if (requiereOpciones(item, tipo)) {
            setProductoSeleccionado({ producto: item, tipo });
            return;
        }
        // El ítem entra cargado a la persona activa (o a la mesa si no hay
        // división: persona null). El `tipo` viaja SIEMPRE (aunque no pida
        // opciones): es lo que deja el ítem editable en el carrito, y en los
        // cócteles es la única puerta a las notas («Editar detalles»).
        agregar(item, { persona: personaActiva, tipo });
    };

    // Ítems del carrito que son de la PERSONA ACTIVA (o de la mesa si no hay
    // división). Es la clave para que cada comensal vea SU pedido: si la
    // persona 1 agregó algo, la persona 2 lo ve en 0 y lleva su propio conteo.
    const itemsDePersona = (productoId) =>
        items.filter(
            (i) => i.producto.id === productoId && (i.persona ?? null) === (personaActiva ?? null)
        );

    // Botón − de una tarjeta: si el producto tiene varias personalizaciones
    // en el carrito, se descuenta la más reciente DE ESTA PERSONA.
    const alRestar = (item) => {
        const variantes = itemsDePersona(item.id);
        const ultima = variantes[variantes.length - 1];
        if (ultima) restar(ultima.clave);
    };

    // Abre el modal en modo edición para ajustar modificadores/notas de un
    // ítem ya agregado (solo productos configurables, que guardan `tipo`).
    const alEditarItem = (item) => {
        if (!item?.tipo && !item?.producto?.opciones?.length) return;
        setProductoSeleccionado({ producto: item.producto, tipo: item.tipo, editar: item });
    };

    const alConfirmarOpciones = (producto, opciones, cantidad) => {
        const seleccion = productoSeleccionado;
        // Al editar se conserva la persona del ítem; al agregar manda la activa.
        const persona = seleccion?.editar ? (seleccion.editar.persona ?? null) : personaActiva;
        const opcionesConTipo = { ...opciones, tipo: seleccion?.tipo ?? null, persona };
        // Al editar se reemplaza la variante original conservando su posición;
        // al agregar, se suma a la comanda (fusionando personalizaciones iguales).
        if (seleccion?.editar) {
            reemplazar(seleccion.editar.clave, producto, opcionesConTipo, cantidad);
        } else {
            agregar(producto, opcionesConTipo, cantidad);
        }
        setProductoSeleccionado(null);
    };

    // Por qué NO se puede quitar la persona que se está editando (null = sí
    // se puede). Solo se quita la ÚLTIMA y solo si no tiene pedidos: si
    // desapareciera una de en medio, los ítems de los demás cambiarían de
    // dueño. Los pedidos ya enviados los comprueba también el servidor.
    const motivoNoQuitarPersona = personaEditando == null
        ? null
        : tieneItems(items, personaEditando)
            ? 'Tiene pedidos cargados: pásalos a otra persona antes de quitarla'
            : personaEditando !== personas.length
                ? 'Solo se puede quitar la última persona'
                : personas.length <= 1
                    ? 'La cuenta necesita al menos una persona'
                    : null;

    return (
        <ScreenTransition>
            <View style={styles.fondo}>
            {/* Cabecera */}
            <View style={styles.cabecera}>
                <Pressable onPress={() => navigation.goBack()} style={styles.volver} accessibilityLabel="Volver">
                    <MaterialCommunityIcons name="arrow-left" size={26} color={COLOR.texto} />
                </Pressable>
                <View style={styles.tituloCaja}>
                    <Text style={styles.titulo}>
                        {mesa?.numero ? `Mesa ${mesa.numero}` : 'Menú'}
                    </Text>
                    <Text style={styles.subtitulo}>
                        {!mesa?.id
                            ? 'Elige una mesa para tomar el pedido'
                            : ordenIdRef.current
                                ? `Cuenta #${ordenIdRef.current} abierta`
                                : 'Nueva cuenta'}
                    </Text>
                </View>
                <View style={styles.moneda}>
                    <MonedaSelector value={moneda} onChange={setMoneda} compact />
                </View>
            </View>

            {/* Barra de búsqueda */}
            <View style={styles.buscarCaja}>
                <MaterialCommunityIcons name="magnify" size={22} color={COLOR.oro} />
                <TextInput
                    style={styles.buscarInput}
                    value={busqueda}
                    onChangeText={setBusqueda}
                    placeholder="Buscar tu platillo favorito…"
                    placeholderTextColor={COLOR.grisClaro}
                    accessibilityLabel="Buscar producto"
                />
                {busqueda !== '' ? (
                    <Pressable onPress={() => setBusqueda('')} accessibilityLabel="Limpiar búsqueda">
                        <MaterialCommunityIcons name="close-circle" size={20} color={COLOR.gris} />
                    </Pressable>
                ) : null}
            </View>

            {/* «Pedir para» — la cuenta se divide por comensal (con la mesa
                de uno se puede empezar a dividir desde aquí). Todo lo que se
                agrega queda cargado a la persona activa y la cuenta se
                divide por lo que pidió cada una; el chip activo abre el
                nombre del comensal (también con una pulsación larga). */}
            {mesa?.id ? (
                <View style={styles.personasBarra}>
                    <MaterialCommunityIcons name="account-multiple" size={18} color={COLOR.oro} />
                    <Text style={styles.personasEtiqueta}>
                        {personas.length > 0 ? 'Pedir para:' : 'Cuenta:'}
                    </Text>
                    <View style={styles.personasChips}>
                        {personas.map((_, i) => {
                            const n = i + 1;
                            const activa = personaActiva === n;
                            const etiqueta = etiquetaDePersona(personas, n);
                            return (
                                <Pressable
                                    key={n}
                                    onPress={() => (activa ? setPersonaEditando(n) : setPersonaActiva(n))}
                                    onLongPress={() => { setPersonaActiva(n); setPersonaEditando(n); }}
                                    style={[styles.personaChip, activa && styles.personaChipActivo]}
                                    accessibilityLabel={activa
                                        ? `Editar el nombre de ${etiqueta}`
                                        : `Pedir para ${etiqueta}`}
                                >
                                    <MaterialCommunityIcons
                                        name={personas[i] ? 'account-edit' : 'account'}
                                        size={14}
                                        color={activa ? COLOR.oroTexto : COLOR.gris}
                                    />
                                    <Text style={[styles.personaChipTexto, activa && styles.personaChipTextoActivo]}>
                                        {etiqueta}
                                    </Text>
                                    {/* El lápiz sólo insinúa que el chip activo se edita */}
                                    {activa ? (
                                        <MaterialCommunityIcons name="pencil" size={12} color={COLOR.oroTexto} />
                                    ) : null}
                                </Pressable>
                            );
                        })}

                        {personas.length === 0 ? (
                            <Pressable
                                onPress={alDividirCuenta}
                                style={styles.personaChip}
                                accessibilityLabel="Dividir la cuenta por personas"
                            >
                                <MaterialCommunityIcons name="account-plus" size={14} color={COLOR.gris} />
                                <Text style={styles.personaChipTexto}>Dividir la cuenta</Text>
                            </Pressable>
                        ) : null}

                        {personas.length > 0 && personas.length < MAX_PERSONAS ? (
                            <Pressable
                                onPress={alAgregarPersona}
                                style={[styles.personaChip, styles.personaChipAgregar]}
                                accessibilityLabel="Agregar persona"
                            >
                                <MaterialCommunityIcons name="plus" size={14} color={COLOR.oroOscuro} />
                                <Text style={styles.personaChipAgregarTexto}>Agregar</Text>
                            </Pressable>
                        ) : null}
                    </View>
                </View>
            ) : null}

            {/* Selector de categorías — fijo bajo el buscador (fuera del
                scroll de la lista de productos), con sombra para que no se
                mezcle visualmente con las tarjetas al desplazarse. */}
            <View style={styles.categorias}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}>
                    {categorias.map((c) => {
                        const activa = catActiva === c.id;
                        const ic = INFO_CATEGORIA(c.nombre);
                        return (
                            <Pressable
                                key={c.id}
                                onPress={() => setCatActiva(c.id)}
                                style={[styles.chip, activa && styles.chipActivo]}
                            >
                                {/* Medallón con el ícono de la categoría: se pinta
                                    con el pastel de la categoría para que el ícono
                                    se lea igual en tema claro y oscuro. */}
                                <View style={[styles.chipIcono, { backgroundColor: ic.fondo }, activa && styles.chipIconoActivo]}>
                                    <MaterialCommunityIcons
                                        name={ic.icono}
                                        size={17}
                                        color={activa ? COLOR.oroTexto : ic.color}
                                    />
                                </View>
                                <Text style={[styles.chipTexto, activa && styles.chipTextoActivo]}>
                                    {c.nombre}
                                </Text>
                            </Pressable>
                        );
                    })}
                </ScrollView>
            </View>

            {cargando ? (
                <View style={styles.centro}>
                    <ActivityIndicator size="large" color={COLOR.oro} />
                </View>
            ) : error ? (
                <View style={styles.centro}>
                    <Text style={styles.error}>{error}</Text>
                </View>
            ) : (
                // La `key` con la categoría activa re-monta la lista al cambiar
                // de categoría: reinicia el scroll y dispara las animaciones.
                <ListaCategorias key={`${catActiva ?? 'sin-categoria'}-${columnas}`}>
                    {/* Encabezado de la categoría abierta: nombre + cuántos
                        productos trae, con una regla dorada al lado. */}
                    <View style={styles.categoriaCabecera}>
                        <Text style={styles.categoriaTitulo}>{catActual?.nombre ?? 'Menú'}</Text>
                        <Text style={styles.categoriaConteo}>
                            {productos.length} {productos.length === 1 ? 'producto' : 'productos'}
                        </Text>
                        <View style={styles.categoriaRegla} />
                    </View>
                    <FlatList
                        data={filas}
                        keyExtractor={(p) => String(p.id)}
                        numColumns={columnas}
                        columnWrapperStyle={styles.columna}
                        contentContainerStyle={styles.lista}
                        keyboardShouldPersistTaps="handled"
                        ListEmptyComponent={<Text style={styles.vacio}>Sin productos en esta categoría.</Text>}
                        renderItem={({ item, index }) => item.__hueco ? (
                            <View style={styles.hueco} />
                        ) : (
                            <TarjetaProducto
                                item={item}
                                index={index}
                                variantes={itemsDePersona(item.id)}
                                infoCat={infoCat}
                                moneda={moneda}
                                tasasMap={tasasMap}
                                tipo={tipoCat}
                                onMas={() => alMas(item)}
                                onMenos={() => alRestar(item)}
                            />
                        )}
                    />
                </ListaCategorias>
            )}

            {/* Nav-bar flotante */}
            <NavBar activo="menu" esAdmin={usuario?.rol === 'admin'} onPresionar={enNavBar} />

            {/* Modal de personalización de productos (Parrillas, Cócteles,
                Refrescos, Hooka): modificadores + notas + cantidad. Se usa
                también para editar un ítem ya agregado al pedido. */}
            <ProductOptionsModal
                visible={productoSeleccionado != null}
                producto={productoSeleccionado?.producto ?? null}
                tipo={productoSeleccionado?.tipo ?? null}
                moneda={moneda}
                tasasMap={tasasMap}
                initial={
                    productoSeleccionado?.editar
                        ? {
                              modificadores: productoSeleccionado.editar.modificadores,
                              notas: productoSeleccionado.editar.notas,
                          }
                        : null
                }
                cantidadInicial={productoSeleccionado?.editar?.cantidad ?? 1}
                modo={productoSeleccionado?.editar ? 'editar' : 'agregar'}
                onClose={() => setProductoSeleccionado(null)}
                onConfirm={alConfirmarOpciones}
            />

            {/* Nombre del comensal (el chip activo la abre). Se monta solo
                mientras está abierto: así el cierre no depende de la
                animación de salida del Modal (ver el componente). */}
            {personaEditando != null ? (
            <RenombrarPersonaModal
                numero={personaEditando}
                nombre={personas[(personaEditando ?? 1) - 1] ?? null}
                guardando={guardandoPersona}
                error={errorPersona}
                puedeQuitar={motivoNoQuitarPersona == null && personaEditando != null}
                motivoNoQuitar={motivoNoQuitarPersona}
                onGuardar={alGuardarNombre}
                onQuitar={alQuitarPersona}
                onClose={() => { setPersonaEditando(null); setErrorPersona(null); }}
            />
            ) : null}

            {/* Resumen del pedido: cápsula flotante + panel desplegable */}
            <CarritoDrawer
                mesa={mesa}
                nombres={personas}
                enviando={enviando}
                onEnviar={enviarComanda}
                onEditarItem={alEditarItem}
            />

            {/* Impresión de la comanda recién enviada (BAR / PARRILLA) */}
            <PrintModal
                visible={verImpresion}
                tickets={tickets}
                onClose={() => {
                    setVerImpresion(false);
                    navigation.goBack();
                }}
            />
            </View>
        </ScreenTransition>
    );
}

const styles = StyleSheet.create({
    fondo: {
        flex: 1,
        backgroundColor: COLOR.fondoApp,
        // Le deja el sitio a la barra lateral (NavBar).
        paddingLeft: ANCHO_NAV,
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
        padding: 10,
        backgroundColor: COLOR.fondoSuave,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: COLOR.borde,
    },
    tituloCaja: {
        flex: 1,
    },
    titulo: {
        fontSize: 24,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    subtitulo: {
        fontSize: 14,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    moneda: {
        width: 250,
    },
    buscarCaja: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginHorizontal: 16,
        marginBottom: 12,
        backgroundColor: COLOR.superficie,
        borderRadius: 999,
        borderWidth: 1.5,
        borderColor: COLOR.borde,
        paddingHorizontal: 18,
        height: 54,
    },
    buscarInput: {
        flex: 1,
        fontSize: 16,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.texto,
        paddingVertical: 0,
    },
    // Barra de categorías fija: misma altura/flujo que antes, pero con fondo
    // opaco + sombra y zIndex para que permanezca visible sobre el scroll.
    categorias: {
        paddingBottom: 12,
        backgroundColor: COLOR.fondoApp,
        zIndex: 20,
        elevation: 4,
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 },
    },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        backgroundColor: COLOR.superficie,
        borderRadius: 999,
        paddingLeft: 8,
        paddingRight: 18,
        paddingVertical: 8,
        borderWidth: 1,
        borderColor: COLOR.borde,
    },
    chipActivo: {
        backgroundColor: COLOR.oro,
        borderColor: COLOR.oro,
    },
    // Medallón redondo con el ícono de la categoría (estilo del mockup)
    chipIcono: {
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
    },
    chipIconoActivo: {
        backgroundColor: COLOR.oroClaro,
    },
    chipTexto: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.textoMedio,
    },
    chipTextoActivo: {
        color: COLOR.oroTexto,
    },
    // Encabezado de la categoría abierta
    categoriaCabecera: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 10,
        paddingHorizontal: 18,
        paddingTop: 4,
        paddingBottom: 10,
    },
    categoriaTitulo: {
        fontSize: 20,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.texto,
    },
    categoriaConteo: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    categoriaRegla: {
        flex: 1,
        height: 2,
        borderRadius: 1,
        backgroundColor: COLOR.oroClaro,
        marginLeft: 4,
    },
    centro: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    error: {
        color: '#b91c1c',
        fontSize: 16,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        paddingHorizontal: 20,
        textAlign: 'center',
    },
    listaAnimada: {
        flex: 1,
    },
    lista: {
        padding: 12,
        paddingBottom: 120,
    },
    columna: {
        gap: 10,
    },
    vacio: {
        textAlign: 'center',
        color: COLOR.gris,
        fontSize: 16,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        paddingTop: 40,
    },
    // Ocupa el sitio de una tarjeta en la última fila, sin dibujarse.
    hueco: {
        flex: 1,
        margin: 6,
    },
    producto: {
        flex: 1,
        margin: 6,
        backgroundColor: COLOR.superficie,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: COLOR.borde,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOpacity: 0.07,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 5 },
        elevation: 3,
    },
    // Marco cuadrado del ancho de la tarjeta: la foto entra completa y, al no
    // ser una franja ancha, ocupa casi todo el marco.
    productoImagen: {
        width: '100%',
        aspectRatio: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 12,
        overflow: 'hidden',
    },
    // La foto es un botón más: un toque = una unidad. Se marca apenas con
    // una pizca de transparencia (no se escala para no bailar en la grilla).
    productoImagenPulsada: { opacity: 0.72 },
    productoImagenFoto: {
        width: '100%',
        height: '100%',
    },
    badgeDestacado: {
        position: 'absolute',
        top: 12,
        left: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: COLOR.oro,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 4,
    },
    badgeDestacadoTexto: {
        color: COLOR.oroTexto,
        fontSize: 11,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    productoInfo: {
        paddingHorizontal: 12,
        paddingTop: 10,
        minHeight: 64,
    },
    productoNombre: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
        letterSpacing: 0.2,
    },
    productoDescripcion: {
        fontSize: 12,
        fontWeight: '400',
        fontFamily: FUENTE.regular,
        color: COLOR.gris,
        marginTop: 3,
        lineHeight: 16,
    },
    productoPie: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 10,
        paddingHorizontal: 14,
        paddingBottom: 12,
        paddingTop: 10,
        gap: 6,
        borderTopWidth: 1,
        borderTopColor: COLOR.borde,
    },
    productoPrecio: {
        flex: 1,
        fontSize: 17,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.oroOscuro,
    },
    productoAcciones: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
    },
    botonMas: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: COLOR.oro,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: COLOR.oro,
        shadowOpacity: 0.35,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 3,
    },
    botonMenos: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: COLOR.superficie,
        borderWidth: 1.5,
        borderColor: COLOR.oro,
        alignItems: 'center',
        justifyContent: 'center',
    },
    badgeCantidad: {
        minWidth: 38,
        height: 38,
        borderRadius: 19,
        borderWidth: 1.5,
        borderColor: COLOR.oro,
        backgroundColor: COLOR.oroSuave,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 8,
    },
    cantidadTexto: {
        fontSize: 16,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.oroOscuro,
    },
    // ─── «Pedir para» (división por comensal) ───
    personasBarra: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        paddingHorizontal: 16,
        paddingBottom: 8,
    },
    personasEtiqueta: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    personasChips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    personaChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 999,
        borderWidth: 1.5,
        borderColor: COLOR.borde,
        backgroundColor: COLOR.superficie,
    },
    personaChipActivo: {
        backgroundColor: COLOR.oro,
        borderColor: COLOR.oro,
    },
    personaChipTexto: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    personaChipTextoActivo: {
        color: COLOR.oroTexto,
    },
    personaChipAgregar: {
        borderStyle: 'dashed',
        borderColor: COLOR.oroClaro,
        backgroundColor: COLOR.oroSuave,
    },
    personaChipAgregarTexto: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.oroOscuro,
    },
});