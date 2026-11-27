// ============================================================
//  test/cors.test.js — política de orígenes (Firebase + túnel)
//
//  La API se publica por Cloudflare Tunnel para que el menú del cliente
//  (servido desde Firebase Hosting) pueda pedir su comanda. Antes se
//  reflejaba CUALQUIER origen; ahora hay lista blanca. Estas pruebas fijan
//  el contrato: la red local siempre entra, los dominios del menú entran,
//  y una web ajena NO recibe cabeceras CORS.
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, request } = require('./helpers');
const { origenPermitido, hostEsLocal, origenesExtra } = require('../src/middlewares/cors');

let server, baseUrl;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
});

after(async () => {
    await server.close();
});

test('sin cabecera Origin se permite (curl, app nativa, same-origin)', () => {
    assert.equal(origenPermitido(null), true);
    assert.equal(origenPermitido(''), true);
});

test('los orígenes de la red local se permiten siempre', () => {
    for (const origen of [
        'http://localhost:8090',
        'http://127.0.0.1:8092',
        'http://192.168.0.13:8090',
        'http://10.0.0.7:8092',
        'http://172.16.5.9:8090',
        'http://servidor.local:8090',
    ]) {
        assert.equal(origenPermitido(origen), true, `debería permitirse: ${origen}`);
    }
});

test('los dominios de Firebase Hosting y de Cloudflare Tunnel se permiten', () => {
    for (const origen of [
        'https://ibizi.web.app',
        'https://ibizi-restaurante.firebaseapp.com',
        'https://algo-random.trycloudflare.com',
        'https://tunel.cfargotunnel.com',
    ]) {
        assert.equal(origenPermitido(origen), true, `debería permitirse: ${origen}`);
    }
});

test('una web cualquiera NO se permite', () => {
    for (const origen of [
        'https://sitio-ajeno.com',
        'https://ibizi.web.app.evil.com',
        'http://8.8.8.8:8090',
        'no-es-una-url',
    ]) {
        assert.equal(origenPermitido(origen), false, `no debería permitirse: ${origen}`);
    }
});

test('CORS_ORIGINS añade orígenes extra (dominio propio del menú)', () => {
    const extra = origenesExtra('https://menu.mirestaurante.com/, https://otro.midominio.com');
    assert.equal(origenPermitido('https://menu.mirestaurante.com', extra), true);
    assert.equal(origenPermitido('https://otro.midominio.com', extra), true);
    assert.equal(origenPermitido('https://menu.mirestaurante.com.evil.com', extra), false);
});

test('hostEsLocal distingue la red privada de internet', () => {
    assert.equal(hostEsLocal('192.168.1.10'), true);
    assert.equal(hostEsLocal('localhost'), true);
    assert.equal(hostEsLocal('ibizi.web.app'), false);
    assert.equal(hostEsLocal('172.32.0.1'), false); // fuera del rango privado
});

test('la API responde cabeceras CORS al menú de Firebase', async () => {
    const res = await fetch(`${baseUrl}/api/v1/config/menu`, {
        headers: { Origin: 'https://ibizi.web.app' },
    });
    assert.equal(res.status, 200);
    assert.equal(await res.json().then((j) => j.ok), true);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://ibizi.web.app');
});

test('el preflight de la tablet (OPTIONS) responde al menú local', async () => {
    const res = await fetch(`${baseUrl}/api/v1/config/menu`, {
        method: 'OPTIONS',
        headers: {
            Origin: 'http://192.168.0.13:8090',
            'Access-Control-Request-Method': 'PUT',
            'Access-Control-Request-Headers': 'authorization',
        },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://192.168.0.13:8090');
    assert.match(res.headers.get('access-control-allow-headers') || '', /authorization/i);
});

test('la API NO manda cabeceras CORS a un origen ajeno (pero responde)', async () => {
    // El rechazo de CORS es del NAVEGADOR: el servidor sigue atendiendo la
    // petición (los clientes nativos no aplican CORS), simplemente no le da
    // permiso al sitio ajeno para leer la respuesta.
    const res = await fetch(`${baseUrl}/api/v1/config/menu`, {
        headers: { Origin: 'https://sitio-ajeno.com' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
});
