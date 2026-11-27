// ============================================================
//  test/credencialMenu.test.js — credencial de escritura del menú
//
//  Es el fallo que deja el menú del cliente congelado con los precios
//  viejos: el servidor escribe en Firestore SIN cuenta, las reglas lo
//  rechazan («Missing or insufficient permissions») y el dueño no se entera
//  porque la tablet dice «guardado».
//
//  Aquí se prueba que el servicio consigue esa cuenta sola y, sobre todo,
//  que la guarda en el archivo correcto (el .env junto a los datos, que
//  sobrevive a las actualizaciones del instalador) sin tocar la nube: se
//  reemplaza `fetch` por un doble.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Aislar el entorno ANTES de cargar módulos. IBIZI_DATA_DIR manda el .env
// escribible a un temporal: sin esto, la prueba escribiría la credencial de
// mentira en el .env real del backend.
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'clave-de-test-no-secreta';
process.env.IBIZI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-credencial-'));

const test = require('node:test');
const assert = require('node:assert/strict');

const env = require('../src/config/env');
const credencialMenu = require('../src/services/credencialMenu');
const { configCredencial, olvidarCredencial } = require('../src/services/firebaseAuth');

const RUTA_ENV = env.ENV_PATH;

// ─── Doble de `fetch` ────────────────────────────────────────
const llamadas = [];
const fetchOriginal = globalThis.fetch;

function respuesta(cuerpo, status = 200) {
    return { ok: status >= 200 && status < 300, status, json: async () => cuerpo };
}

let manejador = null;

globalThis.fetch = async (url, opciones = {}) => {
    const llamada = {
        url,
        cuerpo: opciones.body ? JSON.parse(opciones.body) : null,
    };
    llamadas.push(llamada);
    if (manejador) return manejador(llamada);
    return respuesta({});
};

test.after(() => { globalThis.fetch = fetchOriginal; });

// Respuestas típicas de Identity Toolkit.
const okLogin = (email = 'sync@ibiza-menu.local') => respuesta({
    idToken: 'token-de-prueba',
    expiresIn: '3600',
    email,
    localId: 'uid-1',
});

function limpiar() {
    llamadas.length = 0;
    manejador = null;
    olvidarCredencial();
    env.FIRESTORE_SYNC_EMAIL = '';
    env.FIRESTORE_SYNC_PASSWORD = '';
    env.FIRESTORE_SYNC_TOKEN = '';
    env.FIREBASE_API_KEY = 'clave-publica-de-prueba';
    // Las pruebas corren con la publicación apagada (NODE_ENV=test); aquí se
    // enciende para poder ejercitar el alta de la cuenta.
    env.FIRESTORE_SYNC = 'auto';
    try { fs.unlinkSync(RUTA_ENV); } catch { /* todavía no existe */ }
}

const leerEnvEscrito = () => (fs.existsSync(RUTA_ENV) ? fs.readFileSync(RUTA_ENV, 'utf8') : '');

test('sin cuenta de escritura: el estado lo dice (es el caso que rompe el menú)', () => {
    limpiar();
    const estado = credencialMenu.estadoCredencial();
    assert.equal(estado.tipo, 'anonima');
    assert.equal(estado.email, null);
    assert.equal(estado.puedeCrear, true);
});

test('con la publicación apagada no se crean cuentas en el proyecto', async () => {
    limpiar();
    env.FIRESTORE_SYNC = 'off';

    const r = await credencialMenu.asegurar({ crear: true });

    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'deshabilitado');
    assert.equal(llamadas.length, 0);
    assert.equal(leerEnvEscrito(), '');
});

test('sin clave pública no se puede ni crear ni verificar la cuenta', async () => {
    limpiar();
    env.FIREBASE_API_KEY = '';

    const r = await credencialMenu.asegurar();
    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'sin-clave');
    assert.equal(llamadas.length, 0, 'no debe llamar a la red sin clave');
});

