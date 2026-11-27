# 🍽️ Restaurante Ibizi — Sistema completo

Sistema de gestión para restaurante optimizado para **tablets** y **autopedido QR**,
desarrollado por fases:

| Fase | Entrega | Estado |
|---|---|---|
| **1** | Backend base: Express + SQLite (9 tablas), auth por PIN (bcrypt + JWT), anti fuerza bruta, tasas de cambio | ✅ |
| **2** | API de mesas/pedidos, cálculo multimoneda con el **peso como base** (el menú se define en pesos y el precio no se mueve con la tasa), vuelto y comanda QR | ✅ |
| **3** | Frontend Tablet React Native (Expo): Login Numpad, Mapa de Salón, Toma de Pedidos, Cobro | ✅ |
| **4** | Separación de comanda por impresora (BAR/PARRILLA), impresión ESC/POS (Bluetooth de la tablet o USB de la computadora) y **Web App QR** | ✅ |

## Arquitectura

```
restaurante-app/
├── backend/            # Node.js + Express + better-sqlite3
│   ├── src/            # config, controllers, middlewares, models, routes, services
│   ├── database/       # schema.sql + seed.sql
│   └── test/           # 289 pruebas (node:test)
├── frontend-tablet/    # React Native (Expo SDK 57) — meseros/admin
│   └── src/            # screens, components, services, store, utils
├── web-qr-client/      # React + Vite — autopedido del cliente vía QR
│   └── src/            # pages, components, services
└── scripts/            # servidor estático local para previsualizar builds web
```

### Dónde vive la carta

| Dato | Dónde | Quién lo escribe |
|---|---|---|
| Catálogo (categorías, productos, tasas) | **Cloud Firestore** (el menú QR lo lee de ahí) | la laptop del local, al guardar cada cambio |
| Cuentas, comandas, caja, usuarios | SQLite en la laptop | el backend |
| Fotos de los productos | **dentro del sitio publicado** (`web-qr-client/public/imagenes/…`) y en `/uploads` de la laptop | la tablet (foto nueva) y `npm run publicar:menu` (fotos de la computadora) |

Es decir: el menú del cliente **no** depende de que la laptop esté encendida
(sólo el pedido la necesita, para imprimir). El espejo de Firestore se publica
solo (`backend/src/services/firestoreSync.js`) y se puede forzar con
`ibizi-runner.exe --publicar-menu`.

Las **fotos** viajan DENTRO del sitio: el build copia las del catálogo a
`web-qr-client/public/imagenes/…` (`scripts/copiar-imagenes-menu.js`), así que
se ven sin Cloud Storage y sin la laptop. Una foto nueva entra al menú de
internet al publicar (`npm run publicar:menu`).

## Arranque rápido

```bash
# 1) Backend (puerto 4000, PIN admin inicial: 1234)
cd restaurante-app/backend && npm install && npm run dev

# 2) Tablet (desarrollo web o dispositivo)
cd ../frontend-tablet && npm install
EXPO_PUBLIC_API_URL=http://<IP-del-PC>:4000/api/v1 npm run web   # o expo start

# 3) Web QR (el cliente escanea el QR de la mesa)
cd ../web-qr-client && npm install && npm run dev
# Abrir: http://localhost:5173/?mesa=5   (número visible de la mesa)
```

Cada subproyecto tiene su propio README con detalles (`backend/README.md`,
`frontend-tablet/README.md`, `web-qr-client/README.md`).

## Despliegue en la laptop del cliente (Fases 2–4)

Todo se maneja desde la raíz de la monorepo (`restaurante-app/`):

```bash
# Fase 2 — IP del servidor + menú QR (offline/online)
npm run setup:network            # detecta la IP local y la guarda
npm run setup:network -- 192.168.1.50   # o fuerza una IP
npm run tunnel                   # expone el menú con cloudflared (si hay CLOUDFLARE_TOKEN)

# Fase 3 — servicio único de Windows (arranca solo, invisible, se reinicia)
npm run server                   # ejecuta TODO en primer plano (API + menú QR)
npm run service:install          # registra el servicio (requiere Administrador / UAC)
npm run service:uninstall

# Fase 4 — build de producción completo (IP → web → OTA → APK release)
npm run build:prod                # siguiente patch
npm run build:prod -- 1.0.4       # versión concreta
```

| Script | Qué hace |
|---|---|
| `scripts/setup-network.js` | Detecta/guarda la IP (`backend/.env` + `web-qr-client/src/config.js`), fija el puerto QR 8092 y soporta Cloudflare Tunnel |
| `backend/scripts/setup-client-laptop.js` | El servidor del cliente: sirve la API (4000), el POS de la tablet (8090) y el menú QR (8092) en **un único proceso** (`--server`) y registra **un único servicio** (`--setup`) |
| `backend/scripts/lib/sistema.js` | `logs\error.log`, manejadores globales de excepción, regla de firewall y apertura del navegador local |
| `scripts/build-production.js` | IP + `APP_VERSION` → build web → bundle OTA → APK release |
| `backend/src/services/fotosLocales.js` | Empareja por nombre las fotos de `imagenes/` con los productos del menú (módulo puro, con pruebas) |
| `backend/scripts/asignar-fotos.js` | Mete esas fotos al catálogo: las copia a `backend/uploads/`, guarda la ruta en SQLite y publica en Firestore |
| `scripts/publicar-menu.js` | Un solo comando: asigna las fotos, compila el menú con ellas dentro y lo publica en Firebase Hosting |
| `backend/src/services/imagenesCloud.js` | Fotos en Cloud Storage — **apagado** (`FIREBASE_STORAGE=off`): sólo para el día que se active el plan Blaze |
| `backend/scripts/lib/comun.js` | Utilidades compartidas (IP, `.env`, bloques de config, ejecución) |

La IP que escribe la Fase 2 queda **horneada dentro de la APK** al compilar
con `build:prod`, así que la tablet arranca apuntando al servidor local sin
que el mesero tenga que configurarla a mano.

```bash
# Publicar OTA (lo hace build:prod automáticamente)
cd backend && node scripts/empaquetar-ota.js 1.0.4 "notas"
node scripts/empaquetar-ota.js --estado
```

## Instalador único para la laptop del cliente (packaging)

El cliente **no recibe código fuente ni ejecuta ningún comando**: sólo un
`.exe` (`dist-installer/Instalador_IbiziServer.exe`) que instala y arranca
todo. El backend se compila con `@yao-pkg/pkg` y el instalador se arma con
Inno Setup.

```bash
# En la laptop de DESARROLLO:
npm run build:installer                    # pipeline completo
npm run build:installer -- --skip-web --skip-exe   # reusa builds previos
npm run build:installer -- --pack          # sin Inno Setup: solo el ZIP de prueba
```

