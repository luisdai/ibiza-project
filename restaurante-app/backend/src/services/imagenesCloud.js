// ============================================================
//  services/imagenesCloud.js — las fotos de producto en la nube
//
//  El menú del cliente se publica en Firebase Hosting y lee la carta de
//  Firestore. Las FOTOS, en cambio, vivían sólo en la laptop del local:
//  una foto subida desde la tablet DESPUÉS de compilar salía rota en el
//  menú de internet (o dependía del túnel de Cloudflare y de que la laptop
//  estuviera encendida).
//
//  Este módulo cierra ese agujero: al subir una foto (o al publicar las
//  que ya estaban en el servidor) la copia a **Cloud Storage** y devuelve
//  su URL pública. Esa URL se guarda en `productos.imagen`, así que el
//  menú del cliente la muestra siempre — laptop apagada incluida.
//
//  ── Por qué REST y no el SDK ──────────────────────────────────
//  El backend se empaqueta con @yao-pkg/pkg en un .exe de un solo
//  archivo. El SDK de Storage arrastra módulos que pkg no puede empaquetar;
//  la API REST (`firebasestorage.googleapis.com/v0/b/<bucket>/o`) es sólo
//  `fetch` y respeta las MISMAS reglas de Storage y la MISMA sesión que
//  usa la publicación del catálogo (services/firebaseAuth.js).
//
//  ── Reglas de oro ─────────────────────────────────────────────
//  1. NUNCA rompe el guardado local: si la nube falla (sin internet, sin
//     reglas, sin bucket), la foto queda en el servidor y se devuelve la
//     ruta `/uploads/...` de siempre. El producto se guarda igual.
//  2. Sin bucket o con FIREBASE_STORAGE=off, todo esto es un no-op.
//  3. La URL pública viaja con `token=` (el que emite Storage): se ve sin
//     iniciar sesión aunque el bucket NO sea de lectura pública.
//
//  Conexión (backend/.env o %PROGRAMDATA%\IbiziServer\.env):
//      FIREBASE_STORAGE_BUCKET=ibiza-menu.firebasestorage.app
//      FIREBASE_STORAGE=auto|on|off
//      (credencial compartida con Firestore en services/firebaseAuth.js)
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

const env = require('../config/env');
const { registrarError } = require('./logger');
const { configCredencial, tokenDeEscritura, olvidarCredencial } = require('./firebaseAuth');
const { guardarVariable } = require('./archivoEnv');

// Carpeta dentro del bucket. Separarla deja el bucket ordenado y permite
// escribir una regla que sólo abra `productos/**`.
const CARPETA_NUBE = 'productos';
const TIMEOUT_MS = 20000;

// Usuario de sincronización que se crea solo la primera vez (si el
// proveedor de «Correo/contraseña» está activo en Firebase Auth). Mismo
// nombre que propone web-qr-client/firestore.rules.
const EMAIL_SYNC = 'sync@ibiza-menu.local';

// ─── Estado en memoria (para el diagnóstico) ─────────────────
const estado = {
    ultimoError: null,
    ultimaSubida: null,
    cuentaCreada: false,
};

const MIME_POR_EXT = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
};

// ─── Configuración ───────────────────────────────────────────
function config() {
    const cred = configCredencial();
    return {
        bucket: String(env.FIREBASE_STORAGE_BUCKET || '').trim(),
        modo: String(env.FIREBASE_STORAGE || 'auto').toLowerCase().trim(),
        proyecto: cred.proyecto,
        clave: cred.clave,
        token: cred.token,
        email: cred.email,
    };
}

// ¿Toca hablar con Storage? 'off' lo apaga (pruebas, un local sin nube);
// 'on' lo fuerza (los errores quedan en el log); 'auto' sólo si hay bucket.
function habilitado() {
    const c = config();
    if (c.modo === 'off') return false;
    if (typeof fetch !== 'function') return false;
    return Boolean(c.bucket);
}

