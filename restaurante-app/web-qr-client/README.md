# 🌐 Web QR — Autopedido del Cliente

App web liviana (React + Vite) que el cliente abre al escanear el QR de la mesa.
Reconoce la mesa, muestra el menú en **USD / COP / VES** y envía la comanda al
backend local del restaurante.

## 🔌 Funciona 100% offline (Zona Wi-Fi / Hotspot)

No depende de internet: cuando el menú se sirve por **HTTP dentro de la red del
local**, la URL de la API se detecta sola.

- **API local:** si el menú se abre por `http://` desde la laptop o su IP privada,
  la app habla con el backend en ese mismo host (`http://<ip>:4000/api/v1`).
  Este paso **no existe** cuando el menú se sirve por HTTPS (ver más abajo):
  ahí manda la URL configurada del túnel.
- **Fuentes locales:** Plus Jakarta Sans via `@fontsource` (empaquetada por Vite,
  sin Google Fonts ni CDN).
- **Sin imágenes externas:** los productos usan emoji + color generados en la app.

### Prueba con el hotspot del celular

```bash
# 1) Backend (escucha en 0.0.0.0:4000)
cd backend && npm run dev

# 2) Compila y sirve el menú cliente (puerto 8092)
cd web-qr-client
npm run build
npm run preview:lan     # → http://0.0.0.0:8092 (visible en la red)
```

El QR de la mesa apunta a `http://<ip-del-pc>:8092/?mesa=N`, que la
tablet genera dinámicamente según el host activo (ver `frontend-tablet`).

## URL del QR

El código QR impreso apunta a la app con los parámetros de la mesa. El número
que viaja en `mesa` es el **visible** (el de la tarjeta del salón: «Mesa 2»):

```
https://ibiza-menu.web.app/?mesa=2
http://<ip-local>:8092/?mesa=2
```

- `mesa` (o `numero`): número visible de la mesa. La app también sigue
  aceptando `mesa_id` (el id interno) y `token`, por si queda algún QR viejo
  impreso, pero los QR nuevos se generan sólo con `mesa`.
- `token`: token QR único de 32 hex (se obtiene con `GET /api/v1/mesas/:id` o
  se regenera con `POST /api/v1/mesas/:id/token-qr` en la tablet Admin). Ya no
  se imprime en el QR.

> ⚠️ El token **no se valida**: la mesa se resuelve por `mesa` / `numero` y el
> token solo sirve como vía alterna cuando la URL no trae ninguno de esos dos.
> Es a propósito (así un QR impreso con un token regenerado sigue funcionando),
> pero implica que **cualquiera que sepa el número de mesa puede pedir**. Si
> vuelves a querer el candado, se restaura rechazando token y `mesa_id`
> incoherentes en `backend/src/controllers/autopedidoController.js`.

## Desarrollo

```bash
cd web-qr-client
npm install
npm run dev          # http://localhost:5173
```

El backend debe estar corriendo (`cd ../backend && npm run dev`).

### Apuntar al backend

Depende de **cómo se sirve el menú**:

| El cliente abre el menú en… | La API es… |
|---|---|
| `http://192.168.x.x:8092` (red del local) | ese mismo host, `http://<ese-host>:4000/api/v1` |
| `https://ibiza-menu.web.app` (Firebase) | la URL **HTTPS** del túnel, configurada |

> ⚠️ **Una página HTTPS sólo puede llamar a una API HTTPS.** Si el menú se sirve
> por `https://` y la API es `http://…`, el navegador bloquea la petición con
> *Mixed Content* — el error que dejaba el menú en «Sin conexión» incluso con el
> backend encendido:
>
> ```
> Mixed Content: The page at 'https://ibiza-menu.web.app/' was loaded over HTTPS,
> but requested an insecure resource 'http://ibiza-menu.web.app:4000/api/v1/…'
> ```
>
> Por eso el código **jamás** construye `http://<hostname-del-navegador>:4000`
> cuando la página es https (antes lo hacía, y ese era el fallo). En una página
> https, si no hay URL configurada, el menú lo dice claro en vez de intentar una
> dirección rota.

