// ============================================================
//  scripts/seed.js — recarga datos iniciales (idempotente)
// ============================================================
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs'); // Usamos bcryptjs igual que authController.js
const env = require('../config/env');
const db = require('../config/db');

// 1) Migración de catálogo
db.exec(`
    UPDATE categorias SET nombre = 'Cócteles clásicos' WHERE nombre IN ('Cócteles', 'Con Alcohol');
    UPDATE categorias SET nombre = 'Bebidas'           WHERE nombre = 'Coca-Cola y Aguas';
    DELETE FROM productos
    WHERE categoria_id IN (
        SELECT id FROM categorias
        WHERE nombre IN ('Cócteles', 'Cócteles clásicos', 'Cócteles de la casa', 'Mojitos', 'Bebidas')
    );
`);

// 2) Re-aplica el seed base
db.exec(
    fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'seed.sql'), 'utf8')
);

// 3) Hashear PINs con bcryptjs para que coincida con authController.js
function hashPin(pin) {
    return bcrypt.hashSync(String(pin), 10);
}

const adminPin = process.env.DEFAULT_ADMIN_PIN || '8888';
const meseroPin = process.env.DEFAULT_MESERO_PIN || '1234';

const adminHash = hashPin(adminPin);
const meseroHash = hashPin(meseroPin);

// Limpiar la tabla de usuarios y restablecer contadores de bloqueo
db.exec('DELETE FROM usuarios;');

const stmtInsert = db.prepare(`
    INSERT INTO usuarios (id, nombre, pin_hash, rol, activo, intentos_fallidos, bloqueado_hasta)
    VALUES (?, ?, ?, ?, 1, 0, NULL)
`);

stmtInsert.run(1, 'Administrador', adminHash, 'admin');
stmtInsert.run(2, 'Mesero Principal', meseroHash, 'mesero');

const areas = db.prepare('SELECT COUNT(*) AS c FROM areas').get().c;
const mesas = db.prepare('SELECT COUNT(*) AS c FROM mesas').get().c;
const categorias = db.prepare('SELECT COUNT(*) AS c FROM categorias').get().c;
const productos = db.prepare('SELECT COUNT(*) AS c FROM productos').get().c;
const tasas = db.prepare('SELECT COUNT(*) AS c FROM tasas_cambio').get().c;
const usuarios = db.prepare('SELECT COUNT(*) AS c FROM usuarios').get().c;

console.log('──────────────────────────────────────────────');
console.log('  Estado de la base de datos (restaurante.db)');
console.log('──────────────────────────────────────────────');
console.log(`  areas:      ${areas}`);
console.log(`  mesas:      ${mesas}`);
console.log(`  categorias: ${categorias}`);
console.log(`  productos:  ${productos}`);
console.log(`  tasas:      ${tasas}`);
console.log(`  usuarios:   ${usuarios}`);
console.log(`  🔑 Admin PIN:  ${adminPin}`);
console.log(`  🔑 Mesero PIN: ${meseroPin}`);
console.log('──────────────────────────────────────────────');
console.log('  ✓ Base de datos sembrada con hashes Bcrypt correctamente');