| Script / archivo | Qué hace |
|---|---|
| `scripts/build-installer.js` | Compila el POS de la tablet + el menú QR + `ibizi-runner.exe`, arma el payload y llama a ISCC |
| `scripts/installer.iss` | Configuración de Inno Setup (comentada): archivos, servicio único, desinstalador |
| `backend/scripts/setup-client-laptop.js` | Se compila a `ibizi-runner.exe`: sirve API + POS tablet + menú QR (`--server`), configura la red y registra el servicio (`--setup`) |
| `backend/scripts/lib/servicios-windows.js` | Servicio real de Windows vía winsw + `sc.exe` (automático y con reinicio) |
| `backend/scripts/lib/sistema.js` | `error.log`, excepciones globales, firewall y navegador local |

### Qué hace el instalador en la laptop del cliente

1. Copia todo en `C:\Program Files\IbiziServer` (`ibizi-runner.exe`, addon de
   SQLite, `winsw.exe`, POS de la tablet compilado, menú QR compilado, fotos y
   bundle OTA).
2. Ejecuta `ibizi-runner.exe --setup --silent` como Administrador: detecta la
   IP local y escribe `%PROGRAMDATA%\IbiziServer\.env` (JWT, **PIN del
   administrador**, puertos, IP).
3. Retira los servicios de la arquitectura anterior (`IbiziBackendService` e
   `IbiziQRService`) si seguían registrados, y arranca **IbiziService**: un
   solo proceso (`ibizi-runner.exe --server`) con **tres listeners** en
   `0.0.0.0`: API en 4000, POS de la tablet en 8090 y menú QR en 8092.
   Arranca con Windows, es invisible y se reinicia si falla.
4. Abre los puertos 4000, 8090 y 8092 con la regla de firewall **«Ibizi
   System»** (lo hace el propio runner, así vale igual al instalar y al
   ejecutar `ibizi-runner.exe` a mano).
5. Deja `unins000.exe` para desinstalar (dado de baja el servicio y la regla
   de firewall; **los datos no se borran**).

### Un solo servicio: por qué

La versión anterior registraba **dos** servicios winsw (backend y menú QR).
Si uno arrancaba antes que el otro, o quedaba un servicio huérfano de una
instalación previa ocupando 4000/8092, el SCM devolvía **Error 1067** («el
proceso terminó inesperadamente») sin dejar rastro. Ahora hay un único
proceso con tres listeners:

- Un solo modo de fallo y un único `.exe` que reconstruir (~105 MB menos en el
  instalador, que ya no incluye `ibizi-backend.exe`).
- `logs\error.log` registra `EADDRINUSE`, excepciones, rechazos y **errores
  500 de la API** con traza, así que la próxima vez que algo falle se sabe
  exactamente qué y dónde. La tablet también reporta ahí sus fallos de
  factura/impresión (`POST /api/v1/logs/cliente`), que no pasan por el backend.
- `--setup` y `--uninstall` limpian los servicios antiguos automáticamente.

### Quién puede hacer qué (PIN del dueño y PINes de mesero)

Hay **dos tipos de acceso** y el servidor los separa de verdad (no sólo
escondiendo botones):

| Acceso | Cómo entra | Puede |
|---|---|---|
| **Administrador** (el dueño) | `APP_PASSWORD` del `.env` | Todo: Mesas, Menú, pedir, **Reportes**, **Configuración**, tasas y catálogo |
| **Mesero** (uno por persona) | Su propio PIN en la tabla `usuarios` | Mesas, Menú y pedir. Reportes, Configuración, caja, tasas y catálogo → **403** |

Ambos PINes se administran **desde la tablet**, sin consola ni scripts:

```
Configuración → Seguridad
  ├─ PIN del administrador   ← exige el PIN actual; se guarda en el .env
  └─ Meseros                 ← crear, asignar PIN y activar/desactivar
```

Detalles que importan en el local:

- **Un mesero por PIN**: dos personas no pueden compartir PIN, así el reporte
  de quién atendió cada mesa sigue siendo fiable.
- **Desactivar, no borrar**: un mesero que sale del local se desactiva; su PIN
  deja de servir pero sus cuentas y cobros siguen en el historial.
- **El PIN del dueño no se pierde**: al cambiarlo se guarda en el `.env` del
  cliente, así que sobrevive al reinicio del servicio.
- De fábrica hay un mesero (`Mesero`, PIN de `DEFAULT_MESERO_PIN`) para que se
  pueda probar el acceso limitado; cámbialo desde Seguridad.
- La interfaz de la tablet ni siquiera **registra** las pantallas de Reportes
  y Configuración cuando la sesión es de mesero.

### Editar el menú desde la tablet

```
Configuración → Menú y Precios
  ├─ Agregar / Editar producto   ← nombre, precio, foto, categoría y opciones
  └─ Categorías                  ← renombrar, elegir impresora y ELIMINAR
```

- **Crear categoría**: se crea sola al dar de alta un producto y escribir su
  nombre en «categoría nueva» (o desde el catálogo, sin tener que tocar la base).
- **Renombrar** una categoría **no mueve sus productos**: siguen colgando del
  mismo id, solo cambia el nombre que ven el mesero y el comensal.
- **Eliminar** una categoría: el basurero está junto a su nombre y **solo se
  activa cuando la categoría ya no tiene productos** (con productos aparece un
  candado). No es un capricho: la impresora vive en la categoría, así que un
  producto huérfano no sabría dónde imprimir. El servidor lo rechaza igual
  (`DELETE /api/v1/productos/categorias/:id` → 400 diciendo cuántos son), así
  que el guardarraíl no depende de la pantalla. Al borrarla se quita también
  del menú publicado en internet.
- Cada categoría muestra **cuántos productos tiene** (antes salía siempre `0`:
  el servidor manda el número y la pantalla le leía `.length`).

### Qué productos piden personalización (y cuáles entran de un toque)

La decisión es **por producto**, no por categoría: `requiereOpciones(producto,
 tipo)` en `frontend-tablet/src/utils/pedido.mjs` y en su gemelo
`web-qr-client/src/utils/pedido.js` (los dos con los mismos casos de prueba).
Si el producto tiene **grupos propios** (los que se cargan en *Admin →
Productos*), esos mandan; si no, se usan los del tipo de su categoría:

| Categorías | Al tocar el producto |
|---|---|
| **Parrillas · Cócteles (clásicos y de la casa) · Mojitos · Narguiles** | abre el recuadro (término de la carne, licor base, esencia, extras…) |
| **Bebidas** (refrescos, aguas, jugos, cervezas, maltas) y el resto | **entra a la comanda de un solo toque**, sin recuadro |

- Las **bebidas ya no piden «Sabor / Marca» ni «Hielo»**: cada una es un producto
  con su marca y su presentación («Coca-Cola 350ml (Lata)», «Agua Mineral ·
  Botella 500 ml»), así que el grupo sobraba y costaba un toque por cada bebida
  de la mesa. Además, como eran de selección única, la comanda salía con la
  marca y el hielo por defecto (*«Sabor / Marca: Coca-Cola, Hielo: Con hielo»*)
  en platos que no los habían elegido.
