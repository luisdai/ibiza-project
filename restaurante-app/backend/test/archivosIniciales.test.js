// ============================================================
//  test/archivosIniciales.test.js — siembra de las carpetas del .exe
//
//  Empaquetado, el instalador trae `uploads/` (fotos del catálogo) y
//  `updates/` (bundle OTA) al lado del .exe, y la app los copia a la
//  carpeta de datos escribible del cliente:
//
//    · primer arranque (destino vacío) → se copia todo
//    · instalación que ya existía      → `completarDesdeAssets` copia
//                                        SÓLO lo que falta, sin pisar
//                                        nunca una foto del restaurante
//
//  Son funciones puras sobre el sistema de archivos: aquí se prueban con
//  carpetas temporales, sin levantar el servidor.
// ============================================================
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const { sembrarDesdeAssets, completarDesdeAssets, contarArchivos } = require('../src/services/archivosIniciales');

// Carpeta temporal nueva por prueba (y su limpieza al terminar).
function tempDir(t, nombre) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ibizi-${nombre}-`));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

// Árbol de assets típico del instalador: dos subcarpetas y un archivo suelto.
function crearAssets(raiz) {
    const uploads = path.join(raiz, 'uploads');
    fs.mkdirSync(path.join(uploads, 'cocteles'), { recursive: true });
    fs.mkdirSync(path.join(uploads, 'cocteles', 'narguile'), { recursive: true });
    fs.writeFileSync(path.join(uploads, 'cocteles', 'blue-ocean.jpg'), 'foto azul');
    fs.writeFileSync(path.join(uploads, 'cocteles', 'cuba-libre.jpg'), 'foto cuba libre');
    fs.writeFileSync(path.join(uploads, 'cocteles', 'narguile', 'narguile.jpeg'), 'foto narguile');
    return uploads;
}

const leer = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const existe = (dir, rel) => fs.existsSync(path.join(dir, rel));

test('sembrarDesdeAssets copia todo el árbol cuando el destino está vacío', (t) => {
    const raiz = tempDir(t, 'siembra');
    const origen = crearAssets(raiz);
    const destino = path.join(raiz, 'datos', 'uploads');

    const copiados = sembrarDesdeAssets(destino, origen);

    assert.equal(copiados, 3);
    assert.equal(leer(destino, 'cocteles/blue-ocean.jpg'), 'foto azul');
    assert.equal(leer(destino, 'cocteles/narguile/narguile.jpeg'), 'foto narguile');
});

test('sembrarDesdeAssets no toca una carpeta que ya tiene archivos', (t) => {
    const raiz = tempDir(t, 'siembra-existente');
    const origen = crearAssets(raiz);
    const destino = path.join(raiz, 'datos', 'uploads');
    fs.mkdirSync(path.join(destino, 'cocteles'), { recursive: true });
    fs.writeFileSync(path.join(destino, 'cocteles', 'blue-ocean.jpg'), 'la del restaurante');

    assert.equal(sembrarDesdeAssets(destino, origen), 0);
    assert.equal(leer(destino, 'cocteles/blue-ocean.jpg'), 'la del restaurante');
    assert.equal(existe(destino, 'cocteles/cuba-libre.jpg'), false);
});

test('completarDesdeAssets añade las fotos nuevas sin pisar las que ya había', (t) => {
    const raiz = tempDir(t, 'completar');
    const origen = crearAssets(raiz);
    const destino = path.join(raiz, 'datos', 'uploads');

    // Instalación vieja: sólo tiene una foto (y con otro contenido).
    fs.mkdirSync(path.join(destino, 'cocteles'), { recursive: true });
    fs.writeFileSync(path.join(destino, 'cocteles', 'blue-ocean.jpg'), 'la del restaurante');
    fs.writeFileSync(path.join(destino, 'cocteles', 'margarita-maracuya.jpg'), 'foto propia');

    const copiados = completarDesdeAssets(destino, origen);

    assert.equal(copiados, 2); // cuba-libre.jpg + narguile/narguile.jpeg
    assert.equal(leer(destino, 'cocteles/blue-ocean.jpg'), 'la del restaurante', 'no se pisa lo que ya existía');
    assert.equal(leer(destino, 'cocteles/margarita-maracuya.jpg'), 'foto propia', 'los subidos por el restaurante quedan intactos');
    assert.equal(leer(destino, 'cocteles/cuba-libre.jpg'), 'foto cuba libre');
    assert.equal(leer(destino, 'cocteles/narguile/narguile.jpeg'), 'foto narguile');

    // Idempotente: al arranque siguiente ya no hay nada que copiar.
    assert.equal(completarDesdeAssets(destino, origen), 0);
});

test('completarDesdeAssets siembra entero cuando la carpeta no existe', (t) => {
    const raiz = tempDir(t, 'completar-nueva');
    const origen = crearAssets(raiz);
    const destino = path.join(raiz, 'datos', 'uploads');

    assert.equal(completarDesdeAssets(destino, origen), 3);
    assert.equal(contarArchivos(destino), 3);
});

test('origen y destino iguales (desarrollo) no hacen nada', (t) => {
    const raiz = tempDir(t, 'dev');
    const origen = crearAssets(raiz);

    assert.equal(sembrarDesdeAssets(origen, origen), 0);
    assert.equal(completarDesdeAssets(origen, origen), 0);
    assert.equal(contarArchivos(origen), 3, 'las fotos del proyecto se quedan como estaban');
});
