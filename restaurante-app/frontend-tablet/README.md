# Tablet — Frontend React Native (Expo)

App para la tablet de meseros/admin: Login por PIN, Mapa de Salón, Toma de Pedidos, Cobro con vuelto multimoneda e **impresión ESC/POS por Bluetooth** (FASE 4).

## 🔌 100% OFFLINE (Zona Wi-Fi / Hotspot)

La tablet se conecta al backend **sin depender de internet ni de IPs fijas**:

- **IP recordada:** la última IP que funcionó se guarda en `localStorage` y se usa por defecto.
- **Auto-descubrimiento:** si la IP guardada no responde (cambiaste de hotspot/Wi-Fi), la app escanea la red probando `http://<subred>:4000/api/v1/health` (subredes de hotspot Android/iPhone/Windows + la del host actual) y guarda la IP encontrada.
- **Configuración manual:** en **Configuración → Servidor / Conexión** puedes escribir la IP a mano o tocar **"Buscar servidor automáticamente"** (con progreso en vivo).
- El **QR de cada mesa** se genera localmente con `qrcode.react` (sin internet).
  El enlace lo arma `src/utils/enlaceQr.mjs` (puro, con pruebas: `npm test`),
  por orden de prioridad:
  1. **menú público** que publica el servidor (`/api/v1/config/menu`, típicamente
     `https://<sitio>.web.app`, con la API detrás del túnel de Cloudflare);
  2. la dirección de *Configuración → QR del Menú Cliente*;
  3. la IP del servidor local: `http://<host-activo>:8092/?mesa=N`.

  La mesa viaja como **`?mesa=N`**, con su **número visible** (el de la tarjeta
  del salón: «Mesa 2»), **no** su id interno: los dos no coinciden en todas las
  instalaciones y un QR con el id abriría otra mesa. El token del QR ya no se
  añade (el backend no lo valida).

  Y, según el **tipo** de dirección, el puerto se pone o no:

  | Escribes en Configuración | El QR queda |
  |---|---|
  | `https://ibiza-menu.web.app` | `https://ibiza-menu.web.app/?mesa=1` (sin puerto) |
  | `ibiza-menu.web.app` | igual (https asumido: es un hosting público) |
  | `ibiza-menu.web.app:8092` | igual (el puerto local se limpia) |
  | `192.168.1.50` | `http://192.168.1.50:8092/?mesa=1` |
  | `192.168.1.50:8080` | `http://192.168.1.50:8080/?mesa=1` |

  Una dirección web (`https://…`) se guarda como **dirección principal** y se
  publica en el servidor, así que todas las tablets imprimen el mismo QR. Una
  IP de la red se guarda en la tablet y el puerto se toma del campo *Puerto*
  (8092 por defecto). La vista previa de Configuración usa la misma función que
  el QR impreso, así que no pueden discrepar.

### Prueba de entrega offline

```bash
# 1) Backend (0.0.0.0:4000)
cd backend && npm run dev

# 2) Tablet (build web servida en la red, puerto 8090)
cd frontend-tablet
npm run export:web
npm run preview:lan     # → http://0.0.0.0:8090

# 3) Menú cliente (puerto 8092)
cd web-qr-client
npm run build && npm run preview:lan
```

Enciende el **hotspot del celular**, conecta el PC y la tablet a esa red, y abre la tablet desde `http://<ip-del-PC>:8090`.

## Compilación APK (Capacitor)

El proyecto está preparado para generar un APK envolviendo el build web con
**Capacitor** (`android/` ya generado con tráfico HTTP local permitido):

```bash
npm run build:apk           # APK de DEBUG ("normal") → apk/IBIZA-tablet-debug.apk
npm run build:apk:release   # APK de RELEASE firmada → apk/IBIZA-tablet-release.apk
```

Cada comando hace los 3 pasos completos (`expo export --platform web` →
`npx cap sync android` → `gradlew assembleDebug|assembleRelease`) y deja una
copia con nombre estable en `frontend-tablet/apk/`, lista para pasar a la
tablet. Para tirar solo del APK: `node scripts/build-apk.js [--release]`
(requiere `JAVA_HOME` apuntando a un JDK 21+, p. ej. `.jdk/jdk-21.0.12.1+1`).

### Instalación en la tablet

