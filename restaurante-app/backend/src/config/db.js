// ============================================================
//  config/db.js — conexión better-sqlite3 + bootstrap
//  - Aplica schema.sql al arrancar (CREATE TABLE IF NOT EXISTS)
//  - Carga seed.sql solo si la base está vacía
//  - Crea el usuario admin inicial con bcrypt si no existe
// ============================================================
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

const env = require('./env');

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');
const DB_PATH_ABS = env.DB_PATH === ':memory:' ? ':memory:' : path.resolve(BACKEND_ROOT, env.DB_PATH);

// Asegurar que el directorio de la BD existe (salvo en memoria)
if (DB_PATH_ABS !== ':memory:') {
    fs.mkdirSync(path.dirname(DB_PATH_ABS), { recursive: true });
}

const db = (() => {
    // ─── Addon nativo en modo empaquetado (.exe con pkg) ────
    // better-sqlite3 es nativo: no puede cargarse desde dentro del snapshot
    // de solo lectura. El instalador deja `better_sqlite3.node` junto al .exe
    // y aquí se le pasa la ruta explícita con la opción `nativeBinding`.
    let opciones;
    if (process.pkg) {
        const binding = path.join(path.dirname(process.execPath), 'native', 'better_sqlite3.node');
        if (!fs.existsSync(binding)) {
            throw new Error(
                `Falta el módulo nativo de SQLite: ${binding}\n` +
                '  Reinstala el servidor IBIZA (el instalador copia ese archivo junto al ejecutable).'
            );
        }
        opciones = { nativeBinding: binding };
    }

    return new Database(DB_PATH_ABS, opciones);
})();
db.pragma('journal_mode = WAL');      // mejor concurrencia de lecturas
db.pragma('foreign_keys = ON');       // integridad referencial obligatoria

// ─── Schema (siempre, es idempotente) ───────────────────────
db.exec(fs.readFileSync(path.join(BACKEND_ROOT, 'database', 'schema.sql'), 'utf8'));

// ─── Migración: columna `imagen` en productos (bases viejas) ─
// CREATE TABLE IF NOT EXISTS no agrega columnas; si la tabla ya
// existía sin `imagen`, se agrega con ALTER TABLE (idempotente).
const columnasProductos = db.prepare('PRAGMA table_info(productos)').all();
if (!columnasProductos.some((c) => c.name === 'imagen')) {
    db.exec('ALTER TABLE productos ADD COLUMN imagen TEXT');
}

// ─── Migración: columna `imagen_min` en productos (miniatura) ───
// La foto comprimida que viaja a Firestore con el producto: es lo que hace
// que una foto subida en el local se vea en el menú de internet sin esperar
// a un deploy del sitio (ver services/miniaturas.js).
if (!db.prepare('PRAGMA table_info(productos)').all().some((c) => c.name === 'imagen_min')) {
    db.exec('ALTER TABLE productos ADD COLUMN imagen_min TEXT');
}

// ─── Migración: columna `monto_usd` en pagos (abonos parciales) ─
// Necesaria para saber cuánto se ha abonado en USD a cada cuenta, sin
// importar la moneda en que se pagó. Las filas viejas se rellenan a
// partir del snapshot de tasas de su orden.
const columnasPagos = db.prepare('PRAGMA table_info(pagos)').all();
if (!columnasPagos.some((c) => c.name === 'monto_usd')) {
    db.exec('ALTER TABLE pagos ADD COLUMN monto_usd REAL NOT NULL DEFAULT 0');
    db.exec(`
        UPDATE pagos
        SET monto_usd = ROUND(CASE
            WHEN moneda_pagada = 'USD' THEN monto_total
            WHEN moneda_pagada = 'VES' AND o.tasa_usd_ves > 0 THEN monto_total / o.tasa_usd_ves
            WHEN moneda_pagada = 'COP' AND o.tasa_usd_cop > 0 THEN monto_total / o.tasa_usd_cop
            ELSE monto_total
        END, 2)
        FROM ordenes o
        WHERE o.id = pagos.orden_id
    `);
}

