// ============================================================
//  services/firestoreSync.js — publica el catálogo en Cloud Firestore
//
//  El menú que ven los clientes (web-qr) se lee de Firestore. Este módulo
//  es el que lo mantiene al día: cada vez que el dueño toca un producto o
//  una categoría en la tablet (SQLite local), aquí se hace el `setDoc` /
//  `updateDoc` correspondiente en Firestore.
//
//  ── Por qué REST y no el SDK ──────────────────────────────────
//  Este backend se empaqueta con @yao-pkg/pkg en un .exe de un solo
//  archivo. El SDK de Firestore arrastra módulos nativos (gRPC) que pkg no
//  puede empaquetar; la API REST de Firestore, en cambio, es sólo `fetch`
//  (Node 18+), así que el .exe sigue siendo un único archivo y no se
//  agrega ninguna dependencia.
//
//  ── Reglas de oro ─────────────────────────────────────────────
//  1. NUNCA rompe la operación local: guardar un producto en la tablet
//     tiene que funcionar aunque no haya internet. Todo se lanza sin
//     esperar respuesta (fire-and-forget) y los fallos van a
//     logs/error.log, no al usuario.
//  2. Los IDs de documento son el id numérico de SQLite (`String(id)`):
//     el pedido del cliente vuelve al backend como `producto_id`.
//  3. Si no está configurado, todo esto es un no-op silencioso (la app
//     funciona igual que antes de Firestore).
//
//  Conexión (backend/.env o %PROGRAMDATA%\IbiziServer\.env):
//      FIRESTORE_PROJECT_ID=ibiza-menu         (por defecto, el del proyecto)
//      FIREBASE_API_KEY=AIza…                  (clave pública del bundle web)
//      FIRESTORE_SYNC=auto|on|off              (auto = si hay proyecto+clave)
//      FIRESTORE_SYNC_TOKEN=<token OAuth>      (opcional; ver firestore.rules)
//      FIRESTORE_SYNC_EMAIL / _PASSWORD        (opcional: usuario de sync)
// ============================================================
const env = require('../config/env');
const { registrarError } = require('./logger');
const { tokenDeEscritura, olvidarCredencial } = require('./firebaseAuth');
const { esMiniatura } = require('./miniaturas');

const LOTE_MAX = 400;          // escrituras por commit (Firestore admite 500)
const TIMEOUT_MS = 8000;       // ningún guardado del cliente espera a esto

// ─── Estado en memoria (para el endpoint de diagnóstico) ─────
//  `pendiente` es la pieza clave del autodiagnóstico: se enciende en cuanto
//  una escritura falla y es lo que hace que la vigilancia (abajo) vuelva a
//  publicar el catálogo entero. Sin esto, un corte de internet de un
//  segundo dejaba el menú público con el precio VIEJO para siempre, con la
//  tablet mostrando el nuevo: el dueño guardaba un precio y el cliente
//  seguía viendo el anterior.
const estado = {
    ultimoError: null,
    ultimaPublicacion: null,
    ultimosConteos: null,
    pendiente: false,
    reintentos: 0,
    // Se llena cuando el menú publicado resulta ser de OTRO servidor (otra
    // instalación, o una base de desarrollo): es la razón por la que este
    // equipo se niega a publicar.
    otroServidor: null,
};

// ─── Configuración ───────────────────────────────────────────
function config() {
    return {
        proyecto: String(env.FIRESTORE_PROJECT_ID || '').trim(),
        clave: String(env.FIREBASE_API_KEY || '').trim(),
        modo: String(env.FIRESTORE_SYNC || 'auto').toLowerCase().trim(),
        token: String(env.FIRESTORE_SYNC_TOKEN || '').trim(),
        email: String(env.FIRESTORE_SYNC_EMAIL || '').trim(),
        password: String(env.FIRESTORE_SYNC_PASSWORD || ''),
        emulador: String(env.FIRESTORE_EMULATOR_HOST || '').trim(),
    };
}

