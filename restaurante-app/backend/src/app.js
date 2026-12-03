// ============================================================
//  app.js — punto de entrada Express
// ============================================================
require('./config/env'); // dotenv primero

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const fs = require('fs');
const path = require('path');

const env = require('./config/env');
const db = require('./config/db'); // aplica schema + seed + admin inicial
const { sembrarDesdeAssets, completarDesdeAssets } = require('./services/archivosIniciales');
const firestoreSync = require('./services/firestoreSync');
const credencialMenu = require('./services/credencialMenu');
const tasaModel = require('./models/tasaModel');
const routes = require('./routes');
const uploadsRoutes = require('./routes/uploads.routes');
const versionRoutes = require('./routes/version.routes');
const { notFoundHandler, errorHandler } = require('./middlewares/errorHandler');
const { corsPolicy } = require('./middlewares/cors');

const app = express();

// ─── Sin ETag en las respuestas JSON ────────────────────────
// Express ponía ETag y el navegador revalidaba: la segunda consulta a
// /tasas volvía 304 «not modified», SIN cuerpo. La tablet usa axios, que
// trata cualquier estado fuera de 2xx como error, así que Configuración
// mostraba «Request failed with status code 304» y se quedaba sin la tasa
// del día (y sin nada de lo que cuelga de ella). Un API consumido por la
// app y por el menú QR no gana nada con 304: aquí cada lectura llega
// completa y fresca.
app.disable('etag');

// ─── Detrás del túnel (Cloudflare) ───────────────────────────
// `cloudflared` corre en la MISMA laptop y conecta por loopback, así que
// con 'loopback' Express lee la IP real del cliente de X-Forwarded-For (y
// el anti fuerza bruta bloquea al que adivina el PIN, no al túnel), pero
// una tablet de la red NO puede inventarse su IP con esa cabecera.
app.set('trust proxy', env.TRUST_PROXY);

// ─── Middlewares globales ────────────────────────────────────
// CORS con lista explícita (ver middlewares/cors.js): red local siempre,
// dominios de Firebase Hosting y de Cloudflare Tunnel, y los orígenes
// extra de CORS_ORIGINS. Se declaran los métodos y cabeceras que usan
// tablet y QR para que el preflight de OPTIONS (Authorization /
// X-Autorizacion) responda siempre.
app.use(cors(corsPolicy()));

// ─── Subida de imágenes de productos ─────────────────────────
// Va ANTES del parser general: una foto en base64 pasa de los 100 kB y
// con el límite general sería rechazada antes de llegar al controlador.
app.use('/api/v1/uploads', uploadsRoutes);