// ─── Seed (solo si no hay datos aún) ────────────────────────
const hayDatos = db.prepare('SELECT COUNT(*) AS c FROM areas').get().c > 0;
if (!hayDatos) {
    db.exec(fs.readFileSync(path.join(BACKEND_ROOT, 'database', 'seed.sql'), 'utf8'));
}

// ─── Migración: personas en la orden (dividir la cuenta) ────
// y persona/cierre en los pagos. CREATE TABLE IF NOT EXISTS no agrega
// columnas a tablas que ya existían, por eso van con ALTER TABLE.
const columnasOrdenes = db.prepare('PRAGMA table_info(ordenes)').all();
if (!columnasOrdenes.some((c) => c.name === 'personas')) {
    db.exec('ALTER TABLE ordenes ADD COLUMN personas INTEGER');
}

const columnasPagos2 = db.prepare('PRAGMA table_info(pagos)').all();
if (!columnasPagos2.some((c) => c.name === 'persona')) {
    db.exec('ALTER TABLE pagos ADD COLUMN persona INTEGER');
}
if (!columnasPagos2.some((c) => c.name === 'cierre_id')) {
    db.exec('ALTER TABLE pagos ADD COLUMN cierre_id INTEGER REFERENCES cierres_caja(id) ON DELETE SET NULL');
}
// El índice va aquí (y no en schema.sql) porque necesita la columna ya creada
// también en las bases que existían antes de esta versión.
db.exec('CREATE INDEX IF NOT EXISTS idx_pagos_cierre ON pagos (cierre_id)');

// ─── Migración: corte del cierre por id de orden ────────────
// El reporte cuenta las ventas del periodo desde el último cierre. Comparar
// por fecha falla si una orden se crea en el mismo segundo del cierre, así
// que el cierre guarda hasta qué id de orden llegó. En bases viejas se
// rellena con la última orden creada antes de la fecha del cierre.
const columnasCierres = db.prepare('PRAGMA table_info(cierres_caja)').all();
if (!columnasCierres.some((c) => c.name === 'orden_max_id')) {
    db.exec('ALTER TABLE cierres_caja ADD COLUMN orden_max_id INTEGER NOT NULL DEFAULT 0');
}
db.prepare(`
    UPDATE cierres_caja
    SET orden_max_id = (
        SELECT COALESCE(MAX(o.id), 0) FROM ordenes o WHERE o.creado_en <= cierres_caja.cerrado_en
    )
    WHERE orden_max_id = 0
`).run();

// ─── Migración: nombre y orden de las áreas ─────────────────
// El área del bar pasa a llamarse 'Jardín' (el nombre viejo era
// 'Barra y Jardín') y la tablet la muestra a la derecha: el área de
// adentro va primero. Idempotente y seguro en bases ya existentes.
db.prepare("UPDATE areas SET nombre = 'Jardín' WHERE nombre = 'Barra y Jardín'").run();
const posiciones = [['Interior', 1], ['Jardín', 2]];
const setPosicion = db.prepare('UPDATE areas SET posicion = ? WHERE nombre = ?');
for (const [nombre, posicion] of posiciones) setPosicion.run(posicion, nombre);

// ─── Migración: barra con sus taburetes ─────────────────────
// La barra es un área más (posicion 3) que la tablet dibuja abajo, con
// taburetes individuales: cada uno es una cuenta aparte. Idempotente:
// si el área o los asientos ya existen no se duplican, y en bases ya
// sembradas se agregan solo los taburetes que falten.
const TABURETES_BARRA = 6;
db.prepare("INSERT OR IGNORE INTO areas (nombre, posicion) VALUES ('Barra', 3)").run();
const areaBarra = db.prepare("SELECT id FROM areas WHERE nombre = 'Barra'").get();
if (areaBarra) {
    db.prepare('UPDATE areas SET posicion = 3 WHERE id = ?').run(areaBarra.id);
    const insertTaburete = db.prepare(
        "INSERT OR IGNORE INTO mesas (numero, area_id, capacidad, estado) VALUES (?, ?, 1, 'libre')"
    );
    for (let i = 1; i <= TABURETES_BARRA; i++) insertTaburete.run(`B${i}`, areaBarra.id);

    // Si una versión anterior creó más taburetes, se retiran los sobrantes
    // —siempre que no tengan cuentas asociadas, para no romper historial—.
    const taburetes = db.prepare(`
        SELECT m.id
        FROM mesas m
        WHERE m.area_id = ? AND m.numero LIKE 'B%'
          AND NOT EXISTS (SELECT 1 FROM ordenes o WHERE o.mesa_id = m.id)
        ORDER BY CAST(SUBSTR(m.numero, 2) AS INTEGER)
    `).all(areaBarra.id);
    const borrarMesa = db.prepare('DELETE FROM mesas WHERE id = ?');
    for (const sobran of taburetes.slice(TABURETES_BARRA)) borrarMesa.run(sobran.id);

    // Las mesas nuevas necesitan token de QR para el autopedido.
    db.prepare(
        "UPDATE mesas SET token_qr = lower(hex(randomblob(16))) WHERE token_qr IS NULL OR token_qr = ''"
    ).run();
}