- Si una bebida **sí** necesita opciones (p. ej. «Sodas Saborizadas (Lata)»,
  fresa/uva/limón), se le cargan **sus** grupos en *Admin → Productos* y
  vuelve a abrir el recuadro **sólo para ese producto**, en la tablet y en el
  menú del cliente.
- 🐛 Arreglado de paso: las categorías se llaman **«Cócteles clásicos»** y
  **«Cócteles de la casa»**, y la comparación buscaba `coctel` en el texto sin
  quitar la tilde, así que **los cócteles nunca abrían su recuadro** (se
  agregaban sin licor base ni preparación). Ahora la comparación normaliza las
  tildes, así que tampoco se rompe si alguien escribe «Mojito de Limón» o
  «Jugo natural».

### Barra lateral de navegación (tablet)

`frontend-tablet/src/components/NavBar.js` es un **riel fijo al costado
izquierdo** (logo arriba, secciones al centro y *Salir* abajo, separado por una
línea). Antes era una píldora flotante al pie de la pantalla.

- El ancho vive en la constante exportada `ANCHO_NAV`.
- ⚠️ Las pantallas que la usan (Tablas, Menú, Configuración y Reportes) **tienen
  que reservarle el sitio** con `paddingLeft: ANCHO_NAV` en el estilo de su
  contenedor raíz; si no, el contenido queda debajo del riel. Si agregas una
  pantalla con barra lateral, cópialo.
- Los hijos posicionados en absoluto (`CarritoDrawer`) también arrancan en
  `left: ANCHO_NAV`, porque el relleno del contenedor no los mueve.
- **El riel es el dueño de la navegación y del logo.** Por eso la cabecera de
  *Tablas* perdió su logo (habrían quedado dos pegados) y sus íconos de
  *Configuración* y *Salir* (ya están en el riel). La cabecera quedó como una
  barra de usuario, alineada a la derecha. Si algún día vuelve la píldora al
  pie, hay que devolverle también esos tres elementos.
- **Al cambiar de categoría, el riel entra en cascada**: los ítems aparecen uno
  detrás de otro (55 ms de separación, 260 ms cada uno) deslizándose desde la
  izquierda, y la **sección activa entra de más lejos y desde más chica**, así
  que es la que «aterriza» al final de la ola y el ojo termina en ella. La
  cascada se rearma con `useFocusEffect`, o sea justo cuando la pantalla destino
  gana foco. El ritmo es puro y vive en `src/utils/cascadaNav.mjs`, con sus
  pruebas en `test/cascadaNav.test.mjs`.
- **El riel nunca queda a media entrada**: si no llegan frames (una pestaña en
  segundo plano, el hilo de JS ocupado), un temporizador de seguridad pone cada
  ítem en su sitio igual. En la tablet Android la animación va con el driver
  nativo, así que no depende del hilo de JavaScript; en web (la build de
  preview) usa el de JS.

### Configuración por categorías (tablet)

La pantalla de ajustes abre en un **índice de categorías** (una fila con su
ícono, su descripción y una flecha) y al entrar sólo se dibujan las secciones de
esa categoría. Antes eran diez bloques en una sola lista y había que recorrerla
para encontrar cualquier cosa.

```
Apariencia · Mesas · Cobro y monedas · Menú y precios · Impresión ·
Seguridad · Sistema y red
```

- La cabecera muestra la categoría abierta y **la flecha de arriba vuelve al
  índice** (igual que el botón «‹ Todas las categorías»).
- En el índice, Apariencia muestra **cuál es el tema activo** (Claro / Oscuro).
- «Sistema y red» junta el *Modo desarrollador* con *Servidor / Conexión*: el
  bloque del servidor sólo se dibuja con el acceso de desarrollador desbloqueado,
  así que van juntos para que la categoría nunca aparezca vacía.

Para agregar un ajuste nuevo: se envuelve su bloque con `{mostrar('<id>') ? ( … )
: null}` (igual que los otros diez) y se pone ese `id` en `CATEGORIAS`, en el
`secciones` de la categoría que le toque. Nada más: el índice se arma solo.

### Tema claro / oscuro y acentos dorados (tablet)

```
Configuración → Apariencia
  ├─ Claro    ← fondo claro y tarjetas blancas (por defecto)
  └─ Oscuro   ← menos brillo, para el local de noche
```

Se cambia con un toque y **queda guardado en esa tablet** (cada una recuerda el
suyo). El menú de toma de pedidos usa los **dorados de la marca** —chips de
categoría, precio, botón de agregar, insignia «Más pedido»— en los dos temas.

Cómo está hecho, porque no es lo habitual:

- Todas las paletas viven en `frontend-tablet/src/utils/tema.mjs` (módulo puro,
  con pruebas en `test/tema.test.mjs`). `COLOR.<clave>` **ya no es un color**
  sino `var(--ibiza-<clave>)`.
- Los estilos se crean con el `StyleSheet` de `frontend-tablet/src/estilos.js`
  (no con el de `react-native`). Ese módulo pasa cada hoja de estilos por el
  tokenizador, que traduce **también los colores escritos a mano** en el código
  (`#ffffff`, `#f1f5f9`…) a la variable que les toca.
- `aplicarTema('oscuro')` sólo reescribe esas variables en el documento: el
  cambio es instantáneo y **ninguna pantalla se vuelve a renderizar**.
- Tres reglas que conviene conocer antes de tocar colores:
  - Un **blanco de fondo** es `superficie` (se oscurece); un **blanco de tinta**
    (`color`, `tintColor`) se queda blanco.
  - `marca` y `rojo` son rellenos (botones, oscuros en los dos temas); como
    tinta usan `marcaAcento` / `rojoAcento`, que sí se aclaran.
  - El **papel de la impresora** no sigue al tema: usa `PAPEL` (literal).

⚠️ Si un archivo nuevo importa `StyleSheet` de `react-native`, esa pantalla se
queda fija en el tema claro.

### Los dos caminos de la impresora: Bluetooth y USB de la computadora

La impresora puede estar en **dos sitios** y los dos se eligen en
**Configuración → Impresión → Buscar / Escanear Impresoras**:

| Camino | Quién tiene el puerto | Cómo llega el trabajo |
|---|---|---|
| **Bluetooth** (como estaba) | la tablet | la tablet empareja la térmica y escribe los bytes ella misma |
| **USB de la computadora** | el servidor | la tablet manda los bytes a la API y los escribe la PC donde corre el servidor |

El camino USB existe para cuando la térmica **está enchufada a la computadora
del local** (y no a la tablet). En la lista aparecen con el ícono USB y con
«USB001» como detalle; al elegirlas, **todo lo que ya imprimía** —comanda,
cuenta del cliente, factura, QR de mesa y ticket de prueba— sale por ahí, sin
ningún cambio en pantalla. Los bytes ESC/POS son **exactamente los mismos** que
irían por Bluetooth: sólo cambia por dónde viajan (`services/bluetooth.js`
decide con `esDispositivoUsb`), así que el papel sale idéntico.

