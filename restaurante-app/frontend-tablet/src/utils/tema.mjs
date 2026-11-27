// ============================================================
//  utils/tema.mjs — paletas del tema (claro / oscuro) y tokens
//
//  Módulo PURO (sin React, sin react-native, sin window) para poder
//  probarlo con `node --test` (ver test/tema.test.mjs).
//
//  CÓMO FUNCIONA EL TEMA
//  ---------------------
//  La app dibuja con react-native-web, que deja pasar tal cual los
//  colores escritos como variable CSS (`isWebColor` acepta `var(--…)`).
//  Así que en vez de repintar la interfaz al cambiar de tema:
//
//   1. `COLOR.<clave>` ya NO es un color literal, es `var(--ibiza-<clave>)`.
//      Todo el código que ya usaba `COLOR.texto` sigue escribiendo lo mismo.
//   2. `StyleSheet.create` pasa cada valor por `tokenizarEstilos`, que
//      traduce también los colores escritos a mano (los `#ffffff`,
//      `#f1f5f9`… que quedaron por el código) a la variable que les
//      corresponde.
//   3. `aplicarTema('oscuro')` (en theme.js) sólo reescribe el valor de
//      esas variables en el documento: el cambio es instantáneo y no
//      hay que volver a renderizar ninguna pantalla.
// ============================================================

// Claves que son SIEMPRE blancas: son texto o íconos encima de un color
// (un chip activo, el botón de enviar). Se quedan igual en los dos temas.
export const CLAVES_FIJAS = ['blanco'];

// Colores que se usan con dos papeles distintos y necesitan dos valores:
//   · `<clave>`      → relleno (fondo de un botón, una insignia).
//   · `<clave>Acento`→ tinta (texto o ícono) ENCIMA de un fondo del tema.
// En tema oscuro el relleno debe seguir siendo oscuro (para que el texto
// blanco se lea) mientras el acento tiene que ser claro para verse sobre
// el fondo oscuro. El tokenizador elige uno u otro según la propiedad.
const ACENTO_DE = { marca: 'marcaAcento', rojo: 'rojoAcento' };

