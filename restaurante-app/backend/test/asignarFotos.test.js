// ============================================================
//  test/asignarFotos.test.js — fotos de la computadora → productos
//
//  Prueba el módulo PURO `services/fotosLocales.js`: nombres normalizados,
//  lectura de la carpeta de fotos y el plan de asignación (qué foto le toca
//  a cada producto). No toca la base de datos ni Firestore.
// ============================================================
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fotosLocales = require('../src/services/fotosLocales');

// ─── Carpeta de fotos de prueba ──────────────────────────────
const CARPETA = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-fotos-'));

function crear(relativo, contenido = 'x') {
    const destino = path.join(CARPETA, ...relativo.split('/'));
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, contenido);
    return destino;
}

crear('cocteles/blue ocean.JPG', 'foto-blue');
crear('cocteles/pina colada.jpg', 'foto-pina');
crear('cocteles/mojito.jpg', 'foto-mojito-a');
crear('bebidas/mojito.png', 'foto-mojito-b');
crear('sueltas/agua mineral.png', 'foto-agua');
crear('cocteles/mojito fresa.jpg', 'foto-mojito-fresa');   // el producto se llama distinto
crear('especial de la casa.jpg', 'foto-especial');   // suelta en la raíz
crear('cocteles/anydesk.exe', 'no es imagen');
crear('cocteles/notas.txt', 'no es imagen');

after(() => fs.rmSync(CARPETA, { recursive: true, force: true }));

const CATEGORIAS = [
    { id: 1, nombre: 'Cocteles' },
    { id: 2, nombre: 'Bebidas' },
];

const productos = (lista) => lista.map((p, i) => ({
    id: i + 1,
    categoria_id: 1,
    imagen: null,
    ...p,
}));

const conPlan = (lista, opciones = {}) => fotosLocales.planDeAsignacion({
    productos: productos(lista),
    categorias: CATEGORIAS,
    fotos: fotosLocales.listarFotos(CARPETA),
    ...opciones,
});

// ─── slug ────────────────────────────────────────────────────
test('slug: normaliza igual que los nombres que viajan con el menú', () => {
    assert.equal(fotosLocales.slug('Blue Ocean'), 'blue-ocean');
    assert.equal(fotosLocales.slug('Piña Colada'), 'pina-colada');
    assert.equal(fotosLocales.slug('  Mojito  '), 'mojito');
    assert.equal(fotosLocales.slug('Beso de Ángel!'), 'beso-de-angel');
    assert.equal(fotosLocales.slug(''), '');
});

// ─── listarFotos ─────────────────────────────────────────────
test('listarFotos: recorre subcarpetas y deja fuera lo que no es imagen', () => {
    const fotos = fotosLocales.listarFotos(CARPETA);
    const relativos = fotos.map((f) => f.relativo).sort();

    assert.deepEqual(relativos, [
        'bebidas/mojito.png',
        'cocteles/blue ocean.JPG',
        'cocteles/mojito fresa.jpg',
        'cocteles/mojito.jpg',
        'cocteles/pina colada.jpg',
        'especial de la casa.jpg',
        'sueltas/agua mineral.png',
    ]);
    // Una foto suelta en la raíz no tiene carpeta: la elige el plan.
    assert.equal(fotos.find((f) => f.relativo === 'especial de la casa.jpg').carpeta, '');
    assert.equal(fotos.find((f) => f.relativo === 'cocteles/blue ocean.JPG').slug, 'blue-ocean');
    assert.equal(fotos.find((f) => f.relativo === 'cocteles/blue ocean.JPG').carpeta, 'cocteles');
    assert.equal(fotos.find((f) => f.relativo === 'cocteles/blue ocean.JPG').ext, '.jpg');
    assert.equal(fotos.find((f) => f.relativo === 'sueltas/agua mineral.png').carpeta, 'sueltas');
});

test('listarFotos: una carpeta que no existe devuelve lista vacía', () => {
    assert.deepEqual(fotosLocales.listarFotos(path.join(CARPETA, 'no-existe')), []);
});

// ─── Plan de asignación ──────────────────────────────────────
test('plan: empareja por nombre y arma la ruta del servidor', () => {
    const plan = conPlan([{ nombre: 'Blue Ocean' }, { nombre: 'Piña Colada' }]);

    assert.equal(plan.asignaciones.length, 2);
    const blue = plan.asignaciones.find((a) => a.producto.nombre === 'Blue Ocean');
    assert.equal(blue.imagen, '/uploads/cocteles/blue-ocean.jpg');
    assert.equal(blue.destinoRel, 'cocteles/blue-ocean.jpg');
    assert.equal(blue.categoria, 'Cocteles');
    assert.equal(blue.reemplaza, false);

    const pina = plan.asignaciones.find((a) => a.producto.nombre === 'Piña Colada');
    assert.equal(pina.imagen, '/uploads/cocteles/pina-colada.jpg');

    // Las fotos que sí se usaron no quedan «sin producto».
    assert.equal(plan.sinProducto.length, 5);
    assert.equal(plan.sinFoto.length, 0);
});

