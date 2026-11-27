// ============================================================
//  services/credencialMenu.js — credencial de escritura del menú público
//
//  Las reglas de Firestore del menú (web-qr-client/firestore.rules) sólo
//  dejan escribir a quien está autenticado (`allow write: if request.auth != null`).
//  El servidor del restaurante necesita por tanto una cuenta: sin ella cada
//  precio guardado en la tablet se queda en «reintento» para siempre y el
//  menú del cliente sigue mostrando el anterior:
//
//      403 Missing or insufficient permissions.
//
//  Este módulo consigue esa cuenta SIN abrir la consola de Firebase:
//
//    · si el .env ya trae credencial, la VERIFICA (un login de verdad);
//    · si no hay ninguna, CREA la cuenta dedicada `sync@ibiza-menu.local`
//      con una clave aleatoria y la guarda en el .env del cliente
//      (%PROGRAMDATA%\IbiziServer\.env), así sobrevive a las actualizaciones
//      del instalador y no viaja dentro del .exe.
//
//  Es una cuenta de servicio del menú: no es el correo personal del dueño ni
//  sirve para entrar a nada más.
//
//  Por qué a mano y no con el SDK de Firebase Auth: el backend se empaqueta
//  con @yao-pkg/pkg en un .exe de un solo archivo; la API REST de Identity
//  Toolkit es sólo `fetch` y no arrastra dependencias nativas.
// ============================================================
const crypto = require('crypto');
const os = require('os');
const env = require('../config/env');
const { registrarError } = require('./logger');
const { guardarVariable } = require('./archivoEnv');
const { configCredencial, tokenDeEscritura, olvidarCredencial } = require('./firebaseAuth');

// Cuenta de servicio del menú. Es la que documentan las reglas del proyecto.
const CUENTA_POR_DEFECTO = 'sync@ibiza-menu.local';
// Dominio de las cuentas de servicio: no recibe correo, es sólo un
// identificador para Firebase Auth.
const DOMINIO = 'ibiza-menu.local';

// ─── Estado ──────────────────────────────────────────────────
//  ¿Este servidor puede escribir en el menú público, y con qué cuenta?
function estadoCredencial() {
    const c = configCredencial();
    return {
        proyecto: c.proyecto || null,
        // 'usuario' = cuenta de Firebase Auth · 'token' = token OAuth fijo
        // · 'anonima' = escribe sin autenticarse (las reglas lo rechazan).
        tipo: c.token ? 'token' : (c.email ? 'usuario' : 'anonima'),
        email: c.email || null,
        // Se puede crear la cuenta? Hace falta la clave pública del proyecto.
        puedeCrear: Boolean(c.clave),
    };
}

// Clave aleatoria para la cuenta de sync. 32 caracteres base64url: entra de
// sobra en cualquier gestor de contraseñas y no la teclea nadie.
function claveAleatoria() {
    return crypto.randomBytes(24).toString('base64url');
}

// Cuenta propia de ESTA instalación. Se usa cuando la cuenta por defecto ya
// existe en el proyecto pero este equipo no tiene su clave: las reglas del
// menú sólo exigen estar autenticado (`request.auth != null`), no ser un
// usuario concreto, así que una cuenta nueva sirve igual y el dueño no tiene
// que entrar a la consola de Firebase a recuperar nada.
function correoPropio(indice = 0) {
    const equipo = String(os.hostname() || 'laptop')
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 20);
    return `sync-${equipo}-${crypto.randomBytes(3).toString('hex')}${indice ? `-${indice}` : ''}@${DOMINIO}`;
}

// ─── Persistencia ────────────────────────────────────────────
//  Se guardan en el .env del cliente (el mismo donde vive el PIN del admin),
//  no dentro del .exe: así un `--setup` de actualización no las borra y cada
//  instalación tiene su propia cuenta.
function guardarCredencial(email, password) {
    const ruta = guardarVariable('FIRESTORE_SYNC_EMAIL', email);
    guardarVariable('FIRESTORE_SYNC_PASSWORD', password);
    // En memoria también: el proceso que acaba de crearla la usa ya mismo.
    env.FIRESTORE_SYNC_EMAIL = email;
    env.FIRESTORE_SYNC_PASSWORD = password;
    olvidarCredencial();
    return ruta;
}

