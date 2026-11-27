// ============================================================
//  components/Splash.jsx — pantalla de entrada del menú QR
//
//  Un iris circular (clip-path: circle) que se cierra sobre el centro y
//  se vuelve a abrir, invirtiendo los colores a su paso:
//
//    1. Inicial    Pantalla BLANCA con la marca en negro.
//    2. Cierre     El iris se cierra: queda el NARANJA de la marca
//                  (`#FF911F`) y la marca se invierte a blanca.
//    3. Llegada    Las letras de «IBIZA» LLEGAN una a una desde sitios
//                  distintos (cada una desde su propio lado, con un
//                  desenfoque que se disipa), con un retraso escalonado.
//    4. Apertura   El iris se abre otra vez y devuelve el blanco: la marca
//                  se va poniendo negra al paso del filo.
//    5. Salida     Fundido + deslizamiento hacia arriba; se desmonta.
//
//  Son DOS capas superpuestas con la misma marca: la de abajo (naranja, con
//  la marca en blanco) y la de arriba (blanca, con la marca en negro),
//  recortada por el iris. Por eso en el filo del círculo se ve el rótulo
//  partido en dos colores, que es justo lo que hace el video de referencia.
//
//  La marca es «IBIZA» a secas: el nombre de config se parte por el espacio
//  y sólo se usa la PRIMERA palabra (si un día vuelve a haber lema, no se
//  pinta aquí: el rótulo del splash es el nombre corto).
//
//  Toda la animación vive en CSS (`index.css`, una sola línea de tiempo de
//  DURACION_TOTAL_MS) y este componente sólo hace dos cosas: apagar las
//  interacciones al empezar la salida y avisar cuando terminó, para que
//  `App.jsx` lo desmonte. Mientras tanto el menú ya está montado y
//  cargando debajo: el splash no bloquea el scroll ni el uso del menú una
//  vez termina (y termina siempre: si algo falla, el temporizador es lo
//  único que hace falta).
//
//  La línea de tiempo (constantes) está en `utils/splash.js` junto a la
//  decisión de «una sola vez por sesión», para poder probarla sin DOM.
// ============================================================
import { useEffect, useRef, useState } from 'react';

import logoIbiza from '../assets/logo-ibiza.png';
import { NOMBRE_RESTAURANTE } from '../config';
import {
    DURACION_LETRA_MS, DURACION_SALIDA_MS, DURACION_TOTAL_MS,
    retrasoEntrada,
} from '../utils/splash';

// «IBIZA Restaurante» → «IBIZA»: el rótulo del splash es el nombre corto.
const MARCA = (NOMBRE_RESTAURANTE.split(/\s+/)[0] || '').toUpperCase();

// De dónde llega cada letra. Son desplazamientos en `em` (relativos al
// tamaño del rótulo, así funcionan igual en móvil y en pantalla grande) y
// un giro pequeño para que el vuelo no sea un simple fundido. La lista se
// repite en ciclo por si la marca tuviera más letras que entradas.
const ORIGENES = [
    { dx: '-1.1em', dy: '-0.5em', rot: '-24deg' },  // desde la izquierda
    { dx: '0.9em', dy: '-0.9em', rot: '19deg' },    // desde arriba-derecha
    { dx: '-0.5em', dy: '1em', rot: '15deg' },      // desde abajo
    { dx: '1.1em', dy: '0.5em', rot: '-17deg' },    // desde la derecha
    { dx: '0.3em', dy: '-1.1em', rot: '11deg' },    // desde arriba
];

function origenDe(i) {
    return ORIGENES[i % ORIGENES.length];
}

// La marca, repetida en las dos capas (una en claro y otra en oscuro). En la
// capa naranja cada letra llega desde su lado con su propio retraso; en la
// capa blanca se ve entera desde el primer fotograma (como en el video).
function Marca({ claro = false }) {
    return (
        <div className={`splash-marca${claro ? ' splash-marca-clara' : ''}`}>
            <span
                className="splash-pieza splash-pieza-emblema"
                style={{ animationDelay: `${retrasoEntrada(0)}ms`, animationDuration: `${DURACION_LETRA_MS}ms` }}
            >
                <img className="splash-emblema" src={logoIbiza} alt="" decoding="async" />
            </span>

            <span className="splash-nombre">
                {MARCA.split('').map((letra, i) => {
                    const { dx, dy, rot } = origenDe(i);
                    return (
                        <span
                            className="splash-letra"
                            key={`${letra}-${i}`}
                            style={{
                                '--dx': dx,
                                '--dy': dy,
                                '--rot': rot,
                                animationDelay: `${retrasoEntrada(i)}ms`,
                                animationDuration: `${DURACION_LETRA_MS}ms`,
                            }}
                        >
                            {letra}
                        </span>
                    );
                })}
            </span>
        </div>
    );
}

export default function Splash({ onTerminado }) {
    const [saliendo, setSaliendo] = useState(false);

    // El callback en un ref: así los temporizadores no se reinician si el
    // padre vuelve a pintar (App.jsx le pasa una función nueva cada vez).
    const alTerminar = useRef(onTerminado);
    alTerminar.current = onTerminado;

    useEffect(() => {
        const salida = setTimeout(() => setSaliendo(true), DURACION_TOTAL_MS - DURACION_SALIDA_MS);
        const fin = setTimeout(() => alTerminar.current?.(), DURACION_TOTAL_MS);
        return () => {
            clearTimeout(salida);
            clearTimeout(fin);
        };
    }, []);

    return (
        <div className={`splash${saliendo ? ' splash-salida' : ''}`} aria-hidden="true">
            {/* Capa de abajo: el NARANJA de la marca con la marca en blanco. */}
            <div className="splash-oscuro">
                <Marca />
            </div>

            {/* Capa de arriba: la pantalla blanca con la marca en negro,
                vista sólo por dentro del iris (que empieza cubriéndolo todo
                y se cierra hasta desaparecer). */}
            <div className="splash-claro">
                <Marca claro />
            </div>
        </div>
    );
}
