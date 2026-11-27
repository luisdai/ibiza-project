// ============================================================
//  test/splash.test.js — el splash de entrada del menú QR
//
//  Dos mitades:
//    · la lógica pura (`utils/splash.js`): línea de tiempo, retrasos de las
//      letras y «una sola vez por sesión», con un sessionStorage de mentira;
//    · el CSS (`index.css`): que los porcentajes de los tramos y la
//      duración sigan cuadrando con esas constantes — mover una constante
//      sin tocar el CSS dejaría la animación muda a medias, y esto lo caza.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    CLAVE_SPLASH, DURACION_LETRA_MS, DURACION_SALIDA_MS, DURACION_TOTAL_MS,
    FASE_APERTURA_MS, FASE_CIERRE_MS, FASE_INICIAL_MS, FASE_LLEGADA_MS,
    RETRASO_LETRA_MS,
    almacenSesion, faseEn, marcarSplashVisto, movimientoReducido,
    porcentajeDe, prepararSplash, reiniciarDecisionSplash, retrasoEntrada, retrasoLetra,
    splashYaVisto,
} from '../src/utils/splash.js';

// ─── Herramientas ────────────────────────────────────────────
function almacenFalso(inicial = {}) {
    const datos = new Map(Object.entries(inicial));
    return {
        datos,
        getItem: (clave) => (datos.has(clave) ? datos.get(clave) : null),
        setItem: (clave, valor) => datos.set(clave, String(valor)),
    };
}

const CSS = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const SECCION = CSS.slice(CSS.indexOf('SPLASH DE ENTRADA'));
const pct = (ms) => porcentajeDe(ms).toFixed(2);

function bloqueKeyframes(nombre) {
    const inicio = SECCION.indexOf(`@keyframes ${nombre} {`);
    assert.ok(inicio >= 0, `falta @keyframes ${nombre} en index.css`);
    return SECCION.slice(inicio, SECCION.indexOf('\n}', inicio));
}

// ─── La línea de tiempo ──────────────────────────────────────
test('porcentajeDe: los porcentajes de los tramos y sus límites', () => {
    assert.equal(porcentajeDe(FASE_INICIAL_MS), 6.25);
    assert.equal(porcentajeDe(FASE_CIERRE_MS), 28.13);
    assert.equal(porcentajeDe(FASE_LLEGADA_MS), 65.63);
    assert.equal(porcentajeDe(FASE_APERTURA_MS), 84.38);
    assert.equal(porcentajeDe(DURACION_TOTAL_MS - DURACION_SALIDA_MS), 90.63);
    assert.equal(porcentajeDe(0), 0);
    assert.equal(porcentajeDe(DURACION_TOTAL_MS), 100);
    assert.equal(porcentajeDe(99999), 100);   // nunca se pasa de 100
    assert.equal(porcentajeDe(-10), 0);
    assert.equal(porcentajeDe(1500, 0), 0);   // sin total no hay porcentaje
});

test('los tramos van en orden y la salida es el último', () => {
    assert.equal(DURACION_SALIDA_MS, 300);
    assert.ok(FASE_INICIAL_MS < FASE_CIERRE_MS);
    assert.ok(FASE_CIERRE_MS < FASE_LLEGADA_MS);
    assert.ok(FASE_LLEGADA_MS < FASE_APERTURA_MS);
    assert.ok(FASE_APERTURA_MS < DURACION_TOTAL_MS - DURACION_SALIDA_MS);
    assert.ok(DURACION_TOTAL_MS - DURACION_SALIDA_MS < DURACION_TOTAL_MS);
});

test('faseEn: cada instante cae en su tramo, y al final se acaba', () => {
    assert.equal(faseEn(0), 'inicial');
    assert.equal(faseEn(FASE_INICIAL_MS - 1), 'inicial');
    assert.equal(faseEn(FASE_INICIAL_MS), 'cierre');
    assert.equal(faseEn(FASE_CIERRE_MS - 1), 'cierre');
    assert.equal(faseEn(FASE_CIERRE_MS), 'llegada');
    assert.equal(faseEn(FASE_LLEGADA_MS - 1), 'llegada');
    assert.equal(faseEn(FASE_LLEGADA_MS), 'apertura');
    assert.equal(faseEn(FASE_APERTURA_MS - 1), 'apertura');
    // «apertura» se sostiene hasta la salida; FASE_APERTURA_MS es el
    // instante en que el iris acaba de abrirse.
    assert.equal(faseEn(FASE_APERTURA_MS), 'apertura');
    assert.equal(faseEn(DURACION_TOTAL_MS - DURACION_SALIDA_MS - 1), 'apertura');
    assert.equal(faseEn(DURACION_TOTAL_MS - DURACION_SALIDA_MS), 'salida');
    assert.equal(faseEn(DURACION_TOTAL_MS - 1), 'salida');
    assert.equal(faseEn(DURACION_TOTAL_MS), 'fin');
});

