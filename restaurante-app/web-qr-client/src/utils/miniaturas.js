// ============================================================
//  utils/miniaturas.js — reglas de la miniatura de una foto
//
//  Una foto subida en el restaurante no puede entrar al sitio publicado
//  (eso exige recompilar y hacer deploy). Para que el cliente la vea igual
//  de rápido que un precio, la tablet manda una versión comprimida que viaja
//  por Firestore (`fotos/<idProducto>`, ver services/fotosMenu.js).
//
//  Aquí viven las dos decisiones que no dependen de la red, para poder
//  probarlas con `node --test`:
//
//    · esMiniatura(texto)          ¿es un data URL de imagen?
//    · correspondeAlProducto(...)  ¿esa miniatura es la de la foto ACTUAL?
//
//  Lo segundo importa: el documento guarda la ruta de la foto que se
//  comprimió. Si el dueño cambió la foto y todavía no hay miniatura nueva,
//  es mejor el ícono que una foto vieja.
// ============================================================

export const CARPETA_FOTOS = 'fotos';

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;

// ¿El valor es una miniatura utilizable?
export function esMiniatura(valor) {
    if (typeof valor !== 'string') return false;
    return DATA_URL.test(valor.trim());
}

// ¿La miniatura guardada corresponde a la foto que el producto usa hoy?
// Sin `imagen` guardada se acepta (documentos de versiones anteriores).
export function correspondeAlProducto(documento, producto) {
    if (!esMiniatura(documento?.miniatura)) return false;
    const guardada = String(documento?.imagen ?? '').trim();
    if (!guardada) return true;
    return guardada === String(producto?.imagen ?? '').trim();
}

// Clave de caché: incluye la ruta de la foto, así cambiar la foto (o
// recargar el menú con otro catálogo) no revive la miniatura anterior.
export function claveMiniatura(producto) {
    return `${producto?.id ?? ''}|${String(producto?.imagen ?? '').trim()}`;
}
