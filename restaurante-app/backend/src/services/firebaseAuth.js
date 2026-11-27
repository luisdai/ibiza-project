// ============================================================
//  services/firebaseAuth.js — credencial de escritura de Firebase
//
//  La usan los dos módulos que publican cosas en la nube del local:
//
//    · services/firestoreSync.js   → el catálogo (precios, productos…)
//    · services/imagenesCloud.js   → las fotos de producto (Storage)
//
//  Ambos usan la MISMA credencial del .env del cliente:
//
//      FIRESTORE_SYNC_TOKEN=<token OAuth>            (opcional)
//      FIRESTORE_SYNC_EMAIL / FIRESTORE_SYNC_PASSWORD (opcional)
//
//  Con email/clave se entra con Firebase Auth (Identity Toolkit) y se usa
//  el ID token; así las reglas pueden exigir `request.auth != null` tanto
//  en Firestore como en Cloud Storage. El token se cachea hasta poco antes
//  de caducar (una hora) y se olvida al recibir un 401/403.
//
//  Por qué REST y no el SDK: el backend se empaqueta con @yao-pkg/pkg en
//  un .exe de un solo archivo y el SDK arrastra módulos nativos que pkg no
//  puede empaquetar. `fetch` no añade dependencias.
// ============================================================
const env = require('../config/env');

// Datos de la credencial (los mismos que lee firestoreSync para su estado).
function configCredencial() {
    return {
        proyecto: String(env.FIRESTORE_PROJECT_ID || '').trim(),
        clave: String(env.FIREBASE_API_KEY || '').trim(),
        token: String(env.FIRESTORE_SYNC_TOKEN || '').trim(),
        email: String(env.FIRESTORE_SYNC_EMAIL || '').trim(),
        password: String(env.FIRESTORE_SYNC_PASSWORD || ''),
    };
}

// ID token cacheado (módulo): evita un login por cada foto o cada precio.
let credencial = { token: '', expira: 0 };

// Devuelve el Bearer token de escritura, o '' si no hay credencial
// configurada (el llamador decidirá si escribe anónimo o se salta la nube).
async function tokenDeEscritura() {
    const c = configCredencial();
    // Un token OAuth explícito (cuenta de servicio) manda sobre todo.
    if (c.token) return c.token;
    if (!c.email || !c.password) return '';
    if (credencial.token && Date.now() < credencial.expira) return credencial.token;

    const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(c.clave)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: c.email, password: c.password, returnSecureToken: true }),
        }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.idToken) {
        const e = new Error(`no se pudo iniciar sesión como ${c.email}: ${data.error?.message ?? res.status}`);
        e.status = res.status;
        throw e;
    }
    // 60 s de margen antes de la caducidad real (una hora).
    credencial = {
        token: data.idToken,
        expira: Date.now() + (Number(data.expiresIn) || 3600) * 1000 - 60_000,
    };
    return credencial.token;
}

// El token viejo se descarta (un 401/403 en la nube significa que caducó).
function olvidarCredencial() {
    credencial = { token: '', expira: 0 };
}

module.exports = { configCredencial, tokenDeEscritura, olvidarCredencial };