Cómo está hecho:

- Backend: `src/services/impresoraUsbService.js` lista las colas de Windows con
  `Get-Printer` (respaldo `Win32_Printer`) y escribe los bytes con
  `winspool.drv` en **datatype RAW** desde un script de PowerShell temporal, así
  que no importa qué driver tenga instalado Windows. Los temporales se borran
  siempre y **nunca lanza**: devuelve la lista vacía con el motivo.
- API: `GET /api/v1/impresion/usb` (lista) y `POST /api/v1/impresion/usb/imprimir`
  (`{ impresora, base64 }`, o `{ impresora, prueba: true }` para el ticket de
  prueba). El tope del ticket es 1 MB.
- Tablet: `src/utils/impresoraUsb.mjs` (puro, con pruebas) convierte cada
  impresora del servidor en un dispositivo igual a los de Bluetooth, marcado
  `usb: true` y con dirección `USB:<nombre de Windows>` — así `bluetooth.js`
  las trata como una más y **nunca** se confunden con un MAC.
- `.env`: `PRINTER_USB_NAME` deja una impresora preseleccionada; el nombre que
  elige la tablet en Configuración manda sobre ella.

⚠️ **Requisito en la computadora del servidor** (es lo único que puede fallar
sin que sea un error del programa): el servicio **«Cola de impresión»
(Spooler) de Windows tiene que estar encendido** y la impresora **instalada con
su cola** apuntando al puerto USB. Si el spooler está detenido, Windows rechaza
todo y no lista nada: la app lo dice con esas palabras y con el comando para
encenderlo (`Start-Service Spooler` en PowerShell como administrador, o
`services.msc`). Ojo: hay «optimizadores» de Windows que lo dejan en
*Deshabilitado*, y así no imprime ningún programa, ni siquiera Notepad.

Pruebas: `backend/test/impresoraUsb.test.js` (21, con un doble de PowerShell que
verifica los bytes exactos y que no queden temporales) y
`frontend-tablet/test/impresoraUsb.test.mjs` (11).

### La cola de impresión: dos impresoras (BARRA y PARRILLA) por un solo Bluetooth

El local tiene **dos térmicas JAL-1258** (una en la barra y otra en la parrilla)
y **un solo Bluetooth** en la tablet. Si las dos comandas salen a la vez, Android
corta una conexión, deja el adaptador tomado («antena bloqueada») y el siguiente
ticket no sale hasta reiniciar la tablet. Por eso **todo ticket pasa por una
cola**: se encola y se imprime de a uno.

El ciclo de cada trabajo es **estricto** y vive en un solo sitio
(`src/utils/colaImpresion.mjs`, función `cicloDeImpresion`):

1. `BluetoothManager.connect(MAC del área)`
2. `BluetoothEscposPrinter.printRawData(bytes)` — o `printText(texto)` si el
driver de esa build sólo sabe texto
3. `BluetoothManager.disconnect()` **en un `finally`**, así que se cierra el
   canal aunque la impresora no tenga papel o falle la conexión

Entre un ticket y el siguiente hay **300 ms** (`ESPERA_ENTRE_TAREAS_MS`): es el
tiempo que tarda Android en liberar el socket SPP. Sin esa espera la reconexión
falla con *«read failed, socket might closed»*.

Cómo funciona, de punta a punta:

- **Configuración → Impresión → Comandas por área**: cada área (Bar / Parrilla)
  muestra la impresora asignada y **su número de MAC** (ese es el dato que
  confirma que quedó vinculada la impresora correcta, porque las dos JAL-1258 son
  idénticas). Se asigna con los botones **BARRA / PARRILLA** de cada impresora
  escaneada, o con «Usar la vinculada» para repetir la impresora de arriba.
- **Si no se asigna ninguna**, todo sale por la impresora vinculada de siempre
  (como antes de tener dos áreas). **Si se asigna una sola**, la otra área se
  queda sin imprimir a propósito (su comanda no debe salir en el papel
  equivocado) y la app lo dice.
- **Modal de impresión de la comanda**: el botón **«Imprimir en Bar y Parrilla»**
  divide los ítems por área (las categorías con impresora «ambas» salen en los
  dos papeles), encola un ticket en la impresora de cada área y **cierra el modal
  al instante**: no hay `await` ni espera en pantalla. La cola sigue sola en
  segundo plano.
- **Configuración → Impresión** muestra el estado de la cola («2 tickets en
  cola · imprimiendo ahora») y el último resultado, imprimido o fallado con su
  motivo. Cada fallo se reporta al servidor como `cola:impresion`
  (`POST /logs/cliente`), junto al área y el MAC.

Piezas del código:

| Archivo | Qué hace |
|---|---|
| `src/utils/colaImpresion.mjs` | **Puro y probado**: reparto por área, `ticketsPorArea`, impresora de cada área y la cola secuencial (`crearColaImpresion`) |
| `src/services/impresoraService.js` | El Singleton de la app: `agregarACola(mac, texto, area)`, `procesarSiguiente()`, `imprimirComanda(tickets)`, `imprimirTicketPorArea(area, ticket)` |
| `src/store/useImpresorasStore.js` | Área → impresora (con su MAC), persistido en `ibizi_impresoras_areas` |
| `src/store/useColaImpresionStore.js` | Estado visible de la cola: pendientes, imprimiendo, último resultado |

Pruebas: `frontend-tablet/test/colaImpresion.test.mjs` (16) cubren el reparto por
área, la elección de impresora por área y —lo importante— que **el `disconnect()`
se llama siempre**, incluso si falla la impresión o el `connect`, con un driver
de mentira que apunta el orden de las llamadas.

### Quitar un ítem de la cuenta (y quién puede hacerlo)

En la pantalla de cobro (**Cobrar mesa N → Items pedidos**) **cada ítem tiene su
papelera**: sirve para el «este plato no lo pedimos» sin tocar el resto de la
cuenta. Al tocarla aparece la confirmación en línea diciendo **en cuánto queda la
cuenta** si se quita; al confirmar, el servidor recalcula el total y la pantalla
se actualiza sola (total, saldo pendiente y división entre comensales).

- **API**: `DELETE /api/v1/ordenes/:id/items/:itemId` → `{ ok, quitado, orden }`,
  con la cuenta entera ya recalculada (los mismos campos que `GET /ordenes/:id`).
- **Quién**: es una modificación de una cuenta ya enviada, así que exige
  **autorización del administrador** igual que cancelarla — el admin entra
directo, el mesero teclea el PIN del admin (`X-Autorizacion`).
- **El total se recalcula sumando lo que QUEDA** en el detalle, no restando el
  ítem del total guardado: si el ítem venía de otra tanda (con otra tasa o con
  redondeos distintos) la resta dejaría centavos fantasma. Todo en una
