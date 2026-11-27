// ============================================================
//  firebase.js — Firebase App + Cloud Firestore (menú del cliente)
//
//  El menú del cliente vive en Cloud Firestore (colecciones `categorias`
//  y `productos`), así que la tablet o el teléfono del comensal lee el
//  menú DIRECTO de Google: sin túneles, sin depender de que la laptop
//  del local esté encendida para VER la carta.
//
//  ⚠️ Lo único que sigue necesitando el backend local es ENVIAR el pedido
//     (`/autopedido/comanda`), porque ahí está la impresora y la cuenta.
//     Ver `services/menuCliente.js` (lectura) y `services/api.js` (pedido).
//
//  ── Configuración ────────────────────────────────────────────
//  Los valores salen, por orden, de:
//    1. `import.meta.env.VITE_FIREBASE_*`  (build de Vite, archivo .env)
//    2. `process.env.VITE_FIREBASE_*`      (scripts de Node: publicar menú)
//    3. los DEFAULTS de aquí abajo         (el proyecto real del restaurante)
//
//  Estas claves NO son secretas: viajan dentro del bundle y cualquiera
//  puede verlas en el navegador. La seguridad real son las REGLAS de
//  Firestore (`firestore.rules`): lectura pública del catálogo y
//  escritura sólo desde el backend/sincronizador. Nunca pongas aquí la
//  clave de un service account (esa sí es privada).
// ============================================================
import { initializeApp, getApp, getApps } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

// Proyecto del restaurante. Se pueden sobrescribir con variables de
// compilación (VITE_FIREBASE_PROJECT_ID, etc.) para otro local.
const DEFAULTS = {
    apiKey: 'AIzaSyBRzB6SXwUuLbF0TjscOM9epvOW9Ga-wqY',
    authDomain: 'ibiza-menu.firebaseapp.com',
    projectId: 'ibiza-menu',
    storageBucket: 'ibiza-menu.firebasestorage.app',
    messagingSenderId: '633499275476',
    appId: '1:633499275476:web:87c086a1636270c588ab41',
};

// `import.meta.env` existe en Vite (navegador) y en el bundle; en un script
// de Node (`node scripts/...`) es undefined, así que se cae a process.env.
const ENV = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : {};
const PROC = (typeof process !== 'undefined' && process.env) ? process.env : {};

function valor(clave, porDefecto) {
    const v = ENV[clave] ?? PROC[clave];
    return v === undefined || v === null || v === '' ? porDefecto : v;
}

export const firebaseConfig = {
    apiKey: valor('VITE_FIREBASE_API_KEY', DEFAULTS.apiKey),
    authDomain: valor('VITE_FIREBASE_AUTH_DOMAIN', DEFAULTS.authDomain),
    projectId: valor('VITE_FIREBASE_PROJECT_ID', DEFAULTS.projectId),
    storageBucket: valor('VITE_FIREBASE_STORAGE_BUCKET', DEFAULTS.storageBucket),
    messagingSenderId: valor('VITE_FIREBASE_MESSAGING_SENDER_ID', DEFAULTS.messagingSenderId),
    appId: valor('VITE_FIREBASE_APP_ID', DEFAULTS.appId),
};

// Sin proyecto ni clave no hay nada que consultar: el menú se comporta
// como antes (backend local) y `menuCliente.js` hace el respaldo.
export const FIRESTORE_CONFIGURADO = Boolean(firebaseConfig.projectId && firebaseConfig.apiKey);

// ─── Nombres de las colecciones ──────────────────────────────
// Configurables por si otro local usa otras (no debería hacer falta).
export const COLECCIONES = {
    categorias: valor('VITE_FIRESTORE_COL_CATEGORIAS', 'categorias'),
    productos: valor('VITE_FIRESTORE_COL_PRODUCTOS', 'productos'),
    // Miniaturas de las fotos de producto (una por producto): la foto
    // comprimida que se muestra cuando la del sitio publicado no está.
    fotos: valor('VITE_FIRESTORE_COL_FOTOS', 'fotos'),
    config: valor('VITE_FIRESTORE_COL_CONFIG', 'config'),
};

// Documento con las tasas del día (USD/COP/VES). El menú muestra los
// precios en pesos, y ese cálculo necesita la tasa COP; el sincronizador
// la publica aquí junto al catálogo.
export const DOC_TASAS = valor('VITE_FIRESTORE_DOC_TASAS', 'tasas');

// Cuántos productos/categorías se leen por consulta. El catálogo de un
// restaurante cabe de sobra en una sola página (límite de Firestore: 1 MB).
export const LIMITE_DOCS = Number(valor('VITE_FIRESTORE_LIMITE', 1000)) || 1000;

let app = null;
let db = null;

// App de Firebase (una sola instancia aunque el módulo se importe varias veces).
export function appFirebase() {
    if (!FIRESTORE_CONFIGURADO) {
        throw new Error('Firebase sin configurar (falta projectId o apiKey)');
    }
    if (!app) {
        app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    }
    return app;
}

// Instancia de Firestore (perezosa: no se inicializa si el menú no la usa).
export function dbFirestore() {
    if (!FIRESTORE_CONFIGURADO) {
        throw new Error('Firebase sin configurar (falta projectId o apiKey)');
    }
    if (!db) db = getFirestore(appFirebase());
    return db;
}
