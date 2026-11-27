-- ============================================================
--  reset_mesas.sql — Resetear todas las mesas a estado "libre"
--  Ejecutar: sqlite3 restaurante.db < reset_mesas.sql
-- ============================================================

-- Primero, cancelar/cerrar todas las órdenes abiertas
UPDATE ordenes SET estado = 'cancelada', cerrado_en = datetime('now','localtime')
WHERE estado = 'abierta';

-- Resetear todas las mesas a estado libre
UPDATE mesas SET estado = 'libre';

-- Verificar resultado
SELECT numero, estado FROM mesas ORDER BY numero;