transacción.
- **Una cuenta cobrada o cancelada no acepta cambios** (400): el histórico no se
toca.
- Si se quita **el último ítem**, la cuenta queda **abierta y vacía** y la mesa
  vuelve a **libre** (el espejo de «la mesa se ocupa recién con el primer ítem»);
  la app avisa *«La cuenta se quedó sin ítems»* y deja agregar o cancelar.
- El ítem que se muestra lleva su **nota** (📝) al lado del nombre: ayuda a
  decidir cuál se está quitando cuando hay dos iguales.

### Los dos papeles del cliente (cuándo sale papel)

Los arma la tablet y salen por la impresora vinculada (Bluetooth de la tablet o
USB de la computadora); el backend no los genera. Son documentos **distintos** y
no se pueden confundir:

- **CUENTA del cliente** (pre-cuenta) — *«cuánto llevo pedido»*. Se pide desde
  la tarjeta de la mesa: **Mesas → tocar la mesa → Imprimir cuenta**. Lleva los
  ítems, el total, y si ya hubo abonos también *Abonado* y *SALDO A PAGAR*.
  En el papel y en la pantalla dice **CUENTA DEL CLIENTE / TOTAL A PAGAR** y su
  pie aclara **«NO ES COMPROBANTE DE PAGO»**: todavía no se ha cobrado nada.
- **FACTURA de consumo** — el comprobante de lo pagado. Sale al confirmar el
  **cobro completo**: primero aparece el check («¡Pago Realizado con Éxito!»)
  y, al cerrarse, la factura con el botón *Reimprimir factura*. Un abono
  parcial no imprime nada: la cuenta sigue abierta.
- **Cancelar cuenta NO imprime nada.** La cuenta se borra del mapa y la mesa
  queda libre; como el cliente no pagó, no hay comprobante que darle (antes
  salía una «factura» de algo que nadie había pagado).

Los dos son de **la cuenta completa**: nunca llevan la división entre
comensales. Las palabras de cada papel viven en un solo sitio
(`frontend-tablet/src/utils/documentoTicket.mjs`, con pruebas en
`test/documentoTicket.test.mjs`), así que el papel de la impresora y la vista
previa no pueden decir cosas distintas.

### El token del QR ya no se valida

El QR apunta a `http://<ip>:8092/?mesa=N` (o `https://ibiza-menu.web.app/?mesa=N`
con el menú público), con el **número visible** de la mesa. El backend resuelve
la mesa por ese número (o por `mesa_id`) e **ignora el token**: un QR impreso
con un token regenerado (o directamente sin token) sigue abriendo el menú en
vez de mostrar «Código QR no válido». La contrapartida es que el autopedido
queda público para quien sepa el número de mesa.

### Los tres puertos

| Puerto | Qué sirve | Lo abre |
|---|---|---|
| **4000** | API REST (`/api/v1`) | tablets, laptop y menú QR |
| **8090** | POS de la tablet (`frontend-tablet/dist`) | navegador de la laptop y tablets por LAN |
| **8092** | Menú del cliente (`web-qr-client/dist`) | el QR impreso en cada mesa |

Al ejecutarlo a mano (doble clic), el runner abre `http://localhost:8090` en
el navegador: es la **misma interfaz** que ven las tablets. Como servicio
arranca con `--silent --no-browser` para no abrir pestañas en cada encendido.

Los tres clientes construyen la URL de la API desde el host que los sirve
(`http://${window.location.hostname}:4000`), nunca con `localhost:4000` fijo:
así la tablet que entra a `http://192.168.x.x:8090` encuentra el backend sin
configurar nada. El servidor responde con CORS a la **red local**, a los
dominios de **Firebase Hosting** y de **Cloudflare Tunnel**, y a los orígenes
extra de `CORS_ORIGINS`; cualquier otro sitio no recibe cabeceras (ver
`backend/src/middlewares/cors.js`).

### Menú público en internet (Firebase Hosting + Cloudflare Tunnel)

Opcional: además del menú de la red local, el cliente puede abrir el menú desde
su propio teléfono con datos móviles. Para eso el menú se publica en Firebase
Hosting (HTTPS) y la API del local se publica con un túnel de Cloudflare, sin
abrir puertos en el router:

```
   cliente --> https://<sitio>.web.app/?mesa=5      (menú, Firebase Hosting)
                     |
                     +-- carta --> Cloud Firestore       (lectura pública)
                     +-- pedido -> https://<túnel>/api/v1  (cloudflared, sale del local)
```

La **carta** ya no pasa por el túnel: se lee de Firestore. Las **fotos**
tampoco: viajan DENTRO del sitio publicado (`web-qr-client/public/imagenes/…`,
ver `scripts/copiar-imagenes-menu.js`), así que se ven con la laptop apagada y
sin depender de ningún servicio de archivos. El túnel queda sólo para el
**pedido** (la comanda va a la impresora del local).

> **Fotos nuevas** → `npm run publicar:menu` en la computadora de desarrollo
> (asigna las fotos de `imagenes/`, compila el sitio con ellas dentro y publica
> en Firebase Hosting). Las que se suben desde la tablet quedan en el servidor y
> entran al menú de internet en la siguiente publicación.

1. **Registrar el túnel** en la laptop (una vez, como Administrador):

```bash
# TOKEN: panel de Cloudflare → Zero Trust → Networks → Tunnels → Install connector
ibizi-runner.exe --tunel <TOKEN> --tunel-host menu.midominio.com --menu-publico https://ibizi.web.app
ibizi-runner.exe --tunel-estado     # cloudflared, servicio, URL y CORS
ibizi-runner.exe --tunel-quitar      # desactivarlo (los datos quedan)
```