// ¿Toca hablar con Firestore? 'off' lo apaga (tests, un local sin
// internet); 'on' lo fuerza (los errores quedan visibles en el log);
// 'auto' sólo si hay proyecto y clave.
function habilitado() {
    const c = config();
    if (c.modo === 'off') return false;
    if (typeof fetch !== 'function') return false;
    if (c.modo === 'on') return true;
    return Boolean(c.proyecto && c.clave);
}

// ─── Conversión de valores (JS ⇄ formato REST de Firestore) ──
// La REST API no acepta JSON normal: cada campo va etiquetado con su tipo
// ({ stringValue }, { integerValue }, { arrayValue }…).
function aValor(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
        if (!Number.isFinite(v)) return { nullValue: null };
        // Los enteros van como integerValue (string) para que un precio en
        // pesos no se convierta en 26000.0 y pierda exactitud.
        return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
    if (Array.isArray(v)) return { arrayValue: { values: v.map(aValor) } };
    if (typeof v === 'object') return { mapValue: { fields: aCampos(v) } };
    return { stringValue: String(v) };
}

function aCampos(obj) {
    const campos = {};
    for (const [clave, valor] of Object.entries(obj ?? {})) {
        if (valor !== undefined) campos[clave] = aValor(valor);
    }
    return campos;
}

function deValor(v) {
    if (!v || typeof v !== 'object') return null;
    if ('nullValue' in v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(deValor);
    if ('mapValue' in v) return deCampos(v.mapValue.fields ?? {});
    return null;
}

function deCampos(fields) {
    const obj = {};
    for (const [clave, valor] of Object.entries(fields ?? {})) obj[clave] = deValor(valor);
    return obj;
}

// ─── URLs y transporte ───────────────────────────────────────
function baseUrl() {
    const c = config();
    if (c.emulador) {
        return `http://${c.emulador}/v1/projects/${c.proyecto}/databases/(default)/documents`;
    }
    return `https://firestore.googleapis.com/v1/projects/${c.proyecto}/databases/(default)/documents`;
}

function nombreDocumento(coleccion, id) {
    return `projects/${config().proyecto}/databases/(default)/documents/${coleccion}/${id}`;
}

function rutaDocumento(coleccion, id) {
    return `${baseUrl()}/${coleccion}/${encodeURIComponent(id)}`;
}

// Credencial de escritura: la comparte services/firebaseAuth.js con la
// subida de fotos a Cloud Storage (mismo login, mismo token cacheado).

function errorSync(mensaje, status = 0) {
    const e = new Error(mensaje);
    e.status = status;
    return e;
}

// Una llamada REST con corte de tiempo. `allowUnauthorizedRetry` reintenta
// una vez con credencial nueva si el token caducó (401/403).
async function peticion(url, { metodo = 'GET', cuerpo = null, reintento = true } = {}) {
    const corte = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const temporizador = corte ? setTimeout(() => corte.abort(), TIMEOUT_MS) : null;
    try {
        const token = await tokenDeEscritura().catch(() => '');
        const separador = url.includes('?') ? '&' : '?';
        const destino = config().clave && !token ? `${url}${separador}key=${encodeURIComponent(config().clave)}` : url;
        const res = await fetch(destino, {
            method: metodo,
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: cuerpo ? JSON.stringify(cuerpo) : undefined,
            signal: corte?.signal,
        });

        if ((res.status === 401 || res.status === 403) && reintento && config().email) {
            olvidarCredencial();   // token viejo: se renueva
            return peticion(url, { metodo, cuerpo, reintento: false });
        }

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const detalle = data.error?.message || `HTTP ${res.status}`;
            throw errorSync(detalle, res.status);
        }
        return data;
    } catch (e) {
        if (e?.name === 'AbortError') throw errorSync('Firestore no respondió a tiempo');
        throw e;
    } finally {
        if (temporizador) clearTimeout(temporizador);
    }
}