test('las letras salen escalonadas y todas dentro del tramo de llegada', () => {
    assert.equal(retrasoLetra(0), 0);
    assert.equal(retrasoLetra(1), RETRASO_LETRA_MS);
    assert.equal(retrasoLetra(4), 4 * RETRASO_LETRA_MS);
    assert.equal(retrasoLetra(-3), 0);          // nunca un retraso negativo
    assert.equal(retrasoLetra('2'), 2 * RETRASO_LETRA_MS);

    // La última letra de «IBIZA» tiene que estar puesta antes de que el
    // iris se vuelva a abrir, o el rótulo se quedaría a medio llegar.
    const ultima = retrasoLetra(4) + DURACION_LETRA_MS;
    assert.ok(
        ultima < FASE_APERTURA_MS,
        `la última letra termina en ${ultima} ms, después de la apertura (${FASE_APERTURA_MS} ms)`
    );
});

test('las letras no arrancan hasta que el naranja se ve, y aterrizan en su tramo', () => {
    // Hasta que el iris no se ha cerrado (FASE_CIERRE_MS) la capa naranja
    // está tapada por la blanca: arrancar antes escondería medio vuelo.
    assert.equal(retrasoEntrada(0), FASE_CIERRE_MS);
    assert.equal(retrasoEntrada(1), FASE_CIERRE_MS + RETRASO_LETRA_MS);
    assert.equal(retrasoEntrada(-2), FASE_CIERRE_MS);   // nunca antes del cierre

    const aterriza = retrasoEntrada(4) + DURACION_LETRA_MS;
    assert.ok(
        aterriza < FASE_LLEGADA_MS,
        `la última letra aterriza en ${aterriza} ms, después del tramo de llegada (${FASE_LLEGADA_MS} ms)`
    );
    assert.ok(aterriza < FASE_APERTURA_MS);
});

// ─── Una sola vez por sesión ─────────────────────────────────
test('prepararSplash: la primera carga sí, la segunda no (misma pestaña)', () => {
    reiniciarDecisionSplash();
    const almacen = almacenFalso();

    assert.equal(prepararSplash({ almacen }), true);
    // Se marca EN EL MOMENTO de decidir: recargar a mitad de animación no
    // puede repetir el splash.
    assert.equal(almacen.datos.get(CLAVE_SPLASH), '1');
    assert.equal(splashYaVisto(almacen), true);

    reiniciarDecisionSplash();
    assert.equal(prepararSplash({ almacen }), false);
    assert.equal(prepararSplash({ almacen }), false); // otras cargas: tampoco
});

test('prepararSplash: una sesión nueva (otra pestaña) vuelve a verlo', () => {
    reiniciarDecisionSplash();
    assert.equal(prepararSplash({ almacen: almacenFalso() }), true);

    reiniciarDecisionSplash();
    assert.equal(prepararSplash({ almacen: almacenFalso() }), true);
});

test('prepararSplash: con la decisión ya tomada no vuelve a mirar el almacén', () => {
    reiniciarDecisionSplash();
    const almacen = almacenFalso();
    assert.equal(prepararSplash({ almacen }), true);

    // React puede llamar dos veces al inicializador del estado: la segunda
    // llamada tiene que devolver lo mismo, no «ya está visto» → false.
    assert.equal(prepararSplash({ almacen }), true);
    assert.equal(prepararSplash({ almacen, reducido: true }), true);
});

test('prepararSplash: movimiento reducido → no se reproduce ni se marca', () => {
    reiniciarDecisionSplash();
    const almacen = almacenFalso();

    assert.equal(prepararSplash({ almacen, reducido: true }), false);
    // No se marca: si el usuario desactiva «reducir movimiento» en la misma
    // sesión, todavía puede ver la animación.
    assert.equal(splashYaVisto(almacen), false);
});

test('almacén bloqueado (Safari privado): no revienta y el splash se ve', () => {
    reiniciarDecisionSplash();
    const rompe = {
        getItem() { throw new Error('bloqueado'); },
        setItem() { throw new Error('bloqueado'); },
    };

    assert.equal(splashYaVisto(rompe), false);
    assert.equal(marcarSplashVisto(rompe), false);
    assert.equal(prepararSplash({ almacen: rompe }), true);
});

test('sin navegador (Node): no hay almacén ni preferencia de movimiento', () => {
    assert.equal(almacenSesion(), null);
    assert.equal(splashYaVisto(null), false);
    assert.equal(marcarSplashVisto(null), false);
    assert.equal(movimientoReducido(), false);
    // Con el almacén por defecto (null): se ve una vez por carga de página.
    reiniciarDecisionSplash();
    assert.equal(prepararSplash(), true);
});

// ─── El CSS tiene que seguir la línea de tiempo ──────────────
test('el CSS dura lo mismo que DURACION_TOTAL_MS en las animaciones del bloque', () => {
    // La línea larga son el iris y el bloque entero (fundido de salida).
    // Las letras y el emblema llevan su propia duración: van retrasados,
    // uno detrás de otro, dentro del tramo de llegada.
    const largas = [...SECCION.matchAll(/(?<!-fragmento)\s+splash-(?:iris|fin)\s+(\d+)ms/g)];
    assert.equal(largas.length, 2, `animaciones de la línea larga: ${largas.length}`);
    for (const [, ms] of largas) {
        assert.equal(Number(ms), DURACION_TOTAL_MS);
    }
    // Y la de la llegada dura lo que dice la constante.
    assert.match(SECCION, new RegExp(`animation:\\s*splash-llega ${DURACION_LETRA_MS}ms`));
    // Y ninguna escribe un retraso a mano en el CSS: los retrasos de las
    // letras van en línea desde el componente (retrasoEntrada).
    assert.equal(/animation-delay[^;]*splash/.test(SECCION), false);
});

