// ============================================================
//  test/personas.test.mjs — comensales de una cuenta en la tablet
//  (agregar, renombrar, quitar). Los casos de normalización son los
//  mismos que los del backend (test/personas.test.js).
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    MAX_NOMBRE,
    MAX_PERSONAS,
    normalizarNombre,
    normalizarNombres,
    personasIniciales,
    personasDesdeOrden,
    etiquetaDePersona,
    conNombre,
    agregarPersona,
    quitarUltimaPersona,
    tieneItems,
    importeDeProducto,
    conImportes,
} from '../src/utils/personas.mjs';
import { agruparPorPersona } from '../src/utils/documentoTicket.mjs';

test('la mesa con 1 comensal no divide la cuenta; con 2+ sí', () => {
    assert.deepEqual(personasIniciales(0), []);
    assert.deepEqual(personasIniciales(null), []);
    assert.deepEqual(personasIniciales(1), []);
    assert.deepEqual(personasIniciales(2), [null, null]);
    assert.deepEqual(personasIniciales('3'), [null, null, null]);
    // El tope: una mesa de 40 comensales no puede abrir 40 chips
    assert.equal(personasIniciales(40).length, MAX_PERSONAS);
});

test('al abrir una cuenta existente se recuperan sus nombres', () => {
    // Cuenta de 2 personas en la que el salón puso nombres
    assert.deepEqual(personasDesdeOrden(2, ['Ana', 'Luis']), ['Ana', 'Luis']);
    // Un nombre sin número (cuenta vieja o a medio llenar) manda
    assert.deepEqual(personasDesdeOrden(1, ['Ana']), ['Ana']);
    assert.deepEqual(personasDesdeOrden(3, undefined), [null, null, null]);
    // El nombre de la persona 2 se conserva aunque la 1 no tenga
    assert.deepEqual(personasDesdeOrden(2, [null, 'Luis']), [null, 'Luis']);
    assert.deepEqual(personasDesdeOrden(1, []), []);
});

test('el chip dice el nombre, o «Persona N» si no lo tiene', () => {
    const personas = ['Ana', null, 'Luis'];
    assert.equal(etiquetaDePersona(personas, 1), 'Ana');
    assert.equal(etiquetaDePersona(personas, 2), 'Persona 2');
    assert.equal(etiquetaDePersona(personas, 3), 'Luis');
    // Fuera de la lista (una cuenta de 2 con ítems de la 3) tampoco revienta
    assert.equal(etiquetaDePersona(personas, 9), 'Persona 9');
    assert.equal(etiquetaDePersona([], 1), 'Persona 1');
});

test('conNombre: cambia uno sin tocar a los demás', () => {
    const personas = [null, null];
    assert.deepEqual(conNombre(personas, 2, '  Luis  '), [null, 'Luis']);
    // Vaciar el campo vuelve a «Persona N»
    assert.deepEqual(conNombre([  'Ana', 'Luis'], 1, '   '), [null, 'Luis']);
    // Recorta el largo y no inventa personas que no existen
    assert.deepEqual(conNombre([null], 1, 'x'.repeat(80)), ['x'.repeat(MAX_NOMBRE)]);
    assert.deepEqual(conNombre(['Ana'], 5, 'Luis'), ['Ana']);
});

test('agregarPersona: suma al final hasta el tope', () => {
    assert.deepEqual(agregarPersona([]), [null]);
    assert.deepEqual(agregarPersona(['Ana']), ['Ana', null]);
    const lleno = new Array(MAX_PERSONAS).fill(null);
    assert.equal(agregarPersona(lleno), lleno); // sin cambios, misma referencia
});

test('quitarUltimaPersona: solo por el final y nunca deja la lista vacía', () => {
    assert.deepEqual(quitarUltimaPersona(['Ana', 'Luis', 'Eva']), ['Ana', 'Luis']);
    assert.deepEqual(quitarUltimaPersona(['Ana']), ['Ana']);
    assert.deepEqual(quitarUltimaPersona([]), []);
});

test('tieneItems: la persona con pedidos no se puede borrar', () => {
    const items = [{ persona: 1 }, { persona: null }, { persona: '2' }];
    assert.equal(tieneItems(items, 1), true);
    assert.equal(tieneItems(items, 2), true);   // el número puede venir en texto
    assert.equal(tieneItems(items, 3), false);
    assert.equal(tieneItems([], 1), false);
});

