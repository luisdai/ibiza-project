// ============================================================
//  test/helpers.js — arranca la API con BD en memoria
//  Cada archivo de test corre en un proceso separado con node --test,
//  así que cada uno tiene su propia base ':memory:' aislada.
// ============================================================

process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'clave-de-test-no-secreta';
process.env.MAX_INTENTOS = '4';
process.env.BLOQUEO_MINUTOS = '15';
process.env.DEFAULT_ADMIN_PIN = '1234';
// La credencial del menú público que el desarrollador tenga en su .env NO
// debe colarse en las pruebas: aquí interesa el caso «sin credencial» (el
// que rompe el menú) y una escritura de verdad contra Firebase desde un
// test sería un accidente. dotenv no pisa lo ya puesto en el entorno, así
// que vaciarlas aquí basta.
process.env.FIRESTORE_SYNC_EMAIL = '';
process.env.FIRESTORE_SYNC_PASSWORD = '';
process.env.FIRESTORE_SYNC_TOKEN = '';

const { app } = require('../src/app');
const db = require('../src/config/db');

// Los ids de los productos salen del orden del seed, así que las pruebas los
// resuelven por nombre: agregar un producto nuevo no debe romperlas.
function idProducto(nombre) {
    const fila = db.prepare('SELECT id FROM productos WHERE nombre = ?').get(nombre);
    if (!fila) throw new Error(`Producto no encontrado en el seed: ${nombre}`);
    return fila.id;
}

async function startServer() {
    const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = server.address().port;
    return {
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r)),
    };
}

async function request(baseUrl, path, { method = 'GET', body, token, headers: extra = {} } = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(baseUrl + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, retryAfter: res.headers.get('retry-after'), json };
}

module.exports = { startServer, request, idProducto };