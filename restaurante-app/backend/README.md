# Restaurante Backend — FASE 1, 2 y 4

Backend Node.js + Express + **better-sqlite3** (consultas preparadas), bcrypt para PIN, JWT para sesiones.

## 🔌 100% OFFLINE (Zona Wi-Fi / Hotspot)

El backend escucha en **`0.0.0.0:4000`** y acepta peticiones de **cualquier origen**
(CORS `*`), así que tablet y QR web funcionan sin internet dentro del hotspot:

```bash
npm run dev        # escucha en 0.0.0.0:4000 (visible para toda la red)
```

- `GET /api/v1` y `GET /api/v1/health` → comprueban que el servidor/túnel responde; el segundo lo usa la tablet para **auto-descubrir** la IP del servidor.
- `POST /api/v1/imprimir-comanda` → imprime comandas en una impresora térmica por LAN.
- Los frontends se sirven con `node scripts/serve-preview.js` (puertos 8090/8092).

## Requisitos
- Node.js ≥ 20

## Puesta en marcha
```bash
cd restaurante-app/backend
npm install
npm run seed     # opcional: muestra el estado de la BD
npm run dev      # desarrollo (node --watch) — o `npm start`
```

> `npm run dev` libera automáticamente el puerto antes de arrancar: si quedó
> escuchando un proceso anterior del backend, lo cierra (`node src/scripts/free-port.js`)
> y nunca verás el error `EADDRINUSE`.

Al primer arranque se crean automáticamente:
1. Las **9 tablas** (`database/schema.sql`): `usuarios`, `areas`, `mesas`, `categorias`, `productos`, `ordenes`, `orden_detalles`, `tasas_cambio`, `pagos`.
2. Los **datos iniciales** (`database/seed.sql`): 2 áreas, 10 mesas (con token QR único), 3 categorías (**Cócteles**, **Bebidas**, **Parrillas**), 17 productos, tasas del día.
   - Cócteles: Mojito, Piña Colada, Margarita y Caipirinha con **imágenes locales** en `backend/uploads/cocteles/` (servidas por `/uploads`).
   - Bebidas y Parrillas: sin imagen → la app usa su ícono por defecto.
   - Para actualizar un catálogo ya creado: `npm run seed` (renombra categorías, reemplaza los productos de Cócteles/Bebidas y re-aplica el seed).
3. El **usuario admin** con el PIN de `DEFAULT_ADMIN_PIN` en `.env` (por defecto `1234` — cámbialo).

> El archivo `database/restaurante.db` se crea al arrancar y está en `.gitignore`.

## Variables de entorno (`.env`)
| Variable | Descripción | Default |
|---|---|---|
| `PORT` / `HOST` | Listener del servidor | `4000` / `0.0.0.0` |
| `JWT_SECRET` | Firma de tokens (¡cámbiala!) | — |
| `JWT_EXPIRES_IN` | Vigencia del token | `12h` |
| `DB_PATH` | Archivo SQLite | `./database/restaurante.db` |
| `MAX_INTENTOS` | Fallos antes de bloquear | `4` |
| `BLOQUEO_MINUTOS` | Duración del bloqueo | `15` |
| `DEFAULT_ADMIN_PIN` | PIN inicial del admin | `1234` |
| `APP_PASSWORD` | Clave global del sistema (alias `ADMIN_PIN`); el admin la cambia desde Seguridad | — |
| `DEFAULT_MESERO_PIN` | PIN del primer mesero (acceso limitado) | `5678` |
| `QR_PORT` / `TABLET_PORT` | Puertos de los servidores estáticos del runner | `8092` / `8090` |
| `PUBLIC_MENU_URL` | URL pública del menú (Firebase) que usan los QR; vacía = IP local | `https://ibiza-menu.web.app` (vacía en una instalación que no la tenga puesta) |
| `CORS_ORIGINS` | Orígenes extras permitidos, separados por coma (dominio propio del menú) | *(vacío)* |
| `TRUST_PROXY` | Confianza del proxy inverso (el túnel conecta por loopback) | `loopback` |
| `CLOUDFLARE_TOKEN` / `CLOUDFLARE_HOSTNAME` | Datos del túnel (los escribe `--tunel`); sólo diagnóstico | — |
| `PRINTER_HOST` | IP de la impresora térmica de red | *(vacío → vista previa)* |
| `PRINTER_PORT` | Puerto TCP de la impresora | `9100` |
| `PRINTER_TYPE` | Modelo: `epson` o `star` | `epson` |
| `FIRESTORE_PROJECT_ID` | Proyecto donde vive el menú del cliente | `ibiza-menu` |
| `FIREBASE_API_KEY` | Clave pública del proyecto (la misma del bundle web) | *(el del proyecto)* |
| `FIRESTORE_SYNC` | `auto` (publica si hay proyecto y clave), `on` o `off` | `auto` |
| `FIRESTORE_SYNC_TOKEN` | Token OAuth para escribir (alternativa a usuario/clave) | *(vacío)* |
| `FIRESTORE_SYNC_EMAIL` / `FIRESTORE_SYNC_PASSWORD` | Usuario de Firebase Auth con el que el backend firma sus escrituras | *(vacío)* |
| `FIRESTORE_EMULATOR_HOST` | Emulador local de Firestore (`host:puerto`) | *(vacío)* |