test('normalizarNombre / normalizarNombres: mismo criterio que el backend', () => {
    assert.equal(normalizarNombre('  Miguel  '), 'Miguel');
    assert.equal(normalizarNombre('Juan   Pérez'), 'Juan Pérez');
    assert.equal(normalizarNombre('   '), null);
    assert.equal(normalizarNombre(42), null);

    assert.deepEqual(normalizarNombres(['Ana', 'Luis', 'Eva'], 2), ['Ana', 'Luis']);
    assert.deepEqual(normalizarNombres(['Ana', null, 'Luis'], 3), ['Ana', null, 'Luis']);
    assert.equal(normalizarNombres(['  '], 2), null);
});

// ─── Lo que pidió cada comensal (pantalla de cobro) ─────────
// La pantalla de cobro muestra TODOS los productos, cada comensal en su
// bloque; al tocar a alguien, sólo los suyos. Estas pruebas cubren ese
// camino sin navegador: importe → conImportes → agrupar/filtrar.

test('importeDeProducto: subtotal del servidor o unitario × cantidad', () => {
    assert.deepEqual(
        importeDeProducto({ cantidad: 2, subtotal_cop: 22400, subtotal_usd: 6 }),
        { cop: 22400, usd: 6 }
    );
    // Ítem viejo / del carrito: sólo el unitario
    assert.deepEqual(
        importeDeProducto({ cantidad: 3, precio_unitario_cop: 8000, precio_unitario_usd: 2 }),
        { cop: 24000, usd: 6 }
    );
    // Sin precios en pesos no se inventa un 0: un 0 disfrazaría el subtotal
    assert.deepEqual(importeDeProducto({ cantidad: 2 }), { cop: null, usd: 0 });
    assert.deepEqual(importeDeProducto(null), { cop: null, usd: 0 });
    // La cantidad ausente cuenta como 1 (no como 0)
    assert.deepEqual(importeDeProducto({ precio_unitario_cop: 1000 }), { cop: 1000, usd: 0 });
});

const ITEMS_COBRO = () => conImportes([
    { id: 1, persona: 2, cantidad: 1, precio_unitario_cop: 16000, precio_unitario_usd: 4.3 },
    { id: 2, persona: 1, cantidad: 1, subtotal_cop: 22400, subtotal_usd: 6 },
    { id: 3, persona: null, cantidad: 1, precio_unitario_cop: 5000, precio_unitario_usd: 1.35 },
]);

test('conImportes deja a cada producto su subtotal, para poder agruparlo', () => {
    const items = ITEMS_COBRO();
    assert.equal(items[0].subtotal_cop, 16000);
    assert.equal(items[0].subtotal_usd, 4.3);
    assert.equal(items[1].subtotal_cop, 22400);
    // No se pierde nada del ítem original
    assert.equal(items[0].id, 1);
    assert.equal(items[0].persona, 2);
});

test('los productos se agrupan por comensal, con su nombre y su subtotal', () => {
    const grupos = agruparPorPersona(ITEMS_COBRO(), ['Miguel', 'Ana']);

    // Primero la persona 1, después la 2 y al final lo compartido
    assert.deepEqual(grupos.map((g) => g.persona), [1, 2, null]);
    assert.equal(grupos[0].nombre, 'Miguel');
    assert.equal(grupos[1].nombre, 'Ana');
    assert.equal(grupos[2].compartido, true);
    assert.deepEqual(grupos.map((g) => g.subtotal_cop), [22400, 16000, 5000]);
});

test('elegir a un comensal deja sólo SUS productos', () => {
    const grupos = agruparPorPersona(ITEMS_COBRO(), ['Miguel', 'Ana']);
    const deAna = grupos.filter((g) => g.persona === 2);

    assert.equal(deAna.length, 1);
    assert.deepEqual(deAna[0].items.map((i) => i.id), [1]);
    assert.equal(deAna[0].subtotal_cop, 16000);
    // Un comensal sin productos propios no aparece: el modal avisa de eso
    assert.equal(grupos.filter((g) => g.persona === 5).length, 0);
});

test('sin nombres guardados, el bloque se titula «Persona N»', () => {
    const grupos = agruparPorPersona(ITEMS_COBRO(), null);
    assert.equal(grupos[0].nombre, null);
    assert.equal(etiquetaDePersona(grupos[0].nombre, grupos[0].persona), 'Persona 1');
});

test('una cuenta sin personas va en un solo bloque, sin rótulo', () => {
    const grupos = agruparPorPersona(
        conImportes([{ id: 1, cantidad: 2, precio_unitario_cop: 1000, precio_unitario_usd: 0.3 }]),
        null
    );
    assert.equal(grupos.length, 1);
    assert.equal(grupos[0].persona, null);
    assert.equal(grupos[0].compartido, false);
    assert.equal(grupos[0].subtotal_cop, 2000);
});