// Paletas. Ambas tienen EXACTAMENTE las mismas claves.
export const PALETAS = {
    claro: {
        // Marca (verde teal)
        marca: '#0f766e',
        marcaOscuro: '#0e4c42',
        marcaClaro: '#ccfbf1',
        marcaSuave: '#f0fdfa',

        // Login / PIN (menta)
        loginFondo: '#f0fbfb',
        loginLogoFondo: '#d2f7ec',
        loginTitulo: '#0d1b2a',
        loginSub: '#5d6d7e',
        loginPunto: '#d1d8e0',
        loginTecla: '#f4f6fa',
        loginTeclaBorde: '#e6eaf0',
        loginEntrar: '#93c5b8',

        // Acento del menú (rojo)
        rojo: '#ef4444',
        rojoSuave: '#fee2e2',
        rojoOscuro: '#dc2626',
        rojoAcento: '#dc2626',
        marcaAcento: '#0f766e',

        // Neutros
        texto: '#0f172a',
        textoSuave: '#475569',
        gris: '#64748b',
        grisClaro: '#94a3b8',
        borde: '#e2e8f0',
        fondo: '#f8fafc',
        blanco: '#ffffff',

        // Superficies (tarjetas, hojas, modales). En claro son blancas
        // y en oscuro el panel oscuro; el blanco de verdad se reserva
        // para el texto (`blanco`).
        superficie: '#ffffff',
        fondoSuave: '#f1f5f9',
        fondoTenue: '#f9fafb',
        fondoApp: '#fafafa',
        textoMedio: '#334155',
        grisTenue: '#d1d5db',

        // Semánticos que estaban escritos a mano por el código
        verde: '#16a34a',
        verdeSuave: '#f0fdf4',
        verdeOscuro: '#166534',
        rojoFuerte: '#b91c1c',
        rojoProfundo: '#991b1b',
        rojoTenue: '#fef2f2',
        rojoBorde: '#fecaca',
        ambar: '#d97706',
        ambarOscuro: '#b45309',
        ambarSuave: '#fef3c7',
        ambarTenue: '#fffbeb',
        morado: '#7c3aed',
        moradoSuave: '#ede9fe',
        azul: '#0369a1',
        azulSuave: '#e0f2fe',

        // Dorados de la marca (menú de la tablet)
        oro: '#c99b2e',
        oroClaro: '#f0d489',
        oroOscuro: '#8a6a15',
        oroSuave: '#fbf3dd',
        oroTexto: '#3b2f0b',
        carbon: '#121214',
        carbonSuave: '#1d1d20',
        carbonBorde: '#2a2a2f',
    },

    oscuro: {
        // Relleno de botones: se queda oscuro para que el texto blanco
        // encima siga leyéndose; el acento claro va en `marcaAcento`.
        marca: '#0f766e',
        marcaOscuro: '#5eead4',
        marcaClaro: '#134e4a',
        marcaSuave: '#0f2e2b',
        marcaAcento: '#2dd4bf',

        loginFondo: '#101012',
        loginLogoFondo: '#1c1c1f',
        loginTitulo: '#f4f4f5',
        loginSub: '#a1a1aa',
        loginPunto: '#3f3f46',
        loginTecla: '#1c1c1f',
        loginTeclaBorde: '#2e2e33',
        loginEntrar: '#134e4a',

        rojo: '#dc2626',
        rojoSuave: '#3b1d1d',
        rojoOscuro: '#fca5a5',
        rojoAcento: '#f87171',

        texto: '#f4f4f5',
        textoSuave: '#d4d4d8',
        gris: '#a1a1aa',
        grisClaro: '#7c7c85',
        borde: '#2e2e33',
        fondo: '#0e0e10',
        blanco: '#ffffff',

        superficie: '#1a1a1d',
        fondoSuave: '#232326',
        fondoTenue: '#1c1c1f',
        fondoApp: '#0e0e10',
        textoMedio: '#d4d4d8',
        grisTenue: '#52525b',

        verde: '#4ade80',
        verdeSuave: '#14281a',
        verdeOscuro: '#86efac',
        rojoFuerte: '#f87171',
        rojoProfundo: '#fca5a5',
        rojoTenue: '#2a1616',
        rojoBorde: '#4c1d1d',
        ambar: '#fbbf24',
        ambarOscuro: '#fcd34d',
        ambarSuave: '#2c2312',
        ambarTenue: '#241d10',
        morado: '#c4b5fd',
        moradoSuave: '#2a2340',
        azul: '#7dd3fc',
        azulSuave: '#0f2431',

        oro: '#e6c261',
        oroClaro: '#f6e0a0',
        oroOscuro: '#d4af37',
        oroSuave: '#2a2415',
        oroTexto: '#1a1408',
        carbon: '#0b0b0d',
        carbonSuave: '#1d1d20',
        carbonBorde: '#2a2a2f',
    },
};

export const CLAVES_TEMA = Object.keys(PALETAS.claro);

// `COLOR.<clave>` = variable CSS del tema activo. El código que ya lo
// usaba no cambia; el valor real lo pone `aplicarTema`.
export const COLOR = Object.fromEntries(CLAVES_TEMA.map((k) => [k, `var(--ibiza-${k})`]));

// Colores literales para lo que NO debe cambiar con el tema: el papel
// de la impresora y su vista previa (un ticket es blanco con tinta
// negra aunque la tablet esté en tema oscuro). Estos valores NO están
// en las paletas a propósito, así que el tokenizador no los toca.
export const PAPEL = {
    fondo: '#fffdf7',
    texto: '#1b1b1b',
    gris: '#5b5b5b',
    borde: '#e7e2d6',
};

