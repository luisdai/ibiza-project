-- ============================================================
--  restaurante-app · backend · database/seed.sql
--  Datos iniciales (idempotente: solo inserta si no existen)
-- ============================================================

-- ─── Áreas ──────────────────────────────────────────────────
-- El orden de inserción fija el id: 1 = área del bar (mesas 7-10),
-- 2 = área de adentro (mesas 1-6), como usan las mesas de más abajo.
-- `posicion` es lo que manda en la pantalla de la tablet: primero
-- Interior (columna izquierda) y luego Jardín (derecha).
INSERT OR IGNORE INTO areas (nombre, posicion) VALUES
    ('Jardín',   2),   -- id 1 · mesas 7-10
    ('Interior', 1),   -- id 2 · mesas 1-6
    ('Barra',    3);   -- id 3 · taburetes B1-B6

-- ─── Mesas (Interior 1-4, Jardín 7-10, Barra B1-B6) ────────
-- El Interior tiene 4 mesas redondas; la barra son taburetes
-- individuales: cada uno es una cuenta aparte.
INSERT OR IGNORE INTO mesas (numero, area_id, capacidad, estado, activo) VALUES
    ('1',  2, 4, 'libre', 1),
    ('2',  2, 4, 'libre', 1),
    ('3',  2, 4, 'libre', 1),
    ('4',  2, 4, 'libre', 1),
    ('7',  1, 4, 'libre', 1),
    ('8',  1, 4, 'libre', 1),
    ('9',  1, 6, 'libre', 1),
    ('10', 1, 8, 'libre', 1),
    ('B1', 3, 1, 'libre', 1),
    ('B2', 3, 1, 'libre', 1),
    ('B3', 3, 1, 'libre', 1),
    ('B4', 3, 1, 'libre', 1),
    ('B5', 3, 1, 'libre', 1),
    ('B6', 3, 1, 'libre', 1);

-- Token QR único por mesa (se genera solo si falta)
UPDATE mesas SET token_qr = lower(hex(randomblob(16)))
WHERE token_qr IS NULL OR token_qr = '';

-- ─── Categorías ─────────────────────────────────────────────
-- La carta de cócteles va en tres grupos: de la casa, mojitos y clásicos.
-- Renombra categorías de catálogos anteriores (idempotente).
UPDATE categorias SET nombre = 'Cócteles clásicos' WHERE nombre IN ('Cócteles', 'Con Alcohol');
UPDATE categorias SET nombre = 'Bebidas'           WHERE nombre = 'Coca-Cola y Aguas';

INSERT OR IGNORE INTO categorias (nombre, impresora, posicion) VALUES
    ('Cócteles de la casa', 'bar',      1),
    ('Mojitos',             'bar',      2),
    ('Cócteles clásicos',   'bar',      3),
    ('Bebidas',             'bar',      4),
    ('Parrillas',           'parrilla', 5);

-- Orden de los chips en la tablet / web QR (idempotente en bases ya sembradas).
UPDATE categorias SET posicion = 1 WHERE nombre = 'Cócteles de la casa';
UPDATE categorias SET posicion = 2 WHERE nombre = 'Mojitos';
UPDATE categorias SET posicion = 3 WHERE nombre = 'Cócteles clásicos';
UPDATE categorias SET posicion = 4 WHERE nombre = 'Bebidas';
UPDATE categorias SET posicion = 5 WHERE nombre = 'Parrillas';