Usa **siempre el mismo tipo de build**: debug y release se firman con claves
distintas, así que Android rechaza instalar una encima de la otra
(`INSTALL_FAILED_UPDATE_INCOMPATIBLE` / "Aplicación no instalada").

| Situación | Qué hacer |
|---|---|
| La tablet tiene una APK **debug** y quieres seguir con debug | `npm run build:apk` e instala encima, sin desinstalar. |
| Cambias de debug ↔ release | Desinstala la app antes (`adb uninstall com.ibizi.tablet` o Ajustes → Apps → Desinstalar) y luego instala la nueva. |
| Solo cambió el bundle web | No hace falta APK: publica la versión OTA desde el backend y la tablet se actualiza sola. |

También hay que permitir *"Instalar apps desconocidas"* para el explorador de
archivos o WhatsApp con el que abras el `.apk` en la tablet.

### Debug vs. release

- **Debug ("normal")**: firmado con la clave de depuración, se reinstala encima
  sin fricción. Es el recomendado para el día a día del restaurante.
- **Release**: firmado con `android/app/ibizi-release.jks` (credenciales en
  `android/keystore.properties`, fuera de git). Úsalo solo para una entrega
  limpia o para distribuir; obliga a desinstalar la versión previa la primera vez.
- El release tiene `minifyEnabled false`, así que el rendimiento es el mismo que
  el debug: el único cambio real es la firma.

> 🖨️ **Bluetooth sí funciona en la APK**: el WebView no puede hablar con el
> hardware, así que el APK lleva un plugin nativo propio
> (`android/app/src/main/java/com/ibizi/tablet/ImpresoraBluetoothPlugin.java`)
> que imprime ESC/POS por SPP y `src/services/impresoraBluetooth.js` lo conecta
> al resto de la app. Ver *Impresión ESC/POS* más abajo.
>
> Alternativa sin Bluetooth: el endpoint del backend
> `POST /api/v1/imprimir-comanda` para una impresora de red LAN
> (`PRINTER_HOST` en `backend/.env`).

## Stack
- **Expo SDK 57** (React Native 0.86, React 19) — corre en Android/iOS y web.
- **React Navigation** (native-stack) — Login ↔ Mesero.
- **Zustand** — estado global (sesión, moneda/tasas, carrito).
- **Axios** — cliente API con token JWT automático.

## Estructura
```
frontend-tablet/
├── App.js                  # Navegación (Login ↔ Tables/Menu/Admin)
└── src/
    ├── config.js           # API_URL, tiempos, nombre del local
    ├── components/         # Numpad, MesaCard, MonedaSelector, CarritoDrawer, CobroModal, PrintModal
    ├── screens/            # LoginScreen, TablesScreen, MenuScreen, AdminScreen
    ├── services/           # api.js (axios), escpos.mjs (builder), bluetooth.js (PrinterManager),
    │                       # impresoraService.js (cola de impresión Bar/Parrilla)
    ├── store/              # useAuthStore, useAppStore, useCartStore,
    │                       # useImpresorasStore (área → MAC), useColaImpresionStore
    └── utils/              # moneda.js (base en PESOS: aBase/deBase + formato)
                            # cascadaNav.mjs (ritmo de la barra lateral)
```

### La barra lateral entra en cascada (`cascadaNav.mjs`)

Al cambiar de categoría los ítems del riel no aparecen de golpe: entran **uno
detrás de otro**, de arriba abajo, deslizándose desde la izquierda. La **sección
activa entra de más lejos y desde más chica**, así que es la última en aterrizar
y el ojo termina en ella.

- El ritmo: 55 ms entre un ítem y el siguiente, 260 ms cada uno (los 5 ítems
  quedan quietos a los ~480 ms). La reja se rearma con `useFocusEffect`, o sea
  justo cuando la pantalla destino gana foco.
- La aritmética (retrasos, duración total, punto de entrada) es pura y vive en
  `src/utils/cascadaNav.mjs`; `test/cascadaNav.test.mjs` (7 pruebas) la fija.
- **Nunca queda a media entrada**: un temporizador de seguridad pone cada ítem en
  su sitio si la animación no llega a correr (pestaña en segundo plano, hilo
  ocupado). En la APK va con el driver nativo; en web, con el de JavaScript.