test('asegurar crea la cuenta de sync y la guarda en el .env del cliente', async () => {
    limpiar();
    manejador = (llamada) => {
        if (llamada.url.includes('accounts:signUp')) {
            assert.deepEqual(Object.keys(llamada.cuerpo).sort(), ['email', 'password', 'returnSecureToken']);
            assert.equal(llamada.cuerpo.email, 'sync@ibiza-menu.local');
            // La clave la genera el servidor: nunca es vacía ni fija.
            assert.ok(llamada.cuerpo.password.length >= 20);
            return okLogin(llamada.cuerpo.email);
        }
        return okLogin();
    };

    const r = await credencialMenu.asegurar({ crear: true });

    assert.equal(r.ok, true);
    assert.equal(r.creada, true);
    assert.equal(r.email, 'sync@ibiza-menu.local');

    // La clave quedó guardada junto a los datos (no dentro del .exe).
    const guardado = leerEnvEscrito();
    assert.match(guardado, /^FIRESTORE_SYNC_EMAIL=sync@ibiza-menu\.local$/m);
    assert.match(guardado, /^FIRESTORE_SYNC_PASSWORD=.{20,}$/m);
    // Y en memoria, para que el proceso que la creó la use ya mismo.
    assert.equal(env.FIRESTORE_SYNC_EMAIL, 'sync@ibiza-menu.local');
    assert.ok(env.FIRESTORE_SYNC_PASSWORD.length >= 20);
});

test('asegurar verifica la credencial existente con un login real (sin reescribir el .env)', async () => {
    limpiar();
    env.FIRESTORE_SYNC_EMAIL = 'dueno@ejemplo.com';
    env.FIRESTORE_SYNC_PASSWORD = 'clave-ya-configurada';
    manejador = () => okLogin('dueno@ejemplo.com');

    const r = await credencialMenu.asegurar({ crear: true });

    assert.equal(r.ok, true);
    assert.equal(r.creada, false);
    assert.equal(r.motivo, 'existente');
    assert.equal(credencialMenu.estadoCredencial().tipo, 'usuario');
    assert.equal(llamadas.length, 1, 'sólo el login: no se vuelve a crear nada');
    assert.ok(llamadas[0].url.includes('accounts:signInWithPassword'));
    assert.equal(leerEnvEscrito(), '', 'no hay nada que guardar si ya estaba');
});

test('una cuenta indicada a mano que ya existe no se pisa: se explica', async () => {
    limpiar();
    manejador = () => respuesta({ error: { message: 'EMAIL_EXISTS' } }, 400);

    // Con el correo dado por el llamador (--sync-email) se respeta: no se
    // inventa otra cuenta ni se guarda una clave que no funciona.
    const r = await credencialMenu.asegurar({ crear: true, email: 'dueno@ejemplo.com' });

    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'cuenta-existe');
    assert.equal(leerEnvEscrito(), '', 'no se escribe una credencial que no funciona');
    assert.match(credencialMenu.explicar(r), /--sync-password/);
});

test('si la cuenta por defecto ya existe en otra laptop, esta instalación crea la suya', async () => {
    limpiar();
    let altas = 0;
    manejador = (llamada) => {
        if (!llamada.url.includes('accounts:signUp')) return okLogin();
        altas += 1;
        // Primera alta: la cuenta por defecto ya está tomada. La segunda
        // (nombre propio de esta instalación) sí pasa.
        if (altas === 1) {
            assert.equal(llamada.cuerpo.email, 'sync@ibiza-menu.local');
            return respuesta({ error: { message: 'EMAIL_EXISTS' } }, 400);
        }
        assert.match(llamada.cuerpo.email, new RegExp(`^sync-[a-z0-9-]+-[0-9a-f]{6}@ibiza-menu\\.local$`));
        return okLogin(llamada.cuerpo.email);
    };

    const r = await credencialMenu.asegurar({ crear: true });

    assert.equal(r.ok, true);
    assert.equal(r.motivo, 'creada-propia');
    assert.equal(r.creada, true);
    assert.equal(altas, 2, 'un reintento con nombre propio, ni uno más');
    // La credencial que queda guardada es la que de verdad funciona.
    assert.match(leerEnvEscrito(), /^FIRESTORE_SYNC_EMAIL=sync-[a-z0-9-]+-[0-9a-f]{6}@ibiza-menu\.local$/m);
    assert.equal(credencialMenu.estadoCredencial().tipo, 'usuario');
    assert.match(credencialMenu.explicar(r), /creó la suya/);
});

