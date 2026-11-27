/* ============================================================
 *  config.js — configuración EN TIEMPO DE EJECUCIÓN del menú QR
 *
 *  Este archivo se copia tal cual al `dist/` y viaja a Firebase
 *  Hosting junto al index.html. Es la vía para apuntar el menú
 *  publicado a la API del restaurante (el túnel de Cloudflare)
 *  SIN recompilar el bundle:
 *
 *  ▸ El MENÚ (categorías y productos) ya NO se pide al backend: se lee
 *    directo de Cloud Firestore (ver src/firebase.js y
 *    src/services/firestoreMenu.js). Lo que queda aquí es la API del
 *    PEDIDO (enviar la comanda) y la base de las fotos.
 *
 *      apiUrl: 'https://mi-tunel.trycloudflare.com'
 *
 *  ▸ TIENE QUE SER HTTPS: el menú se sirve por https y el navegador
 *    bloquea las llamadas http:// desde una página https:// (Mixed
 *    Content). Un valor http aquí se descarta y el menú avisa que
 *    falta configurar el servidor.
 *  ▸ NO se añade el puerto :4000: el túnel publica la API en el 443.
 *    Se puede escribir con o sin `/api/v1`; se completa solo.
 *  ▸ Si lo dejas vacío (''), el menú resuelve la API así:
 *      · página http servida por la red local → http://<ese host>:4000/api/v1
 *      · página https (Firebase)              → API_URL_TUNEL de src/config.js,
 *                                               si no VITE_API_URL del build,
 *                                               y si tampoco, un error visible.
 *
 *  Con un túnel CON NOMBRE (cloudflared service install <TOKEN>) la
 *  URL es fija, así que basta escribirla aquí una vez y volver a
 *  publicar (`npm run deploy`).
 *
 *  OJO: nunca pongas aquí una IP privada (192.168.x.x) si el menú
 *  está publicado en internet: los clientes no están en esa red.
 * ============================================================ */
window.__IBIZI_CONFIG__ = {
    // ─── API del PEDIDO ──────────────────────────────────────
    // Desde aquí se ENVÍA la comanda (la impresora está en el local).
    // TIENE que ser HTTPS si el menú se sirve por HTTPS (Firebase
    // Hosting) o el navegador bloquea la petición. Ejemplo:
    //     apiUrl: 'https://mi-tunel.trycloudflare.com'
    apiUrl: '',

    // ─── Fotos de los productos ──────────────────────────────
    // Firestore guarda el menú, NO las imágenes. Aquí se dice desde qué
    // dominio se sirven las rutas `/uploads/...` del catálogo (el túnel
    // del local). Ejemplo:
    //     mediaBase: 'https://mi-tunel.trycloudflare.com'
    // Si los productos traen una URL completa (p. ej. Firebase Storage),
    // se usa esa y este valor se ignora.
    mediaBase: '',
};