function anotarError(e, contexto) {
    estado.ultimoError = { contexto, mensaje: e?.message ?? String(e), en: new Date().toISOString() };
    registrarError('firestore', `${contexto}: ${e?.message ?? e}`);
}

// Envía una operación sin bloquear a quien la llamó (guardar un producto en
// la tablet no puede esperar a Google) y registra el fallo si lo hay.
//
// Si algo falla se marca `pendiente`: el cambio YA está guardado en SQLite
// (la tablet trabaja con el precio nuevo desde ese instante), así que la
// única salida es volver a publicar el catálogo completo más tarde. Eso lo
// hace `reconciliarSiHaceFalta()`.
function enSegundoPlano(promesa, contexto) {
    if (!habilitado()) return Promise.resolve(null);
    return Promise.resolve()
        .then(promesa)
        .then((r) => { estado.ultimoError = null; estado.pendiente = false; return r; })
        .catch((e) => {
            estado.pendiente = true;
            anotarError(e, contexto);
            avisarSiEsDePermisos(e);
            return null;
        });
}

// El fallo más caro y más silencioso: las reglas de Firestore rechazan al
// backend porque escribe sin credencial. El usuario ve «guardado» en la
// tablet y el menú público se queda con el precio viejo, así que este caso
// merece una pista explícita en el log (y en el diagnóstico).
function avisarSiEsDePermisos(e) {
    if (e?.status !== 401 && e?.status !== 403) return;
    registrarError('firestore',
        'Firestore rechazó la escritura del backend (permisos). El menú del cliente queda con los precios anteriores: '
        + 'revisa FIRESTORE_SYNC_EMAIL/_PASSWORD (o el token) o las reglas del proyecto.');
}

// ─── Documentos ──────────────────────────────────────────────
// `precio_cop` es la verdad (pesos); `precio_usd` viaja como vista derivada
// para los clientes que aún no tienen la tasa. Las banderas viajan como
// booleanos y el MENÚ del cliente filtra por ellas.
function camposDeProducto(p) {
    return {
        categoria_id: Number(p.categoria_id),
        nombre: String(p.nombre ?? ''),
        descripcion: p.descripcion ?? null,
        precio_cop: Number(p.precio_cop ?? 0),
        precio_usd: Number(p.precio_usd ?? 0),
        imagen: p.imagen ?? null,
        opciones: Array.isArray(p.opciones) ? p.opciones : [],
        disponible: p.disponible === undefined ? true : Boolean(Number(p.disponible) || p.disponible === true),
        activo: p.activo === undefined ? true : Boolean(Number(p.activo) || p.activo === true),
        actualizado_en: new Date().toISOString(),
    };
}

// La miniatura de la foto NO viaja dentro del documento del producto: el
// menú lee el catálogo entero en cada apertura y ~30 kB de imagen por
// producto inflarían esa lectura para siempre. Vive en su propio documento
// (colección `fotos`, un doc por producto) y el menú sólo lo pide cuando la
// foto del sitio no está.
//
// Guarda también la ruta de la foto que se comprimió: si el dueño cambia la
// foto y todavía no hay miniatura nueva, el menú detecta que no corresponde
// y muestra el ícono en vez de una foto vieja.
function camposDeMiniatura(producto) {
    return {
        miniatura: String(producto.imagen_min),
        imagen: producto.imagen ?? null,
        actualizado_en: new Date().toISOString(),
    };
}

function camposDeCategoria(c) {
    return {
        nombre: String(c.nombre ?? ''),
        impresora: c.impresora ?? 'bar',
        activa: c.activo === undefined ? true : Boolean(Number(c.activo) || c.activo === true),
        orden: Number(c.posicion ?? c.orden ?? 0),
        actualizado_en: new Date().toISOString(),
    };
}

function camposDeTasas(tasas = [], fecha = null) {
    return {
        moneda_base: 'COP',
        fecha,
        tasas: (Array.isArray(tasas) ? tasas : []).map((t) => ({
            moneda: String(t.moneda ?? '').toUpperCase(),
            tasa: Number(t.tasa ?? 0),
        })),
        actualizado_en: new Date().toISOString(),
    };
}