> ⚠️ **No fijes una IP privada con `VITE_API_URL`.** Ese valor se hornea en el
> build: el bundle queda apuntando para siempre a la IP del día que se compiló
> y, al montar el sistema en otra red (la laptop del cliente), **todos los QR
> dejan de cargar** con «No se pudo conectar con el servidor del restaurante».
> Para el modo local no hace falta; para el publicado, la vía es la URL del
> túnel (`https://…`) por `public/config.js` o por `API_URL_TUNEL`.

## Producción / entrega offline

```bash
npm run build            # genera dist/ (estático)
npm run preview:lan      # sirve en 0.0.0.0:8092 para toda la red
```

También se puede servir `dist/` con cualquier servidor estático:

```bash
node ../scripts/serve-preview.js web-qr-client/dist 8092
```

## 📖 El menú se lee de Cloud Firestore

Las categorías y los productos **no** se piden al backend: se leen directo de
Cloud Firestore (`categorias`, `productos` y el documento `config/tasas`). La
ventaja práctica: la carta se ve aunque la laptop del local esté apagada, sin
túnel y sin depender de la red del restaurante.

Lo único que sigue yendo al backend es **enviar el pedido**
(`POST /api/v1/autopedido/comanda`): ahí está la impresora y la cuenta.

| Archivo | Qué hace |
|---|---|
| `src/firebase.js` | inicializa Firebase + Firestore (config por `VITE_FIREBASE_*`, con los valores del proyecto por defecto) |
| `src/services/firestoreMapa.js` | **puro**: documentos → mismo formato que devolvía `GET /menu` (ids numéricos, precios en pesos) |
| `src/services/firestoreMenu.js` | `obtenerMenuFirestore()` (una foto) y `escucharMenuFirestore()` (`onSnapshot`: el menú se actualiza solo al cambiar un precio) |
| `src/services/menuCliente.js` | decide la fuente y arma el respaldo al backend local |
| `src/services/fuenteMenu.js` | **puro**: la política de fuente (`auto` / `firestore` / `api`) |
| `src/utils/imagen.js` | URL de la foto (`/uploads/...` + base de medios, o una URL absoluta) |

### Fuente del menú

```bash
VITE_MENU_FUENTE=auto   # por defecto: Firestore y, si falla, el backend local
#  firestore → sólo Firestore (recomendado una vez migrado)
#  api       → sólo el backend local (comportamiento anterior)
```

En `auto`, si Firestore está **vacío**, **sin permiso o sin internet**, el menú
cae al `GET /api/v1/menu` del backend y lo deja escrito en la consola
(`[menu] Firestore no disponible (VACIO: …)`). Es una red de seguridad para la
migración, no un modo permanente.

### Publicar el catálogo

El backend lo hace solo con cada cambio de producto, categoría o tasa. Para la
primera vez (Firestore vacío) o para ponerse al día:

```bash
# En la laptop del local (o de desarrollo):
ibizi-runner.exe --publicar-menu
# o, con el backend arriba, como admin de la API:
#   POST /api/v1/config/firestore/publicar
#   POST /api/v1/config/firestore/probar    (¿las reglas dejan escribir?)
#   GET  /api/v1/config/firestore            (estado y último error)
```

### Reglas de Firestore

`firestore.rules` deja **leer a cualquiera** (el cliente no inicia sesión) y
**escribir sólo al backend**. Se despliegan una vez:

```bash
npx firebase login
npm run deploy:rules      # firebase deploy --only firestore:rules,firestore:indexes
```

Mientras no exista el usuario de sincronización, el backend escribe sin
credencial y esas reglas lo bloquearían: ver el bloque *migración* del propio
archivo `firestore.rules`.

> **Las fotos no viven en Firestore.** El campo `imagen` sigue siendo una ruta
del servidor del local (`/uploads/cocteles/mojito.jpg`) y el build la copia al
propio sitio (ver *Fotos de los productos*). Cada cambio en el catálogo se
publica al vuelo.

## 🖼️ Fotos de los productos (ya no dependen de la laptop)

