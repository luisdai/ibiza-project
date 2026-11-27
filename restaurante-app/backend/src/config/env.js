// ============================================================
//  config/env.js — variables de entorno (dotenv + validación)
// ============================================================
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const dotenv = require('dotenv');

// ─── Menú público por defecto (los QR de las mesas) ──────────
// El menú del cliente vive publicado en Firebase Hosting; los QR impresos
// apuntan ahí (`https://ibiza-menu.web.app/?mesa=2`) para que el cliente lo
// abra con datos móviles, sin depender de la Wi-Fi del local. Una instalación
// que prefiera los QR en la red del restaurante lo vacía desde
// Configuración → «QR del Menú Cliente»: eso escribe `PUBLIC_MENU_URL=` en el
// .env del cliente y el vacío se respeta en los siguientes arranques.
const MENU_PUBLICO_DEFECTO = 'https://ibiza-menu.web.app';

// Raíz del código (backend/). Empaquetado con @yao-pkg/pkg esta ruta vive
// DENTRO del snapshot, que es de solo lectura.
const RAIZ_CODIGO = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(RAIZ_CODIGO, '.env') });

// ─── Modo empaquetado (.exe con pkg) ─────────────────────────
// El ejecutable lleva el código en un snapshot de solo lectura: la base de
// datos, las fotos subidas y los bundles OTA NO pueden escribirse ahí. Se
// resuelven contra una carpeta escribible (IBIZI_DATA_DIR o
// %PROGRAMDATA%\IbiziServer). En desarrollo DATA_DIR queda vacío y todo
// sigue igual que siempre.
const EMPAQUETADO = Boolean(process.pkg);

const DATA_DIR = process.env.IBIZI_DATA_DIR
    || (EMPAQUETADO
        ? path.join(process.env.PROGRAMDATA || process.env.APPDATA || os.tmpdir(), 'IbiziServer')
        : '');

if (DATA_DIR) {
    // Ajustes editables en la máquina del cliente sin recompilar el .exe.
    // `override` a propósito: este archivo manda sobre lo que traiga el .exe.
    dotenv.config({ path: path.join(DATA_DIR, '.env'), override: true });
}

// Ruta del .env ESCRIBIBLE desde la aplicación: es donde se persiste el PIN
// del administrador cuando se cambia desde Configuración → Seguridad. En el
// .exe es %PROGRAMDATA%\IbiziServer\.env (junto a los datos, sobrevive a las
// actualizaciones); en desarrollo, el .env del backend.
const ENV_PATH = DATA_DIR ? path.join(DATA_DIR, '.env') : path.join(RAIZ_CODIGO, '.env');

// Ruta de la base de datos: absoluta si la piden así; en modo empaquetado
// siempre fuera del snapshot (y por tanto escribible).
function rutaBd(configurado) {
    if (configurado === ':memory:') return ':memory:';
    if (configurado && path.isAbsolute(configurado)) return configurado;
    if (EMPAQUETADO) return path.join(DATA_DIR, 'database', 'restaurante.db');
    return configurado || './database/restaurante.db';
}

// De dónde se siembran los datos iniciales al primer arranque (fotos del
// catálogo y bundle OTA): en desarrollo la raíz del backend; empaquetado, la
// carpeta del .exe, donde el instalador copia «uploads» y «updates» como
// archivos normales (así no engordan el ejecutable).
const DIR_RECURSOS = EMPAQUETADO ? path.dirname(process.execPath) : RAIZ_CODIGO;

// Carpetas de datos. En desarrollo siguen dentro del proyecto; empaquetado
// van a DATA_DIR.
const UPLOADS_DIR = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : (EMPAQUETADO ? path.join(DATA_DIR, 'uploads') : path.join(RAIZ_CODIGO, 'uploads'));