## Ejecutar
```bash
cd restaurante-app/frontend-tablet
npm install

npm start            # Expo dev server (escanea el QR con Expo Go)
npm run android      # emulador/dispositivo Android
npm run web          # navegador (react-native-web)
npm run export:web   # build estático → dist/
npm run preview:lan  # sirve dist/ en 0.0.0.0:8090 (visible en la red)

# Opcional: forzar una IP del backend
#   export EXPO_PUBLIC_API_URL=http://<IP-del-PC>:4000/api/v1
```

## Pantallas (FASE 3)
| Pantalla | Qué hace |
|---|---|
| **LoginScreen** | PIN de 4 dígitos con Numpad táctil optimizado (**teclas circulares**); errores y bloqueo del backend mostrados al mesero. El PIN decide el rol: el del **dueño** entra como administrador y cada **mesero** con el suyo (acceso limitado). La pantalla va sobre la **foto de la bahía de Ibiza** (`assets/login-fondo.png`) con un **velo oscuro** encima; por eso esta pantalla NO sigue al tema (colores claros fijos) y el nombre del restaurante no se escribe: lo dice el logo. |
| **TablesScreen** | Mapa de Salón con pestañas **Barra y Jardín / Interior**, tarjetas de mesas (número, ícono, estado, subtotal en la moneda elegida), refresco automático cada 10 s. Tocar mesa libre → abre cuenta y va al menú; ocupada → modal de cobro. |
| **MenuScreen** | Toma de Pedidos: categorías (Con Alcohol, Coca-Cola y Aguas, Parrillas), **selector de moneda rápida COP/USD/VES** (abre en **pesos**, la moneda del menú), precios convertidos en vivo, personalización de productos (parrillas y hookas) y envío de comanda. Los **cócteles** se agregan de un toque (ver abajo). |
| **CarritoDrawer** | Resumen del pedido estilo "Mensajes de Instagram Web": cápsula flotante colapsada (badge de ítems, total y avatares de los últimos productos) que se expande hacia arriba en un panel con la lista, controles (+/−/eliminar), edición de modificadores/notas, desglose (subtotal, tasa, total USD/VES) y botón **Confirmar / Enviar a Cocina**. |
| **CobroModal** | **Saldo pendiente** (y lo ya abonado, si hubo) en lugar del total, que ya se ve en el desglose; **productos de la cuenta por comensal** (cada bloque con su nombre y su subtotal, y al tocar a alguien sólo los suyos), selector de moneda de pago (**abre en pesos**), monto recibido y **vuelto calculado en vivo**; confirma el pago y libera la mesa. En pesos el saldo que muestra es el importe exacto de la cuenta (el servidor lo lleva en pesos), así que teclear lo que se ve la cierra sin centavos colgando. |
| **PrintModal** | Muestra los tickets separados (**BAR** / **PARRILLA**) con vista previa ASCII y la impresora + MAC de cada área; **«Imprimir en Bar y Parrilla»** encola los dos tickets y cierra el modal al instante (imprime la cola en segundo plano). |
| **FacturaModal** | Se abre al **cancelar la cuenta** y al **confirmar el pago**: muestra la factura tal como sale en el papel (con el logo) y la imprime sola; deja reimprimir. El importe de cada línea y el **TOTAL van en pesos** (con el equivalente en dólares y bolívares debajo). |
| **ProductosScreen** | *Configuración → Menú y Precios* (sólo admin): crear, editar y **eliminar** productos (con confirmación en pantalla; las cuentas ya cobradas conservan su nombre y su precio en el historial), y **renombrar las categorías** con el botón «Categorías» (además de elegir su impresora). El precio se escribe **en pesos** y es el que queda: no se mueve cuando cambia la tasa del día (al lado se muestra el equivalente en dólares como referencia). |
| **InventarioScreen** | *Administrador → Inventario*: el bloque del usuario (arriba a la derecha, en Mesas) es la puerta de administración, y de ahí se entra al inventario. Lleva las **existencias del local** con su **medida** y su **fecha de ingreso**, y el botón *Agregar* para dar de alta, editar y eliminar artículos. Cada artículo se liga (opcional) al **producto del menú que lo descuenta**: al pedirlo baja solo, y al quitar el ítem o cancelar la cuenta vuelve. *Entrada* suma mercancía y *Ajustar* fija el conteo físico, los dos con su motivo en el *Historial* del artículo. El mesero no ve nada de esto (el servidor responde **403**). |
| **AdminScreen** | Reportes del día, cuentas abiertas y **cierre de caja**. Sólo el administrador: al mesero el servidor le responde **403**. Al pulsar **«Cerrar caja»** se imprime solo el **cierre del día** (ver *Cierre del día*), y cada cierre del historial tiene un botón para reimprimirlo. |
| **CierreModal** | Se abre al **cerrar la caja** y al reimprimir un cierre del historial: muestra el cierre tal como sale en el papel y lo imprime solo; deja reimprimir. El texto lo arma `utils/cierreTicket.mjs` (mismo módulo que prueba `node --test`), así que la vista previa y el papel no discrepan. |
| **ConfigScreen → Seguridad** | Sólo el administrador: cambia su propio PIN (guardado en el `.env`) y administra a los meseros (crear, asignar PIN, activar/desactivar). |
| **ConfigScreen → QR del Menú Cliente** | *Menú público* (HTTPS/Firebase) que usan los QR de todas las tablets — se guarda en el **servidor**, no en la tablet — y la IP/URL local de respaldo para la red del restaurante. |