`--tunel` registra `cloudflared` como **servicio de Windows** (arranca con el
equipo y se reinicia solo) y deja en el `.env` del cliente el token y la URL
pública. El binario `cloudflared.exe` es opcional en el instalador: si está en
`dist-exe/`, `build:installer` lo mete en `bin\` de la instalación.

2. **Publicar el menú** desde la laptop de desarrollo:

```bash
cd web-qr-client
# edita public/config.js → apiUrl: 'https://<túnel>' (el pedido).
# `mediaBase` (fotos) ya NO hace falta: las fotos viajan DENTRO del sitio.
npm run deploy          # copia las fotos + build + firebase deploy --only hosting
npm run deploy:rules    # reglas de Firestore (una vez; lectura pública)
```

O desde la raíz, que hace lo mismo y además asigna las fotos nuevas de la
computadora antes de compilar:

```bash
npm run publicar:menu
```

Y la carta a Firestore (una vez, o para ponerse al día):

```bash
ibizi-runner.exe --publicar-menu
```

#### La credencial de escritura (si la tablet no actualiza el menú)

Las reglas de Firestore dejan **escribir sólo a quien tiene sesión**
(`request.auth != null`): si el servidor del local escribe sin cuenta, Google
responde `403 Missing or insufficient permissions` y el menú del cliente se
queda con los precios viejos **para siempre**, mientras la tablet dice
«guardado». Es el fallo más caro y más silencioso de todo el sistema.

Por eso el servidor **se consigue la suya solo**:

| Cuándo | Qué pasa |
|---|---|
| Al arrancar (`iniciar()` de `src/app.js`) | Si no hay credencial, se crea una cuenta de servicio, se guarda en el `.env` del cliente (`%PROGRAMDATA%\IbiziServer\.env`) y queda lista antes de la puesta al día del catálogo (20 s después) |
| `ibizi-runner.exe --sync-credencial` | Lo mismo, a mano (instalaciones ya existentes) |
| Configuración → **Conectar el menú público** (tablet) | Lo mismo, desde el local, sin tocar el `.exe` |
| `--setup` y `--publicar-menu` | La reparan antes de publicar |

La cuenta por defecto es `sync@ibiza-menu.local`; si en el proyecto ya existe
pero esta laptop no tiene su clave (la creó otra instalación), esta se crea la
**suya** con nombre propio (`sync-<equipo>-xxxxxx@ibiza-menu.local`), porque las
reglas sólo piden estar autenticado, no ser un usuario concreto.

Para saberlo sin abrir la tablet:

```bash
npm run verificar:sync        # ¿está conectado el menú del cliente?

# ── Configuración → «Menú público (precios del QR)»
#    escritura  : usuario (sync@ibiza-menu.local)
#    publicación: — · pendiente: false · reintentos: 0
#  ✓ el servidor tiene cuenta de escritura
#  ✓ aparece solo en el menú publicado (1234 COP)
#  ✓ el precio nuevo viaja solo al menú publicado
#  ✓ El menú del cliente está conectado: los cambios de la tablet se publican solos.
```

Arranca el servidor con una **copia** de los datos del instalado (no toca tu
base), crea un producto de prueba, comprueba que llega a Firestore, le cambia el
precio, comprueba que el cambio viaja y lo borra. Con
`-- --probar-recuperacion` simula además una instalación sin credencial.
Si algo está roto el comando sale con código 1 y dice dónde falló.

3. **Apuntar los QR al menú público**: Configuración → «QR del Menú Cliente» →
   *Dirección principal · Menú público* (sólo admin), o
   `ibizi-runner.exe --setup --menu-publico <URL>`.
   Se guarda en `PUBLIC_MENU_URL` del `.env` del cliente y la tablet lo lee de
   `/api/v1/config/menu`, así que **todas** las tablets imprimen el mismo QR sin
   configurarse una por una. De fábrica ya viene puesta a
   `https://ibiza-menu.web.app`; vaciarla desde Configuración devuelve los QR a
   la IP local (queda guardado el vacío y no se rellena solo).

   El enlace se arma en un solo sitio (`frontend-tablet/src/utils/enlaceQr.mjs`,
   con pruebas: `cd frontend-tablet && npm test`) y respeta el tipo de dirección:

   | Escribes | El QR sale |
   |---|---|
   | `https://ibiza-menu.web.app` | `https://ibiza-menu.web.app/?mesa=5` — **sin puerto** |
   | `ibiza-menu.web.app` | igual (se asume https: es Firebase Hosting) |
   | `ibiza-menu.web.app:8092` | igual (el puerto viejo se limpia) |
   | `192.168.1.50` | `http://192.168.1.50:8092/?mesa=5` |
   | `192.168.1.50:8080` | `http://192.168.1.50:8080/?mesa=5` |
   | *(vacío)* | la IP del servidor que sirve la app, puerto 8092 |

> ⚠️ Con el túnel, la API queda accesible desde internet. El PIN de 4 dígitos
> más el anti fuerza bruta por IP (que ahora ve la IP real del cliente detrás
> del proxy, `trust proxy = loopback`) es toda la defensa de los endpoints de
> administración: configura el acceso del túnel sólo al puerto 4000 y revisa el
> PIN del dueño antes de publicarlo.

Datos y configuración escribibles (nunca dentro del `.exe`):
`%PROGRAMDATA%\IbiziServer\` → `database/`, `uploads/`, `updates/`, `.env`.

### Requisitos (sólo en la laptop de desarrollo)

- **Inno Setup 6.1+** → https://jrsoftware.org/isdl.php (el cliente no lo necesita).
- El **mismo Node mayor** que el target de `pkg` (`node24-win-x64`), porque el
  addon nativo de SQLite se compila para el Node instalado. `build:installer`
  lo comprueba y aborta con instrucciones si no coincide.

### Probar el backend empaquetado a mano

```bash
# deja el addon nativo y el menú QR junto al .exe (es lo que hace el instalador)
mkdir -p dist-exe/native && cp backend/node_modules/better-sqlite3/build/Release/better_sqlite3.node dist-exe/native/
cp -r frontend-tablet/dist dist-exe/web-tablet
cp -r web-qr-client/dist dist-exe/web-qr
mkdir -p dist-exe/uploads dist-exe/updates && cp -r backend/uploads/. dist-exe/uploads/ && cp -r backend/updates/. dist-exe/updates/
# arranca TODO fuera de Node (API + POS tablet + menú QR), con los datos en una carpeta aparte
./dist-exe/ibizi-runner.exe --server --dir-datos "$PWD/dist-exe/datos" --puerto 4100 --puerto-tablet 8190 --puerto-qr 8192 --sin-firewall --no-browser
#   API:        http://localhost:4100/health
#   POS tablet: http://localhost:8190/
#   Menú QR:    http://localhost:8192/
```

## Verificación

```bash
cd restaurante-app/backend && npm test           # 245 pruebas (incluye la auditoría de fotos contra el build)
cd restaurante-app/frontend-tablet && npm test   # 14/14 (enlace del QR de la mesa)
cd restaurante-app/web-qr-client && npm test     # 51/51 (URL de la API y fotos del menú)

cd restaurante-app && npm run verificar:sync     # contra tu Firebase real (ver «La credencial de escritura»)
```

La verificación de punta a punta se hizo contra el backend real con las
builds web: login por PIN, apertura de cuenta, comanda multimoneda, cobro con
vuelto, impresión de tickets BAR/PARRILLA (modo vista previa) y autopedido QR
(reconocimiento de mesa por id/número, pedido y confirmación).

Para el menú público se ejecuta además el `.exe` compilado y se comprueba:
`/api/v1/config/menu` (público) responde, el admin publica la URL y queda en el
`.env`, un mesero recibe **403**, una web ajena **no** recibe cabeceras CORS, y
el POS servido en 8090 lee esa URL y arma el QR como
`https://ibiza-menu.web.app/?mesa=1` (sin `:8092`), mientras que con
la IP local configurada el mismo POS imprime
`http://192.168.1.50:8092/?mesa=1`. Una dirección inválida se rechaza
con un aviso **en pantalla** (la `Alert` de react-native-web no se ve) y no
toca lo guardado.