const UPDATES_DIR = process.env.UPDATES_DIR
    ? path.resolve(process.env.UPDATES_DIR)
    : (EMPAQUETADO ? path.join(DATA_DIR, 'updates') : path.join(RAIZ_CODIGO, 'updates'));

// Carpeta de logs del servidor. Empaquetado vive junto a los datos, para que
// sea escribible y sobreviva a las actualizaciones:
//   %PROGRAMDATA%\IbiziServer\logs\error.log
const LOGS_DIR = process.env.LOGS_DIR
    ? path.resolve(process.env.LOGS_DIR)
    : (EMPAQUETADO ? path.join(DATA_DIR, 'logs') : path.join(RAIZ_CODIGO, 'logs'));

function entero(valor, defecto, nombre) {
    const n = Number.parseInt(valor ?? '', 10);
    if (Number.isNaN(n) || n < 0) {
        console.warn(`[env] "${nombre}" inválido (${valor}), usando ${defecto}`);
        return defecto;
    }
    return n;
}

// PORT=0 o inválido (p. ej. variables del entorno del sistema)
// → se usa el puerto por defecto 4000 (nunca puerto efímero).
const PORT = entero(process.env.PORT, 4000, 'PORT') || 4000;

// El entorno se lee una sola vez: lo usa NODE_ENV y la sincronización con
// Firestore (que se apaga sola en las pruebas para no escribir en la nube).
const NODE_ENV = process.env.NODE_ENV || 'development';