## Endpoints que consume
`POST /auth/pin` · `GET /areas` · `GET /mesas` · `GET /tasas` · `GET /menu` · `POST /ordenes` · `GET /ordenes/:id` · `POST /ordenes/:id/items` · `POST /ordenes/:id/pagar` · `GET /ordenes/abiertas` · `GET /ordenes/reporte-dia` · `POST /impresion/comanda` · `POST /imprimir-comanda` · `GET /caja/pendiente` · `POST /caja/cierre` · `GET /caja/cierres` · `GET /caja/cierres/:id` · `GET /config/menu` · `PUT /config/menu` (sólo admin)

## 🖨️ Impresión ESC/POS (FASE 4)

### Cómo funciona
1. Al **enviar una comanda**, `MenuScreen` pide los tickets a `POST /impresion/comanda { orden_id, items }` y el backend separa los ítems por impresora según la categoría (`bar` / `parrilla` / `ambas`).
2. Se abre el **PrintModal** con un ticket por estación (vista previa incluida).
3. Al **cancelar la cuenta** (CobroModal → *Cancelar cuenta*), `TablesScreen` abre la **FacturaModal**, que imprime sola la **factura de la cuenta completa** y deja reimprimirla.
4. `escpos.js` construye los bytes ESC/POS (init, centrado, negrita, CP850 para acentos, corte) y `bluetooth.js` los envía por Bluetooth.

### Dos impresoras por un solo Bluetooth: la cola (`impresoraService`)

El local tiene **dos JAL-1258** (barra y parrilla) y **un solo Bluetooth** en la
tablet: si las dos comandas salen a la vez, Android deja el adaptador tomado y el
siguiente ticket no sale hasta reiniciar la tablet. Por eso **todo trabajo pasa
por una cola**.

- Botón **«Imprimir en Bar y Parrilla»** del PrintModal: divide los ítems por área,
  encola un ticket en la impresora de cada área y **cierra el modal al instante**
  (sin `await`). El papel sale después, en segundo plano.
- Ciclo estricto por trabajo, en `utils/colaImpresion.mjs` (`cicloDeImpresion`):
  `BluetoothManager.connect(MAC)` → `BluetoothEscposPrinter.printRawData(bytes)`
  (o `printText`) → `BluetoothManager.disconnect()` **en `finally`**, y **300 ms**
  entre tareas para que Android alcance a liberar el socket SPP.
- A qué impresora va cada ticket lo decide **Configuración → Impresión →
  Comandas por área** (`useImpresorasStore`, clave `ibizi_impresoras_areas`), que
  muestra el **número de MAC** de la impresora de cada área. Si no se asigna
  ninguna, todo sale por la impresora vinculada de siempre.
- Estado visible en la misma sección (`useColaImpresionStore`): cuántos tickets
  van, cuál se imprimió y qué falló con su motivo (también se reporta al servidor
  como `cola:impresion`).
- Pruebas: `test/colaImpresion.test.mjs` (16), incluido que el `disconnect()` se
  llame siempre (driver de mentira que apunta el orden de las llamadas).