test('plan: con el mismo nombre en dos carpetas gana la de la categoría', () => {
    const plan = conPlan([
        { nombre: 'Mojito', categoria_id: 1 },   // Cocteles → cocteles/mojito.jpg
        { nombre: 'Mojito Bebida', categoria_id: 2 },
    ]);

    const coctel = plan.asignaciones.find((a) => a.producto.nombre === 'Mojito');
    assert.equal(coctel.foto.relativo, 'cocteles/mojito.jpg');
    assert.equal(coctel.candidatas, 2);           // avisa que había dos
    assert.equal(coctel.imagen, '/uploads/cocteles/mojito.jpg');
});

test('plan: la foto se publica donde el dueño la archivó', () => {
    const plan = conPlan([{ nombre: 'Agua Mineral', categoria_id: 2 }]);
    const agua = plan.asignaciones[0];

    assert.equal(agua.foto.relativo, 'sueltas/agua mineral.png');
    assert.equal(agua.imagen, '/uploads/sueltas/agua-mineral.png');   // igual que su carpeta
    assert.equal(agua.categoria, 'Bebidas');
});

test('plan: si el producto ya tiene carpeta, la foto se queda ahí (no se muda)', () => {
    const plan = conPlan([{
        nombre: 'Blue Ocean',
        imagen: '/uploads/bebidas/blue-ocean.png',   // la que puso la tablet
    }], { reemplazar: true });

    assert.equal(plan.asignaciones[0].imagen, '/uploads/bebidas/blue-ocean.jpg');
    assert.equal(plan.asignaciones[0].reemplaza, true);
});

test('plan: una foto suelta en la raíz cae en la carpeta de su categoría', () => {
    const plan = conPlan([{ nombre: 'Especial de la Casa' }]);   // categoría «Cocteles»

    assert.equal(plan.asignaciones[0].imagen, '/uploads/cocteles/especial-de-la-casa.jpg');
});

test('plan: no pisa una foto que vino de otro sitio (URL externa)', () => {
    const plan = conPlan([{
        nombre: 'Blue Ocean',
        imagen: 'https://cdn.mirestaurante.com/blue.jpg',
    }]);

    assert.equal(plan.asignaciones.length, 0);
    assert.equal(plan.intocables.length, 1);
    assert.equal(plan.intocables[0].imagen, 'https://cdn.mirestaurante.com/blue.jpg');
});

test('plan: respeta la foto que ya tenía (y la propone sólo con --reemplazar)', () => {
    const actual = '/uploads/productos/blue-ocean-1789095791043.png';
    const producto = { nombre: 'Blue Ocean', imagen: actual };

    const sinReemplazar = conPlan([producto]);
    assert.equal(sinReemplazar.asignaciones.length, 0);
    assert.equal(sinReemplazar.conFoto.length, 1);
    assert.equal(sinReemplazar.conFoto[0].imagen, actual);
    assert.equal(sinReemplazar.conFoto[0].propuesta, '/uploads/productos/blue-ocean.jpg');

    const conReemplazo = conPlan([producto], { reemplazar: true });
    assert.equal(conReemplazo.asignaciones.length, 1);
    assert.equal(conReemplazo.asignaciones[0].imagen, '/uploads/productos/blue-ocean.jpg');
    assert.equal(conReemplazo.asignaciones[0].reemplaza, true);
});

test('plan: la MISMA ruta no se marca como reemplazo (sólo se compara el archivo)', () => {
    const plan = conPlan([{ nombre: 'Blue Ocean', imagen: '/uploads/cocteles/blue-ocean.jpg' }]);

    assert.equal(plan.asignaciones.length, 1);
    assert.equal(plan.asignaciones[0].reemplaza, false);
    assert.equal(plan.conFoto.length, 0);
});

test('plan: también empareja cuando el archivo se llama como la foto que ya usa', () => {
    const plan = conPlan([{
        nombre: 'Mojito de Fresa',                        // su slug sería mojito-de-fresa
        imagen: '/uploads/cocteles/mojito-fresa.jpg',      // la foto sí se llama mojito-fresa
    }]);

    assert.equal(plan.asignaciones.length, 1);
    assert.equal(plan.asignaciones[0].foto.relativo, 'cocteles/mojito fresa.jpg');
    assert.equal(plan.asignaciones[0].imagen, '/uploads/cocteles/mojito-fresa.jpg');
    assert.equal(plan.asignaciones[0].reemplaza, false);
    assert.equal(plan.conFoto.length, 0);
});

test('plan: informa los productos que se quedan sin foto', () => {
    const plan = conPlan([{ nombre: 'Blue Ocean' }, { nombre: 'Mojito Naranja' }]);

    assert.deepEqual(plan.sinFoto.map((p) => p.nombre), ['Mojito Naranja']);
    assert.equal(plan.asignaciones.length, 1);
});

test('plan: informa las fotos cuyo nombre no coincide con ningún producto', () => {
    const plan = conPlan([{ nombre: 'Blue Ocean' }]);
    const sobrantes = plan.sinProducto.map((f) => f.relativo).sort();

    assert.ok(sobrantes.includes('sueltas/agua mineral.png'));
    assert.ok(sobrantes.includes('bebidas/mojito.png'));
    assert.ok(!sobrantes.includes('cocteles/blue ocean.JPG'));
});

test('plan: sin fotos ni categorías no revienta', () => {
    const plan = fotosLocales.planDeAsignacion({ productos: [{ id: 1, nombre: 'X' }], categorias: [], fotos: [] });
    assert.deepEqual(plan.asignaciones, []);
    assert.equal(plan.sinFoto.length, 1);
});
