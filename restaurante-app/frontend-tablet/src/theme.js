// ============================================================
//  theme.js — tipografía (Inter), paleta del tema y aplicación
//  del tema claro/oscuro en toda la app.
//
//  Las paletas y los tokens viven en `utils/tema.mjs` (módulo puro,
//  con pruebas). Aquí está la parte que toca react-native:
//
//   · `COLOR` se reexporta tal cual (son variables CSS del tema).
//   · `aplicarTema(nombre)` reescribe las variables del documento.
//
//  Cambiar de tema NO re-renderiza pantallas: sólo cambian los
//  valores de las variables y el navegador repinta.
//
//  ⚠️ Los estilos se crean con el `StyleSheet` de `src/estilos.js` (no
//  con el de 'react-native'): es el que pasa los colores por el
//  tokenizador. Ver el comentario de ese archivo.
// ============================================================
import { PALETAS, COLOR, PAPEL, CLAVES_TEMA, variablesCSS } from './utils/tema.mjs';

export { PALETAS, COLOR, PAPEL, CLAVES_TEMA };

// Familias Inter (cada peso es una familia propia, ver @expo-google-fonts/inter)
export const FUENTE = {
    regular: 'Inter_400Regular',
    medium: 'Inter_500Medium',
    semibold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
    extrabold: 'Inter_800ExtraBold',
    black: 'Inter_900Black',
};

// Mapa de fontWeight (string) → familia de Inter
export function fuente(peso) {
    switch (String(peso ?? '')) {
        case '500': return FUENTE.medium;
        case '600': return FUENTE.semibold;
        case '700': return FUENTE.bold;
        case '800': return FUENTE.extrabold;
        case '900': return FUENTE.black;
        default: return FUENTE.regular;
    }
}

// ─── Aplicar el tema al documento ─────────────────────────────
/**
 * Escribe las variables CSS del tema en la raíz del documento.
 * En un entorno sin DOM (pruebas, nativo) no hace nada.
 */
export function aplicarTema(nombre = 'claro') {
    const paleta = PALETAS[nombre] ?? PALETAS.claro;
    if (typeof document === 'undefined' || !document.documentElement) return;

    const raiz = document.documentElement;
    for (const [variable, valor] of Object.entries(variablesCSS(nombre))) {
        raiz.style.setProperty(variable, valor);
    }
    raiz.setAttribute('data-tema', nombre);
    // Barra de estado y controles nativos (scroll, inputs) del WebView.
    raiz.style.colorScheme = nombre === 'oscuro' ? 'dark' : 'light';

    // El fondo del documento se pinta antes que React (y detrás de las
    // pantallas): sin esto se ve un destello blanco al arrancar en oscuro.
    if (document.body) {
        document.body.style.backgroundColor = paleta.fondo;
        document.body.style.color = paleta.texto;
    }
}