## Menú del cliente en Cloud Firestore

`services/firestoreSync.js` publica el catálogo local en Firestore, que es de
donde el menú QR lo lee. Usa la **API REST** de Firestore (sólo `fetch`), no el
SDK: el backend se empaqueta con `pkg` y el SDK arrastra gRPC nativo.

- Se publica **solo** con cada cambio: producto (alta/edición/baja), categoría,
  tasas del día y la categoría que nace al vuelo al crear un producto.
- Va **en segundo plano**: guardar un producto en la tablet funciona igual sin
  internet; el fallo queda en `logs/error.log` con la etiqueta `firestore`.
- El id del documento es el id numérico de SQLite (`productos/43`): el pedido
  vuelve al backend como `producto_id` y tiene que seguir existiendo.
- `precio_cop` es la verdad; `precio_usd` se publica como vista derivada.
- La publicación completa **borra** de Firestore lo que ya no existe en SQLite
  (así un producto eliminado no se queda en la carta).

```bash
# Publicar TODO el catálogo (primera vez o tras días sin internet):
ibizi-runner.exe --publicar-menu
```

Endpoints (sólo admin): `GET /api/v1/config/firestore` (estado y último error),
`POST /api/v1/config/firestore/publicar`, `POST /api/v1/config/firestore/probar`
(comprueba que las reglas de Firestore dejen escribir). El estado también sale
en `GET /api/v1/config/estado`, dentro de `firestore`.

## Acceso remoto (Firebase Hosting + Cloudflare Tunnel)

- El menú del cliente se puede publicar en Firebase Hosting; la API local se
  publica por un túnel `cloudflared` (HTTPS) que **sale** del local: no hay que
  abrir puertos en el router.
- **CORS con lista blanca** (`src/middlewares/cors.js`): red local siempre,
  `*.web.app` / `*.firebaseapp.com`, `*.trycloudflare.com` / `*.cfargotunnel.com`
  y lo que declare `CORS_ORIGINS` o `PUBLIC_MENU_URL`. Un sitio ajeno no recibe
  cabeceras (antes se reflejaba cualquier origen).
- **`trust proxy = loopback`**: el túnel conecta desde `127.0.0.1`, así que
  `req.ip` (y el anti fuerza bruta) ve la IP real del cliente, pero una tablet
  de la red **no** puede falsearla con `X-Forwarded-For`.
- GET `/api/v1/config/menu` es **público** (la tablet arma los QR con él);
  PUT `/api/v1/config/menu` y GET `/api/v1/config/estado` son **sólo admin**.
- La URL pública se guarda en `PUBLIC_MENU_URL` del `.env` del cliente
  (`%PROGRAMDATA%\IbiziServer\.env`) y surte efecto sin reiniciar el servicio.

## Imágenes de productos (`/uploads`)
- El backend sirve estáticamente `backend/uploads/` en `GET /uploads/…` (sin CDN, offline).
- La columna `productos.imagen` guarda la ruta relativa (p. ej. `/uploads/cocteles/mojito.jpg`); si es NULL, la app muestra su ícono por defecto.
- `GET /api/v1/menu` expone `imagen` en cada producto.