### Fotos de producto (cómo se publican hoy)

Las fotos viajan **dentro del sitio** publicado: no hay servicio de archivos, ni
bucket, ni una URL que pueda morir. El camino completo es:

```
  imagenes/cocteles/blue ocean.jpg      (la foto en la computadora)
        │  npm run fotos:asignar        ← empareja por NOMBRE con el producto
        ▼
  backend/uploads/cocteles/blue-ocean.jpg   +  producto.imagen = /uploads/…
        │  (se publica en Firestore: el menú de internet ya apunta ahí)
        ▼
  web-qr-client/public/imagenes/cocteles/blue-ocean.jpg   (el build la copia)
        │  npm run publicar:menu        ← compila + firebase deploy --only hosting
        ▼
  https://ibiza-menu.web.app/imagenes/cocteles/blue-ocean.jpg
```

**Fotos de la computadora** (una vez por tanda):

```bash
# deja las fotos en imagenes/ (una subcarpeta por categoría) con el nombre
# del producto: imagenes/cocteles/blue ocean.jpg → «Blue Ocean»
npm run publicar:menu              # asigna + compila + publica  ← el comando normal
npm run publicar:menu -- --dry     # primero, para ver qué haría
npm run fotos:asignar -- --dry     # sólo el emparejamiento (sin publicar)
npm run fotos:asignar -- --reemplazar   # cambiar una foto que ya estaba puesta
```

Reglas del emparejamiento (ver `backend/src/services/fotosLocales.js`):

| Caso | Qué hace |
|---|---|
| El archivo se llama como el producto | Se asigna solo (`Blue Ocean` → `blue ocean.jpg`) |
| Se llama como la foto que YA usa ese producto | También (`Mojito de Fresa` → `mojito-fresa.jpg`) |
| Había varias con ese nombre | Gana la que está en la carpeta de su categoría |
| El producto ya tenía OTRA foto | Se respeta; con `--reemplazar` se cambia |
| El producto trae una URL externa | Nunca se pisa |
| Ninguna coincide | Se avisa: «N foto(s) sin producto» y «N producto(s) siguen sin foto» |

La foto se publica en la MISMA carpeta que ya usaba el producto (`/uploads/cocteles/…`)
para no duplicar archivos en el sitio. Si el catálogo todavía no tiene esa foto, se
usa la carpeta donde la archivó el dueño (`imagenes/cocteles/…`) o, si la dejó suelta,
una carpeta con el nombre de su categoría.

> El emparejamiento es idempotente: correrlo de nuevo sin fotos nuevas termina con
> «15 ya estaban idénticas en el servidor» y no toca nada.

Y hay una **prueba de extremo a extremo** que audita el resultado
(`backend/test/publicacion-fotos.test.js`): cruza los dos catálogos contra el
build que publica `firebase deploy`, y falla si la foto de un producto no viajó
en el sitio, si quedó vieja (se retocó después de compilar) o si dos productos
comparten el mismo archivo.

| Catálogo | De dónde sale | Qué significa si falla |
|---|---|---|
| **Publicado** | Firestore (lectura pública) | el menú de internet muestra fotos rotas AHORA |
| **Local** | SQLite (`backend/.env`) | la próxima publicación saldría con fotos rotas |

```bash
cd restaurante-app/backend && node --test test/publicacion-fotos.test.js
```

> La prueba del catálogo publicado se **salta** si no hay internet o no hay
> build (una copia recién clonada no tiene por qué tenerlos). Si está en rojo,
> es porque el menú de verdad tiene fotos sin publicar — normalmente porque la
> tablet las subió al servidor del local y el deploy se hace desde otra
> computadora:
>
> ```bash
> npm run publicar:menu -- --datos "C:\ProgramData\IbiziServer"
> ```
>
> Ese `--datos` hace que el pipeline use la **base y las fotos del servidor
> instalado** (las que ve el restaurante) en vez de las del proyecto.

> **Si la escritura a Firestore falla con «Missing or insufficient
> permissions»**, al backend le falta la credencial. Las reglas exigen
> `request.auth != null`, y la credencial va en **`backend/.env`**
> (`FIRESTORE_SYNC_EMAIL` / `FIRESTORE_SYNC_PASSWORD`), no en el `.env` del menú
> web, que sólo expone variables `VITE_*` al navegador.

**Fotos desde la tablet** (menú → producto → foto): se guardan en el servidor y,
si el producto ya tenía foto, **reemplazan a esa misma** (misma carpeta, mismo
nombre de archivo). Subir otra vez nunca acumula copias: un producto, un archivo.
El build lee también la carpeta de fotos del **servidor instalado**
(`%PROGRAMDATA%\IbiziServer\uploads`, o la que digan `--datos`, `UPLOADS_DIR` o
`IBIZI_DATA_DIR`), así que una foto subida desde la tablet entra al sitio
publicado al publicar desde esta computadora.

#### Fotos subidas en el restaurante: ya no esperan al deploy (miniaturas)

El sitio publicado **no puede recibir** una foto que se sube en el local: para eso
habría que compilar y publicar de nuevo desde una computadora que tenga esa foto.
Eso dejaba un hueco real: el precio cambiaba en segundos (viaja por Firestore) y la
foto se quedaba en el ícono genérico hasta el próximo `publicar:menu` — o para
siempre, si el deploy se hace desde otra máquina.

Ahora la foto viaja por el **mismo camino que el precio**:

```
  tablet: el dueño elige la foto  →  un <canvas> la comprime (JPEG ~30 kB)
        │  PUT /productos/:id   { imagen_min: 'data:image/jpeg;base64,…' }
        ▼
  servidor: productos.imagen_min  (SQLite)   +   productos.imagen (la original)
        │  Firestore:  fotos/<idProducto> = { miniatura, imagen, actualizado_en }
        ▼
  menú del cliente: pide /imagenes/… y, si esa copia no está, muestra
                    fotos/<idProducto>  →  se ve con la laptop apagada,
                    sin deploy y sin plan Blaze
```

- La foto **original** sigue mandando: la miniatura se usa **sólo** si la copia del
  sitio no existe. Cuando el sitio se vuelva a publicar con la foto, la miniatura
  deja de usarse sola.
- La miniatura **no engorda el catálogo**: vive en su propia colección (`fotos`), así
  que la lectura del menú (que el cliente baja completa) no cambia de tamaño.
- Si la foto cambia, la miniatura vieja se ignora: el documento guarda la ruta de la
  foto que comprimió y el menú la compara con la del producto. Al guardar otra foto,
  el servidor además la borra (para eso la tablet manda `imagen_min` junto a la foto).
- **Las fotos que ya estaban** en el servidor (las de antes de esta versión):
  Configuración → **Menú y Precios → «Publicar las fotos del menú»**. Recorre el
  catálogo, comprime las que falten, muestra el avance y dice cuántas publicó. Se
  corre una vez; después cada foto nueva se publica sola al subirla.