// ─── Creación de la cuenta ───────────────────────────────────
//  `accounts:signUp` de Identity Toolkit. Con la clave pública del proyecto
//  (la misma que viaja en el bundle web) se puede crear una cuenta si el
//  proveedor «Correo electrónico/contraseña» está activo en Authentication.
async function crearCuenta(email, password, clave) {
    const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(clave)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, returnSecureToken: true }),
        }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const motivo = data.error?.message || `HTTP ${res.status}`;
        const e = new Error(motivo);
        e.codigo = motivo;
        e.status = res.status;
        throw e;
    }
    return data;
}

// ─── Creación de la cuenta propia ────────────────────────────
//  Mismo alta que la cuenta por defecto, pero con un nombre que sólo puede
//  existir en esta instalación. Tres intentos: si el azar choca, se repite.
async function crearCuentaPropia(clave, claveProyecto) {
    let ultimo = null;
    for (let intento = 0; intento < 3; intento += 1) {
        const correo = correoPropio(intento);
        try {
            await crearCuenta(correo, clave, claveProyecto);
            return { correo, clave };
        } catch (e) {
            ultimo = e;
            if (!/EMAIL_EXISTS/.test(String(e?.codigo || e?.message || ''))) throw e;
        }
    }
    throw ultimo ?? new Error('no se pudo crear la cuenta propia del menú');
}

// ─── API pública ─────────────────────────────────────────────
//  `asegurar()` es idempotente y es lo único que tienen que llamar los
//  llamadores (el runner, el endpoint de la tablet, la puesta en marcha):
//
//      const r = await asegurar();     // r.ok === true → se puede escribir
//
//  Devuelve { ok, creada, email, motivo } y NUNCA lanza: quien publica el
//  menú decide qué hacer con el motivo.
async function asegurar({ crear = true, email, password } = {}) {
    const c = configCredencial();

    // Con la publicación apagada (FIRESTORE_SYNC=off: pruebas, un local sin
    // internet) no se crean cuentas ni se guarda nada.
    if (String(env.FIRESTORE_SYNC || '').toLowerCase().trim() === 'off') {
        return { ok: false, motivo: 'deshabilitado', mensaje: 'La publicación del menú está apagada (FIRESTORE_SYNC=off)' };
    }

    if (!c.clave) {
        return { ok: false, motivo: 'sin-clave', mensaje: 'Falta FIREBASE_API_KEY: no se puede autenticar con Firebase' };
    }

    // 1) El llamador puede pasar la credencial explícitamente (--sync-email).
    if (email && password) {
        guardarCredencial(String(email).trim(), password);
    }

    // 2) ¿Ya hay credencial? Se comprueba con un login real: un email con
    //    clave caducada es indistinguible de no tener nada.
    const actual = configCredencial();
    if (actual.email && actual.password) {
        try {
            olvidarCredencial();
            await tokenDeEscritura();
            return { ok: true, creada: false, email: actual.email, motivo: 'existente' };
        } catch (e) {
            registrarError('credencial', `la credencial del menú no sirve (${actual.email}): ${e.message}`);
            if (!crear) {
                return { ok: false, motivo: 'credencial-invalida', email: actual.email, mensaje: e.message };
            }
            // Cae al alta: se intenta crear la cuenta dedicada.
        }
    }

    if (!crear) {
        return { ok: false, motivo: 'sin-credencial', mensaje: 'No hay cuenta de escritura configurada' };
    }

    // 3) Alta de la cuenta dedicada y guardado en el .env.
    const nuevoEmail = String(email || CUENTA_POR_DEFECTO).trim();
    const nuevaClave = password || claveAleatoria();
    try {
        await crearCuenta(nuevoEmail, nuevaClave, c.clave);
        return await confirmarCuenta(nuevoEmail, nuevaClave, 'creada');
    } catch (e) {
        const codigo = String(e?.codigo || e?.message || '');
        // La cuenta por defecto ya existe (la creó otra instalación) y este
        // equipo no tiene su clave: se crea una propia en vez de dejar el
        // menú del cliente congelado. Sólo cuando el correo lo eligió este
        // módulo: si vino dado por el llamador, se respeta y se informa.
        if (/EMAIL_EXISTS/.test(codigo) && !email) {
            try {
                const propia = await crearCuentaPropia(nuevaClave, c.clave);
                return await confirmarCuenta(propia.correo, propia.clave, 'creada-propia');
            } catch (e2) {
                const codigo2 = String(e2?.codigo || e2?.message || '');
                registrarError('credencial', `no se pudo crear la cuenta propia del menú: ${codigo2}`);
                return { ok: false, motivo: 'error', mensaje: codigo2 };
            }
        }
        const motivo = /EMAIL_EXISTS/.test(codigo) ? 'cuenta-existe'
            : /OPERATION_NOT_ALLOWED|SIGNUP/.test(codigo) ? 'proveedor-apagado'
                : /INVALID_EMAIL|INVALID_PASSWORD|WEAK_PASSWORD/.test(codigo) ? 'datos-invalidos'
                    : /Failed to fetch|ENOTFOUND|EAI_AGAIN|timeout/i.test(codigo) ? 'sin-internet'
                        : 'error';
        registrarError('credencial', `no se pudo crear la cuenta de sync del menú (${nuevoEmail}): ${codigo}`);
        return { ok: false, motivo, email: nuevoEmail, mensaje: codigo };
    }
}