## Endpoints
```
── FASE 1 ──────────────────────────────────────────────────────
GET  /health                          → estado del servicio (público)
GET  /api/v1                          → raíz de la API: { status: 'ok', message: 'API Ibizi Online' } (público)
GET  /api/v1/health                   → estado del servicio (público)
POST /api/v1/auth/pin   { pin, usuario_id? }  → login por PIN (JWT)
GET  /api/v1/auth/me                  → usuario autenticado

GET  /api/v1/tasas                    → tasas del día (USD/COP/VES)
GET  /api/v1/tasas/historial?moneda=VES&dias=30
POST /api/v1/tasas      { moneda, tasa, fecha? }   → (solo admin)
PUT  /api/v1/tasas/:moneda { tasa, fecha? }        → (solo admin)

── FASE 2 ──────────────────────────────────────────────────────
GET  /api/v1/areas                    → áreas del salón
GET  /api/v1/mesas?area_id=1          → mesas con estado y total acumulado
GET  /api/v1/mesas/:id                → mesa + cuenta abierta (si existe)
POST /api/v1/mesas/:id/token-qr       → regenera el QR único de la mesa

POST /api/v1/ordenes  { mesa_id }     → abrir cuenta (mesa → ocupada)
GET  /api/v1/ordenes/abiertas         → cuentas abiertas
GET  /api/v1/ordenes/:id              → detalle + totales USD/COP/VES
POST /api/v1/ordenes/:id/items  { items: [{producto_id, cantidad, notas?}] }
POST /api/v1/ordenes/:id/pagar  { moneda, monto_recibido, metodo? }
                                      → cobro con vuelto, mesa → libre
POST /api/v1/ordenes/:id/cancelar     → cancela la cuenta

GET  /api/v1/calculadora/vuelto?total_usd=17&moneda=VES&monto_recibido=500
                                      → calculadora de vuelto (tablet)

── FASE 4 (impresión) ─────────────────────────────────────────
POST /api/v1/impresion/comanda  { orden_id, items? }
    → tickets separados por impresora (bar/parrilla)
    Con `items`: solo los ítems nuevos (comanda recién enviada).
    Sin `items`: la cuenta completa (factura). Requiere JWT.

POST /api/v1/imprimir-comanda  { orden_id } | { prueba: true }
    → imprime el ticket en la impresora de RED (LAN) con encabezado
    (restaurante, mesa, mesero, hora), ítems con notas y totales en
    USD / COP / VES. Requiere JWT.
    Sin PRINTER_HOST → devuelve el ticket armado con `impreso: false`.

── Catálogo editable (solo admin) ──────────────────────────────
GET    /api/v1/productos              → catálogo completo + categorías (incluye apagados)
POST   /api/v1/productos  { nombre, precio_cop, categoria_id | categoria_nombre, … }
PUT    /api/v1/productos/:id  { nombre?, precio_cop?, …, activo?, disponible? }
DELETE /api/v1/productos/:id          → lo quita del menú. El historial NO se toca:
                                        cada línea de comanda guarda su nombre y su
                                        precio y `producto_id` pasa a NULL.
GET    /api/v1/productos/categorias   → categorías con su impresora y nº de productos
POST   /api/v1/productos/categorias  { nombre, impresora }
PUT    /api/v1/productos/categorias/:id  { nombre?, impresora? }
                                      → renombra la categoría (y elige su impresora).
                                        Los productos siguen colgando del mismo id.

── Públicos (Web QR) ───────────────────────────────────────────
GET  /api/v1/menu                     → menú por categorías + tasas
GET  /api/v1/autopedido/mesa?mesa_id=N → devuelve la mesa del QR (el token no se valida)
GET  /api/v1/validar-token?mesa_id=N  → alias de la anterior (`valido: true`)
POST /api/v1/autopedido/comanda  { mesa_token, items }  → comanda QR

── Acceso remoto (menú público) ────────────────────────────────
GET  /api/v1/config/menu              → { menu_url pública, sugerida local, puerto_qr } (público)
PUT  /api/v1/config/menu  { menu_url } → fija/limpia la URL pública de los QR (solo admin)
GET  /api/v1/config/estado            → puertos, menú público y estado del túnel (solo admin)
```

## Impresión por red LAN (FASE 4)
- Configura la impresora en `backend/.env`: `PRINTER_HOST=192.168.1.50`, `PRINTER_PORT=9100`, `PRINTER_TYPE=epson`.
- `POST /api/v1/imprimir-comanda { prueba: true }` imprime un ticket de prueba (botón **"Probar Impresión"** en Configuración de la tablet).
- Sin impresora configurada, el endpoint devuelve el ticket en texto (`impreso: false`) para vista previa; la tablet igual puede imprimir por Bluetooth.