test('al arrancar el servidor la credencial se recupera sola (y no estorba si está apagado)', async () => {
    limpiar();
    manejador = () => okLogin('sync@ibiza-menu.local');
    env.FIRESTORE_SYNC_EMAIL = 'sync@ibiza-menu.local';
    env.FIRESTORE_SYNC_PASSWORD = 'clave-que-sirve';

    const r = await credencialMenu.asegurarEnSegundoPlano();

    assert.equal(r.ok, true, 'arranque normal: la credencial existente se verifica');

    // Con la publicación apagada no se toca la red ni se crea nada.
    limpiar();
    env.FIRESTORE_SYNC = 'off';
    assert.equal(await credencialMenu.asegurarEnSegundoPlano(), null);
    assert.equal(llamadas.length, 0);
});

test('con el proveedor de correo apagado explica qué activar en la consola', async () => {
    limpiar();
    manejador = () => respuesta({ error: { message: 'OPERATION_NOT_ALLOWED' } }, 400);

    const r = await credencialMenu.asegurar({ crear: true });

    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'proveedor-apagado');
    assert.match(credencialMenu.explicar(r), /Correo electrónico\/contraseña/);
});

test('crear:false nunca crea cuentas (un cliente no debe llenar el proyecto de usuarios)', async () => {
    limpiar();
    const r = await credencialMenu.asegurar({ crear: false });

    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'sin-credencial');
    assert.equal(llamadas.length, 0);
});

test('una credencial que ya no sirve se reporta (no se publica con humo)', async () => {
    limpiar();
    env.FIRESTORE_SYNC_EMAIL = 'vieja@ejemplo.com';
    env.FIRESTORE_SYNC_PASSWORD = 'caducada';
    manejador = () => respuesta({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }, 400);

    const r = await credencialMenu.asegurar({ crear: false });

    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'credencial-invalida');
    assert.equal(leerEnvEscrito(), '');
});

test('--sync-email/--sync-password: una cuenta propia se guarda tal cual', async () => {
    limpiar();
    manejador = () => okLogin('menu@mirestaurante.com');

    const r = await credencialMenu.asegurar({ email: 'menu@mirestaurante.com', password: 'clave-del-dueno' });

    assert.equal(r.ok, true);
    assert.equal(credencialMenu.estadoCredencial().email, 'menu@mirestaurante.com');
    const guardado = leerEnvEscrito();
    assert.match(guardado, /^FIRESTORE_SYNC_EMAIL=menu@mirestaurante\.com$/m);
    assert.match(guardado, /^FIRESTORE_SYNC_PASSWORD=clave-del-dueno$/m);
    // No debe haber intentado crearla: ya venía dada.
    assert.equal(llamadas.some((l) => l.url.includes('accounts:signUp')), false);
});

test('sin internet no se guarda a medias: se reporta y el llamador decide', async () => {
    limpiar();
    manejador = () => { throw new Error('Failed to fetch'); };

    const r = await credencialMenu.asegurar({ crear: true });

    assert.equal(r.ok, false);
    assert.equal(r.motivo, 'sin-internet');
    assert.equal(leerEnvEscrito(), '');
});

test('la credencial del .env manda sobre cualquier valor en memoria', () => {
    limpiar();
    env.FIRESTORE_SYNC_EMAIL = 'escrita@ejemplo.com';
    env.FIRESTORE_SYNC_PASSWORD = 'x'.repeat(24);
    credencialMenu.guardarCredencial('nueva@ejemplo.com', 'y'.repeat(24));

    const c = configCredencial();
    assert.equal(c.email, 'nueva@ejemplo.com');
    assert.match(leerEnvEscrito(), /^FIRESTORE_SYNC_EMAIL=nueva@ejemplo\.com$/m);
});