// PATCH sin `updateMask` = `setDoc` (el documento queda EXACTAMENTE como se
// envía). Es lo que queremos: el espejo en Firestore no debe quedarse con
// campos de una versión anterior del producto.
async function guardarDoc(coleccion, id, campos) {
    return peticion(rutaDocumento(coleccion, id), {
        metodo: 'PATCH',
        cuerpo: { fields: aCampos(campos) },
    });
}

// PATCH con `updateMask` = `updateDoc`: sólo toca los campos indicados.
async function actualizarDoc(coleccion, id, campos) {
    const camposREST = aCampos(campos);
    const mascara = Object.keys(camposREST)
        .map((c) => `updateMask.fieldPaths=${encodeURIComponent(c)}`)
        .join('&');
    return peticion(`${rutaDocumento(coleccion, id)}?${mascara}`, {
        metodo: 'PATCH',
        cuerpo: { fields: camposREST },
    });
}

async function borrarDoc(coleccion, id) {
    return peticion(rutaDocumento(coleccion, id), { metodo: 'DELETE' });
}

async function leerDoc(coleccion, id) {
    const data = await peticion(rutaDocumento(coleccion, id), { metodo: 'GET' });
    return deCampos(data.fields ?? {});
}

// Todos los documentos de una colección, con sus campos (paginado).
// Es la lectura que usa el diagnóstico de fotos: comparar lo que el cliente
// ve en internet con lo que hay en el servidor de este equipo.
async function listarDocumentos(coleccion) {
    const documentos = [];
    let paginaToken = '';
    do {
        const url = `${baseUrl()}/${coleccion}?pageSize=300${paginaToken ? `&pageToken=${encodeURIComponent(paginaToken)}` : ''}`;
        const data = await peticion(url, { metodo: 'GET' });
        for (const d of data.documents ?? []) {
            const partes = String(d.name ?? '').split('/');
            documentos.push({
                id: decodeURIComponent(partes[partes.length - 1]),
                ...deCampos(d.fields ?? {}),
            });
        }
        paginaToken = data.nextPageToken ?? '';
    } while (paginaToken);
    return documentos;
}

// IDs de todos los documentos de una colección (paginado).
async function listarIds(coleccion) {
    const ids = [];
    let paginaToken = '';
    do {
        const url = `${baseUrl()}/${coleccion}?pageSize=300${paginaToken ? `&pageToken=${encodeURIComponent(paginaToken)}` : ''}`;
        const data = await peticion(url, { metodo: 'GET' });
        for (const d of data.documents ?? []) {
            const partes = String(d.name ?? '').split('/');
            ids.push(decodeURIComponent(partes[partes.length - 1]));
        }
        paginaToken = data.nextPageToken ?? '';
    } while (paginaToken);
    return ids;
}

// Cambia SÓLO la foto de un producto publicado.
//
// No se reusa `sincronizarProductoFirestore` a propósito: ese manda el
// documento completo, y si esta computadora tiene un catálogo viejo (o el
// producto existe sólo en el servidor del local) pisaría precios y nombres
// que sólo viven en la máquina del restaurante. Reparar una foto no puede
// costar un precio.
async function cambiarImagenProductoFirestore(id, imagen) {
    if (id === null || id === undefined || id === '') return Promise.resolve(null);
    return actualizarDoc('productos', String(id), {
        imagen: imagen ?? null,
        actualizado_en: new Date().toISOString(),
    });
}

// ─── API pública: sincronización incremental ─────────────────
// Cada una devuelve una promesa (para poder probarla) pero en los
// controladores se lanzan sin esperar: `sincronizar*EnSegundoPlano`.
async function sincronizarProductoFirestore(producto) {
    if (!producto?.id) return null;
    await guardarDoc('productos', String(producto.id), camposDeProducto(producto));
    // El producto y su miniatura son dos documentos: juntos es lo que hace
    // que la foto se vea en el menú de internet igual de rápido que el precio.
    return sincronizarMiniaturaFirestore(producto);
}

