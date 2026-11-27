// ============================================================
//  reset_mesas.js — Resetear todas las mesas a estado "libre"
//  Ejecutar: node reset_mesas.js
// ============================================================
const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, 'database', 'restaurante.db');
const db = new Database(dbPath);

try {
    console.log('Conectado a la base de datos...');
    
    // Primero, cancelar/cerrar todas las órdenes abiertas
    const cancelarOrdenes = db.prepare(`
        UPDATE ordenes SET estado = 'cancelada', cerrado_en = datetime('now','localtime')
        WHERE estado = 'abierta'
    `);
    const ordenesCanceladas = cancelarOrdenes.run();
    console.log(`Órdenes canceladas: ${ordenesCanceladas.changes}`);
    
    // Resetear todas las mesas a estado libre
    const resetMesas = db.prepare(`
        UPDATE mesas SET estado = 'libre'
    `);
    const mesasReseteadas = resetMesas.run();
    console.log(`Mesas reseteadas: ${mesasReseteadas.changes}`);
    
    // Verificar resultado
    const mesas = db.prepare('SELECT numero, estado FROM mesas ORDER BY numero').all();
    console.log('\nEstado actual de las mesas:');
    mesas.forEach(m => console.log(`  Mesa ${m.numero}: ${m.estado}`));
    
    console.log('\n✅ ¡Listo! Todas las mesas están en estado "libre"');
} catch (error) {
    console.error('Error:', error.message);
} finally {
    db.close();
}
