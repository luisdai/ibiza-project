// ============================================================
//  screens/InventarioScreen.js — inventario (solo admin)
//
//  Se llega desde el bloque del usuario («Administrador» → Inventario).
//  Desde aquí el dueño:
//    · carga los artículos que maneja el local (con su medida y su fecha
//      de ingreso),
//    · suma mercancía cuando llega (Entrada) o corrige con un conteo
//      (Ajustar),
//    · liga un artículo al producto del menú que lo descuenta, y
//    · ve el libro de movimientos de cada uno.
//
//  El descuento por pedido NO se hace aquí: es automático y vive en el
//  servidor (backend/src/services/inventarioService.js). Esta pantalla
//  sólo muestra el resultado.
//
//  Nota sobre los avisos: `Alert.alert` no dibuja nada en web, así que las
//  confirmaciones y los mensajes se pintan en pantalla (diálogos propios).
// ============================================================
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, Modal } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { FUENTE, COLOR } from '../theme';
import {
    MEDIDAS,
    unidadesTexto,
    estadoDe,
    ordenarInventario,
    filtrarInventario,
    totalesDeInventario,
    movimientoTexto,
} from '../utils/inventario.mjs';

// El mediodía local, en AAAA-MM-DD: es la fecha que se propone al cargar
// un artículo (y la que guarda el servidor si no se toca).
const hoy = () => new Date().toLocaleDateString('en-CA');

const vacio = {
    nombre: '', medida: 'unidad', cantidad: '', minimo: '', descuento: '1',
    producto_id: null, costo_cop: '', proveedor: '', fecha_ingreso: hoy(), notas: '',
};

