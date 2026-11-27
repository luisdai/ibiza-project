// ============================================================
//  test/repararFotos.test.js — la foto que ya no está se arregla
//  con la copia que sí está
//
//  Prueba el módulo PURO `services/repararFotos.js`: reconocer el nombre
//  normalizado y el nombre sin conectores, desempatar entre el .jpg y el
//  .png del mismo producto y no repetir una foto entre dos fichas.
//  No toca la base de datos ni Firestore.
// ============================================================
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repararFotos = require('../src/services/repararFotos');

// ─── Carpeta de fotos de prueba ──────────────────────────────
const CARPETA = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-reparar-'));

function crear(relativo, contenido = 'x') {
    const destino = path.join(CARPETA, ...relativo.split('/'));
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, contenido);
    return destino;
}

crear('cocteles/dragon-paradise.jpg', 'foto-dragon');
crear('cocteles/bob-marley.jpg', 'foto-bob-jpg');
crear('cocteles/bob-marley.png', 'foto-bob-png');     // el mismo producto, otro formato
crear('cocteles/mojito-naranja.jpg', 'foto-mojito-naranja');
crear('cocteles/tequila-sunrise.png', 'foto-tequila');  // sólo existe en png
crear('productos/picada-1789000000000.jpg', 'foto-picada');   // lo que había antes de la subida
crear('cocteles/notas.txt', 'no es imagen');

after(() => fs.rmSync(CARPETA, { recursive: true, force: true }));

const disponibles = () => repararFotos.listarDisponibles(CARPETA);

// Un catálogo de juguete: sólo importan el nombre y la foto que usa hoy.
const catalogo = (lista) => lista.map((p, i) => ({ id: i + 1, imagen: null, ...p }));

const existeEn = (rutas) => {
    const set = new Set(rutas);
    return (imagen) => set.has(imagen);
};

// ─── Nombres ─────────────────────────────────────────────────
test('sinMarcaDeTiempo: quita los milisegundos que pone la subida', () => {
    assert.equal(repararFotos.sinMarcaDeTiempo('dragon-paradise-1789336424909'), 'dragon-paradise');
    assert.equal(repararFotos.sinMarcaDeTiempo('dragon-paradise'), 'dragon-paradise');
    assert.equal(repararFotos.sinMarcaDeTiempo('margarita-123'), 'margarita-123');   // muy corto: es parte del nombre
});

test('slugEsencial: los conectores no distinguen una foto de otra', () => {
    assert.equal(repararFotos.slugEsencial('Mojito de Naranja'), 'mojito-naranja');
    assert.equal(repararFotos.slugEsencial('Picada para 1 persona'), 'picada-1-persona');
    assert.equal(repararFotos.slugEsencial('Mojito de Naranja'), repararFotos.slugEsencial('Mojito naranja'));
});

test('listarDisponibles: ignora lo que no es una imagen y sabe la ruta publicada', () => {
    const fotos = disponibles();
    assert.deepEqual(
        fotos.map((f) => f.imagen).sort(),
        [
            '/uploads/cocteles/bob-marley.jpg',
            '/uploads/cocteles/bob-marley.png',
            '/uploads/cocteles/dragon-paradise.jpg',
            '/uploads/cocteles/mojito-naranja.jpg',
            '/uploads/cocteles/tequila-sunrise.png',
            '/uploads/productos/picada-1789000000000.jpg',
        ]
    );
});

// ─── El plan ─────────────────────────────────────────────────
test('una foto que no está se reapunta a la que se llama como el producto', () => {
    const plan = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Dragón Paradise', imagen: '/uploads/productos/dragon-paradise-1789336424909.jpg' },
        ]),
        disponibles: disponibles(),
        existe: existeEn(['/uploads/cocteles/dragon-paradise.jpg']),
    });

    assert.equal(plan.arreglos.length, 1);
    assert.equal(plan.arreglos[0].a, '/uploads/cocteles/dragon-paradise.jpg');
    assert.equal(plan.sinArreglo.length, 0);
});