- Necesita el **servidor nuevo** en el local: si el servidor es de una versión
  anterior, la tablet lo dice («El servidor del local es una versión anterior y no
  guarda las fotos del menú») en vez de dar por bueno un guardado que no pasó.

La auditoría de fotos cuenta como «foto que llega al cliente» a la que está **en el
sitio** o a la que tiene **miniatura publicada**, y el informe dice cuántas van por
cada camino (ver `backend/test/publicacion-fotos.test.js`).

#### Cómo se ve la foto en cada pantalla

Las fotos del menú tienen proporciones muy distintas (hay verticales 1244×1600 y
horizontales 1010×576), así que el mismo marco no les sirve igual a las dos apps:

- **Menú del cliente (QR)**: la foto llena su marco cuadrado con `object-fit:
  cover`, como una tarjeta de app de delivery. Es el mismo encuadre en la tarjeta y
  en la ficha del producto.
- **POS de la tablet**: la foto se dibuja **completa** (`resizeMode="contain"`) en un
  marco **cuadrado del ancho de la tarjeta** (`aspectRatio: 1`), sin capas de
  desenfoque detrás. Al no ser una franja ancha y baja, una toma vertical entra casi
  entera en vez de quedar recortada a una franja del vaso.
- **Miniaturas del catálogo** (`ProductosScreen`): también completas.
- Las ilustraciones que genera el backend (`.png`) entran completas sobre el fondo
  pastel de la categoría, tanto en el menú como en el POS.

#### Cómo se pide en el menú del cliente

La tarjeta del menú ya no lleva botón `+`: se toca y se abre la ficha del producto,
que es donde está **«Agregar al carrito»**. Así la foto y el plato se ven sin
controles encima. La tarjeta sólo avisa, con un número discreto, si ese plato ya
está pedido.

El pedido se revisa desde el **carrito de la cabecera** (`btn-carrito`, arriba a la
derecha): la barra flotante inferior (`FloatingCartBar`, el dock oscuro) se quitó
porque tapaba la última fila del menú. El componente y sus reglas CSS quedan en el
repositorio sin usarse, por si se quiere volver a ese diseño.

#### Una laptop de desarrollo NO debe publicar el menú

Publicar el catálogo entero reescribe los documentos y **borra** del menú todo lo
que no exista en esa base. Si el servidor que publica tiene otro catálogo (una copia
de pruebas, una instalación vieja), le cambia los precios al restaurante y le borra
platos. Por eso:

- En el `.env` de **este** repositorio (laptop de desarrollo) va
  `FIRESTORE_PUBLICAR_AL_ARRANCAR=off`: el servidor de desarrollo no republica solo
  al arrancar. El servidor del local (su propio `.env` en la carpeta de datos) sí,
  porque ése es su trabajo.
- Antes de publicar, el backend comprueba que el menú publicado sea **suyo**
  (`services/firestoreSync.js` → `coincidenCatalogos`): si los productos locales no
  existen allá con el mismo id y nombre, **no publica** y lo explica en el log. El
  estado aparece en la tablet como *«El menú publicado lo mantiene OTRO servidor»*.
- El botón **«Publicar precios ahora»** de la tablet ignora esa comprobación a
  propósito: es una orden explícita del dueño en su propio servidor.

#### Dónde vive cada carpeta (para no duplicar fotos)

| Carpeta | Qué es | ¿Se publica? |
|---|---|---|
| `<proyecto>/imagenes/<categoría>/` | **Tu carpeta de entrada**: dejas ahí las fotos nuevas | No, es el origen |
| `restaurante-app/backend/uploads/<categoría>/` | **La única copia del servidor**. Es lo que sirve el menú del local y lo que el build copia | Sí, entra al sitio |
| `restaurante-app/web-qr-client/public/imagenes/` | Copia generada por el build (ignorada por git) | Es la que sale |
| `restaurante-app/web-qr-client/dist/imagenes/` | La anterior, ya compilada = lo que sube `firebase deploy` | Ya está |
| `%PROGRAMDATA%\IbiziServer\uploads/` | Fotos del servidor **instalado** (otra máquina) | Al publicar con `--datos` |

Ya no existe una carpeta `uploads/productos/` paralela: las fotos que sube la
tablet viven en la misma carpeta de su categoría, con el nombre del producto
(`/uploads/cocteles/blue-ocean.jpg`).

#### Arreglar fotos rotas (`fotos:reparar`)

Una foto **rota** es un producto que apunta a `/uploads/…` y ese archivo no está
en el equipo — pasa cuando la tablet subió la foto al servidor de otra máquina.
El menú entonces muestra el ícono en vez de la imagen.

```bash
npm run fotos:reparar -- --dry     # ver qué haría
npm run fotos:reparar              # reapunta cada foto rota a la copia que sí existe
npm run fotos:reparar -- --limpiar # además quita la ruta de las que no tienen copia
```

Reconoce el nombre del producto, el del archivo que falta (sin la marca de tiempo
de la subida vieja) y el nombre sin conectores (`Mojito de Naranja` →
`mojito-naranja.jpg`), y **no** le da a dos productos la misma foto. Repara los dos
catálogos: el del servidor (SQLite) y el publicado (Firestore, donde sólo toca el
campo `imagen` — nunca precios ni nombres). De paso lista las fotos que ningún
producto usa y los archivos repetidos: dos platos enseñando la misma imagen.

#### Y si algún día se activa Cloud Storage

Cloud Storage exige el plan **Blaze**, así que hoy está **apagado a propósito**
(`FIREBASE_STORAGE=off`; el endpoint del bucket del proyecto responde `404`). El
código y las reglas siguen en el repo para cuando se active:

1. Consola de Firebase → **Compilación → Storage → Comenzar**.
2. Volver a añadir a `web-qr-client/firebase.json`:
   `"storage": { "rules": "storage.rules" }` y publicar con
   `npx firebase deploy --only storage`.
3. `FIREBASE_STORAGE_BUCKET=<bucket>` y `FIREBASE_STORAGE=on` en el .env del
   servidor; `ibizi-runner.exe --publicar-imagenes` sube las que ya existían
   (y crea sola la cuenta `sync@ibiza-menu.local`).

Con eso, una foto subida desde la tablet se publica al instante. Mientras tanto,
el sistema **no se rompe** si algo falta: la foto queda en el servidor con su ruta
`/uploads/...` y el motivo aparece en `logs\error.log`.

### Precios en pesos (moneda base)

El menú se define en **pesos** desde el panel *Configuración → Menú y Precios*:
el precio que se escribe (p. ej. `26000`) es el que sale en la tablet, en el
menú del cliente y en la factura, y **no cambia cuando se actualiza la tasa
del día** (el dólar y el bolívar son vistas que se calculan al leer). Las
bases anteriores guardaban los precios en dólares: al arrancar esta versión se
convierten una sola vez con la tasa del día.