## Separación de comanda por impresora (FASE 4)
- Cada categoría define su impresora en `categorias.impresora`: `'bar'` (cocteles/bebidas/aguas), `'parrilla'` (comidas) o `'ambas'` (imprime en las dos).
- `POST /api/v1/impresion/comanda` devuelve **un ticket por impresora** con los ítems agrupados, subtotal por estación, total de la cuenta y una vista `texto` en ASCII (para preview y tests).
- La tablet imprime los bytes ESC/POS construidos en `frontend-tablet/src/services/escpos.js`.

## Cálculo multimoneda (FASE 2)

## Seguridad implementada
- **PIN 4–6 dígitos** verificado con **bcrypt** (`pin_hash`; nunca se expone en respuestas).
- **Anti fuerza bruta en dos capas**:
  - Por **IP**: 4 fallos consecutivos → bloqueo 15 min (in-memory, con `Retry-After`).
  - Por **usuario**: opcional vía `usuario_id` en el login, persistido en BD (`intentos_fallidos`, `bloqueado_hasta`) — sobrevive reinicios.
- **JWT** (`Authorization: Bearer <token>`) + guard de roles (`requireRol('admin')`).
- **Consultas preparadas** en todos los models (sin interpolación de strings → sin inyección SQL) + sanitización básica de strings en el body.
- Manejo de errores estandarizado (`{ ok, error: { code, message } }`) y `foreign_keys = ON`.

## Cálculo multimoneda (FASE 2)
- **La moneda base es el PESO (COP)**. El menú se define en pesos (`productos.precio_cop`) y **el precio no se mueve cuando cambia la tasa del día**; el dólar (`precio_usd`) y el bolívar son vistas derivadas que se calculan al leer.
- Las bases anteriores guardaban los precios en USD: `config/db.js` los convierte **una sola vez** con la tasa del día al arrancar (idempotente).
- Cada cuenta guarda su importe **en pesos** (`ordenes.total_cop`, `orden_detalles.subtotal_cop`) además del equivalente en dólares, y cada abono guarda `pagos.monto_cop`: así el saldo en pesos es exacto (26.000 COP no se convierte en 26.021 vuelta y vuelta por el redondeo del dólar).
- Cada orden guarda un **snapshot de tasas** (`tasa_usd_ves`, `tasa_usd_cop`) al abrir y al agregar ítems, para que los totales mostrados sean consistentes.
- El cobro acepta cualquier moneda y calcula el **vuelto** en la moneda pagada (más su equivalente en USD). Si se paga en pesos, el importe a cubrir es el saldo en pesos de la cuenta.
- `POST /productos` acepta `precio_cop` (lo que manda la tablet) y, por compatibilidad con apps ya instaladas, `precio_usd` (se convierte con la tasa del día).
- La comanda QR es **pública**: la mesa se resuelve por `mesa_id` / número (`?mesa=5`). El token de 32 hex viaja en el QR pero **no se valida** (decisión del cliente: así un QR con token regenerado sigue abriendo el menú).

## Diagnóstico de la factura
- El flujo de la factura va dentro de `try/catch` y cualquier error **no** de
  validación se registra con traza en `<LOGS_DIR>/error.log`
  (`C:\ProgramData\IbiziServer\logs\error.log` en el cliente) y responde
  `500 IMPRESION_ERROR` en vez de un genérico imposible de diagnosticar.
- `POST /impresion/comanda` **sin** `items` es la factura/reimpresión de la
  cuenta completa: usa `ordenModel.detalleConImpresora`, que trae los importes
  **en pesos** de cada línea (sin `subtotal_cop` el papel salía con
  «2x Mojito … 0 COP»).
- La tablet, además, reporta sus fallos de armado/impresión por
  `POST /api/v1/logs/cliente` al mismo `error.log`.

## Tests
```bash
npm test
```
164 pruebas con `node:test` (sin dependencias extra): esquema, seed, consultas preparadas, FKs, login y bloqueo, tasas y roles, mesas por área, ciclo de ordenes (abrir/items/pagar/cancelar), vuelto multimoneda, comanda QR, menú/cuentas en pesos (precio fijo y cobro exacto con tasa quebrada), catálogo editable (alta, edición, **borrado de productos con historial intacto** y **renombrado de categorías**), personal y separación de tickets bar/parrilla (incluida una categoría `ambas`).