function errorFotos(mensaje, status = 0) {
    const e = new Error(mensaje);
    e.status = status;
    return e;
}

function anotarError(e, contexto) {
    estado.ultimoError = { contexto, mensaje: e?.message ?? String(e), en: new Date().toISOString() };
    registrarError('fotos', `${contexto}: ${e?.message ?? e}`);
}

// ─── URLs de la API REST de Storage ──────────────────────────
function urlObjetos() {
    return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(config().bucket)}/o`;
}

// URL pública y permanente del objeto (incluye el token de descarga que
// emite Storage, así no hace falta que el bucket sea de lectura pública).
function urlPublica(nombre, tokenDescarga) {
    const base = `${urlObjetos()}/${encodeURIComponent(nombre)}?alt=media`;
    return tokenDescarga ? `${base}&token=${encodeURIComponent(tokenDescarga)}` : base;
}

// ─── Credencial ──────────────────────────────────────────────
// 1) la del .env (token OAuth o usuario de sincronización);
// 2) si no hay, se CREA la cuenta de sincronización una vez y se guarda en
//    el .env del cliente (así las reglas pueden exigir autenticación y no
//    hace falta pedirle nada al dueño del restaurante);
// 3) si tampoco (proveedor desactivado), se intenta anónimo: valdrá sólo
//    mientras las reglas lo permitan.
async function tokenNube() {
    const directo = await tokenDeEscritura();
    if (directo) return directo;

    if (config().modo === 'auto') {
        const creado = await crearCuentaSync();
        if (creado) return creado;
    }
    return '';
}

// Crea (una sola vez) el usuario de sincronización con la API pública de
// Auth y lo deja en el .env. Devuelve su ID token, o '' si no se pudo.
async function crearCuentaSync() {
    if (estado.cuentaCreada) return '';
    const c = config();
    if (!c.proyecto || !c.clave) return '';

    const password = require('node:crypto').randomBytes(24).toString('base64url');
    const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(c.clave)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: EMAIL_SYNC, password, returnSecureToken: true }),
        }
    ).catch(() => null);
    const data = await res?.json().catch(() => ({})) ?? {};

    if (!res || !res.ok || !data.idToken) {
        const motivo = data.error?.message ?? (res ? res.status : 'sin conexión');
        // EMAIL_EXISTS = la cuenta ya está creada pero sin credencial en el
        // .env: hay que darle usuario y clave a mano (o borrarla en la
        // consola de Firebase y volver a intentar).
        estado.ultimoError = { contexto: 'cuenta de sincronización', mensaje: String(motivo), en: new Date().toISOString() };
        registrarError('fotos',
            `no se pudo crear la cuenta de sincronización (${motivo}). ` +
            'Las fotos quedarán en el servidor local. Revisa que el proveedor ' +
            '«Correo electrónico/contraseña» esté activo, o define ' +
            'FIRESTORE_SYNC_EMAIL y FIRESTORE_SYNC_PASSWORD en el .env.');
        return '';
    }

    // Se persiste para los próximos arranques (y para Firestore, que usa la
    // misma credencial): sin esto, cada reinicio del servicio crearía una
    // cuenta nueva.
    try {
        guardarVariable('FIRESTORE_SYNC_EMAIL', EMAIL_SYNC);
        guardarVariable('FIRESTORE_SYNC_PASSWORD', password);
    } catch (e) {
        registrarError('fotos', `no se pudo guardar la credencial de sincronización: ${e.message}`);
    }
    env.FIRESTORE_SYNC_EMAIL = EMAIL_SYNC;
    env.FIRESTORE_SYNC_PASSWORD = password;
    estado.cuentaCreada = true;
    registrarError('fotos',
        `creada la cuenta de sincronización ${EMAIL_SYNC} (guardada en el .env). ` +
        'Si las reglas la exigen, ya se puede publicar el menú y las fotos con `request.auth != null`.');
    return data.idToken;
}

// ─── Transporte ──────────────────────────────────────────────
async function pedir(url, { metodo = 'GET', cuerpo = null, cabeceras = {} } = {}) {
    const corte = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const temporizador = corte ? setTimeout(() => corte.abort(), TIMEOUT_MS) : null;
    try {
        const res = await fetch(url, {
            method: metodo,
            headers: cabeceras,
            body: cuerpo ?? undefined,
            signal: corte?.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const detalle = data?.error?.message || `HTTP ${res.status}`;
            throw errorFotos(detalle, res.status);
        }
        return data;
    } catch (e) {
        if (e?.name === 'AbortError') throw errorFotos('Storage no respondió a tiempo');
        throw e;
    } finally {
        if (temporizador) clearTimeout(temporizador);
    }
}

// ─── Subir un archivo ────────────────────────────────────────
// `buffer` es la imagen ya leída; `nombre` es la ruta del objeto dentro del
// bucket (p. ej. «productos/mojito-171234.jpg»). Devuelve la URL pública.
async function subirBuffer(buffer, { mime = 'application/octet-stream', nombre }) {
    if (!habilitado()) throw errorFotos('Storage deshabilitado');
    if (!nombre) throw errorFotos('Falta el nombre del archivo');

    let token = await tokenNube().catch(() => '');
    let intento = 0;

    // Un token caducado da 401/403: se olvida y se reintenta UNA vez.
    for (;;) {
        try {
            const data = await pedir(`${urlObjetos()}?uploadType=media&name=${encodeURIComponent(nombre)}`, {
                metodo: 'POST',
                cuerpo: buffer,
                cabeceras: {
                    'Content-Type': mime,
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
            });
            const tokenDescarga = String(data.downloadTokens ?? '').split(',')[0];
            estado.ultimaSubida = { nombre, en: new Date().toISOString() };
            return { nombre, url: urlPublica(nombre, tokenDescarga), bytes: buffer.length };
        } catch (e) {
            if ((e.status === 401 || e.status === 403) && intento === 0) {
                intento += 1;
                olvidarCredencial();
                token = await tokenNube().catch(() => '');
                continue;
            }
            throw e;
        }
    }
}

// Lee un archivo del servidor local y lo sube. `rutaRelativa` es la que se
// guarda en `productos.imagen` ('/uploads/productos/x.jpg').
async function publicarArchivoLocal(rutaRelativa) {
    const relativa = String(rutaRelativa ?? '').trim().replace(/^\/uploads\/?/, '');
    if (!relativa) throw errorFotos('Ruta de imagen vacía');

    const absoluta = path.resolve(env.UPLOADS_DIR, relativa);
    if (!absoluta.startsWith(path.resolve(env.UPLOADS_DIR))) {
        throw errorFotos('Ruta de imagen fuera de uploads');
    }
    if (!fs.existsSync(absoluta)) throw errorFotos(`La foto no está en el servidor: ${rutaRelativa}`);

    const mime = MIME_POR_EXT[path.extname(absoluta).toLowerCase()] || 'application/octet-stream';
    const nombre = `${CARPETA_NUBE}/${path.basename(absoluta)}`;
    return subirBuffer(fs.readFileSync(absoluta), { mime, nombre });
}

// ─── Publicar lo que ya estaba en el servidor ────────────────
// Recorre los productos cuya imagen sigue siendo una ruta local, la sube y
// deja la URL en el producto (en SQLite y en el menú público de Firestore).
// Es lo que hace que «las fotos que ya tenía» aparezcan solas en internet.
async function publicarPendientes({ purgar = false } = {}) {
    if (!habilitado()) return { ok: false, motivo: 'deshabilitado' };

    const productoModel = require('../models/productoModel');
    const firestoreSync = require('./firestoreSync');

    const pendientes = productoModel.listarTodos()
        .filter((p) => typeof p.imagen === 'string' && /^\/uploads\//i.test(p.imagen));

    const resultado = { ok: true, total: pendientes.length, publicadas: 0, fallidas: 0, errores: [] };

    for (const producto of pendientes) {
        try {
            const subida = await publicarArchivoLocal(producto.imagen);
            const actualizado = productoModel.actualizar(producto.id, { imagen: subida.url });
            firestoreSync.sincronizarProductoEnSegundoPlano(actualizado);
            resultado.publicadas += 1;
        } catch (e) {
            resultado.fallidas += 1;
            if (resultado.errores.length < 5) resultado.errores.push(`${producto.nombre}: ${e.message}`);
        }
    }

    if (purgar === true || resultado.publicadas > 0) {
        resultado.ultimo_error = estado.ultimoError;
    }
    return resultado;
}

// Publica en segundo plano la foto local de un producto recién guardado.
// La tablet no sólo SUBE fotos nuevas: también puede elegir una de la
// galería del servidor, y ese camino tiene que llegar igual al menú del
// cliente. Va sin esperar (guardar el producto nunca depende de Google) y
// la URL se escribe en el producto cuando la subida termina.
function publicarProductoEnSegundoPlano(producto) {
    if (!habilitado()) return Promise.resolve(null);
    if (typeof producto?.imagen !== 'string' || !/^\/uploads\//i.test(producto.imagen)) {
        return Promise.resolve(null);
    }

    return Promise.resolve()
        .then(async () => {
            const subida = await publicarArchivoLocal(producto.imagen);
            const productoModel = require('../models/productoModel');
            const actualizado = productoModel.actualizar(producto.id, { imagen: subida.url });
            require('./firestoreSync').sincronizarProductoEnSegundoPlano(actualizado);
            return subida.url;
        })
        .catch((e) => {
            anotarError(e, `foto del producto ${producto?.id}`);
            return null;
        });
}

// ─── Prueba real (diagnóstico) ───────────────────────────────
// Sube una imagen mínima y la borra: dice si el bucket y las reglas dejan
// escribir, que es el fallo más común (y el más silencioso) al montar esto.
async function probarSubida() {
    if (!habilitado()) return { ok: false, motivo: 'deshabilitado' };

    // PNG de 1×1 px (válido de verdad, no un archivo basura).
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
    );
    const nombre = `${CARPETA_NUBE}/_prueba-${Date.now()}.png`;
    try {
        await subirBuffer(png, { mime: 'image/png', nombre });
        const token = await tokenNube().catch(() => '');
        await pedir(`${urlObjetos()}/${encodeURIComponent(nombre)}`, {
            metodo: 'DELETE',
            cabeceras: token ? { Authorization: `Bearer ${token}` } : {},
        }).catch(() => null);   // borrar es cortesía: no invalida la prueba
        estado.ultimoError = null;
        return { ok: true, mensaje: `Storage acepta la subida del backend (bucket ${config().bucket})` };
    } catch (e) {
        anotarError(e, 'prueba de subida');
        return { ok: false, motivo: e.message, status: e.status ?? 0 };
    }
}

// ─── Diagnóstico ─────────────────────────────────────────────
function estadoFotos() {
    const c = config();
    return {
        habilitado: habilitado(),
        modo: c.modo,
        bucket: c.bucket || null,
        proyecto: c.proyecto || null,
        credencial: c.token ? 'token' : (c.email ? 'usuario' : 'anonima'),
        cuenta_creada: estado.cuentaCreada,
        ultima_subida: estado.ultimaSubida,
        ultimo_error: estado.ultimoError,
    };
}

// Sólo pruebas: el estado en memoria se arrastra entre casos.
function reiniciarEstado() {
    estado.ultimoError = null;
    estado.ultimaSubida = null;
    estado.cuentaCreada = false;
}

module.exports = {
    habilitado,
    estadoFotos,
    probarSubida,
    subirBuffer,
    publicarArchivoLocal,
    publicarPendientes,
    publicarProductoEnSegundoPlano,
    urlPublica,
    reiniciarEstado,
};