Una ruta del servidor no puede usarse tal cual desde Firestore: el navegador no
sabe de qué equipo bajarla, así que antes todas las fotos apuntaban al backend y,
con la laptop apagada, salían rotas. Ahora **el build copia las imágenes al
propio sitio** y el menú las pide a su mismo origen:

```
/uploads/cocteles/blue-ocean.jpg   (lo que guarda SQLite)
        ↓  npm run build  →  scripts/copiar-imagenes-menu.js
public/imagenes/cocteles/blue-ocean.jpg   →  dist/imagenes/…  →  /imagenes/…
```

El script toma las fotos de dos sitios, en este orden:

| Fuente | Para qué |
|---|---|
| `backend/uploads/…` | lo que el menú muestra **hoy** (nombres ya normalizados) |
| `<proyecto>/imagenes/…` | la carpeta donde se dejan las **fotos nuevas** |

De la carpeta `imagenes/` sólo se miran sus subcarpetas (`cocteles/`, `bebidas/`,
`narguile/`…) y los nombres con espacios o tildes se normalizan como los del
backend: `piña colada.JPG` → `pina-colada.jpg`. Sólo se copian imágenes;
cualquier otro archivo se omite **con aviso**.

```bash
npm run imagenes   # sólo copiar (sin recompilar)
npm run build      # copia + vite build (esto es lo que hace deploy e instalador)
```

`public/imagenes/` es un artefacto de build (está en `.gitignore` y se regenera
solo). La resolución de la URL está en `src/utils/imagen.js` (con pruebas) y
prueba, en orden: **CDN propio** (`mediaBase`) → **la copia del menú** → **el
backend del local**. Esa última opción es para las fotos subidas *después* de
publicar: esas sí necesitan el servidor. `components/FotoProducto.jsx` recorre
la lista y, si ninguna carga, deja el ícono del producto — **nunca** el icono de
imagen rota.

## Menú público en internet (Firebase Hosting + Cloudflare Tunnel)

El mismo menú se puede publicar en Firebase Hosting para que el cliente lo abra
desde su teléfono con datos móviles. Con el catálogo ya en Firestore, el túnel
sólo hace falta para el **pedido**: la API sigue viviendo en la laptop del local
y se alcanza por un túnel de Cloudflare (HTTPS), sin abrir puertos en el router.
El orden en que se resuelve la API está en `src/services/urlApi.js`
(con pruebas en `test/urlApi.test.js`):

| Prioridad | De dónde sale la URL | Cuándo aplica |
|---|---|---|
| 1 | `window.__IBIZI_CONFIG__.apiUrl` | `public/config.js` del sitio publicado |
| 2 | `API_URL_TUNEL` | constante de `src/config.js` (túnel fijo) |
| 3 | `VITE_API_URL` | variable de compilación |
| 4 | el host que sirve el menú (`http://<host>:4000`) | **sólo** con página `http` y host local |
| 5 | `IP_SERVIDOR` / `http://localhost:4000` | respaldo, **sólo** con página `http` |
| — | *(página https sin nada configurado)* | no se inventa nada: la app avisa |

En una página **https**, las opciones 1–3 tienen que ser `https://…`; las 4 y 5
ni se intentan. Un host público (Firebase) **nunca** se usa para derivar la API:
por eso, si el menú está publicado, hay que decirle dónde está el túnel.

```bash
# 1) apunta el sitio al túnel — dos formas:
#    a) sin recompilar:  public/config.js → { apiUrl: 'https://<túnel>' }
#    b) en el código:    src/config.js   → export const API_URL_TUNEL = 'https://<túnel>'
# 2) publica
npm run deploy      # vite build + firebase deploy --only hosting
```

`firebase.json` ya sirve `dist/`, reescribe todo a `index.html` (las URLs llevan
`?mesa_id=…`) y no cachea `config.js` (para poder corregir la URL del túnel sin
recompilar).

### Si el servidor no contesta, el menú se ve igual

El menú vive en **Firestore**, así que la API del túnel sólo hace falta para
**pedir**. Por eso un túnel caído (o la laptop apagada) ya **no** deja al cliente
en una pantalla completa de error:

| Qué falla al confirmar la mesa (`GET /autopedido/mesa`) | Qué ve el cliente |
|---|---|
| Red, timeout, 5xx del túnel o API sin configurar | **entra al menú** con la mesa que trae la URL, sin ningún aviso |
| El servidor responde 404/400 («esa mesa no existe») | pantalla de error: ahí sí hay que revisar el QR |
| El enlace no trae ni mesa ni token | pantalla de error («Este enlace no incluye la mesa») |

La decisión está en `src/utils/mesaQr.js` (puro, con pruebas en
`test/mesaQr.test.js`) y la aplica `src/store/sesion.jsx`. La mesa así armada es
**provisional** (`sinValidar: true`): el pedido viaja con `numero` en vez de
`mesa_id`, porque `/autopedido/comanda` acepta los dos. Antes se mandaba
`mesa_id: null` y el pedido se perdía en silencio.

El cliente **no ve ningún mensaje** por un fallo de conexión: el menú se pinta
igual de limpio y el motivo queda en la consola del navegador
(`[mesa] el servidor no confirmó la mesa…`). El único texto de error visible es
el del enlace sin mesa, que sí es un QR mal escaneado.

## 🎬 Splash de entrada (iris blanco/naranja + llegada de las letras)

**El cliente escanea el QR, ve esta animación y ya está en el menú.** No hay
pantalla intermedia: la bienvenida que pedía pulsar «Entrar» se quitó
(2026-09-27) porque solo añadía un toque entre el cliente y la carta. El menú se
monta y carga **debajo** del splash, así que cuando acaba la animación ya está
listo (y si no lo está, se ve su propia cabecera con «Cargando…»).

La animación (rediseñada el 2026-09-27 a partir de un video de referencia) dura
3,2 s, una vez por sesión, y va en **blanco y el naranja de la marca
(`#FF911F`)**: un iris circular que se cierra y se vuelve a abrir, invirtiendo
los colores a su paso. El rótulo es «IBIZA» a secas: el lema «RESTAURANTE» se
quitó y las letras **llegan** una a una desde sitios distintos.

| Fase | Qué pasa |
|---|---|
| 1 · Inicial (0 → 0,2 s) | Pantalla **blanca** con la marca en negro (emblema + «IBIZA»). |
| 2 · Cierre (0,2 → 0,9 s) | El iris (`clip-path: circle()`) se cierra sobre el centro hasta desaparecer: la pantalla queda **naranja** y la marca se ve blanca. |
| 3 · Llegada (0,9 → 2,1 s) | Las letras de «IBIZA» **llegan volando** desde su propio lado (`--dx`/`--dy`/`--rot` en línea), con giro, algo de escala y un desenfoque que se disipa al aterrizar; el emblema cae desde arriba. Retraso escalonado, una detrás de otra. |
| 4 · Apertura (2,1 → 2,7 s) | El iris se abre otra vez: el disco blanco crece desde el centro y el rótulo se va poniendo negro al paso del filo. |
| 5 · Salida (2,9 → 3,2 s) | Fundido y deslizamiento hacia arriba, dejando ver el menú (que también es blanco: el relevo no se nota). El splash se **desmonta**. |

- **Cómo está hecho:** son DOS capas con la misma marca — abajo el **naranja**
  de la marca con la marca en blanco (`.splash-oscuro`), arriba la pantalla
  blanca con la marca en negro (`.splash-claro`), que es la que recorta el iris.
  Por eso en el filo del círculo el rótulo se ve partido en dos colores, como en
  el video. El PNG dorado se vuelve silueta con `filter: brightness(0)
  invert(1)` (capa naranja) o `filter: brightness(0)` (capa clara).
- **El blanco sobre el naranja** se lee por la sombra cálida que llevan el
  rótulo (`text-shadow`) y el emblema (`drop-shadow`), no por cambiarle el color
  a la tinta: la marca va en blanco puro.
- **Ficheros:** `src/components/Splash.jsx` (las dos capas, la marca y los
  temporizadores), el bloque final de `src/index.css` (los `@keyframes`) y
  `src/utils/splash.js` (la línea de tiempo, los retrasos de las letras y la
  decisión de mostrarlo o no).