// Guarda la credencial recién creada y comprueba que sirve de verdad (un
// token emitido por Firebase). Si el token no llega, no se deja escrito un
// archivo que no funciona: se devuelve el fallo.
async function confirmarCuenta(correo, clave, motivo) {
    const ruta = guardarCredencial(correo, clave);
    try {
        await tokenDeEscritura();
    } catch (e) {
        registrarError('credencial', `la cuenta del menú no dio token (${correo}): ${e.message}`);
        return { ok: false, motivo: 'credencial-invalida', email: correo, mensaje: e.message };
    }
    return { ok: true, creada: true, email: correo, archivo: ruta, motivo };
}

// ─── Arranque del servidor ───────────────────────────────────
//  Deja la credencial lista sin frenar el arranque: si falta (instalación
//  nueva, o alguien borró el .env) se crea y se guarda; si existe pero ya no
//  sirve, queda dicho en el log y en el diagnóstico de la tablet. La
//  publicación del catálogo la hace la vigilancia de firestoreSync, que
//  vuelve a subir todo 20 s después de arrancar.
function asegurarEnSegundoPlano() {
    if (String(env.FIRESTORE_SYNC || '').toLowerCase().trim() === 'off') return Promise.resolve(null);
    return asegurar({ crear: true })
        .then((r) => {
            if (r.ok && r.creada) console.log(`🔐 Menú público: ${explicar(r)}`);
            else if (!r.ok) console.warn(`⚠️  Menú público: ${explicar(r)}`);
            return r;
        })
        .catch((e) => {
            registrarError('credencial', `no se pudo preparar la credencial del menú: ${e.message}`);
            return null;
        });
}

// Texto para la consola del runner / el diagnóstico de la tablet.
function explicar(r) {
    switch (r?.motivo) {
        case 'existente':
            return `ya estaba configurada (${r.email})`;
        case 'creada':
            return `cuenta creada y guardada (${r.email})`;
        case 'creada-propia':
            return `la cuenta ${CUENTA_POR_DEFECTO} ya existía en el proyecto, así que esta instalación creó la suya (${r.email})`;
        case 'cuenta-existe':
            return `la cuenta ${r.email} ya existe en Firebase pero este equipo no tiene su clave. `
                + 'Ponla con --sync-password <clave> (o bórrala en Authentication → Users y vuelve a intentarlo).';
        case 'proveedor-apagado':
            return 'Firebase Auth tiene apagado el proveedor «Correo electrónico/contraseña». '
                + 'Actívalo en la consola → Compilación → Authentication → Método de acceso.';
        case 'sin-internet':
            return 'no hubo conexión con Firebase';
        case 'sin-clave':
            return 'falta FIREBASE_API_KEY en el .env';
        case 'sin-credencial':
            return 'no hay ninguna cuenta de escritura configurada';
        case 'deshabilitado':
            return 'la publicación del menú está apagada (FIRESTORE_SYNC=off)';
        default:
            return `no se pudo preparar la credencial (${r?.mensaje || r?.motivo || 'error'})`;
    }
}

module.exports = {
    CUENTA_POR_DEFECTO,
    DOMINIO,
    asegurar,
    asegurarEnSegundoPlano,
    estadoCredencial,
    guardarCredencial,
    explicar,
};
