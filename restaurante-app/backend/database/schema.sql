-- ============================================================
--  restaurante-app · backend · database/schema.sql
--  Modelo de datos FASE 1 (todas las consultas son preparadas)
-- ============================================================

PRAGMA foreign_keys = ON;

-- ─── Usuarios (Meseros / Admin) ─────────────────────────────
CREATE TABLE IF NOT EXISTS usuarios (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre           TEXT    NOT NULL,
    pin_hash         TEXT    NOT NULL,                -- bcrypt (4-6 dígitos)
    rol              TEXT    NOT NULL DEFAULT 'mesero'
                     CHECK (rol IN ('admin', 'mesero')),
    activo           INTEGER NOT NULL DEFAULT 1,
    intentos_fallidos INTEGER NOT NULL DEFAULT 0,     -- anti fuerza bruta (por usuario)
    bloqueado_hasta  TEXT,                            -- 'YYYY-MM-DD HH:MM:SS' local
    creado_en        TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ─── Áreas del salón ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS areas (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre   TEXT    NOT NULL UNIQUE,                 -- 'Interior', 'Jardín'
    posicion INTEGER NOT NULL DEFAULT 0
);

-- ─── Mesas ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS mesas (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    numero    TEXT    NOT NULL UNIQUE,                -- '1'..'4' y '7'..'10' (se muestra en tarjeta)
    area_id   INTEGER NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
    capacidad INTEGER NOT NULL DEFAULT 4,
    estado    TEXT    NOT NULL DEFAULT 'libre'
              CHECK (estado IN ('libre','ocupada','reservada','inactiva')),
    -- `activo = 0`: la mesa no se muestra en la tablet (se quitó del salón)
    -- pero conserva su historial. Si tuviera una cuenta abierta se sigue
    -- mostrando hasta cobrarla, para no perder el consumo.
    activo    INTEGER NOT NULL DEFAULT 1,
    token_qr  TEXT    UNIQUE,                         -- token único por mesa (autopedido QR)
    creado_en TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ─── Categorías (se imprimen en bar o parrilla) ─────────────
CREATE TABLE IF NOT EXISTS categorias (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre     TEXT    NOT NULL UNIQUE,               -- 'Con Alcohol', 'Coca-Cola y Aguas', 'Parrillas'
    impresora  TEXT    NOT NULL DEFAULT 'bar'
               CHECK (impresora IN ('bar','parrilla','ambas')),
    activo     INTEGER NOT NULL DEFAULT 1,
    posicion   INTEGER NOT NULL DEFAULT 0
);

-- ─── Productos (precio del menú en PESOS) ──────────────────
-- `precio_cop` es LA verdad: el menú se define en pesos y el precio no se
-- mueve cuando cambia la tasa del día. `precio_usd` queda como columna
-- heredada (vista en dólares que se recalcula al leer, nunca se edita a
-- mano): las bases anteriores a la base en pesos la usan para la
-- conversión única de arranque (ver config/db.js).
-- `imagen`: ruta relativa servida por el backend (p. ej. '/uploads/cocteles/mojito.jpg')
-- o NULL para usar el ícono por defecto de la app.
-- `imagen_min`: miniatura en data URL de esa misma foto (ver services/miniaturas.js).
CREATE TABLE IF NOT EXISTS productos (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    categoria_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE RESTRICT,
    nombre       TEXT    NOT NULL,
    descripcion  TEXT,
    precio_cop   REAL    NOT NULL DEFAULT 0 CHECK (precio_cop >= 0),
    precio_usd   REAL    NOT NULL DEFAULT 0 CHECK (precio_usd >= 0),
    imagen       TEXT,                                -- ruta local servida por /uploads
    -- `imagen_min`: la MISMA foto comprimida a un JPEG chico (data URL),
    -- generada por la tablet. Viaja a Firestore con el producto para que el
    -- menú de internet muestre la foto aunque el sitio publicado todavía no
    -- la tenga (una foto subida en el local no puede viajar en un deploy).
    imagen_min   TEXT,
    -- Opciones y modificadores del producto (JSON). Array de grupos:
    --   [{ "nombre": "Licor base", "multiple": false,
    --      "opciones": ["Vodka", "Ron"] }]
    -- Vacío ('[]') = el producto se agrega directo, sin preguntar nada.
    opciones     TEXT    NOT NULL DEFAULT '[]',
    disponible   INTEGER NOT NULL DEFAULT 1,
    activo       INTEGER NOT NULL DEFAULT 1,
    creado_en    TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ─── Historial de precios de venta ────────────────────────
-- Cada cambio de precio deja una fila con las DOS vistas del importe:
-- `precio_cop` (lo que se cobra) y `precio_usd` (la referencia en dólares
-- con la tasa de ESE momento). El precio en dólares es el que manda al
-- recalcular: si el menú se armó con la tasa 3.100 y después la tasa pasa a
-- 3.400, los precios NO se mueven en dólares; el peso se vuelve a calcular
-- desde esa referencia (`POST /productos/recalcular-precios`) y el cambio
-- queda como una fila más, con motivo 'recalculo'.
-- `nombre_producto` es un snapshot: el historial sobrevive aunque el
-- producto se borre (igual que las comandas).
CREATE TABLE IF NOT EXISTS historial_precios (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    producto_id     INTEGER REFERENCES productos(id) ON DELETE SET NULL,
    nombre_producto TEXT    NOT NULL,
    precio_cop      REAL    NOT NULL CHECK (precio_cop >= 0),
    precio_usd      REAL    NOT NULL CHECK (precio_usd >= 0),
    tasa_usd_cop    REAL    NOT NULL CHECK (tasa_usd_cop > 0),
    motivo          TEXT    NOT NULL DEFAULT 'manual'
                    CHECK (motivo IN ('inicial','manual','recalculo')),
    usuario_id      INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    creado_en       TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- El historial se lee por producto (última referencia) y por los últimos
-- movimientos del local: este índice cubre las dos consultas.
CREATE INDEX IF NOT EXISTS idx_historial_precios_producto
    ON historial_precios (producto_id, id);

-- ─── Órdenes (cuenta abierta por mesa) ──────────────────────
-- `personas`: comensales declarados al abrir la mesa; sirve para dividir
-- la cuenta en partes iguales.
-- `total_cop` es el total de la cuenta en PESOS (la verdad: es lo que se
-- imprime y lo que el cajero cobra). `total_usd` es su vista en dólares.
CREATE TABLE IF NOT EXISTS ordenes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    mesa_id      INTEGER NOT NULL REFERENCES mesas(id) ON DELETE RESTRICT,
    usuario_id   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    estado       TEXT    NOT NULL DEFAULT 'abierta'
                 CHECK (estado IN ('abierta','pagada','cancelada')),
    total_cop    REAL    NOT NULL DEFAULT 0,
    total_usd    REAL    NOT NULL DEFAULT 0,
    personas     INTEGER CHECK (personas IS NULL OR personas > 0),
    tasa_usd_ves REAL,                                -- snapshot de tasas al momento de operar
    tasa_usd_cop REAL,
    creado_en    TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
    cerrado_en   TEXT
);

-- ─── Detalle de la orden (comanda) ──────────────────────────
CREATE TABLE IF NOT EXISTS orden_detalles (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    orden_id           INTEGER NOT NULL REFERENCES ordenes(id) ON DELETE CASCADE,
    producto_id        INTEGER REFERENCES productos(id) ON DELETE SET NULL,
    nombre_producto    TEXT    NOT NULL,              -- snapshot del nombre (histórico)
    cantidad           INTEGER NOT NULL CHECK (cantidad > 0),
    -- Snapshot del precio en pesos (la verdad) y su vista en dólares
    precio_unitario_cop REAL   NOT NULL DEFAULT 0 CHECK (precio_unitario_cop >= 0),
    subtotal_cop       REAL    NOT NULL DEFAULT 0 CHECK (subtotal_cop >= 0),
    precio_unitario_usd REAL   NOT NULL CHECK (precio_unitario_usd >= 0),
    subtotal_usd       REAL    NOT NULL CHECK (subtotal_usd >= 0),
    notas              TEXT,
    creado_en          TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ─── Tasas de cambio del día (USD base) ─────────────────────
-- tasa = unidades de `moneda` por 1 USD  (USD → 1, COP → 4000, VES → 36.5)
CREATE TABLE IF NOT EXISTS tasas_cambio (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    moneda    TEXT    NOT NULL CHECK (moneda IN ('USD','COP','VES')),
    tasa      REAL    NOT NULL CHECK (tasa > 0),
    fecha     TEXT    NOT NULL,                       -- 'YYYY-MM-DD' (tasa del día)
    creado_en TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE (moneda, fecha)
);

-- ─── Cierres de caja ───────────────────────────────────────
-- Cada cierre agrupa los cobros que aún no estaban cerrados, así que un
-- mismo pago nunca cuenta en dos cierres. El detalle se guarda como JSON
-- (texto) porque es un snapshot histórico: no se recalcula después.
CREATE TABLE IF NOT EXISTS cierres_caja (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    cerrado_en   TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
    desde        TEXT,                                 -- pago más antiguo incluido
    cobros       INTEGER NOT NULL DEFAULT 0,
    ordenes      INTEGER NOT NULL DEFAULT 0,
    total_usd    REAL    NOT NULL DEFAULT 0,           -- equivalente USD de todo lo cerrado
    total_cop    REAL    NOT NULL DEFAULT 0,
    total_ves    REAL    NOT NULL DEFAULT 0,
    orden_max_id INTEGER NOT NULL DEFAULT 0,           -- corte: solo cuentan las órdenes con id mayor
    detalle      TEXT,                                 -- JSON: por método y por moneda
    notas        TEXT
);

-- ─── Pagos / cobros ─────────────────────────────────────────
-- Cada fila es un pago (o abono parcial). Una cuenta puede tener varios
-- pagos en monedas distintas hasta cubrir el total.
--   monto_total : importe aplicado a la cuenta, en la moneda pagada
--   monto_usd   : equivalente en USD de ese importe
--   monto_cop   : el mismo importe en PESOS (moneda base): es el que se
--                 resta del total en pesos para dejar el saldo exacto
--   vuelto      : cambio entregado; solo el pago que cierra la cuenta lo lleva
CREATE TABLE IF NOT EXISTS pagos (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    orden_id       INTEGER NOT NULL REFERENCES ordenes(id) ON DELETE RESTRICT,
    usuario_id     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    metodo         TEXT    NOT NULL DEFAULT 'efectivo'
                   CHECK (metodo IN ('efectivo','tarjeta','transferencia','otro')),
    moneda_pagada  TEXT    NOT NULL CHECK (moneda_pagada IN ('USD','COP','VES')),
    monto_recibido REAL    NOT NULL CHECK (monto_recibido >= 0),
    monto_total    REAL    NOT NULL CHECK (monto_total >= 0),
    monto_cop      REAL    NOT NULL DEFAULT 0 CHECK (monto_cop >= 0),
    monto_usd      REAL    NOT NULL DEFAULT 0 CHECK (monto_usd >= 0),
    persona        INTEGER CHECK (persona IS NULL OR persona > 0),  -- comensal que pagó su parte
    cierre_id      INTEGER REFERENCES cierres_caja(id) ON DELETE SET NULL, -- cierre de caja que lo incluyó
    vuelto         REAL    NOT NULL DEFAULT 0,        -- vuelto/cambio a entregar
    creado_en      TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ─── Inventario (existencias del local) ────────────────────
-- La lista la carga el administrador a mano; el stock baja SOLO: cuando
-- entra una comanda se descuenta `descuento` por cada unidad pedida, y si
-- el ítem se quita de la cuenta o la cuenta se cancela, se devuelve
-- (services/inventarioService.js).
--   producto_id : producto del menú que lo descuenta (opcional). Varios
--                 artículos pueden apuntar al mismo producto, que es la
--                 receta sencilla: ron + hielo + limón para el Mojito.
--   descuento   : cuánto baja por CADA unidad vendida (1 = uno por unidad).
--   medida      : texto libre ('unidad', 'botella', 'kg', 'litros'…).
--   fecha_ingreso: el día en que el artículo entró al inventario.
-- `cantidad` puede quedar en negativo: el mesero nunca se bloquea, y el
-- negativo se marca en rojo en la pantalla.
CREATE TABLE IF NOT EXISTS inventario (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre         TEXT    NOT NULL,
    medida         TEXT    NOT NULL DEFAULT 'unidad',
    cantidad       REAL    NOT NULL DEFAULT 0,
    minimo         REAL    NOT NULL DEFAULT 0,      -- existencia baja: aviso
    descuento      REAL    NOT NULL DEFAULT 1,      -- baja por unidad pedida
    producto_id    INTEGER REFERENCES productos(id) ON DELETE SET NULL,
    costo_cop      REAL    NOT NULL DEFAULT 0,      -- costo unitario en pesos
    proveedor      TEXT,
    fecha_ingreso  TEXT    NOT NULL DEFAULT (date('now','localtime')),  -- 'YYYY-MM-DD'
    notas          TEXT,
    creado_en      TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
    actualizado_en TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Libro de movimientos: cada entrada, ajuste del conteo, descuento de
-- comanda y devolución deja su fila. `cantidad` va con signo (negativo =
-- salida), así el stock de un artículo es la suma de sus movimientos y se
-- puede ver de dónde salió cada número.
CREATE TABLE IF NOT EXISTS inventario_movimientos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    inventario_id INTEGER NOT NULL REFERENCES inventario(id) ON DELETE CASCADE,
    tipo          TEXT    NOT NULL
                  CHECK (tipo IN ('entrada','ajuste','comanda','devolucion')),
    cantidad      REAL    NOT NULL,                 -- con signo
    motivo        TEXT,
    orden_id      INTEGER REFERENCES ordenes(id) ON DELETE SET NULL,
    detalle_id    INTEGER REFERENCES orden_detalles(id) ON DELETE SET NULL,
    usuario_id    INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    creado_en     TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ─── Índices ────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_mesas_area       ON mesas (area_id);
CREATE INDEX IF NOT EXISTS idx_mesas_estado     ON mesas (estado);
CREATE INDEX IF NOT EXISTS idx_productos_cat    ON productos (categoria_id);
CREATE INDEX IF NOT EXISTS idx_ordenes_mesa     ON ordenes (mesa_id);
CREATE INDEX IF NOT EXISTS idx_ordenes_estado   ON ordenes (estado);
CREATE INDEX IF NOT EXISTS idx_detalles_orden   ON orden_detalles (orden_id);
-- Nota: el índice de pagos.cierre_id se crea en config/db.js, después de
-- la migración que agrega esa columna a bases que ya existían (si no, el
-- CREATE INDEX fallaría sobre una tabla vieja).
CREATE INDEX IF NOT EXISTS idx_pagos_orden      ON pagos (orden_id);
CREATE INDEX IF NOT EXISTS idx_cierres_fecha    ON cierres_caja (cerrado_en);
CREATE INDEX IF NOT EXISTS idx_inventario_producto ON inventario (producto_id);
-- El descuento y la devolución buscan por orden (y por línea de comanda).
CREATE INDEX IF NOT EXISTS idx_inventario_mov_orden ON inventario_movimientos (orden_id, detalle_id);