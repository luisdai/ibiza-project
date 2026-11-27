// ============================================================
//  test/usuarios.test.js — PIN del administrador y meseros
//
//  Cubre lo que pide el restaurante: el dueño cambia su PIN desde
//  Configuración y da de alta meseros; cada mesero entra con SU PIN y
//  sólo alcanza Mesas, Menú y pedir.
//
//  Dos cuidados al escribir estas pruebas:
//   · IBIZI_DATA_DIR apunta a un temporal ANTES de cargar la app: el
//     endpoint de cambio de PIN ESCRIBE el .env, y sin esto el test
//     modificaría el .env real del proyecto.
//   · Los PINes de los meseros se fijan aquí (dotenv no pisa una variable
//     ya presente en el entorno), para no depender del .env del repo.
//   · Cada prueba crea SUS propios usuarios y el cambio del PIN del
//     administrador va al final: la BD en memoria se comparte dentro del
//     archivo y un test no debe depender de lo que mutó otro.
// ============================================================
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const DIR_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-usuarios-test-'));
process.env.IBIZI_DATA_DIR = DIR_DATOS;
process.env.LOGS_DIR = DIR_DATOS;
process.env.DEFAULT_ADMIN_PIN = '1234';
process.env.DEFAULT_MESERO_PIN = '5678';

const { startServer, request } = require('./helpers');

const ARCHIVO_ENV = path.join(DIR_DATOS, '.env');
const leerEnv = () => (fs.existsSync(ARCHIVO_ENV) ? fs.readFileSync(ARCHIVO_ENV, 'utf8') : '');

const PIN_ADMIN = '1234';
const PIN_MESERO_INICIAL = '5678';   // mesero que siembra db.js

async function entrar(baseUrl, pin) {
    const r = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin } });
    return { status: r.status, token: r.json?.token ?? null, usuario: r.json?.usuario ?? null };
}

async function crearMesero(baseUrl, token, nombre, pin) {
    return request(baseUrl, '/api/v1/usuarios', {
        method: 'POST',
        token,
        body: { nombre, pin, rol: 'mesero' },
    });
}

test('el mesero inicial entra con su PIN y la clave del dueño entra como admin', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const mesero = await entrar(baseUrl, PIN_MESERO_INICIAL);
        assert.equal(mesero.status, 200);
        assert.equal(mesero.usuario.rol, 'mesero');

        const admin = await entrar(baseUrl, PIN_ADMIN);
        assert.equal(admin.status, 200);
        assert.equal(admin.usuario.rol, 'admin');
    } finally {
        await close();
    }
});

test('un mesero NO puede ver los reportes ni gestionar usuarios ni tasas', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const { token: tokenAdmin } = await entrar(baseUrl, PIN_ADMIN);
        await crearMesero(baseUrl, tokenAdmin, 'Solo Mesero', '1111');
        const { token } = await entrar(baseUrl, '1111');

        const reporte = await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token });
        assert.equal(reporte.status, 403, 'el reporte del día es sólo del administrador');

        assert.equal((await request(baseUrl, '/api/v1/usuarios', { token })).status, 403);
        assert.equal((await crearMesero(baseUrl, token, 'Colado', '9999')).status, 403);
        assert.equal(
            (await request(baseUrl, '/api/v1/tasas', {
                method: 'POST',
                token,
                body: { moneda: 'COP', tasa: 1 },
            })).status,
            403
        );

        // Lo que SÍ necesita para trabajar: mesas, menú y abrir cuenta
        assert.equal((await request(baseUrl, '/api/v1/mesas', { token })).status, 200);
        assert.equal((await request(baseUrl, '/api/v1/menu', { token })).status, 200);
        assert.equal(
            (await request(baseUrl, '/api/v1/ordenes', {
                method: 'POST',
                token,
                body: { mesa_id: 1 },
            })).status,
            201
        );
    } finally {
        await close();
    }
});

test('el administrador da de alta un mesero y éste entra con acceso limitado', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const { token } = await entrar(baseUrl, PIN_ADMIN);

        const creado = await crearMesero(baseUrl, token, 'Ana Mesera', '3141');
        assert.equal(creado.status, 201);
        assert.equal(creado.json.usuario.rol, 'mesero');

        const ana = await entrar(baseUrl, '3141');
        assert.equal(ana.status, 200);
        assert.equal(ana.usuario.rol, 'mesero');
        assert.equal(ana.usuario.nombre, 'Ana Mesera');

        assert.equal(
            (await request(baseUrl, '/api/v1/ordenes/reporte-dia', { token: ana.token })).status,
            403
        );
    } finally {
        await close();
    }
});

