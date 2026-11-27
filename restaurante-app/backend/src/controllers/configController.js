// ============================================================
//  controllers/configController.js — configuración del menú público
//
//  El menú del cliente se puede servir de dos maneras:
//
//    · LOCAL   → la laptop lo sirve en el puerto 8092 y los QR apuntan a
//                la IP del local (http://192.168.x.x:8092/?mesa=5).
//    · PÚBLICA → Firebase Hosting sirve el menú por HTTPS y la API se
//                alcanza por el túnel de Cloudflare. Los QR apuntan a
//                https://<sitio>/?mesa=5 (el número VISIBLE de la mesa).
//
//  El servidor es la ÚNICA fuente de verdad de esa URL: vive en
//  PUBLIC_MENU_URL de %PROGRAMDATA%\IbiziServer\.env y la tablet la lee al
//  arrancar. Así el dueño la cambia en un sitio y todos los QR (de todas
//  las tablets) quedan igual, en vez de configurar tablet por tablet.
// ============================================================
const env = require('../config/env');
const { guardarVariable } = require('../services/archivoEnv');
const firestoreSync = require('../services/firestoreSync');
const credencialMenu = require('../services/credencialMenu');
const imagenesCloud = require('../services/imagenesCloud');
const { ApiError } = require('../middlewares/errorHandler');

// Acepta '' (volver al modo local), una URL http(s) o un dominio pelado
// («ibiza-menu.web.app»), que es lo que la gente escribe de verdad: en ese
// caso se asume **https**, porque el menú público vive en Firebase Hosting y
// ahí un `:8092` no existe (si lo traen pegado, se limpia).
const RE_DOMINIO = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i;

function normalizarMenuUrl(valor) {
    const bruto = String(valor ?? '').trim().replace(/\/+$/, '');
    if (!bruto) return '';

    if (/^https?:\/\//i.test(bruto)) {
        const host = bruto.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
        if (!host || /\s/.test(bruto)) {
            throw ApiError.badRequest('La URL del menú no parece válida');
        }
        return bruto;
    }

    const [hostPelado, ruta] = bruto.split(/\/(.*)/s);
    const sinPuerto = String(hostPelado).replace(/:\d+$/, '');
    if (RE_DOMINIO.test(sinPuerto)) {
        return `https://${sinPuerto}${ruta ? `/${ruta}` : ''}`;
    }

    throw ApiError.badRequest(
        'Escribe una dirección web: ibiza-menu.web.app o https://ibiza-menu.web.app'
    );
}

// GET /api/v1/config/menu — pública: la tablet arma los QR con esto.
// Devuelve además `sugerida`, la URL local vista desde quien pregunta
// (la IP de la laptop en ESA red), para que el admin pueda imprimir QR
// locales sin teclear nada.
function menu(req, res) {
    return res.json({
        ok: true,
        // URL pública (Firebase/túnel). Vacía = los QR usan la IP local.
        menu_url: env.PUBLIC_MENU_URL || '',
        // URL local equivalente, derivada de la petición que acaba de llegar.
        sugerida: `http://${req.hostname}:${env.QR_PORT}`,
        puerto_qr: env.QR_PORT,
    });
}

// PUT /api/v1/config/menu  { menu_url }  (sólo admin)
// Se guarda en el .env del cliente Y en memoria, así surte efecto sin
// reiniciar el servicio.
function guardarMenu(req, res) {
    const url = normalizarMenuUrl(req.body?.menu_url);

    guardarVariable('PUBLIC_MENU_URL', url);
    env.PUBLIC_MENU_URL = url;

    return res.json({
        ok: true,
        menu_url: url,
        mensaje: url
            ? 'Los códigos QR nuevos apuntarán al menú público'
            : 'Los códigos QR nuevos volverán a usar la IP local',
    });
}

// GET /api/v1/config/estado — diagnóstico (sólo admin).
// Es el «tengo todo bien conectado?» del panel: puertos, menú público y
// si hay túnel configurado.
function estado(req, res) {
    return res.json({
        ok: true,
        puertos: { api: env.PORT, tablet: env.TABLET_PORT, qr: env.QR_PORT },
        menu_url: env.PUBLIC_MENU_URL || '',
        tunel: {
            configurado: Boolean(env.CLOUDFLARE_TOKEN),
            hostname: env.CLOUDFLARE_HOSTNAME || '',
        },
        cors_origenes_extra: env.CORS_ORIGINS || '',
        datos: env.DATA_DIR || env.RAIZ_CODIGO,
        firestore: firestoreSync.estadoSync(),
        // Fotos de producto en Cloud Storage: estado, bucket y último fallo.
        fotos: imagenesCloud.estadoFotos(),
    });
}

