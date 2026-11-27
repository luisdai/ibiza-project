// ============================================================
//  utils/imagen.js — URL de la foto de un producto
//
//  El campo `imagen` del menú viene como ruta relativa del servidor del
//  local ('/uploads/cocteles/blue-ocean.jpg') o como URL completa
//  (Storage/CDN). El menú se publica en Firebase y también se sirve desde
//  la laptop, así que una ruta relativa NO puede apuntar sólo al backend:
//  con la laptop apagada todas las fotos salían rotas.
//
//  Por eso el build copia las imágenes al propio sitio
//  (`scripts/copiar-imagenes-menu.js` → `public/imagenes/<carpeta>/<archivo>`)
//  y aquí se resuelve, en orden:
//
//    1. URL absoluta          → se respeta tal cual
//    2. base explícita        → un CDN propio configurado a mano (mediaBase)
//    3. la copia del menú     → MISMO ORIGEN que la página (/imagenes/…)
//    4. el backend del local  → respaldo, SÓLO si el menú lo sirve la red
//                               local (fotos subidas DESPUÉS de publicar).
//                               En el menú de internet el respaldo llega
//                               vacío: ahí no hay servidor a mano y pedirlo
//                               sólo llenaba la consola de errores de red.
//
//  `candidatosImagen` devuelve la lista para que la tarjeta pueda ir
//  probando: si la copia no tiene esa foto (recién subida), cae al backend
//  y, si tampoco, al ícono. Nunca una imagen rota.
//
//  Módulo PURO (sin imports) para poder probarlo con `node --test`.
// ============================================================

// Carpeta pública del menú (la que genera el script de copia).
export const CARPETA_MENU = '/imagenes';

const ABSOLUTA = /^(https?:)?\/\//i;

// Convierte una ruta del servidor en su equivalente dentro del bundle:
//   '/uploads/cocteles/blue-ocean.jpg' → '/imagenes/cocteles/blue-ocean.jpg'
//   'uploads/x.jpg'                    → '/imagenes/x.jpg'
//   '/imagenes/x.jpg'                  → igual
//   '/otra/ruta.jpg'                   → igual (se sirve desde el mismo origen)
export function rutaEnMenu(ruta) {
    const limpia = String(ruta ?? '').trim();
    if (!limpia || ABSOLUTA.test(limpia) || limpia.startsWith('data:')) return limpia;

    const conBarra = limpia.startsWith('/') ? limpia : `/${limpia}`;
    if (conBarra.startsWith(`${CARPETA_MENU}/`)) return conBarra;
    if (conBarra.startsWith('/uploads/')) return `${CARPETA_MENU}${conBarra.slice('/uploads'.length)}`;
    return conBarra;
}

function unir(base, ruta) {
    const b = String(base ?? '').replace(/\/+$/, '');
    if (!b) return '';
    return `${b}${ruta.startsWith('/') ? '' : '/'}${ruta}`;
}

// Lista de URLs a intentar, sin repetidos.
//   producto  → { imagen }
//   base      → CDN explícito (config.js `mediaBase` / VITE_MEDIA_BASE)
//   respaldo  → origen de la API del local (para fotos subidas después)
export function candidatosImagen(producto, { base = '', respaldo = '' } = {}) {
    const ruta = typeof producto?.imagen === 'string' ? producto.imagen.trim() : '';
    if (!ruta) return [];
    // Ya es absoluta o un data: embebido: se usa tal cual.
    if (ABSOLUTA.test(ruta) || ruta.startsWith('data:')) return [ruta];

    const urls = [];
    const push = (u) => { if (u && !urls.includes(u)) urls.push(u); };

    push(unir(base, ruta));          // 2. CDN configurado a mano
    push(rutaEnMenu(ruta));          // 3. la copia que viaja con el menú
    push(unir(respaldo, ruta));      // 4. el backend del local

    return urls;
}

// Compatibilidad: la primera opción (la que se usa sin manejo de errores).
export function urlImagen(producto, base = '', respaldo = '') {
    return candidatosImagen(producto, { base, respaldo })[0] ?? null;
}