test('al reasignar el PIN de un mesero, el nuevo entra y el viejo no', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const { token } = await entrar(baseUrl, PIN_ADMIN);

        const creado = await crearMesero(baseUrl, token, 'Beto Mesero', '2222');
        const id = creado.json.usuario.id;

        const cambio = await request(baseUrl, `/api/v1/usuarios/${id}/pin`, {
            method: 'PUT',
            token,
            body: { pin: '2223' },
        });
        assert.equal(cambio.status, 200);

        assert.equal((await entrar(baseUrl, '2223')).status, 200);
        assert.equal((await entrar(baseUrl, '2222')).status, 401);
    } finally {
        await close();
    }
});

test('un mesero desactivado deja de poder entrar; reactivarlo lo devuelve', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const { token } = await entrar(baseUrl, PIN_ADMIN);
        const creado = await crearMesero(baseUrl, token, 'Carla Mesera', '3333');
        const id = creado.json.usuario.id;
        assert.equal((await entrar(baseUrl, '3333')).status, 200);

        const off = await request(baseUrl, `/api/v1/usuarios/${id}/activo`, {
            method: 'PUT',
            token,
            body: { activo: false },
        });
        assert.equal(off.status, 200);
        assert.equal((await entrar(baseUrl, '3333')).status, 401);

        const on = await request(baseUrl, `/api/v1/usuarios/${id}/activo`, {
            method: 'PUT',
            token,
            body: { activo: true },
        });
        assert.equal(on.status, 200);
        assert.equal((await entrar(baseUrl, '3333')).status, 200);
    } finally {
        await close();
    }
});

test('no se admiten dos usuarios con el mismo PIN ni nombres repetidos', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const { token } = await entrar(baseUrl, PIN_ADMIN);

        // El PIN del administrador ya está en uso
        assert.equal((await crearMesero(baseUrl, token, 'Otro Mesero', PIN_ADMIN)).status, 400);

        // Nombre repetido
        assert.equal((await crearMesero(baseUrl, token, 'Ana Mesera', '4321')).status, 400);

        // PIN con formato inválido
        assert.equal((await crearMesero(baseUrl, token, 'Pin Corto', '12')).status, 400);

        // Rol inventado
        assert.equal(
            (await request(baseUrl, '/api/v1/usuarios', {
                method: 'POST',
                token,
                body: { nombre: 'Jefe', pin: '1357', rol: 'superadmin' },
            })).status,
            400
        );
    } finally {
        await close();
    }
});

test('el PIN del administrador no se cambia por la ruta de usuarios', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const { token } = await entrar(baseUrl, PIN_ADMIN);
        const lista = await request(baseUrl, '/api/v1/usuarios', { token });
        const admin = lista.json.usuarios.find((u) => u.rol === 'admin');

        const r = await request(baseUrl, `/api/v1/usuarios/${admin.id}/pin`, {
            method: 'PUT',
            token,
            body: { pin: '1357' },
        });
        assert.equal(r.status, 400);
    } finally {
        await close();
    }
});

// ─── Al final: cambia la clave global, así que va último ────
test('el administrador cambia su PIN: se guarda en el .env y el viejo deja de servir', async () => {
    const { baseUrl, close } = await startServer();
    try {
        const { token } = await entrar(baseUrl, PIN_ADMIN);

        // PIN actual equivocado: 403 y NO toca el .env
        const equivocado = await request(baseUrl, '/api/v1/auth/clave', {
            method: 'POST',
            token,
            body: { pin_actual: '0000', pin_nuevo: '7411' },
        });
        assert.equal(equivocado.status, 403);
        assert.equal(leerEnv(), '', 'no debe escribir el .env si el PIN actual es incorrecto');

        // Cambio correcto
        const cambio = await request(baseUrl, '/api/v1/auth/clave', {
            method: 'POST',
            token,
            body: { pin_actual: PIN_ADMIN, pin_nuevo: '7411' },
        });
        assert.equal(cambio.status, 200);

        // Persistido: sobrevive al reinicio del servicio
        assert.match(leerEnv(), /^APP_PASSWORD=7411$/m);
        assert.match(leerEnv(), /^DEFAULT_ADMIN_PIN=7411$/m);

        // El PIN nuevo entra como admin
        const nuevo = await entrar(baseUrl, '7411');
        assert.equal(nuevo.status, 200);
        assert.equal(nuevo.usuario.rol, 'admin');

        // El viejo ya no, y el mesero sigue igual
        assert.equal((await entrar(baseUrl, PIN_ADMIN)).status, 401);
        assert.equal((await entrar(baseUrl, PIN_MESERO_INICIAL)).status, 200);
    } finally {
        await close();
    }
});
