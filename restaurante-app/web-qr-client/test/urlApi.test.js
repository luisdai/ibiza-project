// ============================================================
//  test/urlApi.test.js — ¿a qué API llama el menú?
//
//  Este es el cálculo que rompió los QR en producción dos veces:
//    · un `.env` con una IP fija se horneaba en el bundle;
//    · y una página https construía `http://<hostname>:4000/…`, que el
//      navegador bloquea por contenido mixto:
//      http://ibiza-menu.web.app:4000/api/v1/autopedido/mesa
//
//  Lo que se comprueba aquí es la regla que lo evita:
//    · página HTTPS → SÓLO API https (configurada). Nunca se deriva del
//      hostname del navegador.
//    · página HTTP local → la API es ese mismo host:4000 (modo sin internet).
//
//  Se ejecuta con:  cd web-qr-client && node --test
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolverApiUrl, normalizarApiUrl, hostEsLocal, origenDeApi } from '../src/services/urlApi.js';

test('Firebase (https) usa la URL inyectada por public/config.js', () => {
    const r = resolverApiUrl({
        hostname: 'ibiza-menu.web.app',
        protocolo: 'https:',
        inyectada: 'https://mi-tunel.trycloudflare.com',
        compilada: 'http://172.10.33.43:4000/api/v1',
    });
    assert.equal(r.url, 'https://mi-tunel.trycloudflare.com/api/v1');
    assert.equal(r.fuente, 'config.js');
    assert.equal(r.https, true);
    assert.equal(r.hostLocal, false);
});

test('Firebase (https) NUNCA construye http://ibiza-menu.web.app:4000', () => {
    const r = resolverApiUrl({ hostname: 'ibiza-menu.web.app', protocolo: 'https:' });
    assert.notEqual(r.url, 'https://ibiza-menu.web.app:4000/api/v1');
    assert.notEqual(r.url, 'http://ibiza-menu.web.app:4000/api/v1');
    assert.equal(r.url, '', 'sin configurar no se inventa una dirección rota');
    assert.equal(r.fuente, 'sin-configurar');
    assert.equal(r.motivo, 'sin-configurar');
});

test('una página https descarta una URL http (contenido mixto)', () => {
    const r = resolverApiUrl({
        hostname: 'ibiza-menu.web.app',
        protocolo: 'https:',
        inyectada: 'http://192.168.1.50:4000',
        compilada: 'http://172.10.33.43:4000/api/v1',
    });
    assert.equal(r.url, '');
    assert.equal(r.fuente, 'sin-configurar');
    assert.equal(r.motivo, 'insegura');
    assert.deepEqual(r.rechazadas, [
        { fuente: 'config.js', motivo: 'insegura' },
        { fuente: 'VITE_API_URL', motivo: 'insegura' },
    ]);
});

test('la constante API_URL_TUNEL del proyecto resuelve la API', () => {
    const r = resolverApiUrl({
        hostname: 'ibiza-menu.web.app',
        protocolo: 'https:',
        constante: 'https://tunel-fijo.midominio.com/',
    });
    assert.equal(r.url, 'https://tunel-fijo.midominio.com/api/v1');
    assert.equal(r.fuente, 'API_URL_TUNEL');
    assert.equal(r.https, true);
});

test('un host pelado se asume HTTPS (es la dirección del túnel)', () => {
    const r = resolverApiUrl({
        hostname: 'ibiza-menu.web.app', protocolo: 'https:',
        inyectada: 'mi-tunel.trycloudflare.com',
    });
    assert.equal(r.url, 'https://mi-tunel.trycloudflare.com/api/v1');
    assert.equal(r.fuente, 'config.js');
});

test('sin config.js se usa VITE_API_URL del build (si es https)', () => {
    const r = resolverApiUrl({
        hostname: 'ibiza-menu.web.app',
        protocolo: 'https:',
        compilada: 'https://tunel-fijo.midominio.com/',
    });
    assert.equal(r.url, 'https://tunel-fijo.midominio.com/api/v1');
    assert.equal(r.fuente, 'VITE_API_URL');
});

test('el menú servido en la red local (http) llama al mismo host en el 4000', () => {
    const r = resolverApiUrl({
        hostname: '192.168.0.13',
        protocolo: 'http:',
        // aunque la compilación traiga una IP vieja horneada…
        compilada: 'http://172.10.33.43:4000/api/v1',
        inyectada: 'https://algo.trycloudflare.com',
    });
    assert.equal(r.url, 'http://192.168.0.13:4000/api/v1');
    assert.equal(r.fuente, 'host');
    assert.equal(r.hostLocal, true);
    assert.equal(r.https, false);
});

test('localhost también es local (y la API es local)', () => {
    const r = resolverApiUrl({ hostname: 'localhost', protocolo: 'http:' });
    assert.equal(r.url, 'http://localhost:4000/api/v1');
    assert.equal(r.fuente, 'host');
});

test('la IP del servidor sólo se usa como respaldo en una página http', () => {
    const http = resolverApiUrl({ hostname: 'menu.midominio.com', protocolo: 'http:', ipServidor: '192.168.0.13' });
    assert.equal(http.url, 'http://192.168.0.13:4000/api/v1');
    assert.equal(http.fuente, 'IP_SERVIDOR');

    const https = resolverApiUrl({ hostname: 'ibiza-menu.web.app', protocolo: 'https:', ipServidor: '192.168.0.13' });
    assert.equal(https.url, '', 'una IP privada nunca sirve al menú publicado');
});

test('normaliza la URL: quita la barra final y añade /api/v1', () => {
    assert.equal(normalizarApiUrl(' https://x.trycloudflare.com/ '), 'https://x.trycloudflare.com/api/v1');
    assert.equal(normalizarApiUrl('https://x.trycloudflare.com/api/v1'), 'https://x.trycloudflare.com/api/v1');
    assert.equal(normalizarApiUrl('x.trycloudflare.com'), 'https://x.trycloudflare.com/api/v1');
    assert.equal(normalizarApiUrl(''), '');
    assert.equal(normalizarApiUrl(null), '');
    assert.equal(normalizarApiUrl('no es una url'), '');
});

test('normalizarApiUrl rechaza http cuando se exige https', () => {
    assert.equal(normalizarApiUrl('http://192.168.1.50:4000', { exigirHttps: true }), '');
    assert.equal(normalizarApiUrl('http://192.168.1.50:4000'), 'http://192.168.1.50:4000/api/v1');
    assert.equal(normalizarApiUrl('http://x.trycloudflare.com', { exigirHttps: true }), '');
});

test('hostEsLocal distingue la red privada de internet', () => {
    for (const h of ['localhost', '127.0.0.1', '192.168.1.5', '10.1.2.3', '172.20.0.9', 'laptop.local', 'servidor']) {
        assert.equal(hostEsLocal(h), true, `debería ser local: ${h}`);
    }
    for (const h of ['ibiza-menu.web.app', '172.32.0.1', '8.8.8.8', '']) {
        assert.equal(hostEsLocal(h), false, `no debería ser local: ${h}`);
    }
});

test('origenDeApi deja el origen para las fotos de /uploads', () => {
    assert.equal(origenDeApi('https://x.trycloudflare.com/api/v1'), 'https://x.trycloudflare.com');
    assert.equal(origenDeApi('http://192.168.0.13:4000/api/v1'), 'http://192.168.0.13:4000');
    assert.equal(origenDeApi(''), '');
});
