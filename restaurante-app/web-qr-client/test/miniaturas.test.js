// ============================================================
//  test/miniaturas.test.js — la foto que viaja por Firestore
//
//  Lo que se protege aquí: una miniatura sólo se usa si es una imagen de
//  verdad y si corresponde a la foto que el producto usa HOY. Sin esto, el
//  menú podría mostrar (o dejar de mostrar) la foto equivocada.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import { correspondeAlProducto, claveMiniatura, esMiniatura } from '../src/utils/miniaturas.js';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const WEBP = 'data:image/webp;base64,UklGRhIAAABXRUJQ';

// ─── ¿Es una miniatura? ──────────────────────────────────────
test('acepta los data URL de imagen que genera la tablet', () => {
    assert.equal(esMiniatura(JPEG), true);
    assert.equal(esMiniatura(PNG), true);
    assert.equal(esMiniatura(WEBP), true);
    assert.equal(esMiniatura(`  ${JPEG}  `), true);   // con espacios se acepta
});

test('rechaza cualquier cosa que no sea una imagen embebida', () => {
    assert.equal(esMiniatura(''), false);
    assert.equal(esMiniatura('   '), false);
    assert.equal(esMiniatura(null), false);
    assert.equal(esMiniatura(undefined), false);
    assert.equal(esMiniatura('/uploads/cocteles/mojito.jpg'), false);
    assert.equal(esMiniatura('https://cdn.com/foto.jpg'), false);
    assert.equal(esMiniatura('data:text/plain;base64,AAA'), false);
    // Un data URL de imagen sin base64 (o vacío) no sirve como <img>.
    assert.equal(esMiniatura('data:image/jpeg,'), false);
});

// ─── ¿Corresponde a la foto actual? ──────────────────────────
test('la miniatura se acepta cuando es la de la foto que el producto usa hoy', () => {
    const producto = { id: 12, imagen: '/uploads/productos/coca-cola.jpg' };
    assert.equal(correspondeAlProducto({ miniatura: JPEG, imagen: '/uploads/productos/coca-cola.jpg' }, producto), true);
});

test('si el producto cambió de foto, la miniatura vieja NO se usa', () => {
    // Cambiar de foto en la tablet y no haber publicado una miniatura nueva
    // no puede dejar al cliente mirando la foto anterior.
    const producto = { id: 12, imagen: '/uploads/productos/coca-cola-2l.jpg' };
    assert.equal(correspondeAlProducto({ miniatura: JPEG, imagen: '/uploads/productos/coca-cola.jpg' }, producto), false);
});

test('sin ruta guardada se acepta (documentos de una versión anterior)', () => {
    assert.equal(correspondeAlProducto({ miniatura: JPEG }, { imagen: '/uploads/x.jpg' }), true);
    assert.equal(correspondeAlProducto({ miniatura: JPEG, imagen: '' }, { imagen: '/uploads/x.jpg' }), true);
});

test('un documento sin miniatura nunca se usa, aunque traiga la ruta', () => {
    assert.equal(correspondeAlProducto({ imagen: '/uploads/x.jpg' }, { imagen: '/uploads/x.jpg' }), false);
    assert.equal(correspondeAlProducto(null, { imagen: '/uploads/x.jpg' }), false);
    assert.equal(correspondeAlProducto({ miniatura: 'no-es-imagen' }, { imagen: '/uploads/x.jpg' }), false);
});

// ─── Caché ───────────────────────────────────────────────────
test('la clave de caché cambia si cambia la foto (no revive la anterior)', () => {
    const a = claveMiniatura({ id: 7, imagen: '/uploads/a.jpg' });
    const b = claveMiniatura({ id: 7, imagen: '/uploads/b.jpg' });
    assert.notEqual(a, b);
    assert.equal(a, claveMiniatura({ id: 7, imagen: '/uploads/a.jpg' }));
});
