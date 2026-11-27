// ============================================================
//  services/fotosMenu.js — la foto que viaja por Firestore
//
//  El menú lee el catálogo de Firestore (instantáneo) pero sus fotos las
//  pide al propio sitio (`/imagenes/…`), donde sólo están las que viajaron
//  en el último deploy. Una foto subida en el restaurante —o una cuya copia
//  quedó con otro nombre— no está ahí: hasta ahora eso terminaba en el ícono
//  genérico del producto.
//
//  Este servicio cierra ese hueco: cuando la foto del sitio no responde, el
//  menú pide `fotos/<idProducto>` (la miniatura comprimida que el servidor
//  del local publica junto al precio) y la muestra. Se usa SÓLO como último
//  recurso y con caché, así que:
//
//    · si el sitio ya tiene la foto original, esto no se llama nunca;
//    · si la miniatura tampoco existe, el resultado es el ícono de siempre;
//    · un menú abierto dos veces no vuelve a pedir la misma miniatura.
//
//  Nunca lanza: un fallo (sin internet, reglas, documento ausente) se
//  resuelve con '' y la tarjeta sigue con su ícono.
// ============================================================
import { doc, getDoc } from 'firebase/firestore';

import { COLECCIONES, FIRESTORE_CONFIGURADO, dbFirestore } from '../firebase';
import { claveMiniatura, correspondeAlProducto } from '../utils/miniaturas';

// clave ('id|foto') → promesa de data URL ('' = no hay miniatura).
// Se guarda la PROMESA, no el resultado: varias tarjetas del mismo producto
// (o el detalle abierto encima de la tarjeta) comparten una sola lectura.
const enMemoria = new Map();

export function miniaturaDeProducto(producto) {
    const id = producto?.id;
    if (!id || !FIRESTORE_CONFIGURADO) return Promise.resolve('');
    if (!producto?.imagen) return Promise.resolve('');

    const clave = claveMiniatura(producto);
    if (enMemoria.has(clave)) return enMemoria.get(clave);

    const promesa = leerMiniatura(id, producto).catch(() => '');
    enMemoria.set(clave, promesa);
    return promesa;
}

async function leerMiniatura(id, producto) {
    const snap = await getDoc(doc(dbFirestore(), COLECCIONES.fotos, String(id)));
    if (!snap.exists()) return '';
    const datos = snap.data();
    return correspondeAlProducto(datos, producto) ? datos.miniatura : '';
}

// Sólo para pruebas y para un recargado completo del menú.
export function olvidarMiniaturas() {
    enMemoria.clear();
}
