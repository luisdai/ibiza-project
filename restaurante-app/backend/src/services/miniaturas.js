// ============================================================
//  services/miniaturas.js — la foto comprimida que viaja con el precio
//
//  El precio del menú llega al cliente por Firestore: cambia solo, en
//  segundos, sin recompilar nada. La FOTO, en cambio, viaja DENTRO del
//  sitio publicado (`web-qr-client/dist/imagenes/…`), así que una foto
//  subida en el local no puede aparecer en ibiza-menu.web.app hasta que
//  alguien vuelva a compilar y publicar el sitio desde una computadora que
//  tenga esa foto. Con Cloud Storage fuera de alcance (el plan gratuito ya
//  no crea buckets), el hueco era real: el menú de internet mostraba el
//  ícono genérico del producto.
//
//  Este módulo maneja la MINIATURA: una versión chica (JPEG de unos 30 kB)
//  que la tablet genera al subir la foto. Se guarda en
//  `productos.imagen_min`, se publica en Firestore junto al producto
//  (colección `fotos`, un documento por producto) y el menú la usa SÓLO
//  cuando la foto del sitio no está. Así la original sigue mandando cuando
//  existe, y una foto recién subida se ve igual de rápido que un precio.
//
//  Módulo puro (sin base de datos ni red) para poder probarlo suelto.
// ============================================================

// Una miniatura es un data URL de imagen ya comprimida. JPEG es lo que
// genera la tablet (el canvas puede leer JPG, PNG y WEBP, pero siempre
// escribe JPEG); se aceptan los otros dos por si otra versión los manda.
const PREFIJO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;

// Tope de la miniatura. El cuerpo JSON de la API se corta a 100 kB y el
// documento de Firestore a 1 MiB: 90 kB de texto deja aire de sobra para
// los dos, y en la práctica la tablet manda entre 15 y 40 kB.
const MAX_CARACTERES = 90 * 1024;

// ¿El valor guardado es una miniatura utilizable? Se usa para decidir si
// se publica (o se borra) el documento de la colección `fotos`.
function esMiniatura(valor) {
    if (typeof valor !== 'string') return false;
    const texto = valor.trim();
    return PREFIJO.test(texto) && texto.length <= MAX_CARACTERES;
}

// Valida lo que llega por la API. Devuelve una decisión en vez de lanzar
// para que el controlador decida el mensaje:
//   { ok: true,  valor: undefined }  → el cuerpo no traía el campo (no se toca)
//   { ok: true,  valor: null }       → se quiere borrar la miniatura
//   { ok: true,  valor: 'data:…' }   → miniatura válida
//   { ok: false, motivo }            → rechazada (el controlador responde 400)
function validarMiniatura(valor) {
    if (valor === undefined) return { ok: true, valor: undefined };
    if (valor === null) return { ok: true, valor: null };

    const texto = String(valor).trim();
    if (!texto) return { ok: true, valor: null };

    if (!/^data:image\//i.test(texto)) {
        return { ok: false, motivo: 'La miniatura debe ser una imagen en base64 (data:image/…)' };
    }
    if (texto.length > MAX_CARACTERES) {
        return {
            ok: false,
            motivo: `La miniatura es demasiado grande (${Math.round(texto.length / 1024)} kB, el máximo es ${Math.round(MAX_CARACTERES / 1024)} kB)`,
        };
    }
    if (!PREFIJO.test(texto)) {
        return { ok: false, motivo: 'La miniatura está corrupta o no es un JPG, PNG o WEBP' };
    }
    return { ok: true, valor: texto };
}

// Tamaño aproximado de lo que ocupa la imagen (sin el 33 % del base64):
// se usa en los mensajes y en el diagnóstico.
function bytesDeMiniatura(valor) {
    if (!esMiniatura(valor)) return 0;
    const base64 = valor.slice(valor.indexOf(',') + 1).replace(/\s+/g, '');
    return Math.round((base64.length * 3) / 4);
}

module.exports = {
    esMiniatura,
    validarMiniatura,
    bytesDeMiniatura,
    MAX_CARACTERES,
};