- **Una sola vez por sesión:** se marca en `sessionStorage`
  (`ibiza:splash:v3` — la versión cambia con cada rediseño para que los que ya
  lo vieron lo vuelvan a ver una vez) al montarlo. Recargar el menú o volver del
  enlace de la cuenta NO lo repite; otra pestaña (otro comensal escaneando) sí.
  Para volver a verlo: `sessionStorage.clear()` y recargar.
- **Con `prefers-reduced-motion: reduce` no se reproduce** (ni se marca): el
  menú aparece directo, sin animación.
- **No bloquea nada:** es una capa `position: fixed` por encima de la app, que
  ya está montada y cargando debajo. Bloquea toques mientras tapa la pantalla
  y los suelta al empezar la salida; nunca toca el scroll del documento y a los
  3,2 s se desmonta sola, pase lo que pase.
- **Si cambias la duración:** mueve las constantes de `utils/splash.js` y los
  porcentajes/`ms` de los `@keyframes` a juego. `test/splash.test.js` compara
  las dos cosas y falla si se separan (y comprueba que el iris no se abra antes
  de que las letras aterricen, y que el radio final cubra la esquina de
  cualquier pantalla).

> El preview de esta máquina no pinta animaciones en movimiento. Para revisar
> una fase concreta, congela la línea de tiempo en la consola del navegador:
>
> ```js
> document.getAnimations()
>   .filter(a => a.animationName.startsWith('splash'))
>   .forEach(a => { a.pause(); a.currentTime = 1500; });   // 1500 = letras aterrizando sobre el naranja
> ```

## ⚠️ Las capas fijas y el `transform` del menú (bug del 2026-09-27)

La ficha del producto, el carrito y el recuadro de opciones son capas
`position: fixed` dentro de `.app`. Si **cualquier ancestro** tiene `transform`
(no vale `none`), ese ancestro pasa a ser su *bloque contenedor* y las capas
dejan de medirse contra la pantalla: se van al fondo del **documento**. Como el
menú es largo, la ficha salía «muy abajo», fuera de vista.

La causa era el relleno de la animación de entrada: `.menu-entra` llevaba
`animation: fadeUp 0.34s ease both`, y `both` deja aplicado el último keyframe
(`translateY(0)`, que NO es `none`) para siempre. Ahora va **sin relleno**
(`animation: fadeUp 0.34s ease`): al terminar, el `transform` vuelve a `none` y
las capas se anclan a la pantalla.

Al tocar animaciones de contenedores (`.app` o cualquier envoltorio nuevo),
comprobar dos cosas antes de dar por bueno el cambio:

```js
// 1) el ancestro no puede quedarse con transform
[...document.querySelectorAll('.app, #root, body')].map(e => getComputedStyle(e).transform);
// 2) la capa abierta mide lo mismo que la pantalla, no lo que mide el documento
document.querySelector('.detalle-fondo').getBoundingClientRect().bottom === innerHeight;
```

Si alguna vez hace falta animar un contenedor con `transform` de verdad, la
salida limpia es montar los overlays con un **portal a `document.body`**
(`createPortal`), no pelear con el relleno.

## Flujo del cliente

1. Escanea el QR → la app fija la mesa del enlace (token, `mesa_id` o `numero`)
   y la muestra en la cabecera del menú («Mesa 5 · Interior»). El token no se
   valida. **No hay pantalla de bienvenida:** el menú abre directo (el splash
   de arriba corre una vez por sesión).
2. Navega categorías (Cócteles, Bebidas, Parrillas) y elige moneda. Los cócteles muestran su foto servida por el backend (`/uploads/cocteles/…`); el resto usa íconos por defecto.
3. Agrega productos al carrito y presiona "Enviar pedido". El nombre del cliente
   es opcional y ya no se pide al entrar; si se llega a pedir, va en
   `cliente` (`store/sesion.jsx`).
4. `POST /api/v1/autopedido/comanda` → la comanda cae en la cuenta de la mesa
   (abierta automáticamente por el cliente si no existe) y el mesero la ve en
   la tablet como mesa **Ocupada**.
5. Pantalla de confirmación con el total del pedido.