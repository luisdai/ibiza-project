// ============================================================
//  screens/ProductosScreen.js — menú editable (solo admin)
//
//  Desde Configuración → «Menú y Precios» el administrador:
//    · cambia el NOMBRE y el PRECIO de cualquier producto del menú,
//    · agrega un producto nuevo con nombre, precio, imagen y categoría,
//    · elimina un producto (con confirmación en pantalla),
//    · renombra las categorías y elige en qué impresora salen,
//    · y si la categoría no existe, la crea ahí mismo.
//
//  La tablet de meseros no ve esta pantalla; el backend además exige
//  rol admin en /productos.
//
//  Nota sobre los avisos: `Alert.alert` NO dibuja nada en la versión web
//  (react-native-web lo ignora), así que las confirmaciones y los mensajes
//  se pintan en pantalla (diálogos propios) en vez de depender del Alert.
//  Si no, un botón parecería no responder.
// ============================================================
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, Modal, Image, Alert } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { elegirImagenDelDispositivo } from '../services/subirImagen';
import { miniaturaDe } from '../services/miniaturas';
import { getApiOrigen } from '../config';
import { formatear } from '../utils/moneda';
import { FUENTE, COLOR } from '../theme';

const IMPRESORAS = [
    { valor: 'bar', etiqueta: 'Barra' },
    { valor: 'parrilla', etiqueta: 'Parrilla' },
    { valor: 'ambas', etiqueta: 'Ambas' },
];

// Ruta relativa (/uploads/…) → URL absoluta que puede cargar <Image>
const urlImagen = (ruta) => (ruta ? (/^https?:/i.test(ruta) ? ruta : `${getApiOrigen()}${ruta}`) : null);

const vacio = { nombre: '', precio: '', descripcion: '', imagen: '', categoriaId: null, opciones: [] };

// La foto recién subida viaja también como miniatura, y se marca con
// `fotoNueva` para mandarla en el guardado: el menú de internet la muestra
// en segundos, sin esperar a que se publique el sitio (ver utils/miniatura.mjs).

// Cuántos productos tiene una categoría. El servidor manda el NÚMERO (un
// COUNT de SQL) y el modo sin servidor manda el array: se aceptan las dos
// formas (antes se leía `.length` de un número y siempre salía 0).
const cuentaProductos = (c) => {
    const valor = c?.productos;
    if (Array.isArray(valor)) return valor.length;
    const n = Number(valor);
    return Number.isFinite(n) ? n : 0;
};

const textoProductos = (n) => `${n} producto${n === 1 ? '' : 's'}`;

// Un grupo de opciones completo: nombre + al menos una opción.
const grupoValido = (g) => String(g?.nombre ?? '').trim().length >= 2 && (g?.opciones ?? []).length > 0;

