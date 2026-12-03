// ============================================================
//  screens/ConfigScreen.js — Configuración de colores de mesas
// ============================================================
import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, TextInput, ActivityIndicator, Alert } from 'react-native';
import { StyleSheet } from '../estilos';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { api, mensajeError } from '../services/api';
import { autoDescubrir, cancelarDescubrimiento, guardarIp, olvidarIpsGuardadas, urlApiDesdeIp, diagnosticoRed } from '../services/serverDiscovery';
import { setApiUrl, PIN_DESARROLLADOR } from '../config';
import printerManager from '../services/bluetooth';
import { useAuthStore } from '../store/useAuthStore';
import { useAppStore } from '../store/useAppStore';
import { usePrinterStore } from '../store/usePrinterStore';
import { useImpresorasStore } from '../store/useImpresorasStore';
import { useColaImpresionStore } from '../store/useColaImpresionStore';
import ImpresoraService from '../services/impresoraService';
import { useServerStore } from '../store/useServerStore';
import { useOfflineStore } from '../store/useOfflineStore';
import { resumenCola, vaciarCola } from '../services/offline';
import { normalizarDireccionMenu, enlaceQrDeMesa, PUERTO_MENU_LOCAL } from '../utils/enlaceQr.mjs';
import { necesitaMiniatura, esMiniatura } from '../utils/miniatura.mjs';
import { esDispositivoUsb, detalleDispositivo, mensajeBusqueda } from '../utils/impresoraUsb.mjs';
import {
    AREAS,
    ETIQUETAS_AREA,
    filasVinculacion,
    macDeDispositivo,
    resumenColaImpresion,
} from '../utils/colaImpresion.mjs';
import { OPCIONES_ANCHO_PAPEL } from '../utils/documentoTicket.mjs';
import { miniaturaDe } from '../services/miniaturas';
import { getApiOrigen } from '../config';
import { formatear } from '../utils/moneda';
import NavBar, { ANCHO_NAV } from '../components/NavBar';
import ColorPicker from '../components/ColorPicker';
import UserAvatar from '../components/UserAvatar';
import TicketPreviewModal from '../components/TicketPreviewModal';
import { FUENTE, COLOR } from '../theme';

// Ruta del servidor ('/uploads/…') → URL absoluta. La usa el compresor de
// fotos: el canvas necesita una dirección real para leer la imagen.
const urlFoto = (ruta) => {
    const texto = String(ruta ?? '').trim();
    if (!texto) return '';
    return /^https?:/i.test(texto) ? texto : `${getApiOrigen()}${texto}`;
};

const ESTADOS_MESA = [
    { clave: 'libre', label: 'Libre', icon: 'check-circle' },
    { clave: 'ocupada', label: 'Ocupada', icon: 'clock-outline' },
    { clave: 'reservada', label: 'Reservada', icon: 'calendar-check' },
    { clave: 'inactiva', label: 'Inactiva', icon: 'minus-circle' },
];

// "2026-09-13T19:51:06.009Z" → "13/09/2026 15:51" en la hora de la tablet.
// (El servidor publica los instantes en UTC; `fechaLegible` los cortaría
// tal cual y el dueño vería una hora que no es la suya.)
function momento(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    try {
        return d.toLocaleString('es-VE', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit',
        });
    } catch {
        return d.toISOString().slice(0, 16).replace('T', ' ');
    }
}

// «3.400» / «3400» / «3.412,5» → número. Los separadores de miles se
// quitan: en pesos «3.400» son tres mil cuatrocientos (no 3,4).
function aNumero(texto) {
    const limpio = String(texto ?? '').trim().replace(/\s/g, '');
    if (!limpio) return NaN;
    if (/^\d{1,3}([.,]\d{3})+$/.test(limpio)) return Number(limpio.replace(/[.,]/g, ''));
    return Number(limpio.replace(',', '.'));
}