### La comanda va SIN tildes (y la factura no)

El papel de cocina (Bar / Parrilla) se imprime en **ASCII puro**: nada de
tildes, eñes, comillas tipográficas ni guiones largos. Las térmicas JAL-1258 del
local no están configuradas en CP850 y sacaban esos caracteres como símbolos
raros en plena comanda. El dueño lo pidió así (2026-09-27) y es lo correcto: la
comanda es un papel de trabajo que se lee de un vistazo.

- El módulo puro es `src/utils/textoTicket.mjs` (`sinAcentos` / `limpiarComanda`)
  y se aplica en `services/escpos.mjs → construirTicketBytes`: título del área,
  área de la mesa, nombre de cada producto y notas. Lo que no sea ASCII se
  vuelve `?` (comprobado: **0 bytes > 0x7e** en el ticket generado).
- El **backend hace lo mismo** antes de armar el ticket
  (`backend/src/utils/textoTicket.js`, usado por `services/ticketService.js`),
  porque la tablet imprime esos campos tal cual y también hay una cola offline
  que arma los tickets sin pasar por el servidor.
- ✋ La **factura/cuenta del cliente NO se toca**: mantiene sus tildes
  (`utils/documentoTicket.mjs`). Si algún día su impresora tampoco las imprime,
  se aplica el mismo `sinAcentos` al documento de la factura.
- Pruebas: `test/textoTicket.test.mjs` (tablet) y `test/impresion.test.js`
  (backend), con los mismos casos.

### Factura del cliente

- **Qué lleva**: encabezado con el **logo** en mapa de bits, nombre del local, `FACTURA DE CONSUMO`, cuenta/mesa/mesero/fecha, los ítems con su importe, el **TOTAL** en grande y su equivalente en COP y Bs., y un mensaje de despedida.
- **Qué NO lleva**: las **cuotas** ni quién pagó qué parte (eso es para cobrar en pantalla). Sí agrupa los ítems por persona cuando la cuenta se dividió (ver «Pedir por persona»). El armado vive en `src/utils/factura.js`.
- **Personalizar**: en `src/config.js` → `MENSAJE_FACTURA` (despedida; cada `\n` es un salto de línea; cada línea debe caber en el ancho del papel elegido) y `LOGO_EN_FACTURA` (ponlo en `false` si la impresora no soporta mapas de bits: el resto sale igual).
- **Logo**: la impresora no imprime PNG, solo mapas de bits de 1 punto. `src/assets/logoRaster.js` lleva `assets/logo-ibiza.png` ya reducido a 384 puntos de ancho y 1 bit por punto. Si cambias el logo (o el ancho de la impresora), regénéralo:
  ```bash
  npm run logo:raster              # 384 puntos (80 mm), umbral 160
  npm run logo:preview             # lo dibuja en ASCII para revisarlo
  npm run logo:raster -- --ancho 384 --umbral 170   # ajustar ancho/contraste
  ```

### Cierre del día (papel de la caja)

Al pulsar **AdminScreen → Caja → «Cerrar caja»**, `POST /caja/cierre` agrupa los
cobros que aún no estaban cerrados y devuelve el detalle **completo** del cierre
(cuentas cobradas, productos vendidos y totales por moneda): con él la tablet
abre el **CierreModal**, que imprime solo el papel. El mismo botón del historial
reimprime un cierre viejo (`GET /caja/cierres/:id`).

- **Qué lleva el papel**: `CIERRE DE CAJA #N`, fecha del cierre, desde cuándo y
  quién lo hizo, cuántas cuentas y cobros, **totales recibidos por moneda**
  (USD/COP/VES) con su equivalente, la **lista de cuentas cobradas** (mesa,
  mesero e importe) y los **productos vendidos** (cantidad × producto y total).
- **Periodo**: es el que se está cerrando (los cobros sin cerrar), no el día
  calendario: si se cierra una vez al día, eso ES el día.
- **Armado puro**: `utils/cierreTicket.mjs → textoCierre` (texto, con los mismos
  helpers de `documentoTicket.mjs`) y `services/escpos.mjs → construirCierreBytes`
  (bytes ESC/POS). Sale por USB (computadora) o Bluetooth como la factura, y al
  ancho del papel elegido en Configuración → Impresión.