// Cuerpo JSON del resto de la API (consultas y comandas: pequeño a propósito)
app.use(express.json({ limit: '100kb' }));
if (env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

// ─── Archivos estáticos: imágenes de productos y bundles OTA ──
// Las imágenes se sirven localmente (sin CDN): /uploads/cocteles/mojito.jpg
// En desarrollo ambas carpetas viven en el backend; empaquetado (.exe) van
// a la carpeta de datos escribible (ver config/env.js). Al primer arranque
// se siembran desde lo que trae el instalador (fotos + bundle OTA vigente).
const UPLOADS_DIR = env.UPLOADS_DIR;
const UPDATES_DIR = env.UPDATES_DIR;
sembrarDesdeAssets(UPLOADS_DIR, path.join(env.DIR_RECURSOS, 'uploads'));
sembrarDesdeAssets(UPDATES_DIR, path.join(env.DIR_RECURSOS, 'updates'));
// Y en instalaciones que YA existían: las fotos y bundles NUEVOS que traiga
// esta versión del instalador se copian sólo si faltan (nunca se pisa una
// foto que el restaurante ya tenga subida).
completarDesdeAssets(UPLOADS_DIR, path.join(env.DIR_RECURSOS, 'uploads'));
completarDesdeAssets(UPDATES_DIR, path.join(env.DIR_RECURSOS, 'updates'));
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(UPDATES_DIR, { recursive: true });
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/updates', express.static(UPDATES_DIR));

// ─── Healthcheck (público) ───────────────────────────────────
// Disponible en /health, /api/v1 y /api/v1/health (este último es el que
// usa la tablet para el auto-descubrimiento del servidor; /api/v1 sirve
// para comprobar que el servidor/túnel responde en la raíz de la API).
const health = (req, res) => {
    res.json({
        status: 'ok',
        ok: true,
        message: 'API IBIZA Online',
        servicio: 'restaurante-backend',
        hora: new Date().toISOString(),
    });
};
app.get('/health', health);
app.get('/api/v1', health);
app.get('/api/v1/health', health);

// ─── Actualizaciones OTA de la tablet ────────────────────────
// Alias sin versión (`/api/version`) porque la app lo consulta al
// arrancar, antes de saber nada del resto de la API. También queda
// montado en /api/v1/version. Solo devuelve la versión publicada y,
// si hay una nueva, el .zip del bundle web (backend/updates/).
app.use('/api/version', versionRoutes);

// ─── API v1 ──────────────────────────────────────────────────
app.use('/api/v1', routes);

// ─── Errores ─────────────────────────────────────────────────
app.use(notFoundHandler);
app.use(errorHandler);


// ─── Arranque del listener ───────────────────────────────────
// Lo usan dos caminos:
//   · `node src/app.js` / `ibizi-backend.exe`   (require.main === module)
//   · `ibizi-runner.exe`, que sirve esta API y el menú QR del cliente en el
//     MISMO proceso (un único servicio de Windows, sin winsw duplicado).
// Siempre en 0.0.0.0: las tablets de la red local (192.168.x.x) tienen que
// poder entrar; enlazar a 127.0.0.1 dejaría el sistema inaccesible.
function iniciar({ puerto = env.PORT, host = env.HOST } = {}) {
    // Garantiza las tasas de cambio del día al arrancar
    // (si faltan, las crea con la última registrada o el valor por defecto)
    const { fecha, tasas } = tasaModel.tasasDeHoy();
    console.log(`💱 Tasas del día (${fecha}): ` + tasas.map((t) => `${t.moneda}=${t.tasa}`).join(', '));

    // El menú del cliente se lee de Firestore. La sincronización es
    // incremental (un cambio = una escritura), pero un corte de internet
    // hacía perder ese cambio en silencio y el menú público quedaba con el
    // precio viejo. La vigilancia vuelve a publicar el catálogo entero si
    // algo quedó pendiente y una vez al arrancar, para ponerse al día.
    //
    // Antes de esa puesta al día se recupera la credencial del menú: si la
    // instalación no tiene ninguna (es nueva, o alguien borró el .env),
    // Firestore rechazaba TODAS las escrituras y el cliente seguía viendo
    // los precios viejos para siempre. Se crea sola y se guarda.
    credencialMenu.asegurarEnSegundoPlano();
    firestoreSync.iniciarVigilancia();

    const server = app.listen(puerto, host, () => {
        console.log(`🚀 API restaurante escuchando en http://${host}:${puerto} (${env.NODE_ENV})`);
        if (db._adminCreado) {
            console.log(`🔑 Usuario "Administrador" creado con PIN por defecto: ${env.DEFAULT_ADMIN_PIN} — ¡cámbialo!`);
        }
        if (db._meseroCreado) {
            console.log(`🍽️  Usuario "Mesero" creado con PIN por defecto: ${env.DEFAULT_MESERO_PIN} (acceso limitado) — cámbialo en Configuración → Seguridad`);
        }
    });

    // Un fallo al abrir el puerto (EADDRINUSE, EACCES) NO debe tumbar el
    // proceso en silencio: el runner escucha el evento 'error' y lo registra
    // en logs\error.log (es la causa típica del Error 1067 del SCM).
    return server;
}

// Solo arranca el listener cuando se ejecuta directamente
// (los tests importan `app` sin abrir puerto)
if (require.main === module) {
    const server = iniciar();
    module.exports = { app, server };
} else {
    module.exports = { app, iniciar };
}