export default function InventarioScreen({ navigation }) {
    const [articulos, setArticulos] = useState([]);
    const [resumenServidor, setResumenServidor] = useState(null);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(null);
    const [busca, setBusca] = useState('');

    // Catálogo del menú: sólo para elegir qué producto descuenta el artículo.
    const [productos, setProductos] = useState([]);

    // Editor (crear / editar)
    const [editor, setEditor] = useState(null);
    const [guardando, setGuardando] = useState(false);
    const [errorEditor, setErrorEditor] = useState(null);

    // Movimiento a mano (entrada o ajuste): { articulo, tipo }
    const [movimiento, setMovimiento] = useState(null);
    const [cantidadMov, setCantidadMov] = useState('');
    const [motivoMov, setMotivoMov] = useState('');
    const [errorMov, setErrorMov] = useState(null);
    const [guardandoMov, setGuardandoMov] = useState(false);

    // Libro del artículo: { articulo, cargando, filas }
    const [libro, setLibro] = useState(null);

    // Eliminar: confirmación propia (Alert no dibuja en web)
    const [aEliminar, setAEliminar] = useState(null);
    const [errorBorrado, setErrorBorrado] = useState(null);

    const cargar = async () => {
        try {
            const { data } = await api.get('/inventario');
            setArticulos(data.inventario || []);
            setResumenServidor(data.resumen || null);
            setError(null);
        } catch (e) {
            setError(mensajeError(e));
        } finally {
            setCargando(false);
        }
    };

    const cargarProductos = async () => {
        if (productos.length > 0) return;
        try {
            const { data } = await api.get('/productos');
            // Sólo los activos: ligar el artículo a un producto retirado del
            // menú no descontaría nunca (el servidor no deja pedirlo), así
            // que ofrecerlo sería un callejón sin salida.
            setProductos((data.productos || []).filter((p) => p.activo));
        } catch { /* sin catálogo el selector queda vacío, no se rompe */ }
    };

    useEffect(() => { cargar(); }, []);

    const visibles = useMemo(
        () => ordenarInventario(filtrarInventario(articulos, busca)),
        [articulos, busca],
    );
    const totales = useMemo(() => {
        const t = totalesDeInventario(articulos);
        return resumenServidor ?? t;
    }, [articulos, resumenServidor]);

    // ─── Alta y edición ─────────────────────────────────────
    const abrirNuevo = () => {
        setErrorEditor(null);
        setEditor({ ...vacio });
        cargarProductos();
    };

    const abrirEdicion = (articulo) => {
        setErrorEditor(null);
        setEditor({
            id: articulo.id,
            nombre: articulo.nombre ?? '',
            medida: articulo.medida ?? 'unidad',
            cantidad: String(articulo.cantidad ?? ''),
            minimo: String(articulo.minimo ?? ''),
            descuento: String(articulo.descuento ?? 1),
            producto_id: articulo.producto_id ?? null,
            costo_cop: String(articulo.costo_cop ?? ''),
            proveedor: articulo.proveedor ?? '',
            fecha_ingreso: String(articulo.fecha_ingreso ?? hoy()).slice(0, 10),
            notas: articulo.notas ?? '',
        });
        cargarProductos();
    };

    const guardar = async () => {
        if (guardando) return;
        setGuardando(true);
        setErrorEditor(null);
        try {
            const cuerpo = {
                nombre: editor.nombre,
                medida: editor.medida,
                minimo: editor.minimo === '' ? 0 : editor.minimo,
                descuento: editor.descuento === '' ? 1 : editor.descuento,
                producto_id: editor.producto_id,
                costo_cop: editor.costo_cop === '' ? 0 : editor.costo_cop,
                proveedor: editor.proveedor,
                fecha_ingreso: editor.fecha_ingreso,
                notas: editor.notas,
            };
            if (editor.id) {
                // La existencia no se edita a mano: se mueve con Entrada o Ajustar.
                await api.put(`/inventario/${editor.id}`, cuerpo);
            } else {
                await api.post('/inventario', {
                    ...cuerpo,
                    cantidad: editor.cantidad === '' ? 0 : editor.cantidad,
                });
            }
            setEditor(null);
            await cargar();
        } catch (e) {
            setErrorEditor(mensajeError(e));
        } finally {
            setGuardando(false);
        }
    };

    const eliminar = async () => {
        try {
            await api.delete(`/inventario/${aEliminar.id}`);
            setAEliminar(null);
            await cargar();
        } catch (e) {
            setErrorBorrado(mensajeError(e));
        }
    };

    // ─── Entrada / ajuste ───────────────────────────────────
    const abrirMovimiento = (articulo, tipo) => {
        setErrorMov(null);
        setMotivoMov('');
        setCantidadMov(tipo === 'ajuste' ? String(articulo.cantidad ?? 0) : '');
        setMovimiento({ articulo, tipo });
    };

    const guardarMovimiento = async () => {
        if (guardandoMov) return;
        setGuardandoMov(true);
        setErrorMov(null);
        try {
            const ruta = `/inventario/${movimiento.articulo.id}/${movimiento.tipo === 'ajuste' ? 'ajuste' : 'entrada'}`;
            await api.post(ruta, { cantidad: cantidadMov, motivo: motivoMov });
            setMovimiento(null);
            await cargar();
        } catch (e) {
            setErrorMov(mensajeError(e));
        } finally {
            setGuardandoMov(false);
        }
    };

    // ─── Libro de movimientos ───────────────────────────────
    const abrirLibro = async (articulo) => {
        setLibro({ articulo, cargando: true, filas: [] });
        try {
            const { data } = await api.get(`/inventario/${articulo.id}/movimientos`);
            setLibro({ articulo, cargando: false, filas: data.movimientos || [] });
        } catch (e) {
            setLibro({ articulo, cargando: false, filas: [], error: mensajeError(e) });
        }
    };

    return (
        <View style={styles.fondo}>
            <View style={styles.cabecera}>
                <Pressable onPress={() => navigation.goBack()} style={styles.volver} accessibilityLabel="Volver">
                    <MaterialCommunityIcons name="arrow-left" size={22} color={COLOR.texto} />
                </Pressable>
                <View style={styles.tituloBloque}>
                    <Text style={styles.titulo}>Inventario</Text>
                    <Text style={styles.subtitulo}>
                        {totales.articulos} artículos · {totales.en_alerta} en alerta
                    </Text>
                </View>
                <Pressable onPress={() => { cargar(); }} style={styles.botonIcono} accessibilityLabel="Actualizar lista">
                    <MaterialCommunityIcons name="refresh" size={20} color={COLOR.gris} />
                </Pressable>
                <Pressable onPress={abrirNuevo} style={styles.botonNuevo} accessibilityLabel="Agregar artículo">
                    <MaterialCommunityIcons name="plus" size={18} color="#ffffff" />
                    <Text style={styles.botonNuevoTexto}>Agregar</Text>
                </Pressable>
            </View>

            <View style={styles.filtros}>                    <TextInput
                        style={styles.buscador}
                        value={busca}
                        onChangeText={setBusca}
                        placeholder="Buscar artículo o producto del menú…"
                        placeholderTextColor={COLOR.gris}
                        accessibilityLabel="Buscar en el inventario"
                    />
                <View style={styles.valorCaja}>
                    <Text style={styles.valorEtiqueta}>Valor del inventario</Text>
                    <Text style={styles.valorNumero}>COP {Number(totales.valor_cop ?? 0).toLocaleString('es-VE')}</Text>
                </View>
            </View>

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
                <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
                    {visibles.length === 0 ? (
                        <View style={styles.vacio}>
                            <MaterialCommunityIcons name="package-variant-closed" size={44} color={COLOR.gris} />
                            <Text style={styles.vacioTitulo}>
                                {articulos.length === 0 ? 'El inventario está vacío' : 'Nada coincide con la búsqueda'}
                            </Text>
                            {articulos.length === 0 ? (
                                <Text style={styles.vacioTexto}>
                                    Carga lo que se maneja en el local y liga cada artículo al producto del menú
                                    que lo descuenta: así baja solo cuando se pide.
                                </Text>
                            ) : null}
                        </View>
                    ) : (
                        visibles.map((a) => {
                            const estado = estadoDe(a);
                            return (
                                <View key={a.id} style={[styles.tarjeta, estado.critico && styles.tarjetaAlerta]}>
                                    <View style={styles.tarjetaCabeza}>
                                        <View style={styles.tarjetaDatos}>
                                            <Text style={styles.nombre}>{a.nombre}</Text>
                                            <View style={styles.lineaDatos}>
                                                <Text style={[styles.cantidad, estado.clave === 'negativo' && styles.cantidadNegativa]}>
                                                    {unidadesTexto(a.cantidad, a.medida)}
                                                </Text>
                                                <Text style={styles.separador}>·</Text>
                                                <Text style={styles.datoSuave}>mínimo {unidadesTexto(a.minimo, a.medida)}</Text>
                                            </View>
                                        </View>
                                        {estado.etiqueta ? (
                                            <View style={[styles.badge, estado.clave === 'negativo' ? styles.badgeRojo : styles.badgeAmbar]}>
                                                <Text style={styles.badgeTexto}>{estado.etiqueta}</Text>
                                            </View>
                                        ) : null}
                                    </View>

                                    <View style={styles.metaFila}>
                                        <MaterialCommunityIcons
                                            name={a.producto_id ? 'sync' : 'link-variant-off'}
                                            size={14}
                                            color={COLOR.gris}
                                        />
                                        <Text style={styles.meta}>
                                            {a.producto_id
                                                ? `Descuenta ${a.producto_nombre}${Number(a.descuento) === 1 ? '' : ` (${unidadesTexto(a.descuento, a.medida)} por unidad)`}`
                                                : 'Sin ligar a un producto del menú'}
                                        </Text>
                                    </View>
                                    <Text style={styles.metaSuave}>
                                        Ingresó {a.fecha_ingreso}
                                        {Number(a.costo_cop) > 0 ? ` · COP ${Number(a.costo_cop).toLocaleString('es-VE')} c/u` : ''}
                                        {a.proveedor ? ` · ${a.proveedor}` : ''}
                                    </Text>

                                    <View style={styles.acciones}>
                                        <Pressable
                                            onPress={() => abrirMovimiento(a, 'entrada')}
                                            style={[styles.accion, styles.accionPrimaria]}
                                            accessibilityLabel={`Registrar entrada de ${a.nombre}`}
                                        >
                                            <MaterialCommunityIcons name="tray-arrow-down" size={16} color="#ffffff" />
                                            <Text style={styles.accionPrimariaTexto}>Entrada</Text>
                                        </Pressable>
                                        <Pressable
                                            onPress={() => abrirMovimiento(a, 'ajuste')}
                                            style={styles.accion}
                                            accessibilityLabel={`Ajustar el conteo de ${a.nombre}`}
                                        >
                                            <MaterialCommunityIcons name="scale-balance" size={16} color={COLOR.texto} />
                                            <Text style={styles.accionTexto}>Ajustar</Text>
                                        </Pressable>
                                        <Pressable
                                            onPress={() => abrirEdicion(a)}
                                            style={styles.accion}
                                            accessibilityLabel={`Editar ${a.nombre}`}
                                        >
                                            <MaterialCommunityIcons name="pencil-outline" size={16} color={COLOR.texto} />
                                            <Text style={styles.accionTexto}>Editar</Text>
                                        </Pressable>
                                        <Pressable
                                            onPress={() => abrirLibro(a)}
                                            style={styles.accion}
                                            accessibilityLabel={`Historial de ${a.nombre}`}
                                        >
                                            <MaterialCommunityIcons name="history" size={16} color={COLOR.texto} />
                                            <Text style={styles.accionTexto}>Historial</Text>
                                        </Pressable>
                                        <Pressable
                                            onPress={() => { setErrorBorrado(null); setAEliminar(a); }}
                                            style={[styles.accion, styles.accionPeligro]}
                                            accessibilityLabel={`Eliminar ${a.nombre}`}
                                        >
                                            <MaterialCommunityIcons name="trash-can-outline" size={16} color={COLOR.rojoOscuro} />
                                        </Pressable>
                                    </View>
                                </View>
                            );
                        })
                    )}
                </ScrollView>
            )}

            {/* ─── Editor del artículo ─── */}
            {/* Los modales se montan SÓLO mientras están abiertos: en web
                un Modal que sigue montado con visible={false} deja el velo
                oscuro pegado si su animación de salida no llega. */}
            {editor ? <Modal visible transparent animationType="fade" onRequestClose={() => setEditor(null)}>
                <View style={styles.overlay}>
                    <View style={styles.dialogo} accessibilityLabel="Editor de artículo de inventario">
                        <View style={styles.dialogoCabeza}>
                            <Text style={styles.dialogoTitulo}>{editor?.id ? 'Editar artículo' : 'Nuevo artículo'}</Text>
                            <Pressable onPress={() => setEditor(null)} accessibilityLabel="Cerrar">
                                <MaterialCommunityIcons name="close" size={20} color={COLOR.gris} />
                            </Pressable>
                        </View>

                        <ScrollView style={styles.dialogoCuerpo} keyboardShouldPersistTaps="handled">
                            <Text style={styles.etiqueta}>Nombre</Text>
                            <TextInput
                                style={styles.input}
                                value={editor?.nombre ?? ''}
                                onChangeText={(v) => setEditor((e) => ({ ...e, nombre: v }))}
                                placeholder="Ron blanco, Hielo, Servilletas…"
                                placeholderTextColor={COLOR.gris}
                                accessibilityLabel="Nombre del artículo"
                            />

                            <Text style={styles.etiqueta}>Medida</Text>
                            <View style={styles.chips}>
                                {MEDIDAS.map((m) => (
                                    <Pressable
                                        key={m}
                                        onPress={() => setEditor((e) => ({ ...e, medida: m }))}
                                        style={[styles.chip, editor?.medida === m && styles.chipActivo]}
                                        accessibilityLabel={`Medida ${m}`}
                                    >
                                        <Text style={[styles.chipTexto, editor?.medida === m && styles.chipTextoActivo]}>{m}</Text>
                                    </Pressable>
                                ))}
                            </View>

                            <View style={styles.dosColumnas}>
                                <View style={styles.columna}>
                                    <Text style={styles.etiqueta}>{editor?.id ? 'Existencia (sólo lectura)' : 'Existencia inicial'}</Text>
                                    <TextInput
                                        style={[styles.input, editor?.id && styles.inputBloqueado]}
                                        value={editor?.id ? String(editor?.cantidad ?? '') : (editor?.cantidad ?? '')}
                                        editable={!editor?.id}
                                        onChangeText={(v) => setEditor((e) => ({ ...e, cantidad: v }))}
                                        keyboardType="numeric"
                                        placeholder="0"
                                        placeholderTextColor={COLOR.gris}
                                        accessibilityLabel="Existencia"
                                    />
                                </View>
                                <View style={styles.columna}>
                                    <Text style={styles.etiqueta}>Aviso de mínimo</Text>
                                    <TextInput
                                        style={styles.input}
                                        value={editor?.minimo ?? ''}
                                        onChangeText={(v) => setEditor((e) => ({ ...e, minimo: v }))}
                                        keyboardType="numeric"
                                        placeholder="0"
                                        placeholderTextColor={COLOR.gris}
                                        accessibilityLabel="Existencia mínima"
                                    />
                                </View>
                            </View>

                            <Text style={styles.etiqueta}>Cuánto descuenta por unidad pedida</Text>
                            <TextInput
                                style={styles.input}
                                value={editor?.descuento ?? ''}
                                onChangeText={(v) => setEditor((e) => ({ ...e, descuento: v }))}
                                keyboardType="numeric"
                                placeholder="1"
                                placeholderTextColor={COLOR.gris}
                                accessibilityLabel="Descuento por unidad vendida"
                            />

                            <Text style={styles.etiqueta}>Producto del menú que lo descuenta</Text>
                            <View style={styles.chips}>
                                <Pressable
                                    onPress={() => setEditor((e) => ({ ...e, producto_id: null }))}
                                    style={[styles.chip, !editor?.producto_id && styles.chipActivo]}
                                    accessibilityLabel="Sin producto del menú"
                                >
                                    <Text style={[styles.chipTexto, !editor?.producto_id && styles.chipTextoActivo]}>Ninguno</Text>
                                </Pressable>
                                {productos.map((p) => (
                                    <Pressable
                                        key={p.id}
                                        onPress={() => setEditor((e) => ({ ...e, producto_id: p.id }))}
                                        style={[styles.chip, editor?.producto_id === p.id && styles.chipActivo]}
                                        accessibilityLabel={`Descuenta ${p.nombre}`}
                                    >
                                        <Text style={[styles.chipTexto, editor?.producto_id === p.id && styles.chipTextoActivo]}>{p.nombre}</Text>
                                    </Pressable>
                                ))}
                            </View>
                            <Text style={styles.ayuda}>
                                Cuando ese producto se pida, este artículo baja solo. Varios artículos pueden apuntar al
                                mismo producto (la receta: ron + hielo + limón para el Mojito).
                            </Text>

                            <View style={styles.dosColumnas}>
                                <View style={styles.columna}>
                                    <Text style={styles.etiqueta}>Fecha de ingreso</Text>
                                    <TextInput
                                        style={styles.input}
                                        value={editor?.fecha_ingreso ?? ''}
                                        onChangeText={(v) => setEditor((e) => ({ ...e, fecha_ingreso: v }))}
                                        placeholder="AAAA-MM-DD"
                                        placeholderTextColor={COLOR.gris}
                                        accessibilityLabel="Fecha de ingreso"
                                    />
                                </View>
                                <View style={styles.columna}>
                                    <Text style={styles.etiqueta}>Costo por unidad (COP)</Text>
                                    <TextInput
                                        style={styles.input}
                                        value={editor?.costo_cop ?? ''}
                                        onChangeText={(v) => setEditor((e) => ({ ...e, costo_cop: v }))}
                                        keyboardType="numeric"
                                        placeholder="0"
                                        placeholderTextColor={COLOR.gris}
                                        accessibilityLabel="Costo por unidad"
                                    />
                                </View>
                            </View>

                            <Text style={styles.etiqueta}>Proveedor</Text>
                            <TextInput
                                style={styles.input}
                                value={editor?.proveedor ?? ''}
                                onChangeText={(v) => setEditor((e) => ({ ...e, proveedor: v }))}
                                placeholder="Distribuidora, mercado…"
                                placeholderTextColor={COLOR.gris}
                                accessibilityLabel="Proveedor"
                            />

                            <Text style={styles.etiqueta}>Notas</Text>
                            <TextInput
                                style={[styles.input, styles.inputNotas]}
                                value={editor?.notas ?? ''}
                                onChangeText={(v) => setEditor((e) => ({ ...e, notas: v }))}
                                multiline
                                placeholder="Detalles (marca, presentación, ubicación…)"
                                placeholderTextColor={COLOR.gris}
                                accessibilityLabel="Notas del artículo"
                            />

                            {errorEditor ? <Text style={styles.errorDialogo}>{errorEditor}</Text> : null}
                        </ScrollView>

                        <View style={styles.dialogoPie}>
                            <Pressable onPress={() => setEditor(null)} style={styles.botonSecundario} accessibilityLabel="Cancelar">
                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                            </Pressable>
                            <Pressable
                                onPress={guardar}
                                style={[styles.botonPrimario, guardando && styles.botonDeshabilitado]}
                                accessibilityLabel="Guardar artículo"
                            >
                                <Text style={styles.botonPrimarioTexto}>{guardando ? 'Guardando…' : 'Guardar'}</Text>
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal> : null}

            {/* ─── Entrada / ajuste ─── */}
            {movimiento ? <Modal visible transparent animationType="fade" onRequestClose={() => setMovimiento(null)}>
                <View style={styles.overlay}>
                    <View style={styles.dialogoCorto} accessibilityLabel="Movimiento de inventario">
                        <Text style={styles.dialogoTitulo}>
                            {movimiento?.tipo === 'ajuste' ? 'Ajustar conteo' : 'Registrar entrada'}
                        </Text>
                        <Text style={styles.dialogoSubtitulo}>
                            {movimiento?.articulo?.nombre} · hoy hay {unidadesTexto(movimiento?.articulo?.cantidad, movimiento?.articulo?.medida)}
                        </Text>
                        <Text style={styles.etiqueta}>
                            {movimiento?.tipo === 'ajuste' ? 'Cuánto se contó de verdad' : 'Cuánto llegó'}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={cantidadMov}
                            onChangeText={setCantidadMov}
                            keyboardType="numeric"
                            placeholder="0"
                            placeholderTextColor={COLOR.gris}
                            accessibilityLabel="Cantidad del movimiento"
                        />
                        <Text style={styles.etiqueta}>Motivo (opcional)</Text>
                        <TextInput
                            style={styles.input}
                            value={motivoMov}
                            onChangeText={setMotivoMov}
                            placeholder={movimiento?.tipo === 'ajuste' ? 'Conteo del viernes, merma…' : 'Compra del martes…'}
                            placeholderTextColor={COLOR.gris}
                            accessibilityLabel="Motivo del movimiento"
                        />
                        {movimiento?.tipo === 'ajuste' ? (
                            <Text style={styles.ayuda}>
                                El conteo manda: la diferencia con lo que había queda en el historial como ajuste.
                            </Text>
                        ) : null}
                        {errorMov ? <Text style={styles.errorDialogo}>{errorMov}</Text> : null}
                        <View style={styles.dialogoPie}>
                            <Pressable onPress={() => setMovimiento(null)} style={styles.botonSecundario} accessibilityLabel="Cancelar">
                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                            </Pressable>
                            <Pressable
                                onPress={guardarMovimiento}
                                style={[styles.botonPrimario, guardandoMov && styles.botonDeshabilitado]}
                                accessibilityLabel={movimiento?.tipo === 'ajuste' ? 'Guardar conteo' : 'Guardar entrada'}
                            >
                                <Text style={styles.botonPrimarioTexto}>
                                    {guardandoMov ? 'Guardando…' : (movimiento?.tipo === 'ajuste' ? 'Ajustar' : 'Sumar')}
                                </Text>
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal> : null}

            {/* ─── Historial (libro de movimientos) ─── */}
            {libro ? <Modal visible transparent animationType="fade" onRequestClose={() => setLibro(null)}>
                <View style={styles.overlay}>
                    <View style={styles.dialogoCorto} accessibilityLabel="Historial del artículo">
                        <View style={styles.dialogoCabeza}>
                            <Text style={styles.dialogoTitulo}>{libro?.articulo?.nombre}</Text>
                            <Pressable onPress={() => setLibro(null)} accessibilityLabel="Cerrar historial">
                                <MaterialCommunityIcons name="close" size={20} color={COLOR.gris} />
                            </Pressable>
                        </View>
                        {libro?.cargando ? (
                            <ActivityIndicator color={COLOR.marca} />
                        ) : libro?.filas?.length ? (
                            <ScrollView style={styles.libroLista}>
                                {libro.filas.map((m) => (
                                    <View key={m.id} style={styles.libroFila}>
                                        <Text style={[styles.libroTexto, Number(m.cantidad) < 0 ? styles.cantidadNegativa : styles.libroPositivo]}>
                                            {movimientoTexto(m, libro.articulo.medida)}
                                        </Text>
                                        <Text style={styles.libroMeta}>
                                            {m.creado_en}
                                            {m.motivo ? ` · ${m.motivo}` : ''}
                                            {m.usuario_nombre ? ` · ${m.usuario_nombre}` : ''}
                                        </Text>
                                    </View>
                                ))}
                            </ScrollView>
                        ) : (
                            <Text style={styles.vacioTexto}>
                                {libro?.error ? libro.error : 'Todavía no hay movimientos.'}
                            </Text>
                        )}
                    </View>
                </View>
            </Modal> : null}

            {/* ─── Confirmar eliminación ─── */}
            {aEliminar ? <Modal visible transparent animationType="fade" onRequestClose={() => setAEliminar(null)}>
                <View style={styles.overlay}>
                    <View style={styles.dialogoCorto} accessibilityLabel="Diálogo de eliminación">
                        <Text style={styles.dialogoTitulo}>¿Quitar «{aEliminar?.nombre}» del inventario?</Text>
                        <Text style={styles.dialogoSubtitulo}>
                            Se borra el artículo y su historial de movimientos. Las cuentas ya cobradas no se tocan.
                        </Text>
                        {errorBorrado ? <Text style={styles.errorDialogo}>{errorBorrado}</Text> : null}
                        <View style={styles.dialogoPie}>
                            <Pressable onPress={() => setAEliminar(null)} style={styles.botonSecundario} accessibilityLabel="Cancelar eliminación">
                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                            </Pressable>
                            <Pressable onPress={eliminar} style={[styles.botonPrimario, styles.botonPeligro]} accessibilityLabel="Confirmar eliminación">
                                <Text style={styles.botonPrimarioTexto}>Eliminar</Text>
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    fondo: { flex: 1, backgroundColor: COLOR.fondo, paddingLeft: 104 },
    cabecera: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingHorizontal: 20, paddingVertical: 14,
        backgroundColor: COLOR.superficie, borderBottomWidth: 1, borderBottomColor: COLOR.borde,
    },
    volver: {
        width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
        backgroundColor: COLOR.superficieAlt,
    },
    botonIcono: {
        width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
        backgroundColor: COLOR.superficieAlt,
    },
    tituloBloque: { flex: 1 },
    titulo: { fontSize: 24, fontWeight: '900', fontFamily: FUENTE.black, color: COLOR.texto },
    subtitulo: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.gris, marginTop: 2 },
    botonNuevo: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: COLOR.marca, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
    },
    botonNuevoTexto: { color: '#ffffff', fontFamily: FUENTE.bold, fontWeight: '700', fontSize: 14 },

    filtros: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 14 },
    buscador: {
        flex: 1, height: 42, borderRadius: 12, paddingHorizontal: 14,
        backgroundColor: COLOR.superficie, borderWidth: 1, borderColor: COLOR.borde, color: COLOR.texto,
    },
    valorCaja: { alignItems: 'flex-end' },
    valorEtiqueta: { fontSize: 11, fontFamily: FUENTE.medium, color: COLOR.gris },
    valorNumero: { fontSize: 16, fontWeight: '700', fontFamily: FUENTE.bold, color: COLOR.texto },

    scrollContent: { padding: 20, gap: 12 },
    tarjeta: {
        backgroundColor: COLOR.superficie, borderRadius: 14, padding: 16,
        borderWidth: 1, borderColor: COLOR.borde, gap: 8,
    },
    tarjetaAlerta: { borderColor: COLOR.rojoOscuro },
    tarjetaCabeza: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    tarjetaDatos: { flex: 1 },
    nombre: { fontSize: 17, fontWeight: '700', fontFamily: FUENTE.bold, color: COLOR.texto },
    lineaDatos: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
    cantidad: { fontSize: 15, fontWeight: '600', fontFamily: FUENTE.semibold, color: COLOR.texto },
    cantidadNegativa: { color: COLOR.rojoOscuro },
    separador: { color: COLOR.gris },
    datoSuave: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.gris },
    badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
    badgeRojo: { backgroundColor: COLOR.rojoOscuro },
    badgeAmbar: { backgroundColor: COLOR.ambarOscuro },
    badgeTexto: { color: '#ffffff', fontSize: 11, fontWeight: '700', fontFamily: FUENTE.bold },

    metaFila: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    meta: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.texto, flex: 1 },
    metaSuave: { fontSize: 12, fontFamily: FUENTE.medium, color: COLOR.gris },

    acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    accion: {
        flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8,
        borderRadius: 10, backgroundColor: COLOR.superficieAlt, borderWidth: 1, borderColor: COLOR.borde,
    },
    accionTexto: { fontSize: 13, fontWeight: '600', fontFamily: FUENTE.semibold, color: COLOR.texto },
    accionPrimaria: { backgroundColor: COLOR.marca, borderColor: COLOR.marca },
    accionPrimariaTexto: { fontSize: 13, fontWeight: '700', fontFamily: FUENTE.bold, color: '#ffffff' },
    accionPeligro: { borderColor: COLOR.rojoOscuro },

    cargando: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    vacio: { alignItems: 'center', gap: 10, paddingVertical: 60 },
    vacioTitulo: { fontSize: 16, fontWeight: '700', fontFamily: FUENTE.bold, color: COLOR.texto },
    vacioTexto: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.gris, textAlign: 'center', maxWidth: 520 },

    errorCaja: {
        marginHorizontal: 20, marginTop: 12, padding: 12, borderRadius: 10,
        backgroundColor: COLOR.rojoSuave, flexDirection: 'row', alignItems: 'center', gap: 12,
    },
    errorTexto: { flex: 1, color: COLOR.rojoOscuro, fontSize: 13, fontFamily: FUENTE.medium },
    reintentar: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: COLOR.rojoOscuro },
    reintentarTexto: { color: '#ffffff', fontWeight: '700', fontFamily: FUENTE.bold, fontSize: 13 },

    overlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 },
    dialogo: {
        width: '100%', maxWidth: 720, maxHeight: '92%', borderRadius: 16,
        backgroundColor: COLOR.blanco, overflow: 'hidden',
    },
    dialogoCorto: { width: '100%', maxWidth: 520, borderRadius: 16, backgroundColor: COLOR.blanco, padding: 20, gap: 8 },
    dialogoCabeza: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 18, paddingBottom: 8 },
    dialogoTitulo: { fontSize: 18, fontWeight: '700', fontFamily: FUENTE.bold, color: COLOR.texto, flex: 1 },
    dialogoSubtitulo: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.gris },
    dialogoCuerpo: { paddingHorizontal: 18, paddingBottom: 8 },
    dialogoPie: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, padding: 16, paddingTop: 12 },

    etiqueta: { fontSize: 12, fontWeight: '700', fontFamily: FUENTE.semibold, color: COLOR.gris, marginTop: 12, marginBottom: 6 },
    input: {
        height: 42, borderRadius: 10, paddingHorizontal: 12, backgroundColor: COLOR.superficieAlt,
        borderWidth: 1, borderColor: COLOR.borde, color: COLOR.texto,
    },
    inputBloqueado: { opacity: 0.6 },
    inputNotas: { height: 70, paddingTop: 10, textAlignVertical: 'top' },
    dosColumnas: { flexDirection: 'row', gap: 12 },
    columna: { flex: 1 },
    ayuda: { fontSize: 12, fontFamily: FUENTE.medium, color: COLOR.gris, marginTop: 8, lineHeight: 17 },
    errorDialogo: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.rojoOscuro, marginTop: 10 },

    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
        paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
        backgroundColor: COLOR.superficieAlt, borderWidth: 1, borderColor: COLOR.borde,
    },
    chipActivo: { backgroundColor: COLOR.marca, borderColor: COLOR.marca },
    chipTexto: { fontSize: 13, fontFamily: FUENTE.semibold, fontWeight: '600', color: COLOR.texto },
    chipTextoActivo: { color: '#ffffff', fontWeight: '700' },

    botonSecundario: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, backgroundColor: COLOR.superficieAlt },
    botonSecundarioTexto: { fontWeight: '700', fontFamily: FUENTE.bold, color: COLOR.texto },
    botonPrimario: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: COLOR.marca },
    botonPrimarioTexto: { color: '#ffffff', fontWeight: '700', fontFamily: FUENTE.bold },
    botonDeshabilitado: { opacity: 0.6 },
    botonPeligro: { backgroundColor: COLOR.rojoOscuro },

    libroLista: { maxHeight: 380 },
    libroFila: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLOR.borde },
    libroTexto: { fontSize: 14, fontWeight: '600', fontFamily: FUENTE.semibold },
    libroPositivo: { color: COLOR.verde },
    libroMeta: { fontSize: 12, fontFamily: FUENTE.medium, color: COLOR.gris, marginTop: 2 },
});
