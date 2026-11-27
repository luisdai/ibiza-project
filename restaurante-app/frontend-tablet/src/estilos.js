// ============================================================
//  estilos.js — StyleSheet con el tema aplicado
//
//  Es un `StyleSheet` de react-native-web igual al de siempre, con una
//  sola diferencia: `create` pasa cada hoja de estilos por el
//  tokenizador (`utils/tema.mjs`), que traduce los colores a las
//  variables CSS del tema activo (`var(--ibiza-…)`).
//
//  Así el cambio claro ↔ oscuro no vuelve a renderizar ninguna
//  pantalla: sólo cambian los valores de esas variables y el navegador
//  repinta. Y el tema cubre también los colores que quedaron escritos a
//  mano en el código (`#ffffff`, `#f1f5f9`…), no sólo los de `COLOR`.
//
//  ⚠️ Los archivos que dibujan importan `StyleSheet` DESDE AQUÍ, no
//  desde 'react-native'. Si se importa del original, los colores de esa
//  pantalla se quedan fijos en el tema claro.
// ============================================================
import { StyleSheet as HojaOriginal } from 'react-native';
import { tokenizarEstilos } from './utils/tema.mjs';

/** Igual que `StyleSheet.create`, pero los colores siguen al tema. */
function create(definiciones) {
    return HojaOriginal.create(tokenizarEstilos(definiciones));
}

export const StyleSheet = {
    ...HojaOriginal,
    create,
};

export default StyleSheet;