// ─── Tokenizador de estilos ───────────────────────────────────
// Índice valor literal del tema claro → clave. Permite traducir los
// colores que quedaron escritos a mano (`#f1f5f9`, `#0f766e`…) sin
// tener que tocar los 29 archivos que dibujan la app.
const INDICE = new Map();
for (const clave of CLAVES_TEMA) {
    if (clave === 'superficie') continue; // comparte el literal #ffffff con `blanco`
    const valor = PALETAS.claro[clave];
    if (!INDICE.has(valor.toLowerCase())) INDICE.set(valor.toLowerCase(), clave);
}

// En estas propiedades el blanco es tinta, no fondo: se queda blanco.
const PROPS_TINTA = new Set(['color', 'tintColor', 'textShadowColor', 'textDecorationColor']);

// Propiedades de relleno. Un fondo pintado con el color del texto
// (`backgroundColor: '#0f172a'`, los botones oscuros de los modales) no
// puede seguir al texto: en tema oscuro quedaría claro. Se usa el negro
// de la marca, que es oscuro en los dos temas.
const PROPS_FONDO = new Set(['backgroundColor']);

const BLANCOS = new Set(['#ffffff', '#fff', 'var(--ibiza-blanco)']);

/**
 * Traduce un valor de estilo a la variable del tema que le corresponde.
 * Lo que no sea un color del tema se devuelve tal cual.
 */
export function tokenizarValor(propiedad, valor) {
    if (typeof valor !== 'string') return valor;
    const bruto = valor.trim();
    const enMinusculas = bruto.toLowerCase();
    const esTinta = PROPS_TINTA.has(propiedad);

    if (BLANCOS.has(enMinusculas)) {
        // Tinta sobre un color → blanco fijo. Fondo o borde → superficie
        // del tema (blanco en claro, panel oscuro en oscuro).
        return esTinta ? bruto : 'var(--ibiza-superficie)';
    }

    // Puede venir como literal del código (`#0f766e`) o ya como variable
    // (`var(--ibiza-marca)`, que es lo que valen las claves de COLOR).
    let clave = INDICE.get(enMinusculas);
    if (!clave && enMinusculas.startsWith('var(--ibiza-')) {
        clave = bruto.slice('var(--ibiza-'.length, -1);
    }
    if (!clave) return valor;

    // Texto e íconos usan la variante de acento (clara en tema oscuro).
    if (esTinta && ACENTO_DE[clave]) clave = ACENTO_DE[clave];
    // Un fondo pintado con el color del texto es un relleno oscuro.
    if (!esTinta && PROPS_FONDO.has(propiedad) && clave === 'texto') clave = 'carbon';
    return `var(--ibiza-${clave})`;
}

/**
 * Copia un objeto de estilos traduciendo sus colores a variables.
 * Recorre objetos anidados (`shadowOffset`) y hojas de estilo internas.
 */
export function tokenizarEstilos(definiciones) {
    const salida = {};
    for (const nombre of Object.keys(definiciones ?? {})) {
        const valor = definiciones[nombre];
        if (valor == null || typeof valor !== 'object') {
            salida[nombre] = valor;
            continue;
        }
        if (Array.isArray(valor)) {
            // Una hoja de estilos puede ser un arreglo (p. ej. `$raw`).
            salida[nombre] = valor.map((v) => (v && typeof v === 'object' ? tokenizarHoja(v) : v));
            continue;
        }
        salida[nombre] = tokenizarHoja(valor);
    }
    return salida;
}

function tokenizarHoja(hoja) {
    const salida = {};
    for (const propiedad of Object.keys(hoja)) {
        const valor = hoja[propiedad];
        salida[propiedad] = valor && typeof valor === 'object' && !Array.isArray(valor)
            ? tokenizarHoja(valor)
            : tokenizarValor(propiedad, valor);
    }
    return salida;
}

/** Variables CSS (`--ibiza-x`) de una paleta. */
export function variablesCSS(nombre = 'claro') {
    const paleta = PALETAS[nombre] ?? PALETAS.claro;
    return Object.fromEntries(CLAVES_TEMA.map((k) => [`--ibiza-${k}`, paleta[k]]));
}