-- ─── Productos (precio base en USD; `imagen` = ruta servida por /uploads) ──
-- Cócteles: imágenes locales copiadas a backend/uploads/cocteles/.
INSERT OR IGNORE INTO productos (categoria_id, nombre, descripcion, precio_usd, imagen)
SELECT c.id, p.nombre, p.descripcion, p.precio_usd, p.imagen
FROM (
    SELECT 'Mojitos' AS cat, 'Mojito' AS nombre, 'Ron, hierbabuena, limón y soda' AS descripcion, 6.00 AS precio_usd, '/uploads/cocteles/mojito-limon.jpg' AS imagen
    UNION ALL SELECT 'Cócteles clásicos', 'Piña Colada', 'Ron, crema de coco y piña', 6.50, '/uploads/cocteles/pina-colada.jpg'
    UNION ALL SELECT 'Cócteles clásicos', 'Margarita', 'Tequila, triple sec y limón, sal al borde', 7.00, '/uploads/cocteles/margarita.jpg'
    UNION ALL SELECT 'Cócteles clásicos', 'Caipirinha', 'Cachaza, limón y azúcar', 6.50, '/uploads/cocteles/caipirinha.jpg'
    UNION ALL SELECT 'Cócteles de la casa', 'Blue Océan', 'Tequila, agua de coco y limón', 7.00, '/uploads/cocteles/blue-ocean.jpg'
    UNION ALL SELECT 'Cócteles de la casa', 'Beso de Ángel', 'Leche de coco, ron de coco y limón', 7.00, '/uploads/cocteles/beso-de-angel.jpg'
    UNION ALL SELECT 'Cócteles de la casa', 'Ibiza Black Flame', 'Licor de café, crema de ponche y topping de crema chantilly', 7.50, '/uploads/cocteles/ibiza-black-flame.jpg'
    UNION ALL SELECT 'Mojitos', 'Mojito de Fresa', 'Hierbabuena, fresa y limón', 6.00, '/uploads/cocteles/mojito-fresa.jpg'
    UNION ALL SELECT 'Mojitos', 'Mojito Maracuyá', 'Hierbabuena, maracuyá y limón', 6.00, '/uploads/cocteles/mojito-maracuya.jpg'
    UNION ALL SELECT 'Mojitos', 'Mojito de Limón', 'Hierbabuena y limón', 6.00, '/uploads/cocteles/mojito-limon.jpg'
    -- Bebidas: ilustraciones propias en backend/uploads/bebidas/
    UNION ALL SELECT 'Bebidas', 'Agua Mineral', 'Botella 500 ml', 1.00, '/uploads/bebidas/agua-mineral.png'
    UNION ALL SELECT 'Bebidas', 'Coca-Cola 350ml (Lata)', 'Lata bien fría', 1.50, '/uploads/bebidas/coca-cola-lata.png'
    UNION ALL SELECT 'Bebidas', 'Coca-Cola (Botella)', 'Botella 1,25 L', 2.50, '/uploads/bebidas/coca-cola-125l.png'
    UNION ALL SELECT 'Bebidas', 'Coca-Cola 2L (Botella)', 'Botella 2 L', 3.50, '/uploads/bebidas/coca-cola-2l.png'
    UNION ALL SELECT 'Bebidas', 'Cerveza Solera Azul (Lata)', 'Lata 355 ml', 2.50, '/uploads/bebidas/cerveza-solera-azul.png'
    UNION ALL SELECT 'Bebidas', 'Cerveza Solera Verde (Lata)', 'Lata 355 ml', 2.50, '/uploads/bebidas/cerveza-solera-verde.png'
    UNION ALL SELECT 'Bebidas', 'Cerveza Polar Negra (Botella)', 'Botella 330 ml', 3.00, '/uploads/bebidas/cerveza-polar-negra.png'
    UNION ALL SELECT 'Bebidas', 'Cerveza Polar Light (Botella)', 'Botella 330 ml', 3.00, '/uploads/bebidas/cerveza-polar-light.png'
    UNION ALL SELECT 'Bebidas', 'Malta Pequeña (Lata)', 'Lata 250 ml', 1.50, '/uploads/bebidas/malta-pequena.png'
    UNION ALL SELECT 'Bebidas', 'Caroreña (Lata)', 'Ron Caroreña en lata, 355 ml', 3.00, '/uploads/bebidas/carorena-lata.png'
    UNION ALL SELECT 'Bebidas', 'Sodas Saborizadas (Lata)', 'Fresa, uva o limón', 1.50, '/uploads/bebidas/sodas-saborizadas.png'
    UNION ALL SELECT 'Parrillas', 'Parrilla Mixta', 'Res, cerdo y pollo', 12.00, NULL
    UNION ALL SELECT 'Parrillas', 'Chuleta Ahumada', 'Con guarnición', 10.00, NULL
    UNION ALL SELECT 'Parrillas', 'Costillas BBQ', 'Media orden', 11.00, NULL
    UNION ALL SELECT 'Parrillas', 'Pollo a la Brasa', 'Cuarto de pollo', 8.50, NULL
    UNION ALL SELECT 'Parrillas', 'Chorizo Criollo', 'Con yuca y salsa', 6.00, NULL
    UNION ALL SELECT 'Parrillas', 'Arepa Parrillera', 'Carne o pollo', 5.50, NULL
    -- ── Cócteles de la casa ──────────────────────────────────
    UNION ALL SELECT 'Cócteles de la casa', 'Dragón Paradise', 'Pitaya, cereza, maracuyá y vodka', 7.50, '/uploads/cocteles/dragon-paradise.png'
    UNION ALL SELECT 'Cócteles de la casa', 'Sun Kiss', 'Agua tónica, tequila y maracuyá', 6.50, '/uploads/cocteles/sun-kiss.png'
    UNION ALL SELECT 'Cócteles de la casa', 'Bob Marley', 'Granadina, piña, blue curacao y ron de coco', 7.00, '/uploads/cocteles/bob-marley.png'
    UNION ALL SELECT 'Cócteles de la casa', 'Margarita Ibiza', 'Licor de naranja, tequila y limón', 7.00, '/uploads/cocteles/margarita-ibiza.png'
    UNION ALL SELECT 'Cócteles de la casa', 'Ibiza Tropical', 'Infusión de jugos cítricos: maracuyá, piña, limón, vodka y agua tónica de toronja', 7.50, '/uploads/cocteles/ibiza-tropical.png'
    -- ── Cócteles clásicos ────────────────────────────────────
    UNION ALL SELECT 'Cócteles clásicos', 'Cuba Libre', 'Ron, Coca-Cola y limón', 6.00, '/uploads/cocteles/cuba-libre.png'
    UNION ALL SELECT 'Cócteles clásicos', 'Tequila Sunrise', 'Granadina, jugo de naranja y tequila', 6.50, '/uploads/cocteles/tequila-sunrise.png'
    UNION ALL SELECT 'Cócteles clásicos', 'Margarita Naranja', 'Tequila, naranja, limón y licor de naranja', 7.00, '/uploads/cocteles/margarita-naranja.png'
    UNION ALL SELECT 'Cócteles clásicos', 'Margarita Maracuyá', 'Tequila, maracuyá y licor de naranja', 7.00, '/uploads/cocteles/margarita-maracuya.png'
    UNION ALL SELECT 'Cócteles clásicos', 'Margarita Fresa', 'Tequila, fresa y licor de naranja', 7.00, '/uploads/cocteles/margarita-fresa.png'
) p
JOIN categorias c ON c.nombre = p.cat
WHERE NOT EXISTS (
    SELECT 1 FROM productos WHERE productos.nombre = p.nombre
);

-- El Mojito clásico pertenece al grupo de mojitos (idempotente).
UPDATE productos
SET categoria_id = (SELECT id FROM categorias WHERE nombre = 'Mojitos')
WHERE nombre = 'Mojito'
  AND categoria_id <> (SELECT id FROM categorias WHERE nombre = 'Mojitos');


-- ─── Tasas de cambio del día (USD base; el admin las actualiza) ─
-- Valor de ejemplo: 1 USD = 4000 COP = 36.5 VES
-- La fecha debe ser la LOCAL: el resto de la app guarda fechas con
-- datetime('now','localtime') y compara contra la fecha local de JS.
-- Con date('now') (UTC) la tasa del día quedaba "en el futuro" durante
-- la tarde/noche local y el sistema no la veía como la tasa de hoy.
INSERT OR IGNORE INTO tasas_cambio (moneda, tasa, fecha) VALUES
    ('USD', 1.0,   date('now','localtime')),
    ('COP', 4000,  date('now','localtime')),
    ('VES', 36.5,  date('now','localtime'));