// Dólares de referencia con la precisión real del precio guardado: 16.000
// pesos a 3.100 son 5,1613 US$ (no 5,16), y de ahí salen los 17.548 que se
// cobran al recalcular a 3.400. Así la cuenta de la pantalla cuadra.
function dolaresReferencia(valor) {
    const n = Number(valor);
    if (!Number.isFinite(n)) return '—';
    return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

// Tasa con separador de miles (3.100), como se escribe en Venezuela.
function tasaTexto(valor) {
    const n = Number(valor);
    return Number.isFinite(n) ? n.toLocaleString('es-VE') : '—';
}

// Monedas editables de la tasa de cambio (USD es la base y no se edita)
const MONEDAS_TASA = [
    { moneda: 'USD', label: 'Dólar (base)', editable: false },
    { moneda: 'COP', label: 'Peso colombiano', editable: true },
    { moneda: 'VES', label: 'Bolívar', editable: true },
];

// ─── Categorías de la configuración ───────────────────────────
// La pantalla abre en un índice (una fila por categoría) y al entrar sólo
// se dibujan las secciones de esa categoría. Antes era una lista larga de
// diez bloques y había que recorrerla para encontrar cualquier ajuste.
// `secciones` son los ids de los bloques de abajo (los envoltorios
// `mostrar('id')` del render).
const CATEGORIAS = [
    {
        clave: 'apariencia',
        nombre: 'Apariencia',
        detalle: 'Tema claro u oscuro de la tablet',
        icono: 'theme-light-dark',
        secciones: ['apariencia'],
    },
    {
        clave: 'mesas',
        nombre: 'Mesas',
        detalle: 'Colores de cada estado del salón',
        icono: 'table-chair',
        secciones: ['mesas'],
    },
    {
        clave: 'cobro',
        nombre: 'Cobro y monedas',
        detalle: 'Tasa del día y moneda de trabajo',
        icono: 'cash-multiple',
        secciones: ['tasa'],
    },
    {
        clave: 'menu',
        nombre: 'Menú y precios',
        detalle: 'Productos, precios y QR del cliente',
        icono: 'silverware-fork-knife',
        secciones: ['menuProductos', 'menuPublico', 'qrCliente'],
    },
    {
        clave: 'impresion',
        nombre: 'Impresión',
        detalle: 'Impresoras térmicas y tickets',
        icono: 'printer',
        secciones: ['impresoras'],
    },
    {
        clave: 'seguridad',
        nombre: 'Seguridad',
        detalle: 'PIN del dueño y accesos',
        icono: 'shield-lock-outline',
        secciones: ['seguridad'],
    },
    {
        // El bloque del servidor vive junto al acceso de desarrollador: es
        // la llave que lo desbloquea, así que juntos nunca queda una
        // categoría vacía (y se encuentra todo en el mismo sitio).
        clave: 'sistema',
        nombre: 'Sistema y red',
        detalle: 'Servidor del local y herramientas de soporte',
        icono: 'server-network',
        secciones: ['desarrollador', 'conexion'],
    },
];

// Temas de la interfaz. Las muestras son colores LITERALES a propósito:
// son la vista previa del tema, no deben seguir al tema activo.
const TEMAS = [
    {
        clave: 'claro',
        nombre: 'Claro',
        detalle: 'Fondo claro y tarjetas blancas',
        icono: 'white-balance-sunny',
        muestra: ['#ffffff', '#f1f5f9', '#c99b2e'],
    },
    {
        clave: 'oscuro',
        nombre: 'Oscuro',
        detalle: 'Menos brillo, ideal de noche',
        icono: 'weather-night',
        muestra: ['#1a1a1d', '#0e0e10', '#e6c261'],
    },
];

export default function ConfigScreen({ navigation }) {
    const { usuario, logout } = useAuthStore();
    const {
        coloresMesas, setColorEstado, resetColores, setTasas,
        qrHost, qrPuerto, setQrHost, setQrPuerto,
        menuUrlPublica, setMenuUrlPublica,
        tema, setTema,
    } = useAppStore();
    // Categoría de ajustes abierta (null = el índice de categorías).
    const [categoria, setCategoria] = useState(null);
    const [qrHostInput, setQrHostInput] = useState('');
    const [qrPuertoInput, setQrPuertoInput] = useState('');
    // URL pública del menú (Firebase Hosting): vive en el SERVIDOR, no en la
    // tablet, para que todas las tablets impriman el mismo QR.
    const [menuPublicoInput, setMenuPublicoInput] = useState('');
    const [guardandoMenu, setGuardandoMenu] = useState(false);
    // Resultado de guardar la dirección del QR. Se pinta EN PANTALLA además
    // del Alert: en la versión web (react-native-web) `Alert.alert` no hace
    // nada, así que un aviso solo-alert sería un botón que no responde.
    const [avisoQr, setAvisoQr] = useState(null); // { tipo: 'ok' | 'error', texto }

    // ─── Fotos del menú del QR ───────────────────────────────
    // El sitio publicado no puede recibir las fotos que se suben en el local:
    // eso exige recompilar y publicar desde una computadora que tenga esas
    // fotos. Este botón comprime las que falten y las publica en el menú del
    // cliente, así el comensal las ve en segundos, igual que un precio.
    const [publicandoFotos, setPublicandoFotos] = useState(false);
    const [progresoFotos, setProgresoFotos] = useState(null);   // { hechas, total, nombre }
    const [avisoFotos, setAvisoFotos] = useState(null);         // { tipo: 'ok' | 'error', texto }

    const avisarQr = (tipo, texto) => {
        setAvisoQr({ tipo, texto });
        Alert.alert(tipo === 'ok' ? 'Guardado' : 'Dirección no válida', texto);
    };

    // Inicializar los inputs con los valores guardados
    useEffect(() => {
        setQrHostInput(qrHost || '');
        setQrPuertoInput(String(qrPuerto || 8092));
    }, []);

    // El menú público lo publica el servidor: se lee al abrir Configuración
    // (y se avisa si no se puede leer, en vez de dejar la sección muda).
    useEffect(() => {
        let vivo = true;
        api.get('/config/menu')
            .then(({ data }) => {
                if (!vivo) return;
                setMenuPublicoInput(data?.menu_url || '');
                setMenuUrlPublica(data?.menu_url || '');
            })
            .catch(() => { /* sin servidor: se sigue con la URL guardada */ });
        return () => { vivo = false; };
    }, [setMenuUrlPublica]);

    const guardarMenuPublico = async () => {
        if (guardandoMenu) return;

        // La dirección pública es una URL de internet (Firebase/túnel): se
        // admite escrita como dominio pelado (`ibiza-menu.web.app`) y se
        // normaliza a https. Una IP de la red local va en el campo de abajo.
        const interpretada = normalizarDireccionMenu(menuPublicoInput);
        if (!interpretada.ok) return avisarQr('error', interpretada.error);
        if (interpretada.tipo === 'local') {
            return avisarQr(
                'error',
                'Esa es una dirección de la red del restaurante: escríbela en '
                + '«Menú en la red local». Aquí va la del menú publicado en internet.'
            );
        }

        setGuardandoMenu(true);
        try {
            const { data } = await api.put('/config/menu', { menu_url: interpretada.valor });
            setMenuUrlPublica(data.menu_url || '');
            setMenuPublicoInput(data.menu_url || '');
            avisarQr('ok', `${data.mensaje}: ${data.menu_url || 'IP local'}`);
        } catch (e) {
            avisarQr('error', mensajeError(e));
        } finally {
            setGuardandoMenu(false);
        }
    };

    // Guarda la dirección de la red local (IP o URL). Valida antes de guardar:
    // así un dedazo no deja los QR apuntando a la nada.
    const guardarDireccionLocal = () => {
        const interpretada = normalizarDireccionMenu(qrHostInput);
        if (!interpretada.ok) return avisarQr('error', interpretada.error);

        setQrHost(interpretada.valor);
        setQrPuerto(interpretada.puerto || Number(qrPuertoInput) || PUERTO_MENU_LOCAL);
        avisarQr(
            'ok',
            interpretada.tipo === 'url'
                ? `Los QR usarán ${interpretada.valor} (sin puerto)`
                : `Los QR usarán ${interpretada.valor}:${interpretada.puerto || Number(qrPuertoInput) || PUERTO_MENU_LOCAL}`
        );
    };

    // Misma función que imprime los QR (utils/enlaceQr.mjs): la vista previa
    // no puede mentir.
    const enlacePreview = enlaceQrDeMesa({ numero: 1 }, {
        menuUrlPublica: menuPublicoInput,
        qrHost: qrHostInput,
        qrPuerto: Number(qrPuertoInput) || PUERTO_MENU_LOCAL,
        hostLocal: '',
    }) || `http://${qrHostInput.trim() || '<IP-del-servidor>'}:${qrPuertoInput || PUERTO_MENU_LOCAL}/?mesa=1`;
    const esAdmin = usuario?.rol === 'admin';

    // ─── Menú público (Cloud Firestore) ───────────────────────
    // El menú que abre el comensal con el QR NO se lee del servidor: vive
    // publicado en Firestore, y lo publica ESTE servidor cada vez que se
    // toca un producto o un precio. Si una escritura falla (sin internet,
    // permisos), el precio del menú público se queda en el anterior: la
    // tablet muestra el nuevo y el cliente el viejo. Aquí se ve el estado y
    // se puede forzar una publicación completa.
    const [firestore, setFirestore] = useState(null);
    const [firestoreCargando, setFirestoreCargando] = useState(false);
    const [firestorePublicando, setFirestorePublicando] = useState(false);
    const [avisoFirestore, setAvisoFirestore] = useState(null);

    const cargarFirestore = async () => {
        setFirestoreCargando(true);
        try {
            const { data } = await api.get('/config/firestore');
            setFirestore(data);
            setAvisoFirestore(null);
        } catch (e) {
            setFirestore(null);
            setAvisoFirestore({
                tipo: 'error',
                texto: mensajeError(e, 'No se pudo leer el estado del menú público'),
            });
        } finally {
            setFirestoreCargando(false);
        }
    };

    const publicarMenuPublico = async () => {
        if (firestorePublicando) return;
        setFirestorePublicando(true);
        try {
            const { data } = await api.post('/config/firestore/publicar', {});
            setAvisoFirestore({ tipo: 'ok', texto: data?.mensaje || 'Menú publicado' });
            Alert.alert('Menú publicado', data?.mensaje || 'El menú del cliente ya está al día.');
            await cargarFirestore();
        } catch (e) {
            setAvisoFirestore({
                tipo: 'error',
                texto: mensajeError(e, 'No se pudo publicar el menú del cliente'),
            });
        } finally {
            setFirestorePublicando(false);
        }
    };

    // Conectar el servidor con el menú público: el servidor consigue (o crea)
    // su cuenta de escritura en Firebase y la guarda en su configuración.
    // Es el arreglo de «Missing or insufficient permissions», que hasta ahora
    // obligaba a tocar el servidor a mano: sin credencial, cada precio que se
    // guarda en la tablet se queda en reintento y el menú del cliente sigue
    // mostrando los precios viejos.
    const conectarMenuPublico = async () => {
        if (firestorePublicando) return;
        setFirestorePublicando(true);
        try {
            const { data } = await api.post('/config/firestore/conectar', {});
            setAvisoFirestore({ tipo: 'ok', texto: data?.mensaje || 'Menú público conectado' });
            Alert.alert('Menú público conectado', data?.mensaje || 'El servidor ya puede publicar los precios.');
            await cargarFirestore();
        } catch (e) {
            setAvisoFirestore({
                tipo: 'error',
                texto: mensajeError(e, 'No se pudo conectar el menú público'),
            });
        } finally {
            setFirestorePublicando(false);
        }
    };

    // ─── Publicar las fotos del menú (miniaturas) ────────────
    // Recorre el catálogo, comprime cada foto que todavía no viajó al menú
    // del cliente y la publica. Es la única parte del menú que no se
    // actualizaba sola: los precios van por Firestore al instante, pero las
    // fotos vivían dentro del sitio publicado, y una foto subida en el local
    // no puede entrar ahí sin volver a publicar el sitio.
    const publicarFotos = async () => {
        if (publicandoFotos) return;
        setPublicandoFotos(true);
        setAvisoFotos(null);
        setProgresoFotos(null);
        try {
            const { data } = await api.get('/productos');
            const pendientes = (data.productos ?? []).filter(necesitaMiniatura);

            if (!pendientes.length) {
                setAvisoFotos({ tipo: 'ok', texto: 'Todas las fotos del menú ya están publicadas.' });
                return;
            }

            const fallidas = [];
            let publicadas = 0;

            for (let i = 0; i < pendientes.length; i += 1) {
                const producto = pendientes[i];
                setProgresoFotos({ hechas: i, total: pendientes.length, nombre: producto.nombre });
                // Deja pintar el progreso: sin esta pausa la pantalla se
                // quedaría congelada hasta la última foto.
                await new Promise((r) => setTimeout(r, 0));

                const miniatura = await miniaturaDe(urlFoto(producto.imagen));
                if (!miniatura) {
                    fallidas.push(producto.nombre);
                    continue;
                }

                const res = await api.put(`/productos/${producto.id}`, { imagen_min: miniatura });
                // El servidor viejo ignora el campo y responde «guardado»: hay
                // que mirar la respuesta para no dar por bueno algo que no pasó.
                if (!esMiniatura(res?.data?.producto?.imagen_min)) {
                    setAvisoFotos({
                        tipo: 'error',
                        texto: 'El servidor del local es una versión anterior y no guarda las fotos del menú. '
                            + 'Instala el instalador nuevo en la computadora del restaurante y vuelve a intentar.',
                    });
                    return;
                }
                publicadas += 1;
            }

            setAvisoFotos({
                tipo: fallidas.length ? 'error' : 'ok',
                texto: fallidas.length
                    ? `${publicadas} foto(s) publicada(s). No se pudieron leer: ${fallidas.slice(0, 3).join(', ')}`
                        + (fallidas.length > 3 ? ` y ${fallidas.length - 3} más` : '')
                    : `${publicadas} foto(s) publicada(s): el menú del QR ya las muestra.`,
            });
        } catch (e) {
            setAvisoFotos({
                tipo: 'error',
                texto: mensajeError(e, 'No se pudieron publicar las fotos'),
            });
        } finally {
            setProgresoFotos(null);
            setPublicandoFotos(false);
        }
    };

    // Se consulta al abrir Configuración (sólo el admin puede verlo).
    useEffect(() => {
        if (!esAdmin) return;
        cargarFirestore();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [esAdmin]);

    const [colorPickerVisible, setColorPickerVisible] = useState(false);
    const [colorPickerConfig, setColorPickerConfig] = useState({ estado: null, tipo: null });

    // Tasa de cambio del día
    const [tasas, setTasasState] = useState([]);
    const [tasasCargando, setTasasCargando] = useState(true);
    const [tasasError, setTasasError] = useState(null);
    const [editandoTasa, setEditandoTasa] = useState({});
    const [guardandoTasa, setGuardandoTasa] = useState(null);
    const [mensajeTasa, setMensajeTasa] = useState(null);

    // ─── Historial de precios de venta ───────────────────────
    // Cada precio se guarda en pesos Y en dólares (con la tasa de ese día).
    // Si la tasa cambia, el dólar se conserva y el peso se recalcula desde
    // ese historial: aquí se dispara el recálculo y el resultado se pinta
    // EN PANTALLA, producto por producto, para poder revisarlo.
    const [tasaNuevaInput, setTasaNuevaInput] = useState('');
    const [recalculando, setRecalculando] = useState(false);
    const [resultadoRecalculo, setResultadoRecalculo] = useState(null); // { resumen, cambios }
    const [historialPrecios, setHistorialPrecios] = useState(null);     // filas del historial
    const [cargandoHistorial, setCargandoHistorial] = useState(false);
    const [mensajeHistorial, setMensajeHistorial] = useState(null);     // { tipo, texto }

    // Servidor / conexión (offline, hotspot)
    const estadoServidor = useServerStore((s) => s.estado);
    const modoLocal = useServerStore((s) => s.modoLocal);
    const ipServidor = useServerStore((s) => s.ip);
    const pendientes = useOfflineStore((s) => s.pendientes);
    const sincronizandoCola = useOfflineStore((s) => s.sincronizando);
    const [ipManual, setIpManual] = useState('');
    const [buscando, setBuscando] = useState(false);
    const [subredActual, setSubredActual] = useState('');
    const [probados, setProbados] = useState(0);
    const [totalProbe, setTotalProbe] = useState(0);

    // Diagnóstico de red: qué IP y subred ve la propia tablet.
    const [red, setRed] = useState({
        nativo: false,
        error: null,
        ips: [],
        ipsActivas: [],
        subredesActivas: [],
        subredesNativas: [],
        subredes: [],
        ipWebRtc: null,
        host: null,
        guardadas: [],
        apiActual: null,
        ultimoIntento: null,
    });
    const [redCargando, setRedCargando] = useState(true);

    // Modo desarrollador: la sección «Servidor / Conexión» (estado, diagnóstico
    // de red, IP manual y búsqueda del servidor) queda oculta para el admin y
    // los meseros; sólo se muestra al escribir el PIN de desarrollador.
    const [accesoDev, setAccesoDev] = useState(false);
    const [pinDevEscrito, setPinDevEscrito] = useState('');
    const [errorPinDev, setErrorPinDev] = useState(null);

    const activarModoDesarrollador = () => {
        if (String(pinDevEscrito).trim() === String(PIN_DESARROLLADOR)) {
            setAccesoDev(true);
            setPinDevEscrito('');
            setErrorPinDev(null);
        } else {
            setErrorPinDev('PIN de desarrollador incorrecto');
        }
    };

    // Gestión de impresoras térmicas (Bluetooth de la tablet + USB de la
    // computadora del servidor)
    const { dispositivo, conectado, anchoPapel, setAnchoPapel } = usePrinterStore();
    // Impresora asignada a cada área (BARRA / PARRILLA) con su MAC, y el
    // estado de la cola de impresión en segundo plano.
    const { areas: areasImpresora, asignar: asignarArea, quitar: quitarArea } = useImpresorasStore();
    const { pendientes: colaPendientes, procesando: colaProcesando, ultimo: colaUltimo } = useColaImpresionStore();
    const [escaneandoBt, setEscaneandoBt] = useState(false);
    const [dispositivos, setDispositivos] = useState([]);
    const [probandoImpresoraBt, setProbandoImpresoraBt] = useState(false);
    // Avisos de la impresora en línea: en la versión web `Alert.alert` no
    // dibuja nada, así que los mensajes se muestran dentro de la sección.
    const [mensajeImpresora, setMensajeImpresora] = useState(null); // { tipo, texto }
    // Ticket en pantalla cuando no hay impresora física
    const [ticketPreview, setTicketPreview] = useState(null);

    const tasaDeMoneda = (moneda) => {
        const t = tasas.find((x) => x.moneda === moneda);
        return t ? t.tasa : null;
    };

    const cargarTasas = () => {
        api.get('/tasas')
            .then(({ data }) => {
                setTasasState(data.tasas || []);
                setTasas(data.tasas || []);
                setTasasError(null);
            })
            .catch((e) => setTasasError(mensajeError(e)))
            .finally(() => setTasasCargando(false));
    };

    useEffect(() => {
        cargarTasas();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Lee la red de la tablet (plugin nativo / WebRTC / IPs guardadas).
    // Nunca lanza: si algo falla, se guarda el error para mostrarlo.
    const cargarRed = async () => {
        setRedCargando(true);
        try {
            setRed(await diagnosticoRed());
        } catch (e) {
            setRed((r) => ({ ...r, error: e?.message ?? String(e) }));
        } finally {
            setRedCargando(false);
        }
    };

    // El diagnóstico de red es pesado (plugin nativo + WebRTC): sólo se lee
    // cuando el modo desarrollador está activo.
    useEffect(() => {
        if (accesoDev) cargarRed();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accesoDev]);

    const guardarTasa = async (moneda) => {
        const texto = String(editandoTasa[moneda] ?? '').trim();
        // Si el campo está vacío, se conserva la tasa actual registrada
        const valor = texto === '' ? tasaDeMoneda(moneda) : Number(texto.replace(',', '.'));
        if (!Number.isFinite(valor) || valor <= 0) {
            setMensajeTasa({ tipo: 'error', texto: `Ingresa una tasa válida para ${moneda} (mayor que 0)` });
            return;
        }
        setGuardandoTasa(moneda);
        setMensajeTasa(null);
        try {
            await api.post('/tasas', { moneda, tasa: valor });
            const { data } = await api.get('/tasas');
            setTasasState(data.tasas || []);
            setTasas(data.tasas || []);
            setEditandoTasa((prev) => ({ ...prev, [moneda]: '' }));
            setMensajeTasa({ tipo: 'ok', texto: `Tasa ${moneda} actualizada correctamente` });
        } catch (e) {
            setMensajeTasa({ tipo: 'error', texto: mensajeError(e) });
        } finally {
            setGuardandoTasa(null);
        }
    };

    // ─── Historial de precios de venta ───────────────────────
    const cargarHistorialPrecios = async () => {
        setCargandoHistorial(true);
        try {
            const { data } = await api.get('/productos/historial-precios', { params: { limite: 40 } });
            setHistorialPrecios(data.historial || []);
            setMensajeHistorial(null);
        } catch (e) {
            setHistorialPrecios(null);
            setMensajeHistorial({
                tipo: 'error',
                texto: mensajeError(e, 'No se pudo leer el historial de precios'),
            });
        } finally {
            setCargandoHistorial(false);
        }
    };

    // Recalcula el precio en PESOS desde la referencia en dólares del
    // historial con la tasa nueva. El servidor también guarda la tasa del
    // día, y devuelve el antes/después de cada producto.
    const recalcularPrecios = async () => {
        if (recalculando) return;
        // Campo vacío = aplicar la tasa que el servidor tiene registrada hoy.
        // Antes se mandaba la que cargó esta pantalla, y si la tasa se había
        // cambiado desde otra tablet o desde el servidor local, esa copia
        // vieja devolvía la tasa atrás y los pesos parecían no moverse.
        const texto = String(tasaNuevaInput ?? '').trim();
        const tasa = texto === '' ? null : aNumero(texto);
        if (tasa != null && !(Number.isFinite(tasa) && tasa > 0)) {
            setMensajeHistorial({ tipo: 'error', texto: 'Escribe la tasa nueva del peso (pesos por 1 USD)' });
            return;
        }

        setRecalculando(true);
        setMensajeHistorial(null);
        setResultadoRecalculo(null);
        try {
            const { data } = await api.post(
                '/productos/recalcular-precios',
                tasa == null ? {} : { tasa_cop: tasa }
            );
            setResultadoRecalculo({ resumen: data.resumen, cambios: data.cambios || [] });
            setMensajeHistorial({ tipo: 'ok', texto: data.mensaje });
            setTasaNuevaInput('');
            await cargarTasas();
            await cargarHistorialPrecios();
        } catch (e) {
            setMensajeHistorial({
                tipo: 'error',
                texto: mensajeError(e, 'No se pudieron recalcular los precios'),
            });
        } finally {
            setRecalculando(false);
        }
    };

    // El historial se lee al abrir Configuración (sólo el admin lo ve).
    useEffect(() => {
        if (!esAdmin) return;
        cargarHistorialPrecios();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [esAdmin]);

    // ─── Seguridad: PIN del administrador y meseros ──────────
    // Sólo el admin ve esta sección… y el servidor también lo exige
    // (requireRol('admin')), así que un mesero no puede cambiarse el PIN
    // ni darse acceso a reportes aunque llame a la API a mano.
    const [pinAdminForm, setPinAdminForm] = useState({ actual: '', nuevo: '', repetir: '' });
    const [guardandoPinAdmin, setGuardandoPinAdmin] = useState(false);
    const [mensajePinAdmin, setMensajePinAdmin] = useState(null);

    const [usuarios, setUsuarios] = useState([]);
    const [cargandoUsuarios, setCargandoUsuarios] = useState(false);
    const [errorUsuarios, setErrorUsuarios] = useState(null);
    const [pinMesero, setPinMesero] = useState({});
    const [guardandoMesero, setGuardandoMesero] = useState(null);
    const [mensajeMesero, setMensajeMesero] = useState(null);
    const [nuevoMesero, setNuevoMesero] = useState({ nombre: '', pin: '' });
    const [creandoMesero, setCreandoMesero] = useState(false);

    // Sólo dígitos, máximo 4: evita que se guarde un PIN que el login
    // rechazaría después.
    const soloDigitos = (valor) => String(valor ?? '').replace(/\D/g, '').slice(0, 4);

    const cargarUsuarios = async () => {
        setCargandoUsuarios(true);
        setErrorUsuarios(null);
        try {
            const { data } = await api.get('/usuarios');
            setUsuarios(data.usuarios || []);
        } catch (e) {
            setErrorUsuarios(mensajeError(e));
        } finally {
            setCargandoUsuarios(false);
        }
    };

    useEffect(() => {
        if (!esAdmin) return;
        cargarUsuarios();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [esAdmin]);

    // Cambia la clave global del sistema (el PIN del dueño). Exige el PIN
    // actual: una tablet desatendida no debe poder dejar al dueño fuera.
    const cambiarPinAdmin = async () => {
        const { actual, nuevo, repetir } = pinAdminForm;
        if (!/^\d{4}$/.test(actual) || !/^\d{4}$/.test(nuevo)) {
            setMensajePinAdmin({ tipo: 'error', texto: 'Los PIN deben tener 4 dígitos' });
            return;
        }
        if (nuevo !== repetir) {
            setMensajePinAdmin({ tipo: 'error', texto: 'El PIN nuevo y su repetición no coinciden' });
            return;
        }
        if (nuevo === actual) {
            setMensajePinAdmin({ tipo: 'error', texto: 'El PIN nuevo debe ser distinto del actual' });
            return;
        }

        setGuardandoPinAdmin(true);
        setMensajePinAdmin(null);
        try {
            await api.post('/auth/clave', { pin_actual: actual, pin_nuevo: nuevo });
            setPinAdminForm({ actual: '', nuevo: '', repetir: '' });
            setMensajePinAdmin({
                tipo: 'ok',
                texto: 'PIN del administrador actualizado. Úsalo en el próximo ingreso.',
            });
        } catch (e) {
            setMensajePinAdmin({ tipo: 'error', texto: mensajeError(e) });
        } finally {
            setGuardandoPinAdmin(false);
        }
    };

    // Alta de un mesero: entra con su PIN y sólo ve Mesas, Menú y pedir.
    const crearMesero = async () => {
        const nombre = nuevoMesero.nombre.trim();
        const pin = nuevoMesero.pin.trim();
        if (nombre.length < 2) {
            setMensajeMesero({ tipo: 'error', texto: 'Escribe el nombre del mesero' });
            return;
        }
        if (!/^\d{4}$/.test(pin)) {
            setMensajeMesero({ tipo: 'error', texto: 'El PIN del mesero debe tener 4 dígitos' });
            return;
        }

        setCreandoMesero(true);
        setMensajeMesero(null);
        try {
            await api.post('/usuarios', { nombre, pin, rol: 'mesero' });
            setNuevoMesero({ nombre: '', pin: '' });
            setMensajeMesero({ tipo: 'ok', texto: `Mesero «${nombre}» creado con acceso limitado.` });
            await cargarUsuarios();
        } catch (e) {
            setMensajeMesero({ tipo: 'error', texto: mensajeError(e) });
        } finally {
            setCreandoMesero(false);
        }
    };

    const asignarPinMesero = async (u) => {
        const pin = String(pinMesero[u.id] ?? '').trim();
        if (!/^\d{4}$/.test(pin)) {
            setMensajeMesero({ tipo: 'error', texto: `El PIN de ${u.nombre} debe tener 4 dígitos` });
            return;
        }

        setGuardandoMesero(u.id);
        setMensajeMesero(null);
        try {
            await api.put(`/usuarios/${u.id}/pin`, { pin });
            setPinMesero((prev) => ({ ...prev, [u.id]: '' }));
            setMensajeMesero({ tipo: 'ok', texto: `PIN de ${u.nombre} actualizado.` });
        } catch (e) {
            setMensajeMesero({ tipo: 'error', texto: mensajeError(e) });
        } finally {
            setGuardandoMesero(null);
        }
    };

    // Un mesero que sale del local se desactiva: su PIN deja de servir, pero
    // sus cuentas y cobros siguen en el historial.
    const alternarActivo = async (u) => {
        setGuardandoMesero(u.id);
        setMensajeMesero(null);
        try {
            await api.put(`/usuarios/${u.id}/activo`, { activo: !u.activo });
            await cargarUsuarios();
            setMensajeMesero({
                tipo: 'ok',
                texto: `${u.nombre} ${u.activo ? 'desactivado' : 'activado'}.`,
            });
        } catch (e) {
            setMensajeMesero({ tipo: 'error', texto: mensajeError(e) });
        } finally {
            setGuardandoMesero(null);
        }
    };

    const abrirColorPicker = (estado, tipo) => {
        setColorPickerConfig({ estado, tipo });
        setColorPickerVisible(true);
    };

    const aplicarColor = (color) => {
        const { estado, tipo } = colorPickerConfig;
        if (estado && tipo) {
            setColorEstado(estado, { [tipo]: color });
        }
        setColorPickerVisible(false);
    };

    const obtenerColorLabel = (tipo) => {
        switch (tipo) {
            case 'color': return 'Color principal';
            case 'bgColor': return 'Fondo';
            case 'borderColor': return 'Borde';
            default: return tipo;
        }
    };

    // ─── Servidor / conexión (100% offline) ───────────────────
    const guardarIpManual = () => {
        const ip = ipManual.trim();
        if (!ip) {
            setMensajeTasa(null);
            Alert.alert('IP inválida', 'Escribe la IP del servidor, p. ej. 192.168.43.50');
            return;
        }
        guardarIp(ip);
        const url = urlApiDesdeIp(ip);
        setApiUrl(url);
        api.defaults.baseURL = url;
        setIpManual('');
        Alert.alert('IP guardada', `Servidor configurado en ${ip}. Probando conexión…`);
        api.get('/health')
            .then(() => {
                setMensajeTasa(null);
                cargarTasas();
                cargarRed();
                Alert.alert('Conectado', 'El backend respondió correctamente en ' + ip + '.');
            })
            .catch(() => Alert.alert('Sin conexión', 'No se pudo conectar con ' + ip + '. Verifica que el backend esté encendido.'));
    };

    // Texto legible del último intento de descubrimiento (para el diagnóstico).
    const textoUltimoIntento = () => {
        const u = red.ultimoIntento;
        if (!u?.cuando) return '—';
        let hora = u.cuando;
        try {
            hora = new Date(u.cuando).toLocaleTimeString();
        } catch { /* se deja el ISO */ }
        if (u.encontrado) return `encontrado en ${u.ip} (${u.metodo}) · ${hora}`;
        const motivo = u.motivo === 'cancelado'
            ? 'cancelado'
            : u.motivo === 'sin_respuesta'
                ? 'nadie respondió'
                : (u.motivo || 'sin resultado');
        return `${motivo} · ${u.probados || 0} IPs probadas · ${hora}`;
    };

    // Olvida las IPs memorizadas: si la tablet arrastra la IP de una red
    // vieja (p. ej. el Wi-Fi de casa) se elimina de la lista de candidatas.
    const olvidarIps = () => {
        olvidarIpsGuardadas();
        cargarRed();
        Alert.alert('Listo', 'Se borraron las IPs memorizadas de redes anteriores.');
    };

    const buscarServidor = async () => {
        if (buscando) return;
        setBuscando(true);
        setSubredActual('Preparando…');
        setProbados(0);
        setTotalProbe(0);
        const r = await autoDescubrir({
            onSubred: (s) => setSubredActual(s),
            onProgreso: (p, t) => {
                setProbados(p);
                setTotalProbe(t);
            },
        });
        setBuscando(false);
        if (r.encontrado) {
            const url = urlApiDesdeIp(r.ip);
            setApiUrl(url);
            api.defaults.baseURL = url;
            cargarTasas();
            cargarRed();
            Alert.alert('Servidor encontrado', `Backend detectado en ${r.ip} (${r.metodo === 'escaneo' ? 'escaneo de red' : 'IP guardada'}). Conectando…`);
        } else {
            Alert.alert(
                'No encontrado',
                'No se encontró el backend en la red. Revisa que el equipo que lo ejecuta esté encendido y conectado AL MISMO Wi-Fi / hotspot que esta tablet: si cada uno está en una red distinta, no hay forma de que se vean.'
            );
        }
    };

    // ─── Gestión de impresoras térmicas ──────────────────────
    // Al abrir Configuración, reintenta conectar la impresora
    // vinculada en una sesión anterior (si el driver existe).
    useEffect(() => {
        printerManager.autoReconectar().catch(() => {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Escanear: pide los permisos de Bluetooth/ubicación y pregunta a la
    // computadora por sus impresoras USB. Nunca se queda "sin responder":
    // si no hay impresoras físicas igual aparece la Impresora Virtual (Demo)
    // junto con el motivo.
    const escanearImpresorasBt = async () => {
        if (escaneandoBt) return;
        setEscaneandoBt(true);
        setMensajeImpresora(null);
        try {
            const lista = await printerManager.escanearImpresoras();
            setDispositivos(lista);
            const diag = printerManager.diagnostico();
            const usb = lista.filter(esDispositivoUsb).length;
            const fisicas = lista.filter((d) => !d.virtual).length - usb;
            const texto = mensajeBusqueda({ fisicas, usb });
            setMensajeImpresora(texto
                ? { tipo: 'ok', texto }
                : { tipo: 'aviso', texto: diag.motivo ?? 'No se encontraron impresoras cercanas.' });
        } catch (e) {
            setMensajeImpresora({ tipo: 'error', texto: `No se pudo escanear: ${e?.message ?? e}` });
        } finally {
            setEscaneandoBt(false);
        }
    };

    const vincularImpresora = async (d) => {
        setMensajeImpresora(null);
        const ok = await printerManager.conectarImpresora(d);
        if (ok) {
            setMensajeImpresora({
                tipo: 'ok',
                texto: d.virtual
                    ? 'Impresora Virtual activada: los tickets se verán en pantalla.'
                    : esDispositivoUsb(d)
                        ? `Elegida: ${d.nombre}. Los tickets salen por la impresora USB de la computadora.`
                        : `Conectada: ${d.nombre}`,
            });
            return;
        }
        // El motivo real (sin emparejar, apagada, fuera de alcance…) lo
        // explica el driver; mostrarlo evita quedarse en "no se pudo".
        setMensajeImpresora({
            tipo: 'error',
            texto: printerManager.diagnostico().motivo
                ?? 'No se pudo conectar con la impresora seleccionada.',
        });
    };

    const desvincularImpresora = () => {
        printerManager.desconectar();
        setDispositivos([]);
        setMensajeImpresora({ tipo: 'aviso', texto: 'La impresora se removió de la configuración.' });
    };

    // ─── Impresora de cada área (BARRA / PARRILLA) ───────────
    // Cada comanda sale por la impresora de su área: aquí se elige cuál es
    // cuál y se comprueba el número de MAC de cada una.
    const vincularArea = (area, d) => {
        if (!asignarArea(area, d)) {
            setMensajeImpresora({
                tipo: 'error',
                texto: 'Esa impresora no tiene una dirección válida para asignar a un área.',
            });
            return;
        }
        const mac = macDeDispositivo(d);
        setMensajeImpresora({
            tipo: 'ok',
            texto: `${ETIQUETAS_AREA[area]} → ${d.nombre}${mac ? ` (MAC ${mac})` : ''}. Las comandas de esa área saldrán por ahí.`,
        });
    };

    const quitarAreaImpresora = (area) => {
        quitarArea(area);
        setMensajeImpresora({
            tipo: 'aviso',
            texto: `${ETIQUETAS_AREA[area]} se quedó sin impresora: sus comandas no se imprimirán hasta asignarle una.`,
        });
    };

    // Filas «BARRA → JAL-1258 · MAC 66:…» que se dibujan en la sección.
    const vinculacionAreas = filasVinculacion(areasImpresora, dispositivo);

    // Ticket de prueba: funciona SIEMPRE. Con impresora física imprime;
    // sin ella abre la vista previa del ticket en pantalla.
    const imprimirPruebaBt = async () => {
        if (probandoImpresoraBt) return;
        setProbandoImpresoraBt(true);
        setMensajeImpresora(null);
        try {
            // Sin impresora vinculada se usa la virtual para poder probar
            if (!dispositivo) {
                await printerManager.conectarImpresora(printerManager.IMPRESORA_VIRTUAL);
            }
            const r = await printerManager.imprimirPrueba();
            if (r.impreso) {
                setMensajeImpresora({ tipo: 'ok', texto: 'Ticket de prueba enviado a la impresora.' });
            } else if (r.modo === 'virtual') {
                setTicketPreview(r.texto);
                setMensajeImpresora({ tipo: 'aviso', texto: 'Impresora Virtual: el ticket se muestra en pantalla.' });
            } else if (r.modo === 'preview') {
                setTicketPreview(r.texto);
                setMensajeImpresora({ tipo: 'aviso', texto: 'Sin conexión activa: revisa que la impresora esté encendida.' });
            } else if (r.modo === 'usb') {
                // El puerto USB es de la computadora: el motivo del fallo lo
                // explica el servidor y aquí se muestra tal cual.
                setMensajeImpresora({ tipo: 'error', texto: r.error ?? 'La computadora no pudo imprimir.' });
            } else {
                setMensajeImpresora({ tipo: 'error', texto: r.error ?? 'No se pudo imprimir.' });
            }
        } catch (e) {
            setMensajeImpresora({ tipo: 'error', texto: `No se pudo imprimir: ${e?.message ?? e}` });
        } finally {
            setProbandoImpresoraBt(false);
        }
    };

    const enNavBar = (clave) => {
        switch (clave) {
            case 'mesas':
                // Directo al mapa: se puede llegar a Configuración desde
                // Reportes, y ahí «atrás» no eran las mesas.
                navigation.navigate('Tables');
                break;
            case 'menu':
                // Sin este caso el riel no respondía dentro de Configuración:
                // había que salir con la flecha antes de poder entrar al menú.
                // Se abre el menú sin mesa (solo para ojearlo), igual que desde
                // el mapa de mesas; al tocar un producto pide elegir la mesa.
                navigation.navigate('Menu', { mesa: null, ordenId: null });
                break;
            case 'reportes':
                navigation.navigate('Admin');
                break;
            case 'salir':
                logout();
                break;
            default:
                break;
        }
    };

    // Categoría abierta (null = índice). Sólo se dibujan las secciones de
    // la categoría abierta; las demás quedan fuera del render, así que la
    // pantalla nunca vuelve a ser la lista larga de antes.
    const categoriaAbierta = CATEGORIAS.find((c) => c.clave === categoria) ?? null;
    const mostrar = (id) => categoriaAbierta != null && categoriaAbierta.secciones.includes(id);
    // Dato de un vistazo en el índice (hoy sólo el tema elegido).
    const resumenDe = (clave) =>
        clave === 'apariencia' ? (tema === 'oscuro' ? 'Oscuro' : 'Claro') : null;

    return (
        <View style={styles.fondo}>
            <View style={styles.cabecera}>
                <Pressable
                    onPress={() => (categoriaAbierta ? setCategoria(null) : navigation.goBack())}
                    style={styles.volver}
                    accessibilityLabel={categoriaAbierta ? 'Volver a las categorías' : 'Volver'}
                >
                    <MaterialCommunityIcons name="arrow-left" size={28} color={COLOR.texto} />
                </Pressable>
                <View style={styles.cabeceraInfo}>
                    <Text style={styles.titulo}>{categoriaAbierta?.nombre ?? 'Configuración'}</Text>
                    <View style={styles.usuarioLinea}>
                        <UserAvatar nombre={usuario?.nombre} uri={usuario?.avatar} size={24} />
                        <Text style={styles.usuarioNombre}>
                            {categoriaAbierta?.detalle ?? usuario?.nombre}
                        </Text>
                    </View>
                </View>
            </View>

            <ScrollView contentContainerStyle={styles.scroll}>
                {categoriaAbierta == null ? (
                    /* Índice: una fila por categoría de ajustes */
                    <View style={styles.indice}>
                        {CATEGORIAS.map((c) => {
                            const resumen = resumenDe(c.clave);
                            return (
                                <Pressable
                                    key={c.clave}
                                    onPress={() => setCategoria(c.clave)}
                                    style={({ pressed }) => [styles.categoria, pressed && styles.categoriaPresionada]}
                                    accessibilityRole="button"
                                    accessibilityLabel={`${c.nombre}. ${c.detalle}`}
                                >
                                    <View style={styles.categoriaIcono}>
                                        <MaterialCommunityIcons name={c.icono} size={22} color={COLOR.oroOscuro} />
                                    </View>
                                    <View style={styles.categoriaTexto}>
                                        <Text style={styles.categoriaNombre}>{c.nombre}</Text>
                                        <Text style={styles.categoriaDetalle}>{c.detalle}</Text>
                                    </View>
                                    {resumen ? (
                                        <Text style={styles.categoriaResumen}>{resumen}</Text>
                                    ) : null}
                                    <MaterialCommunityIcons name="chevron-right" size={24} color={COLOR.grisClaro} />
                                </Pressable>
                            );
                        })}
                    </View>
                ) : (
                    /* Migaja para volver al índice sin usar la flecha de arriba */
                    <Pressable
                        onPress={() => setCategoria(null)}
                        style={styles.migaja}
                        accessibilityRole="button"
                        accessibilityLabel="Volver a las categorías"
                    >
                        <MaterialCommunityIcons name="chevron-left" size={18} color={COLOR.oroOscuro} />
                        <Text style={styles.migajaTexto}>Todas las categorías</Text>
                    </Pressable>
                )}

                {/* Apariencia: tema claro u oscuro para toda la tablet */}
                {mostrar('apariencia') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="theme-light-dark" size={22} color={COLOR.oro} />
                        <Text style={styles.seccionTitulo}>Apariencia</Text>
                    </View>
                    <Text style={styles.seccionSubtitulo}>
                        Cambia el tema de la interfaz. Se aplica al instante y queda guardado en esta tablet.
                    </Text>

                    <View style={styles.temaFila}>
                        {TEMAS.map((opcion) => {
                            const activo = tema === opcion.clave;
                            return (
                                <Pressable
                                    key={opcion.clave}
                                    onPress={() => setTema(opcion.clave)}
                                    style={[styles.temaOpcion, activo && styles.temaOpcionActiva]}
                                    accessibilityRole="radio"
                                    accessibilityState={{ selected: activo }}
                                    accessibilityLabel={`Tema ${opcion.nombre}`}
                                >
                                    <View style={styles.temaMuestra}>
                                        {opcion.muestra.map((color, i) => (
                                            <View
                                                key={i}
                                                style={[styles.temaMuestraColor, { backgroundColor: color }]}
                                            />
                                        ))}
                                    </View>
                                    <View style={styles.temaTexto}>
                                        <View style={styles.temaNombreFila}>
                                            <MaterialCommunityIcons
                                                name={opcion.icono}
                                                size={16}
                                                color={activo ? COLOR.oro : COLOR.gris}
                                            />
                                            <Text style={[styles.temaNombre, activo && styles.temaNombreActivo]}>
                                                {opcion.nombre}
                                            </Text>
                                        </View>
                                        <Text style={styles.temaDetalle}>{opcion.detalle}</Text>
                                    </View>
                                    <MaterialCommunityIcons
                                        name={activo ? 'check-circle' : 'circle-outline'}
                                        size={22}
                                        color={activo ? COLOR.oro : COLOR.grisClaro}
                                    />
                                </Pressable>
                            );
                        })}
                    </View>
                </View>
                ) : null}

                {/* Sección de colores de mesas */}
                {mostrar('mesas') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="palette" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>Colores de Mesas</Text>
                        <Pressable onPress={resetColores} style={styles.resetBtn}>
                            <MaterialCommunityIcons name="refresh" size={18} color={COLOR.gris} />
                            <Text style={styles.resetBtnTexto}>Reset</Text>
                        </Pressable>
                    </View>
                    <Text style={styles.seccionSubtitulo}>Personaliza los colores de cada estado</Text>

                    {ESTADOS_MESA.map((estado) => (
                        <View key={estado.clave} style={styles.estadoFila}>
                            <View style={styles.estadoInfo}>
                                <MaterialCommunityIcons 
                                    name={estado.icon} 
                                    size={20} 
                                    color={coloresMesas[estado.clave]?.color} 
                                />
                                <Text style={styles.estadoLabel}>{estado.label}</Text>
                            </View>
                            <View style={styles.coloresFila}>
                                {/* Color principal */}
                                <Pressable 
                                    style={[styles.colorBtn, { backgroundColor: coloresMesas[estado.clave]?.color }]}
                                    onPress={() => abrirColorPicker(estado.clave, 'color')}
                                    accessibilityLabel={`Color de ${estado.label}`}
                                />
                                {/* Color de fondo */}
                                <Pressable 
                                    style={[styles.colorBtn, { backgroundColor: coloresMesas[estado.clave]?.bgColor, borderWidth: 1, borderColor: '#e2e8f0' }]}
                                    onPress={() => abrirColorPicker(estado.clave, 'bgColor')}
                                    accessibilityLabel={`Fondo de ${estado.label}`}
                                />
                                {/* Color de borde */}
                                <Pressable 
                                    style={[styles.colorBtn, { backgroundColor: coloresMesas[estado.clave]?.borderColor, borderWidth: 1, borderColor: '#e2e8f0' }]}
                                    onPress={() => abrirColorPicker(estado.clave, 'borderColor')}
                                    accessibilityLabel={`Borde de ${estado.label}`}
                                />
                            </View>
                        </View>
                    ))}
                </View>
                ) : null}

                {/* Sección de tasa de cambio */}
                {mostrar('tasa') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="currency-usd" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>Tasa de Cambio</Text>
                    </View>
                    <Text style={styles.seccionSubtitulo}>Valor del día · 1 USD equivale a:</Text>

                    {tasasCargando ? (
                        <ActivityIndicator size="small" color={COLOR.marca} style={styles.tasaLoading} />
                    ) : tasasError ? (
                        <Text style={styles.tasaError}>{tasasError}</Text>
                    ) : (
                        <>
                            {MONEDAS_TASA.map(({ moneda, label, editable }) => {
                                const actual = tasaDeMoneda(moneda);
                                const esEditando = esAdmin && editable;
                                return (
                                    <View key={moneda} style={styles.tasaFila}>
                                        <View style={styles.tasaInfo}>
                                            <Text style={styles.tasaMoneda}>{moneda}</Text>
                                            <Text style={styles.tasaLabel}>{label}</Text>
                                        </View>
                                        {esEditando ? (
                                            <View style={styles.tasaEdicion}>
                                                <TextInput
                                                    style={styles.tasaInput}
                                                    value={String(editandoTasa[moneda] ?? '')}
                                                    placeholder={actual != null ? String(actual) : '0'}
                                                    placeholderTextColor={COLOR.grisClaro}
                                                    keyboardType="decimal-pad"
                                                    onChangeText={(v) =>
                                                        setEditandoTasa((prev) => ({ ...prev, [moneda]: v }))
                                                    }
                                                    accessibilityLabel={`Tasa ${moneda}`}
                                                />
                                                <Pressable
                                                    style={[styles.tasaGuardar, guardandoTasa === moneda && styles.tasaGuardarOcupado]}
                                                    onPress={() => guardarTasa(moneda)}
                                                    disabled={guardandoTasa === moneda}
                                                    accessibilityLabel={`Guardar tasa ${moneda}`}
                                                >
                                                    {guardandoTasa === moneda ? (
                                                        <ActivityIndicator size="small" color="#ffffff" />
                                                    ) : (
                                                        <Text style={styles.tasaGuardarTexto}>Guardar</Text>
                                                    )}
                                                </Pressable>
                                            </View>
                                        ) : (
                                            <Text style={styles.tasaValor}>
                                                {actual != null ? actual : '—'}
                                            </Text>
                                        )}
                                    </View>
                                );
                            })}

                            {!esAdmin && (
                                <Text style={styles.tasaNota}>Solo el administrador puede modificar las tasas.</Text>
                            )}

                            {mensajeTasa && (
                                <Text style={[styles.tasaMensaje, mensajeTasa.tipo === 'ok' ? styles.tasaOk : styles.tasaError]}>
                                    {mensajeTasa.texto}
                                </Text>
                            )}

                            {/* ── Historial de precios de venta ──
                                El precio del menú vive en pesos, pero cada
                                cambio guarda también su valor en dólares con
                                la tasa de ese día. Si la tasa sube (3.100 →
                                3.400), los precios NO cambian en dólares: se
                                recalculan en pesos desde esa referencia. El
                                resultado queda a la vista, producto por
                                producto, para poder revisarlo. */}
                            {esAdmin && (
                                <View style={styles.histBloque}>
                                    <Text style={styles.histTitulo}>Historial de precios de venta</Text>
                                    <Text style={styles.histAyuda}>
                                        El precio en dólares de cada producto queda fijo con la tasa
                                        del día en que se guardó. Al recalcular con otra tasa, esos
                                        dólares se multiplican por la tasa nueva y dan el precio en
                                        pesos (16.000 a 3.100 son 5,1613 US$; × 3.400 = 17.548).
                                    </Text>

                                    <View style={styles.tasaFila}>
                                        <View style={styles.tasaInfo}>
                                            <Text style={styles.tasaMoneda}>COP</Text>
                                            <Text style={styles.tasaLabel}>
                                                Tasa nueva (pesos por 1 USD) · vacío = la registrada hoy
                                            </Text>
                                        </View>
                                        <View style={styles.tasaEdicion}>
                                            <TextInput
                                                style={styles.tasaInput}
                                                value={tasaNuevaInput}
                                                placeholder={tasaDeMoneda('COP') != null ? String(tasaDeMoneda('COP')) : '3400'}
                                                placeholderTextColor={COLOR.grisClaro}
                                                keyboardType="decimal-pad"
                                                onChangeText={setTasaNuevaInput}
                                                accessibilityLabel="Tasa nueva del peso"
                                            />
                                            <Pressable
                                                style={[styles.tasaGuardar, recalculando && styles.tasaGuardarOcupado]}
                                                onPress={recalcularPrecios}
                                                disabled={recalculando}
                                                accessibilityLabel="Recalcular precios con la tasa nueva"
                                            >
                                                {recalculando ? (
                                                    <ActivityIndicator size="small" color="#ffffff" />
                                                ) : (
                                                    <Text style={styles.tasaGuardarTexto}>Recalcular</Text>
                                                )}
                                            </Pressable>
                                        </View>
                                    </View>

                                    {resultadoRecalculo && (
                                        <View style={styles.histResultado}>
                                            <Text style={styles.histResumen}>
                                                {`Tasa aplicada: ${tasaTexto(resultadoRecalculo.resumen?.tasa_nueva)}`}
                                                {` · ${resultadoRecalculo.resumen?.actualizados ?? 0} de ${resultadoRecalculo.resumen?.productos ?? 0} precios cambiaron`}
                                            </Text>
                                            {resultadoRecalculo.cambios.map((c) => (
                                                <View key={c.producto_id} style={styles.histFila}>
                                                    <Text style={styles.histNombre} numberOfLines={1}>{c.nombre}</Text>
                                                    <Text style={styles.histDetalle}>
                                                        {`${formatear(c.precio_cop_anterior, 'COP')} → ${formatear(c.precio_cop_nuevo, 'COP')}`}
                                                    </Text>
                                                    <Text style={styles.histUsd}>
                                                        {`${dolaresReferencia(c.precio_usd_referencia ?? c.precio_usd)} US$ (${tasaTexto(c.tasa_referencia ?? resultadoRecalculo.resumen?.tasa_nueva)})`}
                                                    </Text>
                                                </View>
                                            ))}
                                            {!resultadoRecalculo.cambios.length && (
                                                <Text style={styles.tasaNota}>
                                                    No hay productos con precio para recalcular.
                                                </Text>
                                            )}
                                        </View>
                                    )}

                                    <View style={styles.histAcciones}>
                                        <Pressable
                                            style={styles.histBotonSecundario}
                                            onPress={cargarHistorialPrecios}
                                            disabled={cargandoHistorial}
                                            accessibilityLabel="Ver el historial de precios"
                                        >
                                            {cargandoHistorial ? (
                                                <ActivityIndicator size="small" color={COLOR.marca} />
                                            ) : (
                                                <Text style={styles.histBotonSecundarioTexto}>
                                                    {historialPrecios ? 'Actualizar historial' : 'Ver historial'}
                                                </Text>
                                            )}
                                        </Pressable>
                                    </View>

                                    {historialPrecios && (
                                        <View style={styles.histLista}>
                                            {historialPrecios.length === 0 ? (
                                                <Text style={styles.tasaNota}>
                                                    Todavía no hay precios en el historial.
                                                </Text>
                                            ) : historialPrecios.map((h) => (
                                                <View key={h.id} style={styles.histFila}>
                                                    <Text style={styles.histNombre} numberOfLines={1}>
                                                        {h.nombre_producto || h.nombre}
                                                    </Text>
                                                    <Text style={styles.histDetalle}>
                                                        {`${formatear(h.precio_cop, 'COP')} · ${formatear(h.precio_usd, 'USD')}`}
                                                    </Text>
                                                    <Text style={styles.histUsd} numberOfLines={1}>
                                                        {`tasa ${h.tasa_usd_cop} · ${momento(h.creado_en)}`}
                                                    </Text>
                                                </View>
                                            ))}
                                        </View>
                                    )}

                                    {mensajeHistorial && (
                                        <Text style={[styles.tasaMensaje, mensajeHistorial.tipo === 'ok' ? styles.tasaOk : styles.tasaError]}>
                                            {mensajeHistorial.texto}
                                        </Text>
                                    )}
                                </View>
                            )}
                        </>
                    )}
                </View>
                ) : null}

                {/* Sección de seguridad: SÓLO el administrador.
                    Aquí se cambia el PIN del dueño y se da de alta a los
                    meseros con su PIN. Un mesero no ve esta pantalla (App.js
                    no le registra la ruta) y el servidor tampoco se lo
                    permitiría. */}
                {esAdmin && mostrar('seguridad') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="shield-key-outline" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>Seguridad</Text>
                    </View>

                    {/* ── PIN del administrador (clave global del sistema) ── */}
                    <Text style={styles.seccionSubtitulo}>
                        PIN del administrador · acceso total (Configuración, Reportes, tasas y menú)
                    </Text>
                    <View style={styles.segFila}>
                        <TextInput
                            style={styles.segInput}
                            value={pinAdminForm.actual}
                            onChangeText={(v) => setPinAdminForm((p) => ({ ...p, actual: soloDigitos(v) }))}
                            placeholder="PIN actual"
                            placeholderTextColor={COLOR.grisClaro}
                            keyboardType="number-pad"
                            secureTextEntry
                            maxLength={4}
                            accessibilityLabel="PIN actual del administrador"
                        />
                    </View>
                    <View style={styles.segFila}>
                        <TextInput
                            style={styles.segInput}
                            value={pinAdminForm.nuevo}
                            onChangeText={(v) => setPinAdminForm((p) => ({ ...p, nuevo: soloDigitos(v) }))}
                            placeholder="PIN nuevo"
                            placeholderTextColor={COLOR.grisClaro}
                            keyboardType="number-pad"
                            secureTextEntry
                            maxLength={4}
                            accessibilityLabel="PIN nuevo del administrador"
                        />
                        <TextInput
                            style={styles.segInput}
                            value={pinAdminForm.repetir}
                            onChangeText={(v) => setPinAdminForm((p) => ({ ...p, repetir: soloDigitos(v) }))}
                            placeholder="Repetir PIN nuevo"
                            placeholderTextColor={COLOR.grisClaro}
                            keyboardType="number-pad"
                            secureTextEntry
                            maxLength={4}
                            accessibilityLabel="Repetir PIN nuevo del administrador"
                        />
                    </View>
                    <Pressable
                        style={[styles.tasaGuardar, styles.segBoton, guardandoPinAdmin && styles.tasaGuardarOcupado]}
                        onPress={cambiarPinAdmin}
                        disabled={guardandoPinAdmin}
                        accessibilityLabel="Cambiar PIN del administrador"
                    >
                        {guardandoPinAdmin ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                            <Text style={styles.tasaGuardarTexto}>Cambiar PIN</Text>
                        )}
                    </Pressable>
                    {mensajePinAdmin && (
                        <Text style={[styles.tasaMensaje, mensajePinAdmin.tipo === 'ok' ? styles.tasaOk : styles.tasaError]}>
                            {mensajePinAdmin.texto}
                        </Text>
                    )}

                    <View style={styles.segSeparador} />

                    {/* ── Meseros: cada uno con su PIN y acceso limitado ── */}
                    <Text style={styles.seccionSubtitulo}>
                        Meseros · sólo Mesas, Menú y tomar pedidos
                    </Text>

                    {cargandoUsuarios ? (
                        <ActivityIndicator size="small" color={COLOR.marca} style={styles.tasaLoading} />
                    ) : errorUsuarios ? (
                        <Text style={styles.tasaError}>{errorUsuarios}</Text>
                    ) : (
                        <>
                            {usuarios.filter((u) => u.rol === 'mesero').length === 0 ? (
                                <Text style={styles.tasaNota}>
                                    Todavía no hay meseros. Crea el primero con el formulario de abajo.
                                </Text>
                            ) : null}

                            {usuarios.filter((u) => u.rol === 'mesero').map((u) => (
                                <View key={u.id} style={[styles.segItem, !u.activo && styles.segItemInactivo]}>
                                    <View style={styles.segItemCabecera}>
                                        <MaterialCommunityIcons name="account" size={18} color={COLOR.marca} />
                                        <Text style={styles.segItemNombre}>{u.nombre}</Text>
                                        {!u.activo ? (
                                            <Text style={styles.segItemInactivoTexto}>inactivo</Text>
                                        ) : null}
                                    </View>
                                    <View style={styles.segFila}>
                                        <TextInput
                                            style={styles.segInput}
                                            value={pinMesero[u.id] ?? ''}
                                            onChangeText={(v) =>
                                                setPinMesero((prev) => ({ ...prev, [u.id]: soloDigitos(v) }))
                                            }
                                            placeholder="Nuevo PIN (4 dígitos)"
                                            placeholderTextColor={COLOR.grisClaro}
                                            keyboardType="number-pad"
                                            maxLength={4}
                                            accessibilityLabel={`PIN de ${u.nombre}`}
                                        />
                                        <Pressable
                                            style={[styles.tasaGuardar, guardandoMesero === u.id && styles.tasaGuardarOcupado]}
                                            onPress={() => asignarPinMesero(u)}
                                            disabled={guardandoMesero === u.id}
                                            accessibilityLabel={`Guardar PIN de ${u.nombre}`}
                                        >
                                            {guardandoMesero === u.id ? (
                                                <ActivityIndicator size="small" color="#ffffff" />
                                            ) : (
                                                <Text style={styles.tasaGuardarTexto}>Guardar</Text>
                                            )}
                                        </Pressable>
                                        <Pressable
                                            style={styles.segAlternar}
                                            onPress={() => alternarActivo(u)}
                                            disabled={guardandoMesero === u.id}
                                            accessibilityLabel={`${u.activo ? 'Desactivar' : 'Activar'} a ${u.nombre}`}
                                        >
                                            <MaterialCommunityIcons
                                                name={u.activo ? 'account-off-outline' : 'account-check-outline'}
                                                size={20}
                                                color={u.activo ? COLOR.gris : '#16a34a'}
                                            />
                                        </Pressable>
                                    </View>
                                </View>
                            ))}

                            {/* Alta de un mesero nuevo */}
                            <View style={styles.segFila}>
                                <TextInput
                                    style={styles.segInput}
                                    value={nuevoMesero.nombre}
                                    onChangeText={(v) => setNuevoMesero((p) => ({ ...p, nombre: v }))}
                                    placeholder="Nombre del mesero"
                                    placeholderTextColor={COLOR.grisClaro}
                                    maxLength={40}
                                    accessibilityLabel="Nombre del nuevo mesero"
                                />
                                <TextInput
                                    style={[styles.segInput, styles.segInputPin]}
                                    value={nuevoMesero.pin}
                                    onChangeText={(v) => setNuevoMesero((p) => ({ ...p, pin: soloDigitos(v) }))}
                                    placeholder="PIN"
                                    placeholderTextColor={COLOR.grisClaro}
                                    keyboardType="number-pad"
                                    maxLength={4}
                                    accessibilityLabel="PIN del nuevo mesero"
                                />
                                <Pressable
                                    style={[styles.tasaGuardar, creandoMesero && styles.tasaGuardarOcupado]}
                                    onPress={crearMesero}
                                    disabled={creandoMesero}
                                    accessibilityLabel="Crear mesero"
                                >
                                    {creandoMesero ? (
                                        <ActivityIndicator size="small" color="#ffffff" />
                                    ) : (
                                        <Text style={styles.tasaGuardarTexto}>Crear</Text>
                                    )}
                                </Pressable>
                            </View>
                        </>
                    )}

                    {mensajeMesero && (
                        <Text style={[styles.tasaMensaje, mensajeMesero.tipo === 'ok' ? styles.tasaOk : styles.tasaError]}>
                            {mensajeMesero.texto}
                        </Text>
                    )}

                    <Text style={styles.tasaNota}>
                        El mesero entra con su PIN y sólo ve Mesas, Menú y pedir.
                        Reportes, Configuración y tasas los bloquea el propio servidor.
                    </Text>
                </View>
                ) : null}

                {/* Sección de servidor / conexión (offline).
                    OJO: es información de diagnóstico (estado, subredes, IPs
                    guardadas, búsqueda del servidor), no de operación, así que
                    queda oculta al admin y a los meseros. Se revela con el PIN
                    de desarrollador (ver «Modo desarrollador» aquí abajo). */}
                {accesoDev && mostrar('conexion') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="wifi" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>Servidor / Conexión</Text>
                    </View>
                    <Text style={styles.seccionSubtitulo}>
                        Funciona 100% offline en el Wi-Fi / hotspot. Si la IP cambia,
                        la app la detecta sola; también puedes configurarla a mano.
                    </Text>

                    {/* Estado real de la conexión y cola de pedidos: es lo
                        que el mesero necesita saber al abrir Configuración. */}
                    <View style={[styles.estadoCaja, (modoLocal || estadoServidor === 'sin_conexion') && styles.estadoCajaOff]}>
                        <View style={styles.estadoFila}>
                            <MaterialCommunityIcons
                                name={modoLocal || estadoServidor === 'sin_conexion' ? 'cloud-off-outline' : 'cloud-check-outline'}
                                size={18}
                                color={modoLocal || estadoServidor === 'sin_conexion' ? '#991b1b' : '#065f46'}
                            />
                            <Text style={styles.estadoTexto}>
                                {modoLocal || estadoServidor === 'sin_conexion'
                                    ? `Sin conexión${ipServidor ? ` · último servidor ${ipServidor}` : ''}`
                                    : `Conectado${ipServidor ? ` a ${ipServidor}` : ''}`}
                            </Text>
                            <Pressable style={styles.estadoBoton} onPress={() => navigation.navigate('Servidor')}>
                                <MaterialCommunityIcons name="pencil-outline" size={15} color={COLOR.marca} />
                                <Text style={styles.estadoBotonTexto}>Cambiar IP</Text>
                            </Pressable>
                        </View>
                        <View style={styles.estadoFila}>
                            <MaterialCommunityIcons name="clipboard-list-outline" size={18} color={COLOR.textoSuave} />
                            <Text style={styles.estadoTexto}>
                                {resumenCola().comandas
                                    ? `${resumenCola().comandas} ${resumenCola().comandas === 1 ? 'pedido' : 'pedidos'} en cola · ${resumenCola().items} ${resumenCola().items === 1 ? 'ítem' : 'ítems'}`
                                    : 'Sin pedidos en cola'}
                            </Text>
                            <Pressable
                                style={styles.estadoBoton}
                                disabled={sincronizandoCola || !resumenCola().comandas}
                                onPress={async () => {
                                    const r = await vaciarCola();
                                    Alert.alert(
                                        'Sincronización',
                                        r.enviados
                                            ? `${r.enviados} enviados. Quedan ${r.pendientes} en cola.`
                                            : r.pendientes
                                                ? 'El servidor no respondió: los pedidos siguen guardados.'
                                                : 'No había pedidos pendientes.'
                                    );
                                }}
                            >
                                {sincronizandoCola ? (
                                    <ActivityIndicator size="small" color={COLOR.marca} />
                                ) : (
                                    <MaterialCommunityIcons name="cloud-upload-outline" size={15} color={COLOR.marca} />
                                )}
                                <Text style={styles.estadoBotonTexto}>Sincronizar ahora</Text>
                            </Pressable>
                        </View>
                        {pendientes ? (
                            <Text style={styles.estadoNota}>
                                Los pedidos en cola se envían solos al volver la conexión; también
                                puedes imprimirlos en la impresora Bluetooth mientras tanto.
                            </Text>
                        ) : null}
                    </View>

                    <Text style={styles.conexionActual}>API actual: {api.defaults.baseURL}</Text>

                    {/* Diagnóstico de red: la IP y la subred que ve la tablet,
                        para entender desde el propio dispositivo qué se escanea. */}
                    <View style={styles.diagCaja}>
                        <View style={styles.diagCabecera}>
                            <MaterialCommunityIcons name="network-outline" size={16} color={COLOR.marca} />
                            <Text style={styles.diagTitulo}>Red detectada en la tablet</Text>
                            <Pressable
                                onPress={cargarRed}
                                style={styles.diagRefresh}
                                accessibilityLabel="Actualizar red detectada"
                            >
                                {redCargando ? (
                                    <ActivityIndicator size="small" color={COLOR.marca} />
                                ) : (
                                    <MaterialCommunityIcons name="refresh" size={16} color={COLOR.marca} />
                                )}
                            </Pressable>
                        </View>

                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>IP de la tablet: </Text>
                            {red.ips.length ? red.ips.join(', ') : '—'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>IP activa (con ruta): </Text>
                            {red.ipsActivas?.length ? red.ipsActivas.join(', ') : '—'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>Subred del plugin: </Text>
                            {red.subredesNativas.length
                                ? red.subredesNativas.map((s) => `${s}.x`).join(', ')
                                : '—'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>Subred activa: </Text>
                            {red.subredesActivas?.length
                                ? red.subredesActivas.map((s) => `${s}.x`).join(', ')
                                : '—'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>Subredes a escanear: </Text>
                            {red.subredes.length ? red.subredes.map((s) => `${s}.x`).join(', ') : '—'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>WebRTC: </Text>
                            {red.ipWebRtc ?? 'sin IP (mDNS)'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>Host de la app: </Text>
                            {red.host ?? '—'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>IPs guardadas: </Text>
                            {red.guardadas.length ? red.guardadas.join(', ') : '—'}
                        </Text>
                        <Text style={styles.diagFila}>
                            <Text style={styles.diagEtiqueta}>Último intento: </Text>
                            {textoUltimoIntento()}
                        </Text>
                        <Text style={styles.diagNota}>
                            El backend debe estar en la MISMA red que esta tablet. Si el equipo
                            que lo ejecuta está en otro Wi-Fi que el hotspot de la tablet, no se
                            verán por más que se busque.
                        </Text>

                        {!red.nativo ? (
                            <Text style={styles.diagNota}>
                                El plugin nativo solo funciona en la APK. En el navegador la IP se
                                obtiene por WebRTC (puede venir vacía por mDNS).
                            </Text>
                        ) : null}
                        {red.error ? (
                            <Text style={styles.diagError}>Error del plugin: {red.error}</Text>
                        ) : null}
                    </View>

                    <View style={styles.conexionFila}>
                        <TextInput
                            style={styles.conexionInput}
                            value={ipManual}
                            onChangeText={setIpManual}
                            placeholder="IP del servidor (ej. 192.168.43.50)"
                            placeholderTextColor={COLOR.grisClaro}
                            keyboardType="numeric"
                            autoCapitalize="none"
                            accessibilityLabel="IP del servidor"
                        />
                        <Pressable style={styles.conexionBoton} onPress={guardarIpManual}>
                            <Text style={styles.conexionBotonTexto}>Guardar</Text>
                        </Pressable>
                    </View>

                    <Pressable style={styles.conexionOlvidar} onPress={olvidarIps}>
                        <MaterialCommunityIcons name="broom" size={15} color={COLOR.gris} />
                        <Text style={styles.conexionOlvidarTexto}>Olvidar IPs guardadas</Text>
                    </Pressable>

                    <Pressable
                        style={[styles.conexionBotonAncho, buscando && styles.conexionBotonOcupado]}
                        onPress={buscarServidor}
                        disabled={buscando}
                    >
                        {buscando ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                            <MaterialCommunityIcons name="radar" size={18} color="#ffffff" />
                        )}
                        <Text style={styles.conexionBotonAnchoTexto}>
                            {buscando ? 'Buscando servidor…' : 'Buscar servidor automáticamente'}
                        </Text>
                    </Pressable>

                    {buscando ? (
                        <>
                            <Text style={styles.progresoTexto}>
                                Escaneando {subredActual} · {probados}/{totalProbe || 254} IPs probadas
                            </Text>
                            <Pressable onPress={cancelarDescubrimiento} style={styles.cancelarBtn}>
                                <Text style={styles.cancelarTexto}>Cancelar</Text>
                            </Pressable>
                        </>
                    ) : null}
                </View>
                ) : null}

                {/* Modo desarrollador: revela la sección «Servidor / Conexión».
                    Al terminar la jornada o al cerrar la app vuelve a quedar
                    oculta (el desbloqueo no se guarda). */}
                {mostrar('desarrollador') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="wrench-outline" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>Modo desarrollador</Text>
                    </View>

                    {accesoDev ? (
                        <>
                            <Text style={styles.seccionSubtitulo}>
                                Activo: arriba se muestran el estado del servidor, la
                                red detectada por la tablet y las herramientas de
                                diagnóstico.
                            </Text>
                            <Pressable
                                style={styles.conexionBotonAncho}
                                onPress={() => setAccesoDev(false)}
                                accessibilityLabel="Salir del modo desarrollador"
                            >
                                <MaterialCommunityIcons name="lock-outline" size={18} color="#ffffff" />
                                <Text style={styles.conexionBotonAnchoTexto}>Salir del modo desarrollador</Text>
                            </Pressable>
                        </>
                    ) : (
                        <>
                            <Text style={styles.seccionSubtitulo}>
                                Introduce el PIN de desarrollador para ver las
                                verificaciones técnicas del servidor y de la red.
                            </Text>
                            <View style={styles.conexionFila}>
                                <TextInput
                                    style={styles.conexionInput}
                                    value={pinDevEscrito}
                                    onChangeText={(t) => {
                                        setPinDevEscrito(t);
                                        setErrorPinDev(null);
                                    }}
                                    onSubmitEditing={activarModoDesarrollador}
                                    placeholder="PIN de desarrollador"
                                    placeholderTextColor={COLOR.grisClaro}
                                    keyboardType="numeric"
                                    secureTextEntry
                                    autoCapitalize="none"
                                    accessibilityLabel="PIN de desarrollador"
                                />
                                <Pressable style={styles.conexionBoton} onPress={activarModoDesarrollador}>
                                    <Text style={styles.conexionBotonTexto}>Entrar</Text>
                                </Pressable>
                            </View>
                            {errorPinDev ? (
                                <Text style={styles.diagError}>{errorPinDev}</Text>
                            ) : null}
                        </>
                    )}
                </View>
                ) : null}

                {/* Sección de gestión de impresoras térmicas */}
                {mostrar('impresoras') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="printer" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>Gestión de Impresoras Térmicas</Text>
                    </View>
                    <Text style={styles.seccionSubtitulo}>
                        Busca, vincula y prueba la impresora de comandas. La impresora
                        elegida se guarda y toda la app la recuerda. Para Bluetooth,
                        empareja primero la impresora en Ajustes → Bluetooth de la
                        tablet (PIN 0000 o 1234): solo las emparejadas pueden imprimir.
                        Las que salen con el ícono USB son las que están conectadas a
                        la computadora del servidor: las imprime ella, así que Windows
                        tiene que tenerlas instaladas.
                    </Text>

                    {/* Estado de conexión actual */}
                    <View
                        style={[
                            styles.printerEstado,
                            { backgroundColor: conectado ? '#f0fdf4' : dispositivo ? '#fffbeb' : '#fef2f2' },
                        ]}
                    >
                        <Text style={styles.printerEstadoTexto}>
                            {esDispositivoUsb(dispositivo)
                                ? `🔵 Impresora de la computadora (USB): ${dispositivo.nombre}`
                                : dispositivo?.virtual
                                    ? '🟣 Impresora Virtual (Demo): los tickets se ven en pantalla'
                                    : conectado
                                        ? `🟢 Conectado a: ${dispositivo?.nombre ?? 'Impresora Térmica'}`
                                        : dispositivo
                                            ? `🟡 Vinculada: ${dispositivo.nombre} (sin conexión activa)`
                                            : '🔴 Sin impresora vinculada · se usará la Impresora Virtual'}
                        </Text>
                        {/* El número de MAC es la prueba de que quedó vinculada
                            la impresora correcta: en el local hay dos JAL-1258
                            idénticas y solo el MAC las distingue. */}
                        {dispositivo?.direccion ? (
                            <Text style={styles.printerEstadoMac}>
                                {macDeDispositivo(dispositivo)
                                    ? `MAC: ${macDeDispositivo(dispositivo)}`
                                    : `Dirección: ${dispositivo.direccion}`}
                            </Text>
                        ) : null}
                    </View>

                    {/* Ancho del papel de la FACTURA. Es la queja que esto
                        resuelve: la térmica que cobra es de 80 mm y la
                        factura se armaba a 32 columnas (58 mm). */}
                    <View style={styles.areasCaja}>
                        <Text style={styles.areasTitulo}>Ancho del papel de la factura</Text>
                        <Text style={styles.areasNota}>
                            Elige el ancho de la impresora que imprime la factura y
                            la cuenta. La térmica de mostrador es de 80 mm (48
                            columnas); el rollo de bolsillo, de 58 mm (32 columnas).
                            Si la factura sale apretada o con las líneas
                            descolocadas, cambia esta opción.
                        </Text>
                        <View style={styles.printerAreas}>
                            {OPCIONES_ANCHO_PAPEL.map((op) => {
                                const activa = anchoPapel === op.ancho;
                                return (
                                    <Pressable
                                        key={op.mm}
                                        style={[styles.printerAreaBoton, activa && styles.printerAreaBotonActivo]}
                                        onPress={() => setAnchoPapel(op.ancho)}
                                        accessibilityLabel={`Ancho de papel ${op.etiqueta}`}
                                    >
                                        <Text style={[styles.printerAreaBotonTexto, activa && styles.printerAreaBotonTextoActivo]}>
                                            {op.etiqueta}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>
                    </View>

                    {/* Impresora de cada área: las comandas de BARRA salen por
                        una impresora y las de PARRILLA por la otra. */}
                    <View style={styles.areasCaja}>
                        <Text style={styles.areasTitulo}>Comandas por área</Text>
                        <Text style={styles.areasNota}>
                            Cada comanda se divide: los productos de barra salen por la
                            impresora de BARRA y los de parrilla por la de PARRILLA. Si no
                            se asigna ninguna, todo sale por la impresora vinculada de
                            arriba.
                        </Text>

                        {vinculacionAreas.map((f) => (
                            <View key={f.area} style={styles.areaFila}>
                                <View
                                    style={[
                                        styles.areaPunto,
                                        { backgroundColor: f.direccion ? (f.conectada ? '#16a34a' : '#f59e0b') : '#cbd5e1' },
                                    ]}
                                />
                                <View style={styles.areaTexto}>
                                    <Text style={styles.areaNombre} numberOfLines={1}>
                                        {`${f.titulo} · ${f.nombre ?? 'sin impresora'}`}
                                    </Text>
                                    {/* La MAC va en su propia línea y sin recortes:
                                        es el dato con el que se comprueba que
                                        quedó vinculada la impresora correcta. */}
                                    <Text style={styles.areaDetalle} numberOfLines={1}>
                                        {f.direccion
                                            ? `${f.mac ? `MAC ${f.mac}` : f.direccion}${f.heredada ? ' · la vinculada' : ''}`
                                            : 'Sin asignar: asigna una abajo'}
                                    </Text>
                                </View>
                                {f.conectada ? (
                                    <Pressable
                                        style={styles.areaBoton}
                                        onPress={() => quitarAreaImpresora(f.area)}
                                        accessibilityLabel={`Quitar la impresora de ${f.titulo}`}
                                    >
                                        <Text style={styles.areaBotonTexto}>Quitar</Text>
                                    </Pressable>
                                ) : dispositivo ? (
                                    <Pressable
                                        style={styles.areaBoton}
                                        onPress={() => vincularArea(f.area, dispositivo)}
                                        accessibilityLabel={`Usar la impresora vinculada en ${f.titulo}`}
                                    >
                                        <Text style={styles.areaBotonTexto}>Usar la vinculada</Text>
                                    </Pressable>
                                ) : null}
                            </View>
                        ))}
                    </View>

                    {/* Buscar / escanear */}
                    <Pressable
                        style={[styles.conexionBotonAncho, escaneandoBt && styles.conexionBotonOcupado]}
                        onPress={escanearImpresorasBt}
                        disabled={escaneandoBt}
                    >
                        {escaneandoBt ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                            <MaterialCommunityIcons name="magnify" size={18} color="#ffffff" />
                        )}
                        <Text style={styles.conexionBotonAnchoTexto}>
                            {escaneandoBt ? 'Buscando impresoras…' : 'Buscar / Escanear Impresoras'}
                        </Text>
                    </Pressable>

                    {/* Lista de dispositivos encontrados */}
                    {dispositivos.length > 0 && (
                        <View style={styles.printerLista}>
                            {dispositivos.map((d) => {
                                const activa = dispositivo?.direccion === d.direccion
                                    || (dispositivo && !dispositivo.direccion && dispositivo.nombre === d.nombre);
                                return (
                                    <View
                                        key={d.direccion ?? d.nombre}
                                        style={[styles.printerItem, activa && styles.printerItemActivo]}
                                    >
                                        {/* Elegir la impresora vinculada: el nombre y
                                            su MAC van juntos en la misma zona. */}
                                        <Pressable
                                            style={styles.printerItemElegir}
                                            onPress={() => vincularImpresora(d)}
                                            accessibilityLabel={`Vincular ${d.nombre}`}
                                        >
                                            <MaterialCommunityIcons
                                                name={esDispositivoUsb(d) ? 'usb' : 'printer'}
                                                size={20}
                                                color={activa ? '#16a34a' : COLOR.gris}
                                            />
                                            <Text style={styles.printerItemNombre} numberOfLines={1}>
                                                {d.nombre}
                                            </Text>
                                            {macDeDispositivo(d) && (
                                                <Text style={styles.printerItemMac}>
                                                    {macDeDispositivo(d)}
                                                </Text>
                                            )}
                                            {esDispositivoUsb(d) && detalleDispositivo(d) && (
                                                <Text style={styles.printerItemDetalle}>
                                                    {detalleDispositivo(d)}
                                                </Text>
                                            )}
                                            {d.emparejado === false && (
                                                <Text style={styles.printerItemAviso}>
                                                    emparejar en Ajustes
                                                </Text>
                                            )}
                                            {activa && (
                                                <MaterialCommunityIcons name="check-circle" size={20} color={COLOR.verde} />
                                            )}
                                        </Pressable>

                                        {/* Mandar las comandas de esta área aquí. */}
                                        <View style={styles.printerAreas}>
                                            {AREAS.map((a) => {
                                                const yaEs = areasImpresora?.[a]?.direccion === d.direccion;
                                                return (
                                                    <Pressable
                                                        key={a}
                                                        style={[styles.printerAreaBoton, yaEs && styles.printerAreaBotonActivo]}
                                                        onPress={() => vincularArea(a, d)}
                                                        accessibilityLabel={`Usar ${d.nombre} en ${ETIQUETAS_AREA[a]}`}
                                                    >
                                                        <Text style={[styles.printerAreaBotonTexto, yaEs && styles.printerAreaBotonTextoActivo]}>
                                                            {ETIQUETAS_AREA[a].toUpperCase()}
                                                        </Text>
                                                    </Pressable>
                                                );
                                            })}
                                        </View>
                                    </View>
                                );
                            })}
                        </View>
                    )}

                    {/* Resultado del escaneo / de la impresión (en línea) */}
                    {mensajeImpresora ? (
                        <View style={[
                            styles.printerMensaje,
                            mensajeImpresora.tipo === 'ok' && styles.printerMensajeOk,
                            mensajeImpresora.tipo === 'error' && styles.printerMensajeError,
                        ]}>
                            <MaterialCommunityIcons
                                name={mensajeImpresora.tipo === 'ok' ? 'check-circle' : mensajeImpresora.tipo === 'error' ? 'alert-circle' : 'information-outline'}
                                size={16}
                                color={mensajeImpresora.tipo === 'ok' ? '#166534' : mensajeImpresora.tipo === 'error' ? '#b91c1c' : '#92400e'}
                            />
                            <Text style={styles.printerMensajeTexto}>{mensajeImpresora.texto}</Text>
                        </View>
                    ) : null}

                    {/* Imprimir ticket de prueba: con impresora física imprime,
                        sin ella abre la vista previa del ticket. */}
                    <Pressable
                        style={[
                            styles.printerBotonPrueba,
                            probandoImpresoraBt && styles.conexionBotonOcupado,
                        ]}
                        onPress={imprimirPruebaBt}
                        disabled={probandoImpresoraBt}
                    >
                        {probandoImpresoraBt ? (
                            <ActivityIndicator size="small" color={COLOR.marcaAcento} />
                        ) : (
                            <MaterialCommunityIcons name="printer-outline" size={18} color={COLOR.marcaAcento} />
                        )}
                        <Text style={styles.printerBotonPruebaTexto}>
                            {probandoImpresoraBt ? 'Imprimiendo…' : 'Imprimir Ticket de Prueba'}
                        </Text>
                    </Pressable>

                    {/* Cola de impresión en segundo plano: las comandas salen
                        de una en una para no bloquear la antena Bluetooth. */}
                    <View style={styles.colaEstado}>
                        <MaterialCommunityIcons
                            name={colaProcesando ? 'printer-pos' : 'playlist-check'}
                            size={18}
                            color={COLOR.marca}
                        />
                        <View style={styles.colaTexto}>
                            <Text style={styles.colaTitulo}>
                                {resumenColaImpresion({ pendientes: colaPendientes, procesando: colaProcesando })}
                            </Text>
                            {colaUltimo ? (
                                <Text style={styles.colaDetalle}>
                                    {colaUltimo.ok
                                        ? `Último ticket impreso: ${colaUltimo.etiqueta}${colaUltimo.mac ? ` · ${colaUltimo.mac}` : ''}`
                                        : `Falló la impresión en ${colaUltimo.etiqueta}: ${colaUltimo.error ?? 'sin detalle'}`}
                                </Text>
                            ) : (
                                <Text style={styles.colaDetalle}>
                                    Las comandas se imprimen una tras otra (conecta, imprime y
                                    desconecta) sin bloquear la tablet.
                                </Text>
                            )}
                        </View>
                    </View>

                    {dispositivo ? (
                        <Pressable onPress={desvincularImpresora} style={styles.printerDesvincular}>
                            <Text style={styles.printerDesvincularTexto}>Desvincular impresora</Text>
                        </Pressable>
                    ) : null}
                </View>
                ) : null}

                {/* Menú editable: solo el administrador cambia precios y productos */}
                {esAdmin && mostrar('menuProductos') ? (
                    <View style={styles.seccion}>
                        <View style={styles.seccionHeader}>
                            <MaterialCommunityIcons name="silverware-fork-knife" size={22} color={COLOR.marca} />
                            <Text style={styles.seccionTitulo}>Menú y Precios</Text>
                        </View>
                        <Text style={styles.seccionSubtitulo}>
                            Cambia el nombre y el precio de los productos del menú, agrega
                            nuevos con su foto y crea categorías nuevas.
                        </Text>
                        <Pressable
                            style={styles.conexionBotonAncho}
                            onPress={() => navigation.navigate('Productos')}
                        >
                            <MaterialCommunityIcons name="pencil-outline" size={18} color="#ffffff" />
                            <Text style={styles.conexionBotonAnchoTexto}>Editar productos y precios</Text>
                        </Pressable>

                        {/* Las fotos del menú del QR: el precio viaja solo, la
                            foto necesita este paso (ver publicarFotos). */}
                        <Pressable
                            style={[styles.botonFotosMenu, publicandoFotos && styles.conexionBotonOcupado]}
                            onPress={publicarFotos}
                            disabled={publicandoFotos}
                        >
                            <MaterialCommunityIcons name="image-multiple-outline" size={18} color={COLOR.marca} />
                            <Text style={styles.botonFotosMenuTexto}>
                                {publicandoFotos ? 'Publicando las fotos…' : 'Publicar las fotos del menú'}
                            </Text>
                        </Pressable>
                        <Text style={styles.fotosNota}>
                            Comprime las fotos nuevas y las manda al menú del QR: los precios
                            se publican solos, pero una foto subida en el restaurante sólo se
                            vería al volver a publicar el sitio.
                        </Text>

                        {progresoFotos ? (
                            <View style={styles.fotosProgreso}>
                                <ActivityIndicator size="small" color={COLOR.marca} />
                                <Text style={styles.fotosProgresoTexto}>
                                    {`Foto ${progresoFotos.hechas + 1} de ${progresoFotos.total} · ${progresoFotos.nombre}`}
                                </Text>
                            </View>
                        ) : null}

                        {avisoFotos ? (
                            <View style={[styles.fsEstado, avisoFotos.tipo === 'error' && styles.fsEstadoAviso]}>
                                <MaterialCommunityIcons
                                    name={avisoFotos.tipo === 'error' ? 'alert-circle-outline' : 'check-circle-outline'}
                                    size={18}
                                    color={avisoFotos.tipo === 'error' ? '#b45309' : '#15803d'}
                                />
                                <Text style={styles.fsEstadoTexto}>{avisoFotos.texto}</Text>
                            </View>
                        ) : null}
                    </View>
                    ) : null}

                {/* Menú público: precios que ve el comensal con el QR */}
                {esAdmin && mostrar('menuPublico') ? (
                    <View style={styles.seccion}>
                        <View style={styles.seccionHeader}>
                            <MaterialCommunityIcons name="cloud-sync-outline" size={22} color={COLOR.marca} />
                            <Text style={styles.seccionTitulo}>Menú público (precios del QR)</Text>
                        </View>
                        <Text style={styles.seccionSubtitulo}>
                            Los precios que ve el comensal con el QR se publican desde este
                            servidor. Si algo no llega, el menú del cliente se queda con los
                            precios anteriores: aquí se ve y se arregla.
                        </Text>

                        {firestoreCargando && !firestore ? (
                            <ActivityIndicator size="small" color={COLOR.marca} />
                        ) : null}

                        {firestore ? (
                            <View>
                                <View style={[styles.fsEstado, (firestore.pendiente || firestore.otro_servidor) && styles.fsEstadoAviso]}>
                                    <MaterialCommunityIcons
                                        name={firestore.pendiente || firestore.otro_servidor ? 'alert-circle-outline' : 'check-circle-outline'}
                                        size={18}
                                        color={firestore.pendiente || firestore.otro_servidor ? '#b45309' : '#15803d'}
                                    />
                                    <Text style={styles.fsEstadoTexto}>
                                        {!firestore.habilitado
                                            ? 'Desactivado: este servidor no publica el menú del cliente.'
                                            : firestore.otro_servidor
                                                // Publicar el catálogo de este equipo le borraría platos al
                                                // restaurante: se frena hasta que el dueño lo decida.
                                                ? 'El menú publicado lo mantiene OTRO servidor (otra instalación o una copia de pruebas): este equipo no lo pisa para no borrarle platos. Si este SÍ es el servidor del restaurante, pulsa «Publicar precios ahora».'
                                                : firestore.pendiente
                                                    ? 'Cambios pendientes: el menú del cliente aún tiene los precios anteriores.'
                                                    : 'Al día: el menú del cliente tiene los precios de la tablet.'}
                                    </Text>
                                </View>

                                {/* El servidor escribe SIN cuenta: las reglas de Firestore
                                    rechazan cada precio y el menú del cliente no cambia.
                                    Se arregla con este botón, sin tocar el servidor. */}
                                {firestore.credencial === 'anonima' && firestore.puede_conectar ? (
                                    <Pressable
                                        style={[styles.fsBotonConectar, firestorePublicando && styles.qrGuardarOcupado]}
                                        onPress={conectarMenuPublico}
                                        disabled={firestorePublicando}
                                    >
                                        {firestorePublicando
                                            ? <ActivityIndicator size="small" color="#ffffff" />
                                            : <MaterialCommunityIcons name="link-variant" size={18} color="#ffffff" />}
                                        <Text style={styles.qrGuardarTexto}>
                                            {firestorePublicando ? 'Conectando…' : 'Conectar el menú público'}
                                        </Text>
                                    </Pressable>
                                ) : null}

                                <View style={styles.fsDatos}>
                                    <Text style={styles.fsDato}>
                                        Última publicación: {momento(firestore.ultima_publicacion)}
                                        {firestore.ultimos_conteos
                                            ? `  ·  ${firestore.ultimos_conteos.productos} productos`
                                            : ''}
                                    </Text>
                                    <Text style={styles.fsDato}>
                                        Proyecto: {firestore.proyecto || '—'}
                                        {`  ·  Escritura: ${firestore.credencial === 'usuario' ? 'usuario de sync'
                                            : firestore.credencial === 'token' ? 'token'
                                                : 'sin credencial (anónima)'}`}
                                    </Text>
                                    {firestore.ultimo_error ? (
                                        <Text style={[styles.fsDato, styles.fsDatoError]}>
                                            Último error ({momento(firestore.ultimo_error.en)}): {firestore.ultimo_error.mensaje}
                                            {firestore.reintentos ? `  ·  ${firestore.reintentos} reintento(s)` : ''}
                                        </Text>
                                    ) : null}
                                </View>

                                <View style={styles.fsBotones}>
                                    <Pressable
                                        style={[styles.qrGuardar, firestorePublicando && styles.qrGuardarOcupado]}
                                        onPress={publicarMenuPublico}
                                        disabled={firestorePublicando}
                                    >
                                        {firestorePublicando
                                            ? <ActivityIndicator size="small" color="#ffffff" />
                                            : <MaterialCommunityIcons name="cloud-upload-outline" size={18} color="#ffffff" />}
                                        <Text style={styles.qrGuardarTexto}>
                                            {firestorePublicando ? 'Publicando…' : 'Publicar precios ahora'}
                                        </Text>
                                    </Pressable>
                                    <Pressable
                                        style={styles.fsBotonRecargar}
                                        onPress={cargarFirestore}
                                        disabled={firestoreCargando}
                                    >
                                        <MaterialCommunityIcons name="refresh" size={16} color={COLOR.marca} />
                                        <Text style={styles.fsBotonRecargarTexto}>Actualizar estado</Text>
                                    </Pressable>
                                </View>
                            </View>
                        ) : null}

                        {avisoFirestore ? (
                            <Text style={[styles.qrNota, avisoFirestore.tipo === 'error' && styles.fsDatoError]}>
                                {avisoFirestore.texto}
                            </Text>
                        ) : null}

                        <Text style={styles.qrNota}>
                            «Publicar precios ahora» sube TODO el catálogo y borra del menú
                            público lo que ya no existe en la tablet. Es lo que se usa cuando
                            el servidor estuvo sin internet.
                        </Text>

                        <Text style={styles.qrNota}>
                            «Conectar el menú público» aparece cuando el servidor todavía no
                            tiene su cuenta de escritura: la crea sola y desde ese momento los
                            cambios de la tablet se publican automáticamente.
                        </Text>
                    </View>
                    ) : null}

                {/* Sección de configuración del QR del menú cliente */}
                {mostrar('qrCliente') ? (
                <View style={styles.seccion}>
                    <View style={styles.seccionHeader}>
                        <MaterialCommunityIcons name="qrcode" size={22} color={COLOR.marca} />
                        <Text style={styles.seccionTitulo}>QR del Menú Cliente</Text>
                    </View>
                    <Text style={styles.seccionSubtitulo}>
                        Dirección principal de los códigos QR de las mesas. Con una
                        dirección web (https://…) los QR apuntan al menú publicado en
                        internet; con una IP de la red del restaurante, al menú local.
                    </Text>

                    {/* Menú público (Firebase Hosting + túnel de Cloudflare) */}
                    <View>
                        <Text style={styles.qrLabel}>Dirección principal · Menú público (HTTPS)</Text>
                        <TextInput
                            style={styles.qrInput}
                            value={menuPublicoInput}
                            onChangeText={setMenuPublicoInput}
                            editable={esAdmin}
                            placeholder="https://ibiza-menu.web.app"
                            placeholderTextColor={COLOR.grisClaro}
                            autoCapitalize="none"
                            autoCorrect={false}
                            accessibilityLabel="URL pública del menú"
                        />
                    </View>
                    {esAdmin ? (
                        <Pressable
                            style={[styles.qrGuardar, guardandoMenu && styles.qrGuardarOcupado]}
                            onPress={guardarMenuPublico}
                            disabled={guardandoMenu}
                        >
                            {guardandoMenu
                                ? <ActivityIndicator size="small" color="#ffffff" />
                                : <MaterialCommunityIcons name="content-save" size={18} color="#ffffff" />}
                            <Text style={styles.qrGuardarTexto}>Guardar dirección principal</Text>
                        </Pressable>
                    ) : null}
                    <Text style={styles.qrNota}>
                        Escríbela con o sin https (https://ibiza-menu.web.app o
                        ibiza-menu.web.app): a una dirección web NO se le pone puerto,
                        porque Firebase ya escucha en el 443. Guardarla aquí la deja
                        puesta en todas las tablets. Déjala vacía para volver al menú
                        local de la red del restaurante.
                    </Text>
                    {menuUrlPublica && menuUrlPublica !== menuPublicoInput.trim().replace(/\/+$/, '') ? (
                        <Text style={styles.qrNota}>
                            En uso ahora mismo: {menuUrlPublica}
                        </Text>
                    ) : null}

                    {/* IP o dominio del QR (red local / servidor propio) */}
                    <Text style={styles.qrLabel}>Menú en la red local (respaldo)</Text>
                    <View style={styles.qrFila}>
                        <View style={styles.qrCampo}>
                            <Text style={styles.qrLabel}>IP de la red o URL web</Text>
                            <TextInput
                                style={styles.qrInput}
                                value={qrHostInput}
                                onChangeText={setQrHostInput}
                                placeholder="192.168.1.50"
                                placeholderTextColor={COLOR.grisClaro}
                                autoCapitalize="none"
                                autoCorrect={false}
                                accessibilityLabel="IP o dominio del menú QR"
                            />
                        </View>
                        <View style={styles.qrCampoPuerto}>
                            <Text style={styles.qrLabel}>Puerto</Text>
                            <TextInput
                                style={styles.qrInput}
                                value={qrPuertoInput}
                                onChangeText={setQrPuertoInput}
                                placeholder="8092"
                                placeholderTextColor={COLOR.grisClaro}
                                keyboardType="number-pad"
                                editable={!/^https:\/\//i.test(qrHostInput.trim())}
                                accessibilityLabel="Puerto del menú QR"
                            />
                        </View>
                    </View>

                    {/* Botón guardar */}
                    <Pressable style={styles.qrGuardar} onPress={guardarDireccionLocal}>
                        <MaterialCommunityIcons name="content-save" size={18} color="#ffffff" />
                        <Text style={styles.qrGuardarTexto}>Guardar dirección local</Text>
                    </Pressable>

                    {/* Vista previa: la calcula la MISMA función que imprime los QR */}
                    <View style={styles.qrPreview}>
                        <Text style={styles.qrPreviewLabel}>Enlace que llevará el QR de la mesa 1:</Text>
                        <Text style={styles.qrPreviewUrl} numberOfLines={3}>
                            {enlacePreview}
                        </Text>
                    </View>

                    {/* Aviso en pantalla (en web el Alert no se ve) */}
                    {avisoQr ? (
                        <Text
                            style={[styles.qrAviso, avisoQr.tipo === 'error' && styles.qrAvisoError]}
                            accessibilityLabel={avisoQr.tipo === 'ok' ? 'Guardado' : 'Error de dirección'}
                        >
                            {avisoQr.texto}
                        </Text>
                    ) : null}

                    {/* Nota de ayuda */}
                    <Text style={styles.qrNota}>
                        En la red del restaurante: la IP de la laptop (ej.
                        192.168.1.50) y el puerto 8092. Si escribes una URL web
                        (https://…), el puerto no se usa — solo se añade a las
                        direcciones de la red local.
                    </Text>
                </View>
                ) : null}
            </ScrollView>

            {/* Nav-bar flotante */}
            <NavBar
                activo="config"
                esAdmin={usuario?.rol === 'admin'}
                onPresionar={enNavBar}
            />

            {/* Vista previa del ticket (Impresora Virtual / sin impresora) */}
            <TicketPreviewModal
                visible={!!ticketPreview}
                texto={ticketPreview}
                onClose={() => setTicketPreview(null)}
            />

            {/* Color Picker Modal */}
            <ColorPicker
                visible={colorPickerVisible}
                colorActual={coloresMesas[colorPickerConfig.estado]?.[colorPickerConfig.tipo]}
                titulo={obtenerColorLabel(colorPickerConfig.tipo)}
                onSeleccionar={aplicarColor}
                onCerrar={() => setColorPickerVisible(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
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
    // ─── Índice de categorías ───
    indice: {
        paddingHorizontal: 16,
        paddingTop: 16,
        gap: 10,
    },
    categoria: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: COLOR.superficie,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: COLOR.borde,
        paddingHorizontal: 14,
        paddingVertical: 14,
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
    },
    categoriaPresionada: {
        opacity: 0.75,
        transform: [{ scale: 0.99 }],
    },
    categoriaIcono: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLOR.oroSuave,
        borderWidth: 1,
        borderColor: COLOR.oroClaro,
    },
    categoriaTexto: {
        flex: 1,
    },
    categoriaNombre: {
        fontSize: 17,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    categoriaDetalle: {
        fontSize: 13,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
    },
    categoriaResumen: {
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.oroOscuro,
        backgroundColor: COLOR.oroSuave,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 4,
    },
    migaja: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        marginHorizontal: 16,
        marginTop: 14,
        alignSelf: 'flex-start',
        backgroundColor: COLOR.oroSuave,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: COLOR.oroClaro,
        paddingLeft: 6,
        paddingRight: 14,
        paddingVertical: 6,
    },
    migajaTexto: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.oroOscuro,
    },
    // ─── Apariencia (tema claro / oscuro) ───
    temaFila: {
        gap: 10,
    },
    temaOpcion: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: COLOR.fondoSuave,
        borderRadius: 14,
        borderWidth: 1.5,
        borderColor: COLOR.borde,
        paddingHorizontal: 14,
        paddingVertical: 12,
    },
    temaOpcionActiva: {
        borderColor: COLOR.oro,
        backgroundColor: COLOR.oroSuave,
    },
    temaMuestra: {
        flexDirection: 'row',
        borderRadius: 10,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: COLOR.borde,
    },
    temaMuestraColor: {
        width: 16,
        height: 34,
    },
    temaTexto: {
        flex: 1,
    },
    temaNombreFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    temaNombre: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    temaNombreActivo: {
        color: COLOR.oroOscuro,
    },
    temaDetalle: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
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
    // ─── Tasa de cambio ────────────────────────────────────
    tasaLoading: {
        marginVertical: 14,
    },
    tasaError: {
        color: '#b91c1c',
        fontSize: 14,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
    },
    tasaFila: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f5f9',
    },
    tasaInfo: {
        flex: 1,
    },
    tasaMoneda: {
        fontSize: 16,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    tasaLabel: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 2,
    },
    tasaValor: {
        fontSize: 18,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.marca,
    },
    tasaEdicion: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    tasaInput: {
        minWidth: 110,
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        fontSize: 16,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
        backgroundColor: '#f8fafc',
        textAlign: 'right',
    },
    tasaGuardar: {
        backgroundColor: COLOR.marca,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 10,
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 84,
    },
    tasaGuardarOcupado: {
        opacity: 0.6,
    },
    tasaGuardarTexto: {
        color: '#ffffff',
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    tasaNota: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 12,
        fontStyle: 'italic',
    },
    tasaMensaje: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        marginTop: 12,
    },
    tasaOk: {
        color: '#16a34a',
    },
    // ─── Historial de precios de venta ─────────────────────
    histBloque: {
        marginTop: 18,
        borderTopWidth: 1,
        borderTopColor: COLOR.borde,
        paddingTop: 16,
    },
    histTitulo: {
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    histAyuda: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 4,
        marginBottom: 6,
        lineHeight: 17,
    },
    histResultado: {
        marginTop: 12,
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 12,
        padding: 10,
        backgroundColor: '#f8fafc',
    },
    histResumen: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
        marginBottom: 4,
    },
    histFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 6,
        borderTopWidth: 1,
        borderTopColor: '#eef2f7',
    },
    histNombre: {
        flex: 1.4,
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
    },
    histDetalle: {
        flex: 1.3,
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
        textAlign: 'right',
    },
    histUsd: {
        flex: 1,
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        textAlign: 'right',
    },
    histAcciones: {
        flexDirection: 'row',
        marginTop: 10,
    },
    histBotonSecundario: {
        borderWidth: 1,
        borderColor: COLOR.marca,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 9,
    },
    histBotonSecundarioTexto: {
        color: COLOR.marca,
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    histLista: {
        marginTop: 10,
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 12,
        paddingHorizontal: 10,
        paddingBottom: 4,
    },
    // ─── Seguridad (PIN del admin y meseros) ─────────────────
    segFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 8,
        flexWrap: 'wrap',
    },
    segInput: {
        flex: 1,
        minWidth: 120,
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: 15,
        fontFamily: FUENTE.semibold,
        fontWeight: '600',
        color: COLOR.texto,
        backgroundColor: '#f8fafc',
    },
    // El campo del PIN es corto: no necesita estirarse como el del nombre
    segInputPin: { flex: 0, minWidth: 74, textAlign: 'center' },
    segBoton: { alignSelf: 'flex-start', marginTop: 10 },
    segSeparador: {
        height: 1,
        backgroundColor: COLOR.borde,
        marginVertical: 16,
    },
    segItem: {
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 12,
        padding: 12,
        marginTop: 8,
        backgroundColor: '#ffffff',
    },
    segItemInactivo: { opacity: 0.55 },
    segItemCabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    segItemNombre: {
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
        flexShrink: 1,
    },
    segItemInactivoTexto: {
        fontSize: 12,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#b45309',
    },
    segAlternar: {
        padding: 8,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: COLOR.borde,
    },
    // ─── Servidor / conexión ────────────────────────────────
    // Estado de conexión + cola de pedidos
    estadoCaja: {
        backgroundColor: '#ecfdf5',
        borderWidth: 1,
        borderColor: '#a7f3d0',
        borderRadius: 12,
        padding: 12,
        gap: 8,
        marginTop: 12,
    },
    estadoCajaOff: {
        backgroundColor: '#fef2f2',
        borderColor: '#fecaca',
    },
    estadoFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    estadoTexto: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
    },
    estadoBoton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        backgroundColor: COLOR.blanco,
        borderWidth: 1,
        borderColor: COLOR.borde,
    },
    estadoBotonTexto: {
        fontSize: 12,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.marca,
    },
    estadoNota: {
        fontSize: 11.5,
        fontFamily: FUENTE.regular,
        color: COLOR.gris,
        lineHeight: 16,
    },
    conexionActual: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.marcaOscuro,
        backgroundColor: COLOR.marcaSuave,
        borderRadius: 10,
        padding: 10,
        marginBottom: 12,
    },
    // ─── Diagnóstico de red ─────────────────────────────────
    diagCaja: {
        backgroundColor: '#f8fafc',
        borderWidth: 1,
        borderColor: '#e2e8f0',
        borderRadius: 12,
        padding: 12,
        marginBottom: 12,
    },
    diagCabecera: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
    },
    diagTitulo: {
        flex: 1,
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.marcaOscuro,
    },
    diagRefresh: {
        padding: 6,
        borderRadius: 8,
        backgroundColor: COLOR.marcaSuave,
    },
    diagFila: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
        marginTop: 4,
    },
    diagEtiqueta: {
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    diagNota: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        fontStyle: 'italic',
        marginTop: 10,
    },
    diagError: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#b91c1c',
        marginTop: 8,
    },
    conexionFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 10,
    },
    conexionOlvidar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 8,
        marginBottom: 12,
    },
    conexionOlvidarTexto: {
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        textDecorationLine: 'underline',
    },
    conexionInput: {
        flex: 1,
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 15,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.texto,
        backgroundColor: '#f8fafc',
    },
    conexionBoton: {
        backgroundColor: COLOR.marca,
        borderRadius: 10,
        paddingHorizontal: 16,
        paddingVertical: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    conexionBotonTexto: {
        color: '#ffffff',
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    conexionBotonAncho: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: '#0f172a',
        borderRadius: 12,
        paddingVertical: 13,
    },
    conexionBotonAnchoTexto: {
        color: '#ffffff',
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    botonFotosMenu: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 10,
        borderRadius: 12,
        paddingVertical: 13,
        backgroundColor: '#ffffff',
        borderWidth: 1.5,
        borderColor: COLOR.marca,
    },
    botonFotosMenuTexto: {
        color: COLOR.marca,
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    fotosNota: {
        marginTop: 8,
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    fotosProgreso: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
    },
    fotosProgresoTexto: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
    },
    conexionBotonOcupado: {
        opacity: 0.6,
    },
    progresoTexto: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        marginTop: 10,
    },
    cancelarBtn: {
        alignSelf: 'flex-start',
        marginTop: 6,
    },
    cancelarTexto: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#b91c1c',
    },
    // ─── Gestión de impresoras térmicas ───────────────────────
    printerEstado: {
        borderRadius: 12,
        padding: 12,
        marginBottom: 12,
    },
    printerEstadoTexto: {
        fontSize: 14,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    // MAC de la impresora vinculada (va bajo el estado de conexión)
    printerEstadoMac: {
        marginTop: 4,
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.gris,
        letterSpacing: 0.5,
    },
    // ─── Comandas por área (BARRA / PARRILLA) ────────────────
    areasCaja: {
        backgroundColor: '#f8fafc',
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 12,
        padding: 14,
        marginBottom: 12,
        gap: 8,
    },
    areasTitulo: {
        fontSize: 15,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    areasNota: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    areaFila: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: '#ffffff',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: COLOR.borde,
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    areaPunto: {
        width: 12,
        height: 12,
        borderRadius: 6,
    },
    areaTexto: {
        flex: 1,
    },
    areaNombre: {
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    areaDetalle: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
    },
    areaBoton: {
        borderRadius: 8,
        borderWidth: 1,
        borderColor: COLOR.marca,
        paddingHorizontal: 10,
        paddingVertical: 6,
    },
    areaBotonTexto: {
        fontSize: 12,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.marca,
    },
    // Estado de la cola de impresión (segundo plano)
    colaEstado: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        marginTop: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        backgroundColor: '#f1f5f9',
    },
    colaTexto: {
        flex: 1,
    },
    colaTitulo: {
        fontSize: 13,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
        color: COLOR.texto,
    },
    colaDetalle: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
    },
    printerLista: {
        marginTop: 10,
        gap: 8,
    },
    printerItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: '#f8fafc',
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
    },
    printerItemActivo: {
        borderColor: '#16a34a',
        backgroundColor: '#f0fdf4',
    },
    printerItemElegir: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    printerItemNombre: {
        flex: 1,
        fontSize: 15,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
    },
    // MAC de una impresora Bluetooth encontrada
    printerItemMac: {
        fontSize: 12,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.gris,
        letterSpacing: 0.5,
    },
    // Botones BARRA / PARRILLA de cada impresora de la lista
    printerAreas: {
        flexDirection: 'row',
        gap: 6,
    },
    printerAreaBoton: {
        borderRadius: 8,
        borderWidth: 1,
        borderColor: COLOR.borde,
        paddingHorizontal: 8,
        paddingVertical: 5,
    },
    printerAreaBotonActivo: {
        borderColor: '#16a34a',
        backgroundColor: '#f0fdf4',
    },
    printerAreaBotonTexto: {
        fontSize: 11,
        fontWeight: '900',
        fontFamily: FUENTE.black,
        color: COLOR.gris,
    },
    printerAreaBotonTextoActivo: {
        color: '#16a34a',
    },
    // Puerto de una impresora de la computadora («USB001»)
    printerItemDetalle: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        backgroundColor: '#eef2f7',
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 3,
    },
    printerItemAviso: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#b45309',
        backgroundColor: '#fef3c7',
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 3,
    },
    printerBotonPrueba: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 12,
        backgroundColor: '#f0fdfa',
        borderWidth: 2,
        borderColor: COLOR.marca,
        borderRadius: 12,
        paddingVertical: 13,
    },
    printerBotonPruebaTexto: {
        color: COLOR.marca,
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    printerMensaje: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        backgroundColor: '#fffbeb',
    },
    printerMensajeOk: { backgroundColor: '#f0fdf4' },
    printerMensajeError: { backgroundColor: '#fef2f2' },
    printerMensajeTexto: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#334155',
    },
    printerDesvincular: {
        alignSelf: 'center',
        marginTop: 12,
        padding: 6,
    },
    printerDesvincularTexto: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: '#b91c1c',
    },
    // ─── Menú público (Firestore) ────────────────────────────
    fsEstado: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        backgroundColor: '#f0fdf4',
    },
    fsEstadoAviso: { backgroundColor: '#fffbeb' },
    fsEstadoTexto: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: '#334155',
    },
    fsDatos: {
        marginTop: 10,
        gap: 4,
    },
    fsDato: {
        fontSize: 12.5,
        fontFamily: FUENTE.regular,
        color: COLOR.textoSuave,
    },
    fsDatoError: { color: '#b91c1c' },
    fsBotones: {
        marginTop: 12,
        gap: 8,
    },
    // Arreglo de «Missing or insufficient permissions»: el servidor crea su
    // cuenta de escritura sin que nadie toque el equipo.
    fsBotonConectar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 12,
        paddingVertical: 12,
        borderRadius: 12,
        backgroundColor: COLOR.marca,
    },
    fsBotonRecargar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: COLOR.marca,
    },
    fsBotonRecargarTexto: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.marca,
    },
    // ─── QR del menú cliente ─────────────────────────────────
    qrFila: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 12,
    },
    qrCampo: {
        flex: 2,
    },
    qrCampoPuerto: {
        flex: 1,
    },
    qrLabel: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.texto,
        marginBottom: 6,
    },
    qrInput: {
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 15,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.texto,
        backgroundColor: '#f8fafc',
    },
    qrGuardar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: COLOR.marca,
        borderRadius: 12,
        paddingVertical: 12,
        marginBottom: 12,
    },
    qrGuardarTexto: {
        color: '#ffffff',
        fontSize: 14,
        fontWeight: '800',
        fontFamily: FUENTE.extrabold,
    },
    qrGuardarOcupado: {
        opacity: 0.7,
    },
    qrAviso: {
        fontSize: 13,
        fontWeight: '700',
        fontFamily: FUENTE.bold,
        color: COLOR.marca,
        marginBottom: 8,
    },
    qrAvisoError: {
        color: COLOR.rojoOscuro,
    },
    qrPreview: {
        backgroundColor: '#f8fafc',
        borderWidth: 1,
        borderColor: COLOR.borde,
        borderRadius: 10,
        padding: 12,
        marginBottom: 12,
    },
    qrPreviewLabel: {
        fontSize: 12,
        fontWeight: '600',
        fontFamily: FUENTE.semibold,
        color: COLOR.gris,
        marginBottom: 4,
    },
    qrPreviewUrl: {
        fontSize: 12,
        fontFamily: 'monospace',
        color: COLOR.textoSuave,
    },
    qrNota: {
        fontSize: 12,
        fontWeight: '500',
        fontFamily: FUENTE.medium,
        color: COLOR.gris,
        lineHeight: 18,
    },
});