test('el iris se cierra y se vuelve a abrir en los porcentajes de la línea de tiempo', () => {
    const iris = bloqueKeyframes('splash-iris');
    assert.match(iris, new RegExp(`${pct(FASE_INICIAL_MS)}%\\s*\\{[^}]*150vmax`), 'el blanco no se sostiene al principio');
    assert.match(iris, new RegExp(`${pct(FASE_CIERRE_MS)}%\\s*\\{[^}]*circle\\(0vmin`), 'el iris no se cierra al final del tramo');
    assert.match(iris, new RegExp(`${pct(FASE_LLEGADA_MS)}%\\s*\\{[^}]*circle\\(0vmin`), 'el iris se abre antes de tiempo: la llegada no se vería');
    assert.match(iris, new RegExp(`${pct(FASE_APERTURA_MS)}%\\s*\\{[^}]*150vmax`), 'el iris no acaba de abrirse');

    // 150vmax de radio: cubre la esquina más lejana en cualquier pantalla
    // (con una cuadrada harían falta ~71vmax).
    const radios = [...iris.matchAll(/circle\(([\d.]+)vmax/g)].map((m) => Number(m[1]));
    assert.ok(radios.length >= 2, 'el círculo no se mide en vmax');
    for (const radio of radios) assert.ok(radio >= 71, `radio ${radio}vmax: no cubre la esquina`);
});

test('las letras llegan desde distintos sitios, sólo en la capa de abajo', () => {
    const llega = bloqueKeyframes('splash-llega');
    // Arranca desplazada hacia un lado (los `--dx`/`--dy` los pone el
    // componente en línea, uno distinto por letra) y aterriza en su sitio.
    assert.match(llega, /0%\s*\{[^}]*translate\(var\(--dx[^}]*var\(--dy/);
    assert.match(llega, /100%\s*\{[^}]*translate\(0em, 0em\)/);
    // El emblema cae desde arriba con sus propios keyframes.
    const pieza = bloqueKeyframes('splash-llega-pieza');
    assert.match(pieza, /0%\s*\{[^}]*translateY\(-3\d+px\)/);

    // La capa blanca se ve entera desde el principio: si el vuelo cayera
    // también en ella, el primer fotograma saldría vacío.
    assert.match(SECCION, /\.splash-oscuro \.splash-letra,\s*\.splash-oscuro \.splash-pieza\s*\{/);
    assert.equal(/\.splash-claro \.splash-letra/.test(SECCION), false, 'la capa clara no lleva llegada');

    // La duración de las letras va en línea (componente), no en el CSS.
    assert.equal(DURACION_LETRA_MS > 0 && RETRASO_LETRA_MS > 0, true);
});

test('la marca es sólo IBIZA: no queda el lema «RESTAURANTE»', () => {
    // El rótulo del splash es el nombre corto; el lema desapareció (el CSS
    // tampoco tiene que dejar reglas huérfanas de `.splash-sub`).
    assert.equal(/splash-sub/.test(SECCION), false, 'quedan reglas de .splash-sub en el CSS');
});

test('las dos capas existen y la de arriba es la que se recorta', () => {
    // La capa de abajo es el NARANJA de la marca (era negro en el video).
    assert.match(SECCION, /\.splash-oscuro\s*\{\s*background-color:\s*#ff911f;\s*\}/);
    assert.match(SECCION, /\.splash-claro\s*\{[^}]*background-color:\s*#fff/);
    // La capa de arriba arranca cubriéndolo todo (el primer fotograma es el
    // blanco con la marca negra) y lleva el iris.
    assert.match(SECCION, /\.splash-claro\s*\{[^}]*clip-path:\s*circle\(150vmax at 50% 50%\)/);
    assert.match(SECCION, /\.splash-claro\s*\{[^}]*animation:\s*splash-iris 3200ms/);
});

test('la salida suelta las interacciones y el splash acaba invisible', () => {
    const fin = bloqueKeyframes('splash-fin');
    assert.match(fin, new RegExp(`${pct(DURACION_TOTAL_MS - DURACION_SALIDA_MS)}%\\s*\\{\\s*opacity:\\s*1`));
    assert.match(fin, /100%\s*\{\s*opacity:\s*0/);
    assert.match(SECCION, /\.splash-salida\s*\{\s*pointer-events:\s*none;\s*\}/);
    assert.match(SECCION, /\.splash\s*\{[^}]*pointer-events:\s*auto/);
    // La marca deslizándose se recorta: ni scroll lateral ni marco blanco.
    assert.match(SECCION, /\.splash\s*\{[^}]*overflow:\s*hidden/);
});