test('el nombre sin conectores también cuenta (Mojito de Naranja → mojito-naranja)', () => {
    const plan = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Mojito de naranja', imagen: '/uploads/productos/mojito-de-naranja-1789341426522.jpg' },
        ]),
        disponibles: disponibles(),
        existe: existeEn([]),   // ninguna de las que hay hoy sirve
    });

    assert.deepEqual(plan.arreglos.map((a) => a.a), ['/uploads/cocteles/mojito-naranja.jpg']);
});

test('con .jpg y .png del mismo nombre gana el que algún producto ya usa', () => {
    const conConocida = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Bob Marley', imagen: '/uploads/productos/bob-marley-1789335726889.jpg' },
        ]),
        disponibles: disponibles(),
        existe: existeEn([]),
        conocidas: new Set(['cocteles/bob-marley.png']),
    });
    assert.deepEqual(conConocida.arreglos.map((a) => a.a), ['/uploads/cocteles/bob-marley.png']);
});

test('sin pistas, entre .jpg y .png gana el formato más liviano', () => {
    const sinPistas = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Bob Marley', imagen: '/uploads/productos/bob-marley-1789335726889.jpg' },
        ]),
        disponibles: disponibles(),
        existe: existeEn([]),
    });
    assert.deepEqual(sinPistas.arreglos.map((a) => a.a), ['/uploads/cocteles/bob-marley.jpg']);
});

test('dos productos no terminan con la misma foto', () => {
    const plan = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Bob Marley', imagen: '/uploads/productos/bob-marley-1.jpg' },
            { nombre: 'Bob Marley', imagen: '/uploads/productos/bob-marley-2.jpg' },
        ]),
        disponibles: disponibles(),
        existe: existeEn([]),
    });

    assert.equal(plan.arreglos.length, 1);
    assert.equal(plan.sinArreglo.length, 1);   // el segundo no tiene otra copia: no se comparte
});

test('lo que ya está bien y las fotos de otro sitio no se tocan', () => {
    const plan = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Blue Ocean', imagen: '/uploads/cocteles/blue-ocean.jpg' },
            { nombre: 'Bebida', imagen: 'https://cdn.example.com/bebida.jpg' },
            { nombre: 'Sin foto', imagen: null },
        ]),
        disponibles: disponibles(),
        existe: existeEn(['/uploads/cocteles/blue-ocean.jpg']),
    });

    assert.equal(plan.arreglos.length, 0);
    assert.equal(plan.yaBien.length, 2);           // la local y la externa
    assert.deepEqual(plan.sinFoto.map((p) => p.nombre), ['Sin foto']);
});

test('una foto que ya está en el equipo pero con nombre viejo se arregla igual', () => {
    // El archivo quedó en el servidor, pero el producto apunta a la versión
    // con marca de tiempo: el nombre sin marca es el que sirve.
    const plan = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Picada para 1 persona', imagen: '/uploads/productos/picada-1789000000000.jpg' },
        ]),
        disponibles: disponibles(),
        existe: existeEn(['/uploads/productos/picada-1789000000000.jpg']),
    });
    assert.equal(plan.arreglos.length, 0);         // existe: no hay nada que reparar
    assert.equal(plan.yaBien.length, 1);
});

test('sin ninguna copia parecida el producto queda pendiente, no se inventa una foto', () => {
    const plan = repararFotos.planDeReparacion({
        productos: catalogo([
            { nombre: 'Cóctel inventado', imagen: '/uploads/productos/coctel-inventado-1789336424909.jpg' },
        ]),
        disponibles: disponibles(),
        existe: existeEn([]),
    });

    assert.equal(plan.arreglos.length, 0);
    assert.equal(plan.sinArreglo.length, 1);
    assert.equal(plan.sinArreglo[0].de, '/uploads/productos/coctel-inventado-1789336424909.jpg');
});