const env = {
    NODE_ENV,
    PORT,
    HOST: process.env.HOST || '0.0.0.0',
    JWT_SECRET: process.env.JWT_SECRET || '',
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '12h',
    DB_PATH: rutaBd(process.env.DB_PATH),
    ENV_PATH,

    // ─── Empaquetado (.exe) y carpetas escribibles ────────
    EMPAQUETADO,
    RAIZ_CODIGO,
    DIR_RECURSOS,
    DATA_DIR,
    UPLOADS_DIR,
    UPDATES_DIR,
    LOGS_DIR,
    MAX_INTENTOS: entero(process.env.MAX_INTENTOS, 4, 'MAX_INTENTOS'),
    BLOQUEO_MINUTOS: entero(process.env.BLOQUEO_MINUTOS, 15, 'BLOQUEO_MINUTOS'),
    DEFAULT_ADMIN_PIN: process.env.DEFAULT_ADMIN_PIN || '1234',

    // PIN inicial del mesero: se usa SOLO para crear el primer usuario de
    // rol 'mesero' si todavía no existe ninguno (el admin lo cambia y crea
    // los demás desde Configuración → Seguridad).
    DEFAULT_MESERO_PIN: String(process.env.DEFAULT_MESERO_PIN || '5678').trim(),

    // ─── Clave global del sistema (login de admin y mesero) ──
    // APP_PASSWORD es el nombre canónico; ADMIN_PIN se acepta como alias.
    // Con esta clave entra CUALQUIER usuario desde la tablet: el servidor
    // local del restaurante usa un único PIN, no un directorio de usuarios
    // con credenciales distintas por rol. Vacía = solo PINes de la BD.
    APP_PASSWORD: String(process.env.APP_PASSWORD || process.env.ADMIN_PIN || '').trim(),

    // ─── Servidores estáticos que sirve el propio runner ─────
    // (interfaz de la tablet en 8090 y menú QR del cliente en 8092;
    //  ambos en el MISMO proceso que esta API)
    QR_PORT: entero(process.env.QR_PORT, 8092, 'QR_PORT'),
    TABLET_PORT: entero(process.env.TABLET_PORT, 8090, 'TABLET_PORT'),

    // ─── Acceso remoto: Firebase Hosting + Cloudflare Tunnel ──
    // Orígenes extra permitidos por CORS (además de los locales y de los
    // dominios de Firebase/trycloudflare, que siempre se aceptan). Lista
    // separada por comas; sirve para un dominio propio del túnel
    // (p. ej. «https://menu.mirestaurante.com»).
    CORS_ORIGINS: String(process.env.CORS_ORIGINS || '').trim(),

    // Nivel de confianza del proxy inverso (el túnel de Cloudflare corre en
    // la MISMA laptop y conecta por loopback). Con 'loopback', `req.ip` (y
    // por tanto el anti fuerza bruta) ve la IP real del cliente que llega
    // por el túnel, pero una tablet de la red NO puede falsear su IP con
    // una cabecera X-Forwarded-For.
    TRUST_PROXY: process.env.TRUST_PROXY || 'loopback',

    // URL pública del menú del cliente (p. ej. https://ibiza-menu.web.app).
    // Cuando está puesta, los QR de las mesas apuntan ahí en vez de a la IP
    // local; se cambia desde Configuración → «QR del Menú Cliente».
    //
    // Sin la clave en el .env se usa el menú publicado de IBIZA; con la clave
    // VACÍA (`PUBLIC_MENU_URL=`, que es lo que deja el botón de Configuración
    // al borrarla) se respeta el vacío y los QR vuelven a la IP del local.
    PUBLIC_MENU_URL: process.env.PUBLIC_MENU_URL === undefined
        ? MENU_PUBLICO_DEFECTO
        : String(process.env.PUBLIC_MENU_URL).trim(),
    // El valor por defecto, para que el instalador (`--setup`) escriba el
    // mismo cuando todavía no hay .env del cliente.
    MENU_PUBLICO_DEFECTO,

    // Datos del túnel de Cloudflare (los escribe `--tunel <TOKEN>`); sólo
    // se usan para mostrarlos en el diagnóstico.
    CLOUDFLARE_TOKEN: String(process.env.CLOUDFLARE_TOKEN || '').trim(),
    CLOUDFLARE_HOSTNAME: String(process.env.CLOUDFLARE_HOSTNAME || '').trim(),

    // ─── Catálogo en Cloud Firestore (menú del cliente) ──────
    // El menú del cliente (web-qr) se lee de Firestore; este backend lo
    // publica cada vez que cambia un producto o una categoría. Ver
    // services/firestoreSync.js.
    //
    // El proyecto y la clave pública vienen con el valor real del local
    // para que la laptop del cliente publique «sin configurar nada»: son
    // los MISMOS datos que viajan dentro del bundle web (no son secretos;
    // la seguridad son las reglas de Firestore, no ocultar la clave).
    FIRESTORE_PROJECT_ID: String(process.env.FIRESTORE_PROJECT_ID || 'ibiza-menu').trim(),
    FIREBASE_API_KEY: String(process.env.FIREBASE_API_KEY || 'AIzaSyBRzB6SXwUuLbF0TjscOM9epvOW9Ga-wqY').trim(),

    // auto = publica si hay proyecto y clave (lo normal); on = forzado (los
    // errores quedan en el log); off = no publica nada.
    FIRESTORE_SYNC: String(
        process.env.FIRESTORE_SYNC || (NODE_ENV === 'test' ? 'off' : 'auto')
    ).toLowerCase().trim(),

    // Credencial de escritura (opcional). Con reglas que exigen autenticación
    // (`allow write: if request.auth != null`) hay que dar una de las dos:
    //   · un token OAuth (cuenta de servicio)  → FIRESTORE_SYNC_TOKEN
    //   · un usuario de Firebase Auth          → FIRESTORE_SYNC_EMAIL/_PASSWORD
    // Sin nada, se escribe anónimamente (sólo vale mientras las reglas lo
    // permitan; es el modo de migración).
    FIRESTORE_SYNC_TOKEN: String(process.env.FIRESTORE_SYNC_TOKEN || '').trim(),
    FIRESTORE_SYNC_EMAIL: String(process.env.FIRESTORE_SYNC_EMAIL || '').trim(),
    FIRESTORE_SYNC_PASSWORD: String(process.env.FIRESTORE_SYNC_PASSWORD || ''),

    // ¿Se republica el catálogo entero al arrancar? En el servidor del
    // restaurante sí: es la puesta al día después de un corte de luz o de
    // internet. En una laptop de DESARROLLO no: su catálogo es una copia de
    // pruebas, y publicarlo le cambiaría los precios al restaurante y le
    // borraría los platos que no estén en esa copia (ver services/firestoreSync.js).
    FIRESTORE_PUBLICAR_AL_ARRANCAR: String(process.env.FIRESTORE_PUBLICAR_AL_ARRANCAR || 'on')
        .toLowerCase().trim() !== 'off',

    // Emulador local de Firestore (pruebas sin tocar la nube), host:puerto.
    FIRESTORE_EMULATOR_HOST: String(process.env.FIRESTORE_EMULATOR_HOST || '').trim(),

    // ─── Fotos de producto en Cloud Storage (Firebase) ───────
    // APAGADO a propósito: Cloud Storage exige el plan **Blaze** y en este
    // proyecto el bucket todavía no existe (el endpoint del bucket responde
    // 404), así que el camino normal de las fotos es LOCAL:
    //
    //     imagenes/  →  backend/uploads/  →  bundle del menú  →  firebase deploy
    //     (backend/scripts/asignar-fotos.js + scripts/publicar-menu.js)
    //
    // El código de Storage sigue aquí (services/imagenesCloud.js) para el día
    // que se active el plan: entonces basta con FIREBASE_STORAGE=on, el bucket
    // y las reglas (storage.rules).
    //
    // Bucket: el que crea Firebase para el proyecto (Storage → Files, arriba).
    FIREBASE_STORAGE_BUCKET: String(process.env.FIREBASE_STORAGE_BUCKET || 'ibiza-menu.firebasestorage.app').trim(),
    // off (por defecto) = las fotos sólo viven en el local/sitio publicado;
    // auto = sube si hay bucket + credencial; on = forzado (los errores
    // quedan visibles en el log).
    FIREBASE_STORAGE: String(
        process.env.FIREBASE_STORAGE || 'off'
    ).toLowerCase().trim(),

    // ─── Impresora térmica de red (ESC/POS por LAN) ──────────
    // Vacío → el endpoint /imprimir-comanda devuelve vista previa.
    PRINTER_HOST: process.env.PRINTER_HOST || '',
    PRINTER_PORT: entero(process.env.PRINTER_PORT, 9100, 'PRINTER_PORT'),
    PRINTER_TYPE: process.env.PRINTER_TYPE || 'epson',

    // ─── Impresora USB de ESTA computadora ───────────────────
    // Nombre EXACTO con el que Windows la tiene instalada (el que sale en
    // Configuración → Impresoras, p. ej. «POS-58»). Es sólo el valor por
    // defecto: la tablet elige la impresora en Configuración y la manda en
    // cada trabajo (ver services/impresoraUsbService.js).
    PRINTER_USB_NAME: process.env.PRINTER_USB_NAME || '',
};

if (!env.JWT_SECRET) {
    if (EMPAQUETADO) {
        // Nunca se arranca una instalación real con el secreto de desarrollo:
        // se genera uno y se guarda en el .env del cliente (junto a los datos).
        env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
        try {
            fs.mkdirSync(DATA_DIR, { recursive: true });
            fs.appendFileSync(path.join(DATA_DIR, '.env'), `\nJWT_SECRET=${env.JWT_SECRET}\n`);
            console.log('[env] JWT_SECRET generado y guardado en el .env del cliente');
        } catch (e) {
            console.warn(`[env] no se pudo persistir JWT_SECRET: ${e.message}`);
        }
    } else {
        console.warn('[env] ⚠️  JWT_SECRET vacío. Usando secreto inseguro de desarrollo. Configúralo en .env');
        env.JWT_SECRET = 'dev-secreto-inseguro-cambiar';
    }
}

module.exports = env;