// ─── Migración: Interior con 4 mesas ────────────────────────
// El salón de adentro queda en 4 mesas redondas. Las de más NO se borran
// (conservan su historial de cuentas): se marcan `activo = 0` y la tablet
// las oculta. Si una de ellas tuviera una cuenta abierta se sigue
// mostrando hasta cobrarla, para no perder el consumo.
// ─── Migración: opciones/modificadores por producto ─────────
// `opciones` guarda un JSON con los grupos de opciones que el mesero
// elige antes de mandar la comanda (p. ej. «Licor base», «Preparación»).
// Vacío ('[]') = el producto se agrega directo. Se usan las columnas ya
// leídas arriba (`columnasProductos`) para no repetir el PRAGMA.
if (!columnasProductos.some((c) => c.name === 'opciones')) {
    db.exec("ALTER TABLE productos ADD COLUMN opciones TEXT NOT NULL DEFAULT '[]'");
}

const columnasMesas = db.prepare('PRAGMA table_info(mesas)').all();
if (!columnasMesas.some((c) => c.name === 'activo')) {
    db.exec('ALTER TABLE mesas ADD COLUMN activo INTEGER NOT NULL DEFAULT 1');
}
const MESAS_INTERIOR = 4;
const areaInterior = db.prepare("SELECT id FROM areas WHERE nombre = 'Interior'").get();
if (areaInterior) {
    const mesasInterior = db.prepare(
        'SELECT id FROM mesas WHERE area_id = ? ORDER BY CAST(numero AS INTEGER), numero'
    ).all(areaInterior.id);
    const setActivo = db.prepare('UPDATE mesas SET activo = ? WHERE id = ?');
    mesasInterior.forEach((m, i) => setActivo.run(i < MESAS_INTERIOR ? 1 : 0, m.id));
}