// Publica la miniatura de un producto. Sin miniatura local no se toca el
// documento de Firestore: la que hubiera queda inofensiva (el menú compara
// la ruta de la foto guardada con la del producto y la ignora si no
// corresponde), y así guardar un producto sin foto no gasta una petición.
async function sincronizarMiniaturaFirestore(producto) {
    if (!producto?.id || !esMiniatura(producto.imagen_min)) return null;
    return guardarDoc('fotos', String(producto.id), camposDeMiniatura(producto));
}

function sincronizarCategoriaFirestore(categoria) {
    if (!categoria?.id) return Promise.resolve(null);
    return guardarDoc('categorias', String(categoria.id), camposDeCategoria(categoria));
}

function sincronizarTasasFirestore(tasas, fecha = null) {
    return guardarDoc('config', 'tasas', camposDeTasas(tasas, fecha));
}

async function borrarProductoFirestore(id) {
    if (id === null || id === undefined || id === '') return null;
    await borrarDoc('productos', String(id));
    // Su miniatura se va con él (si no, quedaría un documento huérfano).
    return borrarDoc('fotos', String(id)).catch(() => null);
}

function borrarCategoriaFirestore(id) {
    if (id === null || id === undefined || id === '') return Promise.resolve(null);
    return borrarDoc('categorias', String(id));
}

// Versiones «que no estorban» para los controladores HTTP.
const sincronizarProductoEnSegundoPlano = (p) => enSegundoPlano(() => sincronizarProductoFirestore(p), `producto ${p?.id}`);
const sincronizarCategoriaEnSegundoPlano = (c) => enSegundoPlano(() => sincronizarCategoriaFirestore(c), `categoria ${c?.id}`);
const borrarProductoEnSegundoPlano = (id) => enSegundoPlano(() => borrarProductoFirestore(id), `borrar producto ${id}`);
const borrarCategoriaEnSegundoPlano = (id) => enSegundoPlano(() => borrarCategoriaFirestore(id), `borrar categoria ${id}`);
const sincronizarTasasEnSegundoPlano = (tasas, fecha) => enSegundoPlano(() => sincronizarTasasFirestore(tasas, fecha), 'tasas');

