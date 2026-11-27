// ============================================================
//  utils/miniatura.mjs — la foto comprimida que viaja con el precio
//
//  El precio llega al menú del cliente por Firestore: cambia solo, en
//  segundos. La foto, en cambio, viaja DENTRO del sitio publicado, así que
//  una foto subida en el restaurante no puede aparecer en internet hasta que
//  alguien vuelva a publicar el sitio desde una computadora que tenga esa
//  foto. Con Cloud Storage fuera de alcance (el plan gratuito ya no crea
//  buckets), el menú mostraba el ícono genérico del producto.
//
//  La miniatura cierra ese hueco: la tablet comprime la foto (JPEG chico) y
//  el servidor la publica en Firestore junto al producto; el menú la usa
//  SÓLO cuando la foto del sitio no está (ver web-qr-client/services/
//  fotosMenu.js). La foto original sigue mandando cuando existe.
//
//  Aquí vive lo que no necesita navegador (medidas, pesos y qué productos
//  están pendientes), para poder probarlo con `node --test`.
// ============================================================

// Intentos, del mejor al más chico. El segundo y el tercero son el seguro
// para una foto muy detallada que no baja de peso con la calidad elegida.
export const PLAN_MINIATURA = [
    { lado: 480, calidad: 0.62 },
    { lado: 400, calidad: 0.55 },
    { lado: 320, calidad: 0.5 },
];

// Tope del JPEG. El servidor acepta hasta 90 kB de texto (base64 = 33 % más)
// y el cuerpo JSON de la API se corta a 100 kB: 45 kB deja aire de sobra.
export const MAX_BYTES = 45000;

export const PREFIJO = /^data:image\/(jpeg|png|webp);base64,/i;

// Medidas de la miniatura dentro de un cuadrado de `lado`. Nunca agranda:
// una foto chica se manda tal cual (agrandarla sólo gastaría bytes).
export function medidasMiniatura(ancho, alto, lado = PLAN_MINIATURA[0].lado) {
    const w = Number(ancho) || 0;
    const h = Number(alto) || 0;
    if (w <= 0 || h <= 0 || lado <= 0) return { ancho: 0, alto: 0 };

    const mayor = Math.max(w, h);
    const escala = mayor <= lado ? 1 : lado / mayor;
    return {
        ancho: Math.max(1, Math.round(w * escala)),
        alto: Math.max(1, Math.round(h * escala)),
    };
}

// ¿El valor es una miniatura ya armada?
export function esMiniatura(valor) {
    if (typeof valor !== 'string') return false;
    return PREFIJO.test(valor.trim());
}

// Peso real de lo que viaja en el data URL (sin el 33 % del base64), para
// decidir si hay que reintentar con menos calidad.
export function pesoDeMiniatura(valor) {
    if (!esMiniatura(valor)) return 0;
    const texto = valor.trim();
    const base64 = texto.slice(texto.indexOf(',') + 1).replace(/\s+/g, '');
    return Math.round((base64.length * 3) / 4);
}

// ¿A este producto le falta la miniatura?
//   · sin foto (o con una URL externa, que el menú ya puede mostrar) → no;
//   · con la miniatura ya guardada en el servidor → no (repetir sería por
//     gusto: cada una son ~30 kB y una escritura en el menú del cliente);
//   · con foto del servidor y sin miniatura → sí.
export function necesitaMiniatura(producto) {
    const foto = String(producto?.imagen ?? '').trim();
    if (!foto) return false;
    if (/^https?:/i.test(foto)) return false;
    if (esMiniatura(producto?.imagen_min)) return false;
    return true;
}

// Cuántas fotos del catálogo están pendientes (para el botón y los avisos).
export function contarPendientes(productos) {
    return (Array.isArray(productos) ? productos : []).filter(necesitaMiniatura).length;
}