- **Pruebas**: `backend/test/caja.test.js` (el detalle trae cuentas, productos y
  totales) y `frontend-tablet/test/cierreTicket.test.mjs` (contenido y que
  ninguna línea pase del ancho de 80 y de 58 mm).

### Cócteles: un toque para sumar (y la foto también suma)

Un cóctel **no pregunta nada**: la tarjeta lleva sólo el botón **«+»**, que lo
carga directo a la persona activa, y la **foto también suma** una unidad por
toque (es el blanco grande de la tarjeta; el rótulo de accesibilidad es
`Sumar <producto> desde la foto`). Lo que haya que aclarar («sin azúcar», «poco
hielo») va en las **notas** del ítem: en el carrito, `Editar detalles` (✏️) abre
el recuadro con **sólo notas y cantidad**, sin grupos que elegir.

- El tipo sigue siendo `coctel` (`tipoConfiguracion` en `src/utils/pedido.mjs`):
  eso es lo que mantiene el ítem **editable** en el carrito
  (`CarritoDrawer` sólo deja editar los ítems con `tipo`), así que al agregar
directo se manda `tipo` junto con la persona.
- En `OPCIONES_POR_TIPO`, `coctel` es una **lista vacía**
  (`requiereOpciones` → false). Un cóctel con **grupos propios** guardados en el
  catálogo (Admin → Productos) sí los respeta: eso lo decide el dueño producto
  por producto. Las **parrillas** y las **hookas** siguen abriendo el recuadro
  con su término / sabor.
- ⚠️ El **menú QR del cliente mantiene** «Licor base» y «Preparación» para los
  cócteles (`web-qr-client/src/utils/pedido.js`): ahí sí conviene que el cliente
  elija su licor. Es la única diferencia intencional entre los dos módulos, que
  por lo demás siguen siendo gemelos.

### Pedir por persona y dividir por lo pedido

Al abrir una mesa se elige cuántos comensales son (`PersonSelector`). Con **2 o
más**, la pantalla del menú muestra la barra **«Pedir para»**: todo lo que se
agrega queda cargado a la **persona activa**, y el resumen y el papel agrupan los
ítems por persona con su subtotal.

Las tarjetas del menú muestran **solo el pedido de la persona activa**
(`itemsDePersona` en `MenuScreen.js`): si la Persona 1 pidió un Blue Océan, al
cambiar a la Persona 2 esa tarjeta vuelve a **0** y cada quien lleva su propio
conteo; los botones `−` también afectan solo a la persona activa.

- **Carrito**: `useCartStore` guarda `persona` en cada ítem y la incluye en la
  `clave`, así el mismo producto pedido por dos personas son ítems separados.
  El `CarritoDrawer` los dibuja agrupados con el subtotal de cada uno.
- **Backend**: `orden_detalles.persona` (migración en `config/db.js`),
  `comandaService` la valida/guarda y `formatearOrden` la devuelve por ítem.
- **Cuenta/factura**: `agruparPorPersona` + `lineasItems` (en
  `utils/documentoTicket.mjs`) agrupan el papel por «PERSONA N» / «COMPARTIDO»;
  los mismos grupos los dibujan la vista previa del papel (`FacturaModal`) y el
  carrito. Un ítem sin persona es «de la mesa» (compartido).
- **Pantalla de cobro**: los comensales salen con **el nombre que se les puso**
  (`orden.nombres`, con «Persona N» de reserva) y la lista **«Productos»**
  arranca mostrando **todo lo pedido**, cada comensal en su bloque con su
  subtotal (`agruparPorPersona` sobre los productos con `conImportes`, que
  resuelve el importe de los ítems viejos que sólo traen el unitario). Al tocar
  a un comensal en los chips, la lista se filtra a **lo que pidió esa persona**
  y el monto se precarga con su parte; «Ver todos» (o tocar otra vez al mismo)
  devuelve la lista completa.
- **Dividir por lo pedido**: `monedaService.cargosPorPersona` calcula lo que pidió
  cada uno; el reparto del cobro (`reparto`) usa esos cargos en vez de partes
  iguales (`reparto.por_cargo`). Los ítems sin persona se reparten a medias. Si
  ningún ítem tiene persona, sigue siendo en **partes iguales** (las cuentas
  viejas y el autopedido QR no cambian).
