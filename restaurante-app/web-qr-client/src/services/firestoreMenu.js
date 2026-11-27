// ============================================================
//  services/firestoreMenu.js — lectura del menú en Cloud Firestore
//
//  Dos formas de leer el mismo catálogo:
//
//    · obtenerMenuFirestore()      → una foto (getDocs). Es la que usa la
//                                    primera carga, y la que responde
//                                    cuando el tiempo real no aplica.
//    · escucharMenuFirestore(cb)   → `onSnapshot`: si el dueño cambia un
//                                    precio en la tablet, el menú de los
//                                    clientes conectados se actualiza
//                                    solo, sin recargar la página.
//
//  Las consultas NO usan `where(...).orderBy(...)`: filtrar y ordenar en
//  memoria evita tener que crear un índice compuesto en Firestore y da
//  exactamente el mismo resultado que el `WHERE` de SQLite (ver
//  `firestoreMapa.js`). El catálogo de un restaurante son unos cientos de
//  documentos, así que cabe en una lectura.
//
//  Los errores salen con `codigo` para que `menuCliente.js` decida si vale
//  la pena caer al backend local:
//    SIN_FIRESTORE → no hay proyecto configurado
//    VACIO         → la base está vacía (nadie ha publicado el menú aún)
//    SIN_TASAS     → falta `config/tasas` y los precios en dólares
//    PERMISO       → las reglas de Firestore no dejan leer
//    CONEXION      → sin internet / proyecto inexistente
// ============================================================
import {
    collection, doc, getDoc, getDocs, limit, onSnapshot, query,
} from 'firebase/firestore';

import { COLECCIONES, DOC_TASAS, FIRESTORE_CONFIGURADO, LIMITE_DOCS, dbFirestore } from '../firebase';
import { agruparMenu, hayTasasUtilizables, tasasDeDoc } from './firestoreMapa';

function errorMenu(mensaje, codigo, causa = null) {
    const e = new Error(mensaje);
    e.codigo = codigo;
    if (causa) e.causa = causa;
    return e;
}

// Traduce un error del SDK a uno con `codigo` entendible. `permission-denied`
// y `unavailable` son los dos que se ven de verdad en producción.
function traducirError(e) {
    if (e?.codigo) return e;
    const codigo = String(e?.code ?? '');
    if (codigo.includes('permission-denied')) {
        return errorMenu('Firestore no permite leer el menú (revisa firestore.rules).', 'PERMISO', e);
    }
    if (codigo.includes('unavailable') || codigo.includes('network')) {
        return errorMenu('Sin conexión con el menú en línea.', 'CONEXION', e);
    }
    if (codigo.includes('not-found') || codigo.includes('failed-precondition')) {
        return errorMenu('El menú en línea no está disponible (base de datos sin crear).', 'CONEXION', e);
    }
    return errorMenu(`No se pudo leer el menú en línea: ${e?.message ?? e}`, 'CONEXION', e);
}

// Un snapshot → array de { ...campos, id } (el id del documento manda
// sobre cualquier campo `id` que hubiera dentro).
function filas(snapshot) {
    return snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
}

async function leerTasas(db) {
    try {
        const snap = await getDoc(doc(db, COLECCIONES.config, DOC_TASAS));
        return snap.exists() ? snap.data() : null;
    } catch {
        // El documento de tasas es opcional: si falla, se sigue con lo que
        // traiga cada producto (el menú avisa si no hay con qué calcular).
        return null;
    }
}

// Comprueba que el catálogo leído se puede mostrar. Lanza el error con el
// `codigo` correspondiente para que el llamador decida el respaldo.
function armar(datosCategorias, datosProductos, docTasas) {
    const tasas = tasasDeDoc(docTasas);

    if (datosCategorias.length === 0 && datosProductos.length === 0) {
        throw errorMenu('El menú en línea todavía está vacío.', 'VACIO');
    }

    const algunPrecioUsd = datosProductos.some((p) => p.precio_usd !== undefined && p.precio_usd !== null);
    if (!hayTasasUtilizables(tasas) && !algunPrecioUsd) {
        throw errorMenu('El menú en línea no tiene publicadas las tasas del día.', 'SIN_TASAS');
    }

    return agruparMenu({ categorias: datosCategorias, productos: datosProductos, tasas });
}

// ─── Lectura puntual ─────────────────────────────────────────
export async function obtenerMenuFirestore() {
    if (!FIRESTORE_CONFIGURADO) throw errorMenu('Firebase sin configurar.', 'SIN_FIRESTORE');
    try {
        const db = dbFirestore();
        const [cats, prods, docTasas] = await Promise.all([
            getDocs(query(collection(db, COLECCIONES.categorias), limit(LIMITE_DOCS))),
            getDocs(query(collection(db, COLECCIONES.productos), limit(LIMITE_DOCS))),
            leerTasas(db),
        ]);
        return armar(filas(cats), filas(prods), docTasas);
    } catch (e) {
        throw traducirError(e);
    }
}

// ─── Tiempo real ─────────────────────────────────────────────
// Al llamar a esta función
//   · `alCambio(menu)` recibe el menú cada vez que algo cambia en Firestore
//     (también la primera vez, cuando llegan los tres datos).
//   · `alError(error)` recibe UN fallo (permiso, red…). El llamador decide
//     si cae al backend; no se emiten más avisos.
// Devuelve una función para dejar de escuchar.
export function escucharMenuFirestore(alCambio, alError = () => {}) {
    if (!FIRESTORE_CONFIGURADO) {
        // Sin configuración no hay nada que escuchar: se avisa en el
        // siguiente tick para no romper el orden de quien se suscribe.
        queueMicrotask(() => alError(errorMenu('Firebase sin configurar.', 'SIN_FIRESTORE')));
        return () => {};
    }

    let db;
    try {
        db = dbFirestore();
    } catch (e) {
        queueMicrotask(() => alError(traducirError(e)));
        return () => {};
    }

    const estado = { categorias: null, productos: null, tasas: null };
    let anunciado = false;

    // Sólo se emite cuando llegaron las dos colecciones; el documento de
    // tasas es opcional (si no existe, se emite cuando llegue el intento).
    const emitir = () => {
        if (estado.categorias === null || estado.productos === null) return;
        try {
            anunciado = true;
            alCambio(armar(estado.categorias, estado.productos, estado.tasas));
        } catch (e) {
            alError(traducirError(e));
        }
    };

    const alFallo = (e) => alError(traducirError(e));

    const suscripciones = [
        onSnapshot(
            query(collection(db, COLECCIONES.categorias), limit(LIMITE_DOCS)),
            (snap) => { estado.categorias = filas(snap); emitir(); },
            alFallo
        ),
        onSnapshot(
            query(collection(db, COLECCIONES.productos), limit(LIMITE_DOCS)),
            (snap) => { estado.productos = filas(snap); emitir(); },
            alFallo
        ),
        onSnapshot(
            doc(db, COLECCIONES.config, DOC_TASAS),
            (snap) => { estado.tasas = snap.exists() ? snap.data() : null; emitir(); },
            () => { estado.tasas = null; emitir(); }
        ),
    ];

    return () => {
        anunciado = false;
        for (const desuscribir of suscripciones) {
            try { desuscribir(); } catch { /* ya cerrada */ }
        }
    };
}
