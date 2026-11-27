// ============================================================
//  test/imagen.test.js — URL de la foto del producto
//
//  Lo que se protege aquí: una ruta del servidor (`/uploads/…`) tiene que
//  resolverse a la COPIA que viaja con el menú (`/imagenes/…`), porque es
//  la única que se ve con la laptop del local apagada.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import { candidatosImagen, rutaEnMenu, urlImagen } from '../src/utils/imagen.js';

// ─── La ruta del servidor → la copia del menú ────────────────
test('rutaEnMenu: /uploads/… es /imagenes/…', () => {
    assert.equal(rutaEnMenu('/uploads/cocteles/blue-ocean.jpg'), '/imagenes/cocteles/blue-ocean.jpg');
    assert.equal(rutaEnMenu('uploads/mojito.jpg'), '/imagenes/mojito.jpg');
});

test('rutaEnMenu: lo que ya está o no es /uploads/ se respeta', () => {
    assert.equal(rutaEnMenu('/imagenes/cocteles/x.jpg'), '/imagenes/cocteles/x.jpg');
    assert.equal(rutaEnMenu('/otra/x.jpg'), '/otra/x.jpg');
    assert.equal(rutaEnMenu('https://cdn.com/x.jpg'), 'https://cdn.com/x.jpg');
    assert.equal(rutaEnMenu('data:image/png;base64,AAA'), 'data:image/png;base64,AAA');
    assert.equal(rutaEnMenu(''), '');
    assert.equal(rutaEnMenu(null), '');
});

// ─── La foto se ve SIN base configurada (ese es el arreglo) ──
test('sin CDN configurado manda la copia del menú', () => {
    assert.deepEqual(
        candidatosImagen({ imagen: '/uploads/cocteles/mojito.jpg' }),
        ['/imagenes/cocteles/mojito.jpg']
    );
});

test('el respaldo del local va al final, para fotos nuevas', () => {
    // Una foto subida después de publicar sólo existe en la laptop: primero
    // se intenta la copia y, si no está, el backend.
    assert.deepEqual(
        candidatosImagen(
            { imagen: '/uploads/productos/nueva.jpg' },
            { respaldo: 'http://192.168.1.50:4000' }
        ),
        ['/imagenes/productos/nueva.jpg', 'http://192.168.1.50:4000/uploads/productos/nueva.jpg']
    );
});

test('un CDN propio se intenta primero', () => {
    assert.deepEqual(
        candidatosImagen(
            { imagen: '/uploads/cocteles/x.jpg' },
            { base: 'https://menu.ibiza.com', respaldo: 'http://192.168.1.50:4000' }
        ),
        [
            'https://menu.ibiza.com/uploads/cocteles/x.jpg',
            '/imagenes/cocteles/x.jpg',
            'http://192.168.1.50:4000/uploads/cocteles/x.jpg',
        ]
    );
});

test('la base acepta o no barra final y rutas sin barra inicial', () => {
    assert.deepEqual(
        candidatosImagen({ imagen: 'uploads/x.jpg' }, { base: 'https://cdn.com/' }),
        ['https://cdn.com/uploads/x.jpg', '/imagenes/x.jpg']
    );
});

test('no se repite la misma URL dos veces', () => {
    const urls = candidatosImagen(
        { imagen: '/imagenes/x.jpg' },
        { respaldo: 'http://10.0.0.5:4000' }
    );
    assert.deepEqual(urls, ['/imagenes/x.jpg', 'http://10.0.0.5:4000/imagenes/x.jpg']);
});

// ─── Casos límite ────────────────────────────────────────────
test('URL absoluta: se respeta aunque haya base', () => {
    const url = 'https://firebasestorage.googleapis.com/v0/b/x/o/mojito.jpg';
    assert.deepEqual(candidatosImagen({ imagen: url }, { base: 'https://otro.com' }), [url]);
    assert.deepEqual(candidatosImagen({ imagen: '//cdn.ejemplo.com/a.jpg' }), ['//cdn.ejemplo.com/a.jpg']);
    assert.deepEqual(candidatosImagen({ imagen: 'data:image/png;base64,AAA' }), ['data:image/png;base64,AAA']);
});

test('sin imagen no se inventa una ruta rota', () => {
    assert.deepEqual(candidatosImagen({ imagen: '' }), []);
    assert.deepEqual(candidatosImagen({ imagen: '   ' }), []);
    assert.deepEqual(candidatosImagen(null), []);
    assert.deepEqual(candidatosImagen({}), []);
    assert.equal(urlImagen({ imagen: '' }, 'https://x.com'), null);
});

test('urlImagen devuelve la primera opción', () => {
    assert.equal(urlImagen({ imagen: '/uploads/a.jpg' }), '/imagenes/a.jpg');
    assert.equal(
        urlImagen({ imagen: '/uploads/a.jpg' }, 'https://cdn.com'),
        'https://cdn.com/uploads/a.jpg'
    );
});