// ─── ¿El menú publicado es de ESTE servidor? ─────────────────
//  Publicar el catálogo entero es destructivo: cada documento se reescribe y
//  lo que no existe en esta base se BORRA del menú del cliente. Si el
//  servidor que publica tiene otro catálogo (una copia de desarrollo en la
//  computadora de un técnico, una instalación vieja), esa publicación le
//  cambia los precios al restaurante y le borra sus platos. Pasó de verdad.
//
//  La firma de «este catálogo es el mío» es que los productos del catálogo
//  local EXISTAN en el menú publicado con el mismo id y el mismo nombre: dos
//  instalaciones distintas comparten los nombres del seed, pero los ids y los
//  precios son los de cada local. Sin menú publicado (proyecto nuevo) manda
//  quien publica primero.
function normalizarNombre(valor) {
    return String(valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
}

function coincidenCatalogos(locales, remotos, minimo = 0.5) {
    const porId = new Map((remotos ?? []).map((r) => [String(r.id), normalizarNombre(r.nombre)]));
    if (!porId.size) {
        return { ok: true, motivo: 'el menú publicado está vacío', coinciden: 0, comparables: 0, remotos: 0 };
    }

    let comparables = 0;
    let coinciden = 0;
    for (const p of locales ?? []) {
        const nombre = porId.get(String(p.id));
        if (nombre === undefined) continue;      // ese id no existe en el menú publicado
        comparables += 1;
        if (nombre === normalizarNombre(p.nombre)) coinciden += 1;
    }

    if (!comparables) {
        return {
            ok: false,
            motivo: 'ningún producto de este equipo está en el menú publicado',
            coinciden: 0,
            comparables: 0,
            remotos: porId.size,
        };
    }

    const proporcion = coinciden / comparables;
    return {
        ok: proporcion >= minimo,
        motivo: proporcion >= minimo
            ? `es el mismo catálogo (${coinciden}/${comparables} productos coinciden)`
            : `el menú publicado es de otro servidor (sólo ${coinciden}/${comparables} productos coinciden)`,
        coinciden,
        comparables,
        remotos: porId.size,
    };
}

// Lee el menú publicado y decide. Una petición, y sólo al publicar entero.
async function afinidadConElMenuPublicado(productos) {
    return coincidenCatalogos(productos, await listarDocumentos('productos'));
}

// ─── API pública: publicación completa ───────────────────────
// Sube el catálogo entero y BORRA de Firestore lo que ya no existe en
// SQLite. Es lo que se usa la primera vez y después de un cambio grande
// (o cuando la sincronización estuvo caída y hay que ponerse al día).
//
// `ignorarAfinidad`: sólo para una publicación PEDIDA por el dueño (el botón
// «Publicar precios ahora»): ahí el que decide es la persona, no la firma.
async function publicarMenuCompleto({
    categorias = [], productos = [], tasas = [], fecha = null, purgar = true, ignorarAfinidad = false,
} = {}) {
    if (!habilitado()) return { ok: false, motivo: 'deshabilitado' };
    if (!categorias.length && !productos.length) {
        throw errorSync('no hay catálogo que publicar (¿base de datos vacía?)');
    }

    if (!ignorarAfinidad) {
        const afinidad = await afinidadConElMenuPublicado(productos);
        if (!afinidad.ok) {
            estado.otroServidor = afinidad;
            registrarError('firestore',
                `no se publicó el menú: ${afinidad.motivo}. Este equipo NO es el servidor del restaurante `
                + '(o su base es otra): si publicara, le cambiaría los precios y le borraría platos. '
                + 'Se puede forzar desde la tablet (Menú público → Publicar precios ahora).');
            return { ok: false, motivo: 'otro-servidor', afinidad };
        }
        estado.otroServidor = null;
    }

    const escrituras = [];
    for (const c of categorias) {
        escrituras.push({ update: { name: nombreDocumento('categorias', String(c.id)), fields: aCampos(camposDeCategoria(c)) } });
    }
    for (const p of productos) {
        escrituras.push({ update: { name: nombreDocumento('productos', String(p.id)), fields: aCampos(camposDeProducto(p)) } });
        if (esMiniatura(p.imagen_min)) {
            escrituras.push({ update: { name: nombreDocumento('fotos', String(p.id)), fields: aCampos(camposDeMiniatura(p)) } });
        }
    }
    if (tasas.length) {
        escrituras.push({ update: { name: nombreDocumento('config', 'tasas'), fields: aCampos(camposDeTasas(tasas, fecha)) } });
    }

    // Lo que ya no está en SQLite se borra del menú público.
    if (purgar) {
        const idsLocalesCat = new Set(categorias.map((c) => String(c.id)));
        const idsLocalesProd = new Set(productos.map((p) => String(p.id)));
        for (const id of await listarIds('categorias')) {
            if (!idsLocalesCat.has(id)) escrituras.push({ delete: nombreDocumento('categorias', id) });
        }
        for (const id of await listarIds('productos')) {
            if (!idsLocalesProd.has(id)) {
                escrituras.push({ delete: nombreDocumento('productos', id) });
                escrituras.push({ delete: nombreDocumento('fotos', id) });
            }
        }
    }

    for (let i = 0; i < escrituras.length; i += LOTE_MAX) {
        const lote = escrituras.slice(i, i + LOTE_MAX);
        await peticion(`${baseUrl()}:commit`, { metodo: 'POST', cuerpo: { writes: lote } });
    }

    estado.ultimaPublicacion = new Date().toISOString();
    estado.ultimosConteos = { categorias: categorias.length, productos: productos.length, operaciones: escrituras.length };
    estado.ultimoError = null;
    return { ok: true, ...estado.ultimosConteos };
}

// Publica lo que hay AHORA en la base local (sin depender de que el
// llamador arme los arrays).
function publicarMenuLocal({ purgar = true, ignorarAfinidad = false } = {}) {
    const categoriaModel = require('../models/categoriaModel');
    const productoModel = require('../models/productoModel');
    const tasaModel = require('../models/tasaModel');

    const { fecha, tasas } = tasaModel.tasasDeHoy();
    return publicarMenuCompleto({
        categorias: categoriaModel.listar(),
        productos: productoModel.listarTodos(),
        tasas,
        fecha,
        purgar,
        ignorarAfinidad,
    });
}

// Publicación completa sin bloquear (endpoint / tarea de fondo).
let publicacionEnCurso = null;
function publicarMenuLocalEnSegundoPlano(opciones = {}) {
    publicacionEnCurso = enSegundoPlano(async () => {
        const r = await publicarMenuLocal(opciones);
        console.log(`[firestore] menú publicado: ${r.productos} productos, ${r.categorias} categorías`);
        return r;
    }, 'publicar menú');
    return publicacionEnCurso;
}

// ─── Autorrecuperación ───────────────────────────────────────
// Una escritura que falla no se encola: se reparan los precios publicando
// de nuevo TODO el catálogo (es idempotente y el catálogo es pequeño).
// Corre sólo cuando hay algo pendiente, así que en régimen normal no hace
// ninguna petición a Google.
let reconciliacionEnCurso = null;

async function reconciliarSiHaceFalta({ forzar = false } = {}) {
    if (!habilitado()) return { ok: false, motivo: 'deshabilitado' };
    if (!forzar && !estado.pendiente) return { ok: false, motivo: 'nada-pendiente' };
    if (reconciliacionEnCurso) return reconciliacionEnCurso;

    reconciliacionEnCurso = (async () => {
        // Se baja la marca ANTES de publicar: si esto también falla, vuelve
        // a encenderse y el siguiente latido lo reintenta.
        estado.pendiente = false;
        try {
            const r = await publicarMenuLocal({ purgar: true });
            if (r?.motivo === 'otro-servidor') {
                // No es un pendiente: reintentar cada minuto no cambiaría nada
                // hasta que alguien decida (botón «Publicar precios ahora»).
                estado.reintentos = 0;
                return { ok: false, ...r };
            }
            estado.reintentos = 0;
            console.log(`[firestore] menú reconciliado: ${r.productos} productos, ${r.categorias} categorías`);
            return { ok: true, ...r };
        } catch (e) {
            estado.pendiente = true;
            estado.reintentos += 1;
            anotarError(e, 'reconciliación del menú');
            return { ok: false, motivo: e?.message ?? String(e) };
        } finally {
            reconciliacionEnCurso = null;
        }
    })();

    return reconciliacionEnCurso;
}

const VIGILANCIA_MS = 60_000;      // latido: sólo actúa si algo quedó pendiente
const VIGILANCIA_ARRANQUE_MS = 20_000;   // puesta al día tras un reinicio

// Arranca la vigilancia. Devuelve la función para detenerla (la usan las
// pruebas; en el servidor vive lo que dure el proceso).
function iniciarVigilancia({ intervaloMs = VIGILANCIA_MS, retrasoMs = VIGILANCIA_ARRANQUE_MS } = {}) {
    if (!habilitado()) return () => {};

    // Al arrancar se publica una vez aunque no haya nada pendiente: si el
    // proceso murió con cambios sin publicar, la marca `pendiente` se fue
    // con él. Es la puesta al día de «la laptop estuvo apagada/sin internet».
    // En una laptop de DESARROLLO esto se apaga con
    // FIRESTORE_PUBLICAR_AL_ARRANCAR=off: ahí el catálogo local es una copia
    // de pruebas y publicarlo le cambiaría los precios al restaurante (ver
    // config/env.js).
    const alArrancar = env.FIRESTORE_PUBLICAR_AL_ARRANCAR
        ? setTimeout(() => { reconciliarSiHaceFalta({ forzar: true }).catch(() => {}); }, retrasoMs)
        : null;
    const latido = setInterval(() => { reconciliarSiHaceFalta().catch(() => {}); }, intervaloMs);

    // Sin `unref`, un temporizador mantendría vivo el proceso (y colgaría
    // las pruebas). La sincronización no debe impedir que el servidor
    // termine de arrancar ni que se apague.
    alArrancar?.unref?.();
    latido.unref?.();

    return () => {
        if (alArrancar) clearTimeout(alArrancar);
        clearInterval(latido);
    };
}

// ─── Diagnóstico ─────────────────────────────────────────────
function estadoSync() {
    const c = config();
    return {
        habilitado: habilitado(),
        modo: c.modo,
        proyecto: c.proyecto || null,
        credencial: c.token ? 'token' : (c.email ? 'usuario' : 'anonima'),
        emulador: c.emulador || null,
        ultimo_error: estado.ultimoError,
        ultima_publicacion: estado.ultimaPublicacion,
        ultimos_conteos: estado.ultimosConteos,
        // El menú publicado es de otro servidor: este equipo no lo pisa.
        otro_servidor: estado.otroServidor,
        // Hay cambios guardados en la tablet que todavía no están en el
        // menú público (se reintenta solo cada minuto).
        pendiente: estado.pendiente,
        reintentos: estado.reintentos,
    };
}

// Prueba real: escribe un documento de diagnóstico (y lo borra). Sirve
// para saber si las reglas de Firestore dejan escribir, que es el fallo
// más común al montar esto.
async function probarSync() {
    if (!habilitado()) return { ok: false, motivo: 'deshabilitado' };
    const id = 'diagnostico';
    try {
        await guardarDoc('config', id, { prueba: true, actualizado_en: new Date().toISOString() });
        await borrarDoc('config', id);
        estado.ultimoError = null;
        return { ok: true, mensaje: 'Firestore acepta la escritura del backend' };
    } catch (e) {
        anotarError(e, 'prueba de escritura');
        return { ok: false, motivo: e.message, status: e.status ?? 0 };
    }
}

// Sólo pruebas: entre casos el estado en memoria se arrastra y un
// `pendiente` heredado haría que la vigilancia publicara de más.
function reiniciarEstado() {
    estado.ultimoError = null;
    estado.ultimaPublicacion = null;
    estado.ultimosConteos = null;
    estado.pendiente = false;
    estado.reintentos = 0;
    estado.otroServidor = null;
    olvidarCredencial();
}

module.exports = {
    habilitado,
    estadoSync,
    probarSync,
    publicarMenuCompleto,
    publicarMenuLocal,
    publicarMenuLocalEnSegundoPlano,
    reconciliarSiHaceFalta,
    iniciarVigilancia,
    listarDocumentos,
    cambiarImagenProductoFirestore,
    sincronizarProductoFirestore,
    sincronizarMiniaturaFirestore,
    sincronizarCategoriaFirestore,
    sincronizarTasasFirestore,
    borrarProductoFirestore,
    borrarCategoriaFirestore,
    sincronizarProductoEnSegundoPlano,
    sincronizarCategoriaEnSegundoPlano,
    sincronizarTasasEnSegundoPlano,
    borrarProductoEnSegundoPlano,
    borrarCategoriaEnSegundoPlano,
    // Helpers expuestos para pruebas (conversión y armado de payloads).
    __internos: { aValor, deValor, aCampos, deCampos, camposDeProducto, camposDeMiniatura, camposDeCategoria, camposDeTasas, baseUrl, nombreDocumento, config, reiniciarEstado, coincidenCatalogos },
};
