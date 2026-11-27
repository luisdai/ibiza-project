// ============================================================
//  test/cloudflared.test.js — túnel de Cloudflare
//
//  El túnel es lo que publica la API local en internet (HTTPS) para que el
//  menú del cliente, servido desde Firebase Hosting, pueda pedir comanda.
//  Estas pruebas fijan lo que se puede romper sin darse cuenta:
//   · dónde se busca cloudflared.exe (lo deja el instalador en bin\),
//   · que sin token no se toca el sistema,
//   · que la URL del túnel rápido se reconoce en la salida del programa.
// ============================================================
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tunel = require('../scripts/lib/cloudflared');
const { parsearArgs } = require('../scripts/setup-client-laptop');

test('«--tunel» sin token no se come la opción siguiente', () => {
    const o = parsearArgs(['--tunel', '--dir-datos', 'C:\\datos']);
    assert.equal(o.modo, 'tunel');
    assert.equal(o.tokenTunel, '');
    assert.equal(o.dirDatos, 'C:\\datos', 'la carpeta de datos se sigue leyendo');
});

test('«--tunel <TOKEN> --menu-publico <URL>» queda bien parseado', () => {
    const o = parsearArgs(['--tunel', 'eyJhIjoiTWlUdW5lbCJ9', '--menu-publico', 'https://ibizi.web.app']);
    assert.equal(o.modo, 'tunel');
    assert.equal(o.tokenTunel, 'eyJhIjoiTWlUdW5lbCJ9');
    assert.equal(o.menuPublico, 'https://ibizi.web.app');
});

test('«--tunel-estado» y «--tunel-quitar» son modos del runner', () => {
    assert.equal(parsearArgs(['--tunel-estado']).modo, 'tunel-estado');
    assert.equal(parsearArgs(['--tunel-quitar']).modo, 'tunel-quitar');
    assert.equal(parsearArgs(['--tunel-rapido']).modo, 'tunel-rapido');
    assert.equal(parsearArgs(['--server']).modo, 'server');
});

test('busca cloudflared.exe en la carpeta bin del instalador', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-tunel-'));
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    const exe = path.join(bin, 'cloudflared.exe');
    fs.writeFileSync(exe, '');

    assert.equal(tunel.buscarCloudflared({ dirInstalacion: dir, binDir: bin }), exe);

    fs.rmSync(dir, { recursive: true, force: true });
});

test('sin cloudflared en la carpeta indicada no inventa una ruta', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-tunel-vacio-'));
    const encontrado = tunel.buscarCloudflared({
        dirInstalacion: dir,
        binDir: path.join(dir, 'bin'),
    });
    // Puede existir una instalación global en el equipo de desarrollo: lo
    // que se comprueba es que NUNCA devuelve una ruta inventada.
    assert.ok(encontrado === null || fs.existsSync(encontrado));

    fs.rmSync(dir, { recursive: true, force: true });
});

test('sin token no se instala nada (y el mensaje lo dice)', () => {
    const r = tunel.instalarServicio({ token: '' });
    assert.equal(r.ok, false);
    assert.match(r.mensaje, /TOKEN/i);
});

test('el token con espacios no se cuela como argumento vacío', () => {
    const r = tunel.instalarServicio({ token: '   ' });
    assert.equal(r.ok, false);
    assert.match(r.mensaje, /TOKEN/i);
});

test('reconoce la URL pública de un túnel rápido en la salida de cloudflared', () => {
    const salida = 'INF |  https://lindo-cafe-feliz-1234.trycloudflare.com  |  ' +
        'Your quick Tunnel has been created!';
    const m = tunel.RE_TRYCLOUDFLARE.exec(salida);
    assert.equal(m[0], 'https://lindo-cafe-feliz-1234.trycloudflare.com');
    assert.equal(tunel.RE_TRYCLOUDFLARE.test('https://ibizi.web.app'), false);
});

test('el estado del servicio siempre trae un detalle legible', () => {
    const estado = tunel.servicioEstado();
    assert.equal(typeof estado.instalado, 'boolean');
    assert.equal(typeof estado.corriendo, 'boolean');
    assert.ok(estado.detalle.length > 0);
});