export default function ProductosScreen({ navigation }) {
    const [categorias, setCategorias] = useState([]);
    const [productos, setProductos] = useState([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(null);
    const [catActiva, setCatActiva] = useState(null);

    // Editor (crear / editar)
    const [editor, setEditor] = useState(null); // { id? , ...campos, nuevaCategoria, impresora }
    const [guardando, setGuardando] = useState(false);
    const [errorEditor, setErrorEditor] = useState(null);

    // Galería de fotos del servidor
    const [galeria, setGaleria] = useState(null); // { cargando, imagenes }
    const [galeriaVisible, setGaleriaVisible] = useState(false);
    // Subida desde el dispositivo
    const [subiendoImagen, setSubiendoImagen] = useState(false);
    // Texto que se está escribiendo en el campo «nueva opción» de cada grupo
    const [nuevaOpcion, setNuevaOpcion] = useState({});

    // Eliminar un producto: confirmación propia (Alert no sirve en web)
    const [productoAEliminar, setProductoAEliminar] = useState(null);
    const [borrando, setBorrando] = useState(false);
    const [errorBorrado, setErrorBorrado] = useState(null);

    // Categorías: renombrar, cambiar de impresora y eliminar
    const [catsVisible, setCatsVisible] = useState(false);
    const [edicionCat, setEdicionCat] = useState({}); // { [id]: { nombre, impresora } }
    const [guardandoCat, setGuardandoCat] = useState(null);
    const [errorCat, setErrorCat] = useState(null);
    const [avisoCat, setAvisoCat] = useState(null);
    // Eliminar una categoría: confirmación propia (Alert no dibuja en web)
    const [categoriaAEliminar, setCategoriaAEliminar] = useState(null);
    const [borrandoCat, setBorrandoCat] = useState(false);
    const [errorBorradoCat, setErrorBorradoCat] = useState(null);

    const cargar = async () => {
        try {
            const { data } = await api.get('/productos');
            setCategorias(data.categorias || []);
            setProductos(data.productos || []);
            setError(null);
            setCatActiva((actual) => (actual ?? data.categorias?.[0]?.id ?? null));
        } catch (e) {
            setError(mensajeError(e));
        } finally {
            setCargando(false);
        }
    };

    useEffect(() => {
        cargar();
    }, []);

    const visibles = useMemo(
        () => productos.filter((p) => p.categoria_id === catActiva),
        [productos, catActiva],
    );

    const abrirNuevo = () => {
        setErrorEditor(null);
        setEditor({
            ...vacio,
            categoriaId: catActiva,
            nuevaCategoria: '',
            impresora: 'bar',
        });
    };

    const abrirEditar = (p) => {
        setErrorEditor(null);
        setEditor({
            id: p.id,
            nombre: p.nombre,
            precio: String(p.precio_cop ?? ''),
            descripcion: p.descripcion ?? '',
            imagen: p.imagen ?? '',
            miniatura: '',
            fotoNueva: false,
            categoriaId: p.categoria_id,
            nuevaCategoria: '',
            impresora: p.impresora || 'bar',
            opciones: (p.opciones ?? []).map((g) => ({
                nombre: g.nombre,
                multiple: !!g.multiple,
                opciones: [...(g.opciones ?? [])],
            })),
            activo: !!p.activo,
            disponible: !!p.disponible,
        });
        setNuevaOpcion({});
    };

    const abrirGaleria = async () => {
        setGaleriaVisible(true);
        if (galeria?.imagenes) return;
        setGaleria({ cargando: true, imagenes: [] });
        try {
            const { data } = await api.get('/uploads/imagenes');
            setGaleria({ cargando: false, imagenes: data.imagenes || [] });
        } catch (e) {
            setGaleria({ cargando: false, imagenes: [], error: mensajeError(e) });
        }
    };

    // ─── Opciones y modificadores (grupos dinámicos) ────────
    const agregarGrupo = () => {
        setEditor((e) => ({
            ...e,
            opciones: [...(e.opciones ?? []), { nombre: '', multiple: false, opciones: [] }],
        }));
    };

    const quitarGrupo = (idx) => {
        setEditor((e) => ({ ...e, opciones: (e.opciones ?? []).filter((_, i) => i !== idx) }));
    };

    const cambiarGrupo = (idx, cambios) => {
        setEditor((e) => ({
            ...e,
            opciones: (e.opciones ?? []).map((g, i) => (i === idx ? { ...g, ...cambios } : g)),
        }));
    };

    const agregarOpcion = (idx) => {
        const texto = String(nuevaOpcion[idx] ?? '').trim();
        if (!texto) return;
        setEditor((e) => ({
            ...e,
            opciones: (e.opciones ?? []).map((g, i) => (
                i === idx && !g.opciones.includes(texto)
                    ? { ...g, opciones: [...g.opciones, texto] }
                    : g
            )),
        }));
        setNuevaOpcion((n) => ({ ...n, [idx]: '' }));
    };

    const quitarOpcion = (idx, opcion) => {
        setEditor((e) => ({
            ...e,
            opciones: (e.opciones ?? []).map((g, i) => (
                i === idx ? { ...g, opciones: g.opciones.filter((o) => o !== opcion) } : g
            )),
        }));
    };

    // Sube una foto elegida en el dispositivo al servidor y deja su ruta
    // en el campo de imagen.
    //
    // Se manda además la foto que el producto usa HOY: el servidor guarda la
    // nueva encima de esa misma (misma carpeta, mismo nombre), así subir otra
    // vez reemplaza la foto en vez de dejar una copia con marca de tiempo que
    // el menú publicado nunca tendría.
    const subirDesdeDispositivo = async () => {
        if (subiendoImagen) return;
        setErrorEditor(null);
        const elegida = await elegirImagenDelDispositivo();
        if (!elegida) return;                       // canceló
        if (elegida.error) {
            setErrorEditor(elegida.error);
            return;
        }
        setSubiendoImagen(true);
        try {
            const { data } = await api.post('/uploads/imagen', {
                nombre: editor?.nombre || elegida.nombre,
                imagen: editor?.imagen || '',
                datos: elegida.datos,
            });

            // La miniatura se arma con la foto que acaba de elegir el dueño
            // (la tenemos acá mismo, sin volver a bajarla del servidor).
            // Si el navegador no puede leerla, se manda vacía: mejor el ícono
            // que dejar publicada la foto anterior.
            const miniatura = await miniaturaDe(elegida.datos);
            setEditor((e) => ({ ...e, imagen: data.imagen, miniatura, fotoNueva: true }));
        } catch (e) {
            setErrorEditor(mensajeError(e, 'No se pudo subir la imagen'));
        } finally {
            setSubiendoImagen(false);
        }
    };

    const guardar = async () => {
        if (guardando || !editor) return;
        const nombre = editor.nombre.trim();
        if (nombre.length < 2) {
            setErrorEditor('Escribe el nombre del producto');
            return;
        }
        // El precio del menú está en PESOS y no lleva centavos: «26.000» y
        // «26000» son el mismo precio.
        const precioNum = Math.round(Number(String(editor.precio).replace(/\./g, '').replace(',', '.')));
        if (!Number.isFinite(precioNum) || precioNum < 0) {
            setErrorEditor('El precio debe ser un número en pesos (por ejemplo 26000)');
            return;
        }

        // Las opciones son opcionales, pero si hay un grupo empezado tiene
        // que quedar completo (el backend también lo valida).
        const opciones = editor.opciones ?? [];
        const incompleto = opciones.find((g) => !grupoValido(g));
        if (incompleto) {
            setErrorEditor(incompleto.nombre?.trim()
                ? `El grupo «${incompleto.nombre.trim()}» necesita al menos una opción`
                : 'Cada grupo de opciones necesita un nombre');
            return;
        }

        setGuardando(true);
        setErrorEditor(null);
        try {
            const base = {
                nombre,
                precio_cop: precioNum,
                descripcion: editor.descripcion.trim() || null,
                imagen: editor.imagen.trim() || null,
                // Miniatura de la foto para el menú de internet. Sólo se manda
                // cuando la foto cambió en esta edición: si el guardado no la
                // toca, el servidor conserva la que ya tenía.
                ...(editor.fotoNueva ? { imagen_min: editor.miniatura || null } : {}),
                // Grupos de opciones tal cual los ve el mesero al pedir
                opciones: opciones.map((g) => ({
                    nombre: g.nombre.trim(),
                    multiple: !!g.multiple,
                    opciones: g.opciones,
                })),
            };
            // Categoría nueva escrita a mano → el backend la crea sola
            if (editor.nuevaCategoria.trim()) {
                base.categoria_nombre = editor.nuevaCategoria.trim();
                base.impresora = editor.impresora;
            } else {
                base.categoria_id = editor.categoriaId;
            }

            if (editor.id) {
                await api.put(`/productos/${editor.id}`, {
                    ...base,
                    activo: editor.activo ? 1 : 0,
                    disponible: editor.disponible ? 1 : 0,
                });
            } else {
                await api.post('/productos', base);
            }
            setEditor(null);
            await cargar();
        } catch (e) {
            setErrorEditor(mensajeError(e));
        } finally {
            setGuardando(false);
        }
    };

    // ─── Eliminar productos ─────────────────────────────────
    // El borrado es real (fuera del menú de la tablet y del cliente). El
    // historial de cuentas no se toca: cada comanda guarda su nombre y su
    // precio.
    const pedirEliminar = (p) => {
        setErrorBorrado(null);
        setProductoAEliminar({ id: p.id, nombre: p.nombre });
    };

    const confirmarEliminar = async () => {
        if (borrando || !productoAEliminar) return;
        setBorrando(true);
        setErrorBorrado(null);
        try {
            await api.delete(`/productos/${productoAEliminar.id}`);
            setProductos((lista) => lista.filter((x) => x.id !== productoAEliminar.id));
            setProductoAEliminar(null);
            setEditor(null);
            await cargar();
        } catch (e) {
            setErrorBorrado(mensajeError(e, 'No se pudo eliminar el producto'));
        } finally {
            setBorrando(false);
        }
    };

    // ─── Categorías: renombrar / cambiar impresora ──────────
    const abrirCategorias = () => {
        setErrorCat(null);
        setAvisoCat(null);
        setEdicionCat(Object.fromEntries(
            categorias.map((c) => [c.id, { nombre: c.nombre, impresora: c.impresora || 'bar' }])
        ));
        setCatsVisible(true);
    };

    const cambiarCat = (id, cambios) => {
        setEdicionCat((prev) => ({ ...prev, [id]: { ...prev[id], ...cambios } }));
    };

    const guardarCategoria = async (c) => {
        if (guardandoCat) return;
        const ed = edicionCat[c.id] ?? { nombre: c.nombre, impresora: c.impresora || 'bar' };
        const nombre = String(ed.nombre ?? '').trim();
        if (nombre.length < 2) {
            setErrorCat('El nombre de la categoría necesita al menos 2 letras');
            return;
        }
        setGuardandoCat(c.id);
        setErrorCat(null);
        setAvisoCat(null);
        try {
            const { data } = await api.put(`/productos/categorias/${c.id}`, {
                nombre,
                impresora: ed.impresora || 'bar',
            });
            // El catálogo completo se recarga: los productos siguen colgando de
            // la misma categoría, sólo cambia el nombre que se muestra.
            await cargar();
            setAvisoCat(data?.mensaje || `Categoría «${nombre}» actualizada`);
        } catch (e) {
            setErrorCat(mensajeError(e, 'No se pudo actualizar la categoría'));
        } finally {
            setGuardandoCat(null);
        }
    };

    // El servidor sólo borra una categoría VACÍA (sus productos se quedarían
    // sin categoría y sin impresora). La tablet no lo intenta siquiera: el
    // botón está apagado mientras la categoría tenga productos.
    const confirmarEliminarCategoria = async () => {
        const objetivo = categoriaAEliminar;
        if (!objetivo || borrandoCat) return;
        setBorrandoCat(true);
        setErrorBorradoCat(null);
        try {
            const { data } = await api.delete(`/productos/categorias/${objetivo.id}`);
            setCategoriaAEliminar(null);
            setAvisoCat(data?.mensaje || `Categoría «${objetivo.nombre}» eliminada`);
            // Si se borró la que estaba abierta, la lista se pasa a la primera
            // que quede (o a ninguna, si ya no hay categorías).
            setCatActiva((actual) => (actual === objetivo.id ? null : actual));
            await cargar();
        } catch (e) {
            setErrorBorradoCat(mensajeError(e, 'No se pudo eliminar la categoría'));
        } finally {
            setBorrandoCat(false);
        }
    };

    const alternarDisponible = async (p) => {
        try {
            await api.put(`/productos/${p.id}`, { disponible: p.disponible ? 0 : 1 });
            setProductos((lista) => lista.map((x) => (
                x.id === p.id ? { ...x, disponible: x.disponible ? 0 : 1 } : x
            )));
        } catch (e) {
            Alert.alert('No se pudo cambiar', mensajeError(e));
        }
    };

    return (
        <View style={styles.fondo}>
            {/* Cabecera */}
            <View style={styles.cabecera}>
                <Pressable onPress={() => navigation.goBack()} style={styles.volver} accessibilityLabel="Volver">
                    <MaterialCommunityIcons name="arrow-left" size={28} color={COLOR.texto} />
                </Pressable>
                <View style={styles.cabeceraInfo}>
                    <Text style={styles.titulo}>Menú y Precios</Text>
                    <Text style={styles.subtitulo}>
                        {cargando ? 'Cargando…' : `${productos.length} productos · ${categorias.length} categorías`}
                    </Text>
                </View>
                <Pressable style={styles.botonCabecera} onPress={abrirCategorias} accessibilityLabel="Categorías del menú">
                    <MaterialCommunityIcons name="shape-outline" size={20} color={COLOR.marca} />
                    <Text style={styles.botonCabeceraTexto}>Categorías</Text>
                </Pressable>
                <Pressable style={styles.botonNuevo} onPress={abrirNuevo} accessibilityLabel="Agregar producto">
                    <MaterialCommunityIcons name="plus" size={20} color="#ffffff" />
                    <Text style={styles.botonNuevoTexto}>Agregar</Text>
                </Pressable>
            </View>

            {/* Categorías */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipsFila}>
                {categorias.map((c) => {
                    const activa = c.id === catActiva;
                    return (
                        <Pressable
                            key={c.id}
                            onPress={() => setCatActiva(c.id)}
                            style={[styles.chip, activa && styles.chipActiva]}
                        >
                            <Text style={[styles.chipTexto, activa && styles.chipTextoActivo]}>
                                {c.nombre} · {cuentaProductos(c)}
                            </Text>
                        </Pressable>
                    );
                })}
            </ScrollView>

            {/* Lista */}
            {cargando ? (
                <View style={styles.centro}>
                    <ActivityIndicator size="large" color={COLOR.marca} />
                </View>
            ) : error ? (
                <View style={styles.centro}>
                    <Text style={styles.error}>{error}</Text>
                </View>
            ) : (
                <ScrollView contentContainerStyle={styles.scroll}>
                    {visibles.length === 0 ? (
                        <Text style={styles.vacio}>Esta categoría todavía no tiene productos.</Text>
                    ) : (
                        visibles.map((p) => (
                            <Pressable key={p.id} style={styles.fila} onPress={() => abrirEditar(p)}>
                                {urlImagen(p.imagen) ? (
                                    // Completa ("contain"): la miniatura cuadrada recortaba
                                    // las fotos verticales y sólo se veía el centro.
                                    <Image source={{ uri: urlImagen(p.imagen) }} style={styles.miniatura} resizeMode="contain" />
                                ) : (
                                    <View style={[styles.miniatura, styles.miniaturaVacia]}>
                                        <MaterialCommunityIcons name="image-off-outline" size={22} color={COLOR.grisClaro} />
                                    </View>
                                )}
                                <View style={styles.filaInfo}>
                                    <Text style={styles.filaNombre} numberOfLines={1}>{p.nombre}</Text>
                                    <Text style={styles.filaPrecio}>
                                        {formatear(p.precio_cop, 'COP')}
                                        {p.precio_usd != null ? (
                                            <Text style={styles.filaPrecioUsd}>  ≈ {formatear(p.precio_usd, 'USD')}</Text>
                                        ) : null}
                                    </Text>
                                </View>
                                <Pressable
                                    style={styles.disponible}
                                    onPress={() => alternarDisponible(p)}
                                    accessibilityLabel={p.disponible ? 'Marcar no disponible' : 'Marcar disponible'}
                                >
                                    <MaterialCommunityIcons
                                        name={p.disponible ? 'eye-outline' : 'eye-off-outline'}
                                        size={20}
                                        color={p.disponible ? COLOR.marca : COLOR.grisClaro}
                                    />
                                </Pressable>
                                <Pressable
                                    style={styles.disponible}
                                    onPress={() => pedirEliminar(p)}
                                    accessibilityLabel={`Eliminar ${p.nombre}`}
                                >
                                    <MaterialCommunityIcons name="trash-can-outline" size={20} color={COLOR.rojoOscuro} />
                                </Pressable>
                                <MaterialCommunityIcons name="pencil" size={20} color={COLOR.gris} />
                            </Pressable>
                        ))
                    )}
                </ScrollView>
            )}

            {/* ─── Editor (crear / editar) ─── */}
            <Modal visible={!!editor} animationType="slide" transparent onRequestClose={() => setEditor(null)}>
                <View style={styles.overlay}>
                    <View style={styles.hoja}>
                        <View style={styles.hojaCabecera}>
                            <Text style={styles.hojaTitulo}>
                                {editor?.id ? 'Editar producto' : 'Nuevo producto'}
                            </Text>
                            <View style={styles.hojaCabeceraAcciones}>
                                {editor?.id ? (
                                    <Pressable
                                        style={styles.botonEliminarCabecera}
                                        onPress={() => pedirEliminar({ id: editor.id, nombre: editor.nombre })}
                                        accessibilityLabel="Eliminar producto"
                                    >
                                        <MaterialCommunityIcons name="trash-can-outline" size={18} color={COLOR.rojoOscuro} />
                                        <Text style={styles.botonEliminarTexto}>Eliminar</Text>
                                    </Pressable>
                                ) : null}
                                <Pressable onPress={() => setEditor(null)} accessibilityLabel="Cerrar">
                                    <MaterialCommunityIcons name="close" size={26} color={COLOR.gris} />
                                </Pressable>
                            </View>
                        </View>

                        <ScrollView contentContainerStyle={styles.hojaScroll} keyboardShouldPersistTaps="handled">
                            {editor && (
                                <>
                                    <Text style={styles.etiqueta}>Nombre</Text>
                                    <TextInput
                                        style={styles.input}
                                        value={editor.nombre}
                                        onChangeText={(t) => setEditor((e) => ({ ...e, nombre: t }))}
                                        placeholder="Ej. Margarita Maracuyá"
                                        placeholderTextColor={COLOR.grisClaro}
                                    />

                                    <Text style={styles.etiqueta}>Precio en pesos</Text>
                                    <TextInput
                                        style={styles.input}
                                        value={editor.precio}
                                        onChangeText={(t) => setEditor((e) => ({ ...e, precio: t }))}
                                        placeholder="26000"
                                        placeholderTextColor={COLOR.grisClaro}
                                        keyboardType="number-pad"
                                    />
                                    <Text style={styles.ayuda}>
                                        Se escribe en pesos y así queda en el menú: no se mueve
                                        cuando cambia la tasa del día.
                                    </Text>

                                    <Text style={styles.etiqueta}>Descripción (opcional)</Text>
                                    <TextInput
                                        style={styles.input}
                                        value={editor.descripcion}
                                        onChangeText={(t) => setEditor((e) => ({ ...e, descripcion: t }))}
                                        placeholder="Tequila, maracuyá y limón"
                                        placeholderTextColor={COLOR.grisClaro}
                                    />

                                    <Text style={styles.etiqueta}>Categoría</Text>
                                    <View style={styles.chipsWrap}>
                                        {categorias.map((c) => (
                                            <Pressable
                                                key={c.id}
                                                onPress={() => setEditor((e) => ({ ...e, categoriaId: c.id, nuevaCategoria: '' }))}
                                                style={[
                                                    styles.chip,
                                                    editor.categoriaId === c.id && !editor.nuevaCategoria && styles.chipActiva,
                                                ]}
                                            >
                                                <Text style={[
                                                    styles.chipTexto,
                                                    editor.categoriaId === c.id && !editor.nuevaCategoria && styles.chipTextoActivo,
                                                ]}>
                                                    {c.nombre}
                                                </Text>
                                            </Pressable>
                                        ))}
                                    </View>
                                    <TextInput
                                        style={styles.input}
                                        value={editor.nuevaCategoria}
                                        onChangeText={(t) => setEditor((e) => ({ ...e, nuevaCategoria: t }))}
                                        placeholder="…o escribe una categoría nueva"
                                        placeholderTextColor={COLOR.grisClaro}
                                    />
                                    {editor.nuevaCategoria.trim().length > 0 && (
                                        <View style={styles.chipsWrap}>
                                            {IMPRESORAS.map((imp) => (
                                                <Pressable
                                                    key={imp.valor}
                                                    onPress={() => setEditor((e) => ({ ...e, impresora: imp.valor }))}
                                                    style={[styles.chip, editor.impresora === imp.valor && styles.chipActiva]}
                                                >
                                                    <Text style={[
                                                        styles.chipTexto,
                                                        editor.impresora === imp.valor && styles.chipTextoActivo,
                                                    ]}>
                                                        Imprime en {imp.etiqueta}
                                                    </Text>
                                                </Pressable>
                                            ))}
                                        </View>
                                    )}

                                    <Text style={styles.etiqueta}>Imagen (ruta /uploads o URL)</Text>
                                    <View style={styles.imagenFila}>
                                        {urlImagen(editor.imagen) ? (
                                            <Image source={{ uri: urlImagen(editor.imagen) }} style={styles.miniatura} resizeMode="contain" />
                                        ) : (
                                            <View style={[styles.miniatura, styles.miniaturaVacia]}>
                                                <MaterialCommunityIcons name="image-outline" size={22} color={COLOR.grisClaro} />
                                            </View>
                                        )}
                                        <TextInput
                                            style={[styles.input, styles.inputImagen]}
                                            value={editor.imagen}
                                            onChangeText={(t) => setEditor((e) => ({ ...e, imagen: t }))}
                                            placeholder="/uploads/cocteles/…"
                                            placeholderTextColor={COLOR.grisClaro}
                                            autoCapitalize="none"
                                        />
                                    </View>
                                    <View style={styles.imagenBotones}>
                                        <Pressable style={styles.botonGaleria} onPress={abrirGaleria}>
                                            <MaterialCommunityIcons name="image-multiple-outline" size={18} color={COLOR.marca} />
                                            <Text style={styles.botonGaleriaTexto}>Ver fotos del servidor</Text>
                                        </Pressable>
                                        <Pressable
                                            style={[styles.botonGaleria, subiendoImagen && styles.botonOcupado]}
                                            onPress={subirDesdeDispositivo}
                                            disabled={subiendoImagen}
                                        >
                                            {subiendoImagen
                                                ? <ActivityIndicator size="small" color={COLOR.marca} />
                                                : <MaterialCommunityIcons name="upload-outline" size={18} color={COLOR.marca} />}
                                            <Text style={styles.botonGaleriaTexto}>
                                                {subiendoImagen ? 'Subiendo…' : 'Subir desde dispositivo'}
                                            </Text>
                                        </Pressable>
                                    </View>

                                    {editor.id && (
                                        <View style={styles.estadoFila}>
                                            <Pressable
                                                style={styles.estadoOpcion}
                                                onPress={() => setEditor((e) => ({ ...e, disponible: !e.disponible }))}
                                            >
                                                <MaterialCommunityIcons
                                                    name={editor.disponible ? 'checkbox-marked' : 'checkbox-blank-outline'}
                                                    size={22}
                                                    color={COLOR.marca}
                                                />
                                                <Text style={styles.estadoTexto}>Disponible en el menú</Text>
                                            </Pressable>
                                            <Pressable
                                                style={styles.estadoOpcion}
                                                onPress={() => setEditor((e) => ({ ...e, activo: !e.activo }))}
                                            >
                                                <MaterialCommunityIcons
                                                    name={editor.activo ? 'checkbox-marked' : 'checkbox-blank-outline'}
                                                    size={22}
                                                    color={COLOR.marca}
                                                />
                                                <Text style={styles.estadoTexto}>Activo</Text>
                                            </Pressable>
                                        </View>
                                    )}

                                    {/* ─── Opciones y modificadores (opcional) ─── */}
                                    <View style={styles.opcionesCabecera}>
                                        <Text style={[styles.etiqueta, styles.etiquetaSuelta]}>
                                            Opciones y modificadores (opcional)
                                        </Text>
                                        <Pressable style={styles.botonAgregarGrupo} onPress={agregarGrupo}>
                                            <MaterialCommunityIcons name="plus" size={16} color={COLOR.marca} />
                                            <Text style={styles.botonGaleriaTexto}>Grupo</Text>
                                        </Pressable>
                                    </View>
                                    <Text style={styles.ayuda}>
                                        El mesero elegirá estas opciones al pedir. Si no defines ninguna,
                                        se usan las del tipo de categoría.
                                    </Text>

                                    {(editor.opciones ?? []).map((g, idx) => (
                                        <View key={`grupo-${idx}`} style={styles.grupoEditor}>
                                            <View style={styles.grupoCabecera}>
                                                <TextInput
                                                    style={[styles.input, styles.grupoNombre]}
                                                    value={g.nombre}
                                                    onChangeText={(t) => cambiarGrupo(idx, { nombre: t })}
                                                    placeholder="Grupo (Ej. Sabor de la esencia)"
                                                    placeholderTextColor={COLOR.grisClaro}
                                                />
                                                <Pressable onPress={() => quitarGrupo(idx)} accessibilityLabel="Quitar grupo">
                                                    <MaterialCommunityIcons name="trash-can-outline" size={22} color={COLOR.rojoOscuro} />
                                                </Pressable>
                                            </View>

                                            <Pressable
                                                style={styles.multipleFila}
                                                onPress={() => cambiarGrupo(idx, { multiple: !g.multiple })}
                                            >
                                                <MaterialCommunityIcons
                                                    name={g.multiple ? 'checkbox-marked' : 'checkbox-blank-outline'}
                                                    size={20}
                                                    color={COLOR.marca}
                                                />
                                                <Text style={styles.estadoTexto}>Se pueden elegir varias</Text>
                                            </Pressable>

                                            <View style={styles.chipsWrap}>
                                                {g.opciones.map((o) => (
                                                    <Pressable key={o} style={styles.chipOpcion} onPress={() => quitarOpcion(idx, o)}>
                                                        <Text style={styles.chipOpcionTexto}>{o}</Text>
                                                        <MaterialCommunityIcons name="close" size={14} color={COLOR.textoSuave} />
                                                    </Pressable>
                                                ))}
                                            </View>

                                            <View style={styles.opcionFila}>
                                                <TextInput
                                                    style={[styles.input, styles.opcionInput]}
                                                    value={nuevaOpcion[idx] ?? ''}
                                                    onChangeText={(t) => setNuevaOpcion((n) => ({ ...n, [idx]: t }))}
                                                    placeholder="Nueva opción (Ej. Blueberry)"
                                                    placeholderTextColor={COLOR.grisClaro}
                                                    onSubmitEditing={() => agregarOpcion(idx)}
                                                    returnKeyType="done"
                                                />
                                                <Pressable
                                                    style={styles.botonAgregarOpcion}
                                                    onPress={() => agregarOpcion(idx)}
                                                    accessibilityLabel="Agregar opción"
                                                >
                                                    <MaterialCommunityIcons name="plus" size={20} color="#ffffff" />
                                                </Pressable>
                                            </View>
                                        </View>
                                    ))}

                                    {!(editor.opciones ?? []).length && (
                                        <Text style={styles.ayuda}>Todavía no hay grupos de opciones.</Text>
                                    )}

                                    {errorEditor && <Text style={styles.error}>{errorEditor}</Text>}
                                </>
                            )}
                        </ScrollView>

                        <View style={styles.hojaBotones}>
                            <Pressable style={[styles.boton, styles.botonSecundario]} onPress={() => setEditor(null)}>
                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                            </Pressable>
                            <Pressable
                                style={[styles.boton, styles.botonPrimario, guardando && styles.botonOcupado]}
                                onPress={guardar}
                                disabled={guardando}
                            >
                                {guardando
                                    ? <ActivityIndicator size="small" color="#ffffff" />
                                    : <MaterialCommunityIcons name="content-save" size={18} color="#ffffff" />}
                                <Text style={styles.botonPrimarioTexto}>{guardando ? 'Guardando…' : 'Guardar'}</Text>
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* ─── Galería de fotos del servidor ─── */}
            <Modal visible={galeriaVisible} animationType="slide" transparent onRequestClose={() => setGaleriaVisible(false)}>
                <View style={styles.overlay}>
                    <View style={styles.hoja}>
                        <View style={styles.hojaCabecera}>
                            <Text style={styles.hojaTitulo}>Fotos del servidor</Text>
                            <Pressable onPress={() => setGaleriaVisible(false)} accessibilityLabel="Cerrar">
                                <MaterialCommunityIcons name="close" size={26} color={COLOR.gris} />
                            </Pressable>
                        </View>
                        {galeria?.cargando ? (
                            <View style={styles.centro}><ActivityIndicator size="large" color={COLOR.marca} /></View>
                        ) : (
                            <ScrollView contentContainerStyle={styles.galeriaGrid}>
                                {(galeria?.imagenes || []).map((img) => (
                                    <Pressable
                                        key={img.imagen}
                                        style={styles.galeriaCelda}
                                        onPress={() => {
                                            setEditor((e) => ({ ...e, imagen: img.imagen, miniatura: '', fotoNueva: true }));
                                            setGaleriaVisible(false);
                                            // La foto de la galería vive en el servidor:
                                            // se comprime acá para que también se
                                            // vea en el menú de internet.
                                            miniaturaDe(urlImagen(img.imagen)).then((m) => {
                                                if (m) setEditor((e) => (e?.imagen === img.imagen ? { ...e, miniatura: m } : e));
                                            });
                                        }}
                                    >
                                        <Image source={{ uri: urlImagen(img.imagen) }} style={styles.galeriaFoto} resizeMode="contain" />
                                        <Text style={styles.galeriaNombre} numberOfLines={1}>{img.nombre}</Text>
                                    </Pressable>
                                ))}
                                {galeria?.error && <Text style={styles.error}>{galeria.error}</Text>}
                            </ScrollView>
                        )}
                    </View>
                </View>
            </Modal>

            {/* ─── Categorías: renombrar y cambiar la impresora ─── */}
            <Modal visible={catsVisible} animationType="slide" transparent onRequestClose={() => setCatsVisible(false)}>
                <View style={styles.overlay}>
                    <View style={styles.hoja}>
                        <View style={styles.hojaCabecera}>
                            <Text style={styles.hojaTitulo}>Categorías del menú</Text>
                            <Pressable onPress={() => setCatsVisible(false)} accessibilityLabel="Cerrar">
                                <MaterialCommunityIcons name="close" size={26} color={COLOR.gris} />
                            </Pressable>
                        </View>
                        <Text style={[styles.ayuda, styles.ayudaHoja]}>
                            Cambia el nombre con el que la categoría aparece en el menú de la
                            tablet y del cliente (y en qué impresora sale). Los productos no se
                            mueven de sitio. Una categoría sólo se puede eliminar cuando ya no
                            tiene productos.
                        </Text>
                        <ScrollView contentContainerStyle={styles.hojaScroll} keyboardShouldPersistTaps="handled">
                            {categorias.map((c) => {
                                const ed = edicionCat[c.id] ?? { nombre: c.nombre, impresora: c.impresora || 'bar' };
                                const impresoraActual = ed.impresora || 'bar';
                                const cambiada = ed.nombre.trim() !== c.nombre
                                    || impresoraActual !== (c.impresora || 'bar');
                                return (
                                    <View key={`cat-${c.id}`} style={styles.grupoEditor}>
                                        <View style={styles.grupoCabecera}>
                                            <TextInput
                                                style={[styles.input, styles.grupoNombre]}
                                                value={ed.nombre}
                                                onChangeText={(t) => cambiarCat(c.id, { nombre: t })}
                                                placeholder="Nombre de la categoría"
                                                placeholderTextColor={COLOR.grisClaro}
                                            />
                                            <Text style={styles.contadorCat}>
                                                {cuentaProductos(c)} prod.
                                            </Text>
                                            {/* Sólo se borra si está vacía: con productos el
                                                servidor lo rechaza (quedarían sin impresora). */}
                                            <Pressable
                                                style={[
                                                    styles.botonEliminarCat,
                                                    cuentaProductos(c) > 0 && styles.botonOcupado,
                                                ]}
                                                onPress={() => {
                                                    setErrorBorradoCat(null);
                                                    setCategoriaAEliminar(c);
                                                }}
                                                disabled={cuentaProductos(c) > 0}
                                                accessibilityLabel={
                                                    cuentaProductos(c) > 0
                                                        ? `No se puede eliminar «${c.nombre}»: tiene ${textoProductos(cuentaProductos(c))}`
                                                        : `Eliminar la categoría «${c.nombre}»`
                                                }
                                            >
                                                <MaterialCommunityIcons
                                                    name={cuentaProductos(c) > 0 ? 'lock-outline' : 'trash-can-outline'}
                                                    size={18}
                                                    color={cuentaProductos(c) > 0 ? COLOR.gris : COLOR.rojoOscuro}
                                                />
                                            </Pressable>
                                        </View>
                                        <View style={styles.chipsWrap}>
                                            {IMPRESORAS.map((imp) => (
                                                <Pressable
                                                    key={imp.valor}
                                                    onPress={() => cambiarCat(c.id, { impresora: imp.valor })}
                                                    style={[styles.chip, impresoraActual === imp.valor && styles.chipActiva]}
                                                >
                                                    <Text style={[
                                                        styles.chipTexto,
                                                        impresoraActual === imp.valor && styles.chipTextoActivo,
                                                    ]}>
                                                        {imp.etiqueta}
                                                    </Text>
                                                </Pressable>
                                            ))}
                                            <Pressable
                                                style={[styles.botonGaleria, (!cambiada || guardandoCat === c.id) && styles.botonOcupado]}
                                                onPress={() => guardarCategoria(c)}
                                                disabled={!cambiada || !!guardandoCat}
                                            >
                                                {guardandoCat === c.id
                                                    ? <ActivityIndicator size="small" color={COLOR.marca} />
                                                    : <MaterialCommunityIcons name="content-save" size={16} color={COLOR.marca} />}
                                                <Text style={styles.botonGaleriaTexto}>
                                                    {guardandoCat === c.id ? 'Guardando…' : 'Guardar'}
                                                </Text>
                                            </Pressable>
                                        </View>
                                    </View>
                                );
                            })}
                            {categorias.length === 0 && (
                                <Text style={styles.vacio}>Todavía no hay categorías.</Text>
                            )}
                            {avisoCat && <Text style={styles.avisoOk}>{avisoCat}</Text>}
                            {errorCat && <Text style={styles.error}>{errorCat}</Text>}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            {/* ─── Confirmar el borrado de la CATEGORÍA ─── */}
            <Modal
                visible={!!categoriaAEliminar}
                animationType="fade"
                transparent
                onRequestClose={() => { setCategoriaAEliminar(null); setErrorBorradoCat(null); }}
            >
                <View style={styles.overlayCentro}>
                    <View style={styles.dialogo}>
                        <MaterialCommunityIcons name="trash-can-outline" size={30} color={COLOR.rojoOscuro} />
                        <Text style={styles.dialogoTitulo}>
                            ¿Eliminar la categoría «{categoriaAEliminar?.nombre}»?
                        </Text>
                        <Text style={styles.dialogoTexto}>                                La categoría se quita del menú de la tablet y del del cliente. Está
                            vacía, así que no se borra ningún producto ni ninguna cuenta.
                        </Text>
                        {errorBorradoCat && <Text style={styles.error}>{errorBorradoCat}</Text>}
                        <View style={styles.dialogoBotones}>
                            <Pressable
                                style={[styles.boton, styles.botonSecundario]}
                                onPress={() => { setCategoriaAEliminar(null); setErrorBorradoCat(null); }}
                                disabled={borrandoCat}
                            >
                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                            </Pressable>
                            <Pressable
                                style={[styles.boton, styles.botonPeligro, borrandoCat && styles.botonOcupado]}
                                onPress={confirmarEliminarCategoria}
                                disabled={borrandoCat}
                            >
                                {borrandoCat
                                    ? <ActivityIndicator size="small" color="#ffffff" />
                                    : <MaterialCommunityIcons name="trash-can-outline" size={18} color="#ffffff" />}
                                <Text style={styles.botonPrimarioTexto}>
                                    {borrandoCat ? 'Eliminando…' : 'Sí, eliminar'}
                                </Text>
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* ─── Confirmar el borrado del PRODUCTO (Alert no dibuja en web) ─── */}
            <Modal
                visible={!!productoAEliminar}
                animationType="fade"
                transparent
                onRequestClose={() => setProductoAEliminar(null)}
            >
                <View style={styles.overlayCentro}>
                    <View style={styles.dialogo}>
                        <MaterialCommunityIcons name="trash-can-outline" size={30} color={COLOR.rojoOscuro} />
                        <Text style={styles.dialogoTitulo}>
                            ¿Eliminar «{productoAEliminar?.nombre}»?
                        </Text>
                        <Text style={styles.dialogoTexto}>
                            Se quita del menú de la tablet y del menú del cliente. Las cuentas
                            ya cobradas conservan su nombre y su precio en el historial.
                        </Text>
                        {errorBorrado && <Text style={styles.error}>{errorBorrado}</Text>}
                        <View style={styles.dialogoBotones}>
                            <Pressable
                                style={[styles.boton, styles.botonSecundario]}
                                onPress={() => { setProductoAEliminar(null); setErrorBorrado(null); }}
                                disabled={borrando}
                            >
                                <Text style={styles.botonSecundarioTexto}>Cancelar</Text>
                            </Pressable>
                            <Pressable
                                style={[styles.boton, styles.botonPeligro, borrando && styles.botonOcupado]}
                                onPress={confirmarEliminar}
                                disabled={borrando}
                            >
                                {borrando
                                    ? <ActivityIndicator size="small" color="#ffffff" />
                                    : <MaterialCommunityIcons name="trash-can-outline" size={18} color="#ffffff" />}
                                <Text style={styles.botonPrimarioTexto}>
                                    {borrando ? 'Eliminando…' : 'Eliminar'}
                                </Text>
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    fondo: { flex: 1, backgroundColor: COLOR.fondo },
    cabecera: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10,
    },
    volver: { padding: 8, backgroundColor: '#e2e8f0', borderRadius: 12 },
    cabeceraInfo: { flex: 1 },
    titulo: { fontSize: 24, fontWeight: '900', fontFamily: FUENTE.black, color: COLOR.texto },
    subtitulo: { fontSize: 13, fontFamily: FUENTE.medium, color: COLOR.gris },
    botonNuevo: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: COLOR.marca, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
    },
    botonNuevoTexto: { color: '#ffffff', fontFamily: FUENTE.bold, fontWeight: '700' },
    botonCabecera: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: COLOR.marcaSuave, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12,
    },
    botonCabeceraTexto: { color: COLOR.marca, fontFamily: FUENTE.bold, fontWeight: '700', fontSize: 13 },

    chipsFila: { flexGrow: 0, maxHeight: 52 },
    chips: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
    chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
    chip: {
        paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
        backgroundColor: '#e2e8f0',
    },
    chipActiva: { backgroundColor: COLOR.marca },
    chipTexto: { fontFamily: FUENTE.semibold, fontWeight: '600', color: COLOR.textoSuave, fontSize: 13 },
    chipTextoActivo: { color: '#ffffff' },

    scroll: { padding: 16, paddingBottom: 120, gap: 10 },
    centro: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    vacio: { textAlign: 'center', color: COLOR.gris, fontFamily: FUENTE.medium, marginTop: 40 },
    error: { color: COLOR.rojoOscuro, fontFamily: FUENTE.semibold, fontWeight: '600', marginTop: 10 },
    avisoOk: { color: COLOR.marca, fontFamily: FUENTE.semibold, fontWeight: '600', marginTop: 10 },

    fila: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: '#ffffff', borderRadius: 14, padding: 10,
        borderWidth: 1, borderColor: COLOR.borde,
    },
    miniatura: { width: 56, height: 56, borderRadius: 10, backgroundColor: '#f1f5f9' },
    miniaturaVacia: { alignItems: 'center', justifyContent: 'center' },
    filaInfo: { flex: 1 },
    filaNombre: { fontSize: 16, fontFamily: FUENTE.bold, fontWeight: '700', color: COLOR.texto },
    filaPrecio: { fontSize: 14, fontFamily: FUENTE.semibold, fontWeight: '600', color: COLOR.marca },
    filaPrecioUsd: { fontSize: 12, fontFamily: FUENTE.medium, color: COLOR.gris },
    disponible: { padding: 8 },

    overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
    overlayCentro: {
        flex: 1, backgroundColor: 'rgba(15,23,42,0.55)',
        alignItems: 'center', justifyContent: 'center', padding: 24,
    },
    dialogo: {
        width: '100%', maxWidth: 460, backgroundColor: '#ffffff', borderRadius: 20,
        padding: 22, gap: 10, alignItems: 'center',
    },
    dialogoTitulo: {
        fontSize: 19, fontFamily: FUENTE.extrabold, fontWeight: '800',
        color: COLOR.texto, textAlign: 'center',
    },
    dialogoTexto: {
        fontFamily: FUENTE.medium, fontSize: 13, color: COLOR.gris,
        textAlign: 'center', lineHeight: 19,
    },
    dialogoBotones: { flexDirection: 'row', gap: 12, marginTop: 6, alignSelf: 'stretch' },
    hoja: {
        backgroundColor: '#ffffff', borderTopLeftRadius: 22, borderTopRightRadius: 22,
        maxHeight: '92%', paddingTop: 14,
    },
    hojaCabecera: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingBottom: 10,
    },
    hojaCabeceraAcciones: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    botonEliminarCabecera: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10,
        backgroundColor: COLOR.rojoSuave,
    },
    botonEliminarTexto: { color: COLOR.rojoOscuro, fontFamily: FUENTE.bold, fontWeight: '700', fontSize: 13 },
    ayudaHoja: { paddingHorizontal: 20, marginTop: 0, marginBottom: 4 },
    contadorCat: { fontFamily: FUENTE.medium, fontSize: 12, color: COLOR.gris },
    // Basurero de la categoría: sólo se activa cuando ya no tiene productos
    botonEliminarCat: {
        width: 38, height: 38, borderRadius: 10,
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca',
    },
    hojaTitulo: { fontSize: 20, fontFamily: FUENTE.extrabold, fontWeight: '800', color: COLOR.texto },
    hojaScroll: { paddingHorizontal: 20, paddingBottom: 20 },
    etiqueta: {
        fontSize: 13, fontFamily: FUENTE.semibold, fontWeight: '600',
        color: COLOR.gris, marginTop: 12, marginBottom: 6,
    },
    input: {
        backgroundColor: '#f1f5f9', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
        fontFamily: FUENTE.medium, fontSize: 16, color: COLOR.texto,
    },
    inputImagen: { flex: 1 },
    imagenFila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    botonGaleria: {
        flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10,
        alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8,
        borderRadius: 10, backgroundColor: COLOR.marcaSuave,
    },
    botonGaleriaTexto: { fontFamily: FUENTE.semibold, fontWeight: '600', color: COLOR.marca },
    imagenBotones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },

    opcionesCabecera: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        marginTop: 14,
    },
    etiquetaSuelta: { marginTop: 0 },
    botonAgregarGrupo: {
        flexDirection: 'row', alignItems: 'center', gap: 4,
        paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10,
        backgroundColor: COLOR.marcaSuave,
    },
    ayuda: { fontFamily: FUENTE.medium, fontSize: 12, color: COLOR.gris, marginTop: 4 },
    grupoEditor: {
        marginTop: 12, padding: 12, borderRadius: 14,
        backgroundColor: '#f8fafc', borderWidth: 1, borderColor: COLOR.borde, gap: 8,
    },
    grupoCabecera: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    grupoNombre: { flex: 1 },
    multipleFila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    chipOpcion: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16,
        backgroundColor: '#e2e8f0',
    },
    chipOpcionTexto: { fontFamily: FUENTE.semibold, fontWeight: '600', color: COLOR.texto, fontSize: 13 },
    opcionFila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    opcionInput: { flex: 1 },
    botonAgregarOpcion: {
        width: 44, height: 44, borderRadius: 12, backgroundColor: COLOR.marca,
        alignItems: 'center', justifyContent: 'center',
    },
    estadoFila: { flexDirection: 'row', gap: 20, marginTop: 16, flexWrap: 'wrap' },
    estadoOpcion: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    estadoTexto: { fontFamily: FUENTE.medium, color: COLOR.textoSuave },

    hojaBotones: {
        flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingVertical: 14,
        borderTopWidth: 1, borderTopColor: COLOR.borde,
    },
    boton: {
        flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: 8, height: 52, borderRadius: 14,
    },
    botonPrimario: { backgroundColor: COLOR.marca },
    botonPrimarioTexto: { color: '#ffffff', fontFamily: FUENTE.bold, fontWeight: '700', fontSize: 16 },
    botonSecundario: { backgroundColor: '#e2e8f0' },
    botonPeligro: { backgroundColor: COLOR.rojoOscuro },
    botonSecundarioTexto: { color: COLOR.textoSuave, fontFamily: FUENTE.bold, fontWeight: '700', fontSize: 16 },
    botonOcupado: { opacity: 0.7 },

    galeriaGrid: {
        flexDirection: 'row', flexWrap: 'wrap', gap: 10,
        paddingHorizontal: 20, paddingBottom: 30,
    },
    galeriaCelda: { width: 104 },
    galeriaFoto: { width: 104, height: 104, borderRadius: 12, backgroundColor: '#f1f5f9' },
    galeriaNombre: { fontSize: 11, fontFamily: FUENTE.medium, color: COLOR.gris, marginTop: 4 },
});