// ─── Catálogo: fotos de cócteles y bebidas ──────────────────
// Las imágenes viven en backend/uploads/ y se sirven por /uploads.
// Se aplican por NOMBRE de producto (los ids cambian entre instalaciones)
// y solo si el producto aún no tiene imagen, para no pisar la que el
// restaurante ponga después. El cuarto valor es una ruta anterior que se
// reemplaza: el "Mojito" tenía apuntada por error la foto del Black Flame.
const CATALOGO_IMAGENES = [
    ['Blue Océan', '/uploads/cocteles/blue-ocean.jpg'],
    ['Beso de Ángel', '/uploads/cocteles/beso-de-angel.jpg'],
    ['Ibiza Black Flame', '/uploads/cocteles/ibiza-black-flame.jpg'],
    ['Mojito de Fresa', '/uploads/cocteles/mojito-fresa.jpg'],
    ['Mojito Maracuyá', '/uploads/cocteles/mojito-maracuya.jpg'],
    ['Mojito de Limón', '/uploads/cocteles/mojito-limon.jpg'],
    ['Mojito', '/uploads/cocteles/mojito-limon.jpg', '/uploads/cocteles/mojito.jpg'],
    // Cócteles sin foto propia: ilustraciones creadas con
    // `node scripts/generar-imagenes.js` (el vaso y el color salen de los
    // ingredientes de cada receta). Si llega la foto real, se deja en
    // backend/uploads/cocteles/ y se cambia aquí la ruta.
    ['Dragón Paradise', '/uploads/cocteles/dragon-paradise.png'],
    ['Sun Kiss', '/uploads/cocteles/sun-kiss.png'],
    ['Bob Marley', '/uploads/cocteles/bob-marley.jpg'],
    ['Margarita Ibiza', '/uploads/cocteles/margarita-ibiza.png'],
    ['Ibiza Tropical', '/uploads/cocteles/ibiza-tropical.png'],
    ['Cuba Libre', '/uploads/cocteles/cuba-libre.png'],
    ['Tequila Sunrise', '/uploads/cocteles/tequila-sunrise.png'],
    ['Margarita Naranja', '/uploads/cocteles/margarita-naranja.png'],
    ['Margarita Maracuyá', '/uploads/cocteles/margarita-maracuya.png'],
    ['Margarita Fresa', '/uploads/cocteles/margarita-fresa.png'],
    ['Agua Mineral', '/uploads/bebidas/agua-mineral.png'],
    ['Coca-Cola 350ml (Lata)', '/uploads/bebidas/coca-cola-lata.png'],
    ['Coca-Cola (Botella)', '/uploads/bebidas/coca-cola-125l.png'],
    ['Coca-Cola 2L (Botella)', '/uploads/bebidas/coca-cola-2l.png'],
    ['Cerveza Solera Azul (Lata)', '/uploads/bebidas/cerveza-solera-azul.png'],
    ['Cerveza Solera Verde (Lata)', '/uploads/bebidas/cerveza-solera-verde.png'],
    ['Cerveza Polar Negra (Botella)', '/uploads/bebidas/cerveza-polar-negra.png'],
    ['Cerveza Polar Light (Botella)', '/uploads/bebidas/cerveza-polar-light.png'],
    ['Malta Pequeña (Lata)', '/uploads/bebidas/malta-pequena.png'],
    ['Caroreña (Lata)', '/uploads/bebidas/carorena-lata.png'],
    ['Sodas Saborizadas (Lata)', '/uploads/bebidas/sodas-saborizadas.png'],
];
const ponerImagenSiFalta = db.prepare(
    'UPDATE productos SET imagen = ? WHERE nombre = ? AND (imagen IS NULL OR imagen = \'\')'
);
const reemplazarImagen = db.prepare(
    'UPDATE productos SET imagen = ? WHERE nombre = ? AND imagen = ?'
);
for (const [nombre, imagen, anterior] of CATALOGO_IMAGENES) {
    if (anterior) reemplazarImagen.run(imagen, nombre, anterior);
    else ponerImagenSiFalta.run(imagen, nombre);
}

// ─── Migración: bebidas que faltaban ───────────────────────
// Cuatro líneas nuevas en la categoría Bebidas. Idempotente por nombre.
const bebidas = db.prepare("SELECT id FROM categorias WHERE nombre = 'Bebidas'").get();
if (bebidas) {
    const insertarProducto = db.prepare(`
        INSERT INTO productos (categoria_id, nombre, descripcion, precio_usd, imagen)
        SELECT ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM productos WHERE nombre = ?)
    `);
    const NUEVAS = [
        ['Coca-Cola 2L (Botella)', 'Botella 2 L', 3.5, '/uploads/bebidas/coca-cola-2l.png'],
        ['Malta Pequeña (Lata)', 'Lata 250 ml', 1.5, '/uploads/bebidas/malta-pequena.png'],
        ['Caroreña (Lata)', 'Ron Caroreña en lata, 355 ml', 3, '/uploads/bebidas/carorena-lata.png'],
        ['Sodas Saborizadas (Lata)', 'Fresa, uva o limón', 1.5, '/uploads/bebidas/sodas-saborizadas.png'],
    ];
    for (const [nombre, descripcion, precio, imagen] of NUEVAS) {
        insertarProducto.run(bebidas.id, nombre, descripcion, precio, imagen, nombre);
    }
    // La botella "personal" era en realidad de 1,25 L.
    db.prepare("UPDATE productos SET descripcion = 'Botella 1,25 L' WHERE nombre = 'Coca-Cola (Botella)' AND descripcion = 'Botella personal 1 L'").run();
}