// ─── Publicación del menú en Cloud Firestore ─────────────────
// El menú del cliente se lee de Firestore. El backend lo publica solo con
// cada cambio, pero estos endpoints permiten forzar la subida completa (la
// primera vez, o para ponerse al día tras unos días sin internet) y ver si
// las reglas de Firestore dejan escribir.

// GET /api/v1/config/firestore — estado (sólo admin)
// Además del estado de la sincronización viaja `credencial_*`: es lo que
// explica el fallo más común («Missing or insufficient permissions») en la
// tablet, donde el dueño no puede leer un .env.
function firestoreEstado(req, res) {
    const cred = credencialMenu.estadoCredencial();
    return res.json({
        ok: true,
        ...firestoreSync.estadoSync(),
        credencial_detalle: cred,
        // ¿Se puede arreglar desde aquí con un toque? Sí mientras el menú
        // público esté activo, el proyecto tenga clave pública y todavía no
        // haya una cuenta de escritura configurada.
        puede_conectar: firestoreSync.habilitado() && cred.tipo === 'anonima' && cred.puedeCrear,
    });
}

// POST /api/v1/config/firestore/conectar  { publicar?: true }  (sólo admin)
// Consigue la cuenta de escritura del menú público (la crea si no existe) y
// la guarda en el .env del servidor. Es el botón «Conectar el menú público»
// de Configuración: evita tener que tocar el .exe para algo que el servidor
// puede resolver solo. Con `publicar` además sube el catálogo entero.
async function conectarFirestore(req, res) {
    const r = await credencialMenu.asegurar({ crear: true });

    if (!r.ok) {
        throw ApiError.badRequest(`No se pudo conectar el menú público: ${credencialMenu.explicar(r)}`);
    }

    let publicacion = null;
    if (req.body?.publicar === true) {
        try {
            publicacion = await firestoreSync.publicarMenuLocal({ purgar: req.body?.purgar !== false });
        } catch (e) {
            throw ApiError.badRequest(`La credencial quedó lista, pero no se pudo publicar: ${e.message}`);
        }
    }

    return res.json({
        ok: true,
        creada: r.creada,
        email: r.email,
        mensaje: r.creada
            ? 'Cuenta de escritura del menú creada: los precios de la tablet ya se publican solos.'
            : 'Este servidor ya tenía cuenta de escritura: el menú público está conectado.',
        publicado: publicacion,
        ...firestoreSync.estadoSync(),
    });
}

// POST /api/v1/config/firestore/publicar  { purgar?: true }  (sólo admin)
// Sube TODO el catálogo local y borra de Firestore lo que ya no existe aquí.
// Es una orden EXPLÍCITA del dueño, así que ignora la comprobación de «este
// menú publicado no es mío» (services/firestoreSync.js): si el dueño pulsa
// el botón en SU servidor, manda él.
async function publicarFirestore(req, res) {
    if (!firestoreSync.habilitado()) {
        throw ApiError.badRequest(
            'La publicación en Firestore está desactivada (revisa FIRESTORE_SYNC, FIRESTORE_PROJECT_ID y FIREBASE_API_KEY)'
        );
    }

    let resultado;
    try {
        resultado = await firestoreSync.publicarMenuLocal({
            purgar: req.body?.purgar !== false,
            ignorarAfinidad: true,
        });
    } catch (e) {
        throw ApiError.badRequest(`No se pudo publicar el menú: ${e.message}`);
    }

    return res.json({
        ok: true,
        mensaje: `Menú publicado en Firestore (${resultado.productos} productos, ${resultado.categorias} categorías)`,
        ...resultado,
    });
}

// POST /api/v1/config/firestore/probar  (sólo admin)
// Escribe un documento de prueba y lo borra: la forma rápida de saber si
// las reglas de Firestore permiten escribir.
async function probarFirestore(req, res) {
    const r = await firestoreSync.probarSync();
    if (!r.ok) {
        return res.status(502).json({
            ok: false,
            error: {
                message: r.motivo === 'deshabilitado'
                    ? 'La publicación en Firestore está desactivada'
                    : `Firestore rechazó la escritura: ${r.motivo}`,
            },
            ...r,
        });
    }
    return res.json({ ok: true, mensaje: r.mensaje });
}

module.exports = {
    menu, guardarMenu, estado, normalizarMenuUrl,
    firestoreEstado, publicarFirestore, probarFirestore, conectarFirestore,
};