- **Pruebas**: `backend/test/ordenes.test.js` (reparto por lo pedido),
  `frontend-tablet/test/documentoTicket.test.mjs` (agrupación del papel) y
  `frontend-tablet/test/personas.test.mjs` (importe del producto, agrupación y
  filtro por comensal de la pantalla de cobro).

### Ancho del papel de la factura (58 / 80 mm)

La factura y la cuenta se arman **al ancho de la impresora que las imprime**, no
con un valor fijo. El ancho se mide en **columnas de la fuente A**:

| Papel | Columnas | Uso típico |
|---|---|---|
| **80 mm** | **48** | térmica de mostrador — **por defecto** (la que cobra) |
| 58 mm | 32 | rollo de bolsillo |

- Se elige en **Configuración → Impresión → «Ancho del papel de la factura»** y se
guarda en `usePrinterStore.anchoPapel` (localStorage), así que la tablet lo
recuerda entre sesiones. Por defecto **80 mm**: la factura dejó de salir apretada
a 32 columnas.
- El ancho viaja hasta `utils/documentoTicket.mjs` (`normalizarAncho`, `filaDocumento`,
`lineaDocumento`, `textoDocumento`) y a `services/escpos.mjs`, que arma los
separadores y las filas con él (`construirFacturaBytes` / `textoPlanoFactura`
aceptan `{ ancho }`).
- Un valor raro (0, vacío, absurdo) cae al ancho de referencia: nunca deja el papel
sin columnas. Pruebas: `test/documentoTicket.test.mjs` y `test/escpos.test.mjs`.

### Conectar una impresora real en la APK (Bluetooth)

El driver tiene dos implementaciones y `services/bluetooth.js` elige la que
haya disponible, sin que las pantallas cambien:

| Camino | Cuándo se usa | Implementación |
|---|---|---|
| **Plugin nativo de Capacitor** | APK de la tablet | `ImpresoraBluetoothPlugin.java` + `src/services/impresoraBluetooth.js` |
| Librería de React Native | build de Expo (`expo run:android`) | `react-native-bluetooth-escpos-printer` (se inyecta con `global.__ESC_POS_DRIVER__`) |

Pasos en la tablet:

1. **Empareja la impresora primero en el sistema**: Ajustes → Bluetooth →
   emparejar (PIN típico `0000` o `1234`). El plugin la encuentra por el
   barrido, pero el emparejamiento lo pide Android, no la app.
2. Abre la app → **Config** → **Gestión de Impresoras Térmicas** →
   **Buscar / Escanear Impresoras** (la primera vez Android pedirá permiso de
   *Dispositivos cercanos*).
3. Toca la impresora de la lista (**Bluetooth Thermal Printer** o similar) para
   vincularla: queda guardada y la app la reconecta sola al abrir Config o al
   imprimir.
4. **Imprimir Ticket de Prueba** para confirmar que sale por el papel.

Notas de hardware:

- Debe ser una térmica ESC/POS de 58/80 mm con **Bluetooth Classic (SPP)**. Las
  que solo traen BLE puro no funcionan por esta vía.
- Si al conectar da *"read failed, socket might closed"*, el plugin reintenta
  con el canal RFCOMM 1 (firmware típico de las impresoras baratas).
- La primera impresión tras vincular puede tardar un par de segundos: hay una
  pausa deliberada entre tickets para que la impresora no corte el papel a medias.

### Conectar una impresora real en una build nativa de Expo
1. La librería `react-native-bluetooth-escpos-printer` **ya está instalada** (solo se vincula en builds nativas; la web la ignora).
2. Genera la build nativa:
   ```bash
   npx expo prebuild && npx expo run:android
   ```
3. Inyecta el driver al arrancar (p. ej. al inicio de `App.js`, en build nativa):
   ```js
   const { BluetoothManager, BluetoothEscposPrinter } =
       require('react-native-bluetooth-escpos-printer');
   global.__ESC_POS_DRIVER__ = { BluetoothManager, BluetoothEscposPrinter };
   ```
4. En la app: PrintModal → **Buscar impresoras** → toca la impresora para conectar → **Imprimir**.

> Sin driver conectado (web, simulador o Expo Go) la app opera en **modo vista previa**: el ticket se muestra en pantalla y no se envía a hardware.