// ─── Migración: la moneda base pasa a ser el PESO ───────────
// El menú se define en pesos (`productos.precio_cop`) y cada cuenta
// guarda su importe en pesos (`orden_detalles.subtotal_cop`,
// `ordenes.total_cop`, `pagos.monto_cop`). El dólar y el bolívar quedan
// como vistas derivadas.
//
// Las bases anteriores guardaban todo en USD: aquí se convierte UNA SOLA
// VEZ con la tasa del día (la última registrada o 4.000 de respaldo), así
// el precio del menú queda fijo en pesos a partir de ahora. Es idempotente:
// solo rellena las filas que todavía no tienen importe en pesos.
const TASA_COP_RESPALDO = 4000;
const tasaCopActual = () => {
    const fila = db.prepare(
        "SELECT tasa FROM tasas_cambio WHERE moneda = 'COP' AND tasa > 0 ORDER BY fecha DESC, id DESC LIMIT 1"
    ).get();
    const tasa = Number(fila?.tasa);
    return Number.isFinite(tasa) && tasa > 0 ? tasa : TASA_COP_RESPALDO;
};
const TASA_COP = tasaCopActual();

const columnasProductosFinales = db.prepare('PRAGMA table_info(productos)').all();
if (!columnasProductosFinales.some((c) => c.name === 'precio_cop')) {
    db.exec('ALTER TABLE productos ADD COLUMN precio_cop REAL NOT NULL DEFAULT 0');
}
// Precio del menú: USD → pesos (redondeado al peso, no hay centavos en COP)
const preciosConvertidos = db.prepare(`
    UPDATE productos
    SET precio_cop = ROUND(precio_usd * ${TASA_COP}, 0)
    WHERE precio_cop = 0 AND precio_usd > 0
`).run();
if (preciosConvertidos.changes > 0) {
    console.log(`💵 ${preciosConvertidos.changes} precios del menú convertidos a pesos (tasa ${TASA_COP})`);
}

// Detalle de la cuenta: el precio y el subtotal, en pesos
const columnasDetalles = db.prepare('PRAGMA table_info(orden_detalles)').all();
if (!columnasDetalles.some((c) => c.name === 'precio_unitario_cop')) {
    db.exec('ALTER TABLE orden_detalles ADD COLUMN precio_unitario_cop REAL NOT NULL DEFAULT 0');
}
if (!columnasDetalles.some((c) => c.name === 'subtotal_cop')) {
    db.exec('ALTER TABLE orden_detalles ADD COLUMN subtotal_cop REAL NOT NULL DEFAULT 0');
}

// ─── Migración: persona que pidió cada ítem ─────────────────
// Con esto la cuenta se puede dividir por lo que pidió cada comensal en
// vez de en partes iguales. NULL = ítem de la mesa (compartido). Las
// cuentas viejas quedan con NULL y siguen repartiéndose igual que antes.
if (!columnasDetalles.some((c) => c.name === 'persona')) {
    db.exec('ALTER TABLE orden_detalles ADD COLUMN persona INTEGER');
}
db.prepare(`
    UPDATE orden_detalles
    SET precio_unitario_cop = ROUND(precio_unitario_usd * COALESCE(
            (SELECT o.tasa_usd_cop FROM ordenes o WHERE o.id = orden_detalles.orden_id), ${TASA_COP}
        ), 0),
        subtotal_cop = ROUND(subtotal_usd * COALESCE(
            (SELECT o.tasa_usd_cop FROM ordenes o WHERE o.id = orden_detalles.orden_id), ${TASA_COP}
        ), 0)
    WHERE subtotal_cop = 0 AND subtotal_usd > 0
`).run();

// Total de la cuenta en pesos
const columnasOrdenesFinales = db.prepare('PRAGMA table_info(ordenes)').all();
if (!columnasOrdenesFinales.some((c) => c.name === 'total_cop')) {
    db.exec('ALTER TABLE ordenes ADD COLUMN total_cop REAL NOT NULL DEFAULT 0');
}
db.prepare(`
    UPDATE ordenes
    SET total_cop = ROUND(total_usd * COALESCE(tasa_usd_cop, ${TASA_COP}), 0)
    WHERE total_cop = 0 AND total_usd > 0
`).run();

// Importe abonado en pesos (para que el saldo en pesos sea exacto)
const columnasPagosFinales = db.prepare('PRAGMA table_info(pagos)').all();
if (!columnasPagosFinales.some((c) => c.name === 'monto_cop')) {
    db.exec('ALTER TABLE pagos ADD COLUMN monto_cop REAL NOT NULL DEFAULT 0');
}
db.prepare(`
    UPDATE pagos
    SET monto_cop = ROUND(CASE
            WHEN moneda_pagada = 'COP' THEN monto_total
            ELSE monto_total * COALESCE(
                (SELECT o.tasa_usd_cop FROM ordenes o WHERE o.id = pagos.orden_id), ${TASA_COP}
            ) / COALESCE((SELECT t.tasa FROM tasas_cambio t
                          WHERE t.moneda = moneda_pagada ORDER BY t.fecha DESC, t.id DESC LIMIT 1), 1)
        END, 0)
    WHERE monto_cop = 0 AND monto_total > 0
`).run();

// ─── Migración: nombres de los comensales de la cuenta ──────
// Un JSON con un nombre por persona (índice 0 = persona 1) o NULL si
// nadie tiene nombre. Se guarda en la propia orden para que el nombre
// viaje con la cuenta: aparece en el salón (otra tablet), en el reparto
// del cobro y en la factura. Las cuentas viejas quedan en NULL y se
// siguen mostrando como «Persona 1», «Persona 2»…
const columnasOrdenesNombres = db.prepare('PRAGMA table_info(ordenes)').all();
if (!columnasOrdenesNombres.some((c) => c.name === 'nombres')) {
    db.exec('ALTER TABLE ordenes ADD COLUMN nombres TEXT');
}

// El índice va después de la migración que crea la columna
// (mismo motivo que idx_pagos_cierre más arriba).
db.exec('CREATE INDEX IF NOT EXISTS idx_detalles_cop ON orden_detalles (orden_id, subtotal_cop)');

// ─── Admin inicial (solo si no hay usuarios) ────────────────
const hayUsuarios = db.prepare('SELECT COUNT(*) AS c FROM usuarios').get().c > 0;
let adminCreado = false;
if (!hayUsuarios) {
    const pin = String(env.DEFAULT_ADMIN_PIN).trim();
    if (!/^\d{4}$/.test(pin)) {
        throw new Error(`DEFAULT_ADMIN_PIN debe tener 4 dígitos (recibido: "${pin}")`);
    }
    const pinHash = bcrypt.hashSync(pin, 10);
    db.prepare('INSERT INTO usuarios (nombre, pin_hash, rol) VALUES (?, ?, ?)')
        .run('Administrador', pinHash, 'admin');
    adminCreado = true;
}

// ─── Mesero inicial (solo si no hay ninguno) ────────────────
// El mesero tiene acceso LIMITADO (Mesas, Menú y pedir: reportes y
// configuración los rechaza el servidor). Se crea uno de fábrica para que
// el dueño pueda probar ese acceso sin tener que dar de alta a nadie; lo
// cambia y crea los demás desde Configuración → Seguridad.
const hayMesero = db.prepare("SELECT COUNT(*) AS c FROM usuarios WHERE rol = 'mesero'").get().c > 0;
let meseroCreado = false;
if (!hayMesero) {
    const pinMesero = String(env.DEFAULT_MESERO_PIN).trim();
    if (/^\d{4}$/.test(pinMesero)) {
        db.prepare('INSERT INTO usuarios (nombre, pin_hash, rol) VALUES (?, ?, ?)')
            .run('Mesero', bcrypt.hashSync(pinMesero, 10), 'mesero');
        meseroCreado = true;
    } else {
        console.warn(`[db] DEFAULT_MESERO_PIN inválido ("${pinMesero}"): no se creó mesero inicial`);
    }
}

module.exports = db;
module.exports._adminCreado = adminCreado;
module.exports._meseroCreado = meseroCreado;