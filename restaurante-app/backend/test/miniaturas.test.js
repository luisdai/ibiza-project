// ============================================================
//  test/miniaturas.test.js — la miniatura de la foto de un producto
//
//  Lo que se protege aquí: la miniatura que llega de la tablet se guarda tal
//  cual (es la que hace que una foto subida en el local se vea en el menú de
//  internet), pero una basura o una imagen gigante se rechaza antes de llegar
//  a SQLite y a Firestore.
// ============================================================
const test = require('node:test');
const assert = require('node:assert/strict');

const { esMiniatura, validarMiniatura, bytesDeMiniatura, MAX_CARACTERES } = require('../src/services/miniaturas');

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';

// ─── Aceptar ─────────────────────────────────────────────────
test('una miniatura de la tablet se guarda tal cual', () => {
    const r = validarMiniatura(JPEG);
    assert.equal(r.ok, true);
    assert.equal(r.valor, JPEG);
    assert.equal(esMiniatura(JPEG), true);
});

test('no mandar el campo (undefined) deja la miniatura como estaba', () => {
    // La tablet sólo lo manda cuando la foto cambió: un guardado de precio
    // no puede borrar la foto del menú.
    assert.deepEqual(validarMiniatura(undefined), { ok: true, valor: undefined });
});

test('vacío o null significan «sin miniatura» (se borra)', () => {
    assert.deepEqual(validarMiniatura(null), { ok: true, valor: null });
    assert.deepEqual(validarMiniatura(''), { ok: true, valor: null });
    assert.deepEqual(validarMiniatura('   '), { ok: true, valor: null });
});

test('los espacios alrededor no molestan', () => {
    assert.equal(validarMiniatura(`  ${JPEG}  `).valor, JPEG);
});

// ─── Rechazar ────────────────────────────────────────────────
test('lo que no es una imagen embebida se rechaza', () => {
    for (const malo of ['/uploads/x.jpg', 'https://cdn.com/x.jpg', 'hola', 'data:text/plain;base64,AAA']) {
        const r = validarMiniatura(malo);
        assert.equal(r.ok, false, `${malo} debería rechazarse`);
        assert.match(r.motivo, /base64/);
    }
});

test('un data URL de imagen cortado o vacío se rechaza', () => {
    // Sin base64 válido el <img> no mostraría nada: mejor el ícono del
    // producto que una imagen rota.
    assert.equal(validarMiniatura('data:image/jpeg,').ok, false);
    assert.equal(validarMiniatura('data:image/jpeg;base64,***').ok, false);
});

test('una miniatura gigante se rechaza con el tamaño en el mensaje', () => {
    const gigante = `data:image/jpeg;base64,${'A'.repeat(MAX_CARACTERES + 10)}`;
    const r = validarMiniatura(gigante);
    assert.equal(r.ok, false);
    assert.match(r.motivo, /demasiado grande/);
    assert.equal(esMiniatura(gigante), false);
});

test('justo en el tope todavía entra', () => {
    const cabecera = 'data:image/jpeg;base64,';
    const justa = cabecera + 'A'.repeat(MAX_CARACTERES - cabecera.length);
    assert.equal(justa.length, MAX_CARACTERES);
    assert.equal(validarMiniatura(justa).ok, true);
});

// ─── Peso ────────────────────────────────────────────────────
test('bytesDeMiniatura descuenta el 33 % del base64', () => {
    assert.equal(bytesDeMiniatura('data:image/jpeg;base64,AAAAAAAA'), 6);
    assert.equal(bytesDeMiniatura(''), 0);
    assert.equal(bytesDeMiniatura('/uploads/x.jpg'), 0);
});
