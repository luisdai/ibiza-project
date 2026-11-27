// ============================================================
//  models/userModel.js
// ============================================================
const db = require('../config/db');
const env = require('../config/env');
const { fechaHoraLocal: aFormatoSQLite } = require('../utils/fecha');

// Statements preparados
const stmts = {
    activos: db.prepare(
        'SELECT id, nombre, rol, activo, intentos_fallidos, bloqueado_hasta, pin_hash FROM usuarios WHERE activo = 1 ORDER BY id'
    ),
    porId: db.prepare('SELECT * FROM usuarios WHERE id = ?'),
    porNombre: db.prepare('SELECT * FROM usuarios WHERE nombre = ?'),
    porRol: db.prepare('SELECT * FROM usuarios WHERE rol = ? AND activo = 1'),
    crear: db.prepare('INSERT INTO usuarios (nombre, pin_hash, rol) VALUES (?, ?, ?)'),
    actualizarPin: db.prepare('UPDATE usuarios SET pin_hash = ? WHERE id = ?'),
    setFallos: db.prepare('UPDATE usuarios SET intentos_fallidos = ?, bloqueado_hasta = ? WHERE id = ?'),
    setActivo: db.prepare('UPDATE usuarios SET activo = ? WHERE id = ?'),
    // Incluye inactivos: el admin necesita ver a TODO su personal para
    // reactivarlo (Configuración → Seguridad).
    todos: db.prepare(
        'SELECT id, nombre, rol, activo, creado_en FROM usuarios ORDER BY rol, id'
    ),
};

function listarActivos() {
    return stmts.activos.all();
}

// Todos los usuarios (activos e inactivos) para el panel de administración.
function listarTodos() {
    return stmts.todos.all();
}

function findById(id) {
    return stmts.porId.get(id) || null;
}

function findByNombre(nombre) {
    return stmts.porNombre.get(nombre) || null;
}

// Nuevo: Buscar todos los usuarios por un rol específico ('admin' o 'mesero')
function findByRol(rol) {
    return stmts.porRol.all(rol);
}

// Nuevo: Obtener el usuario Administrador principal
function obtenerAdmin() {
    return db.prepare("SELECT * FROM usuarios WHERE rol = 'admin' AND activo = 1 LIMIT 1").get() || null;
}

function crear({ nombre, pinHash, rol = 'mesero' }) {
    const r = stmts.crear.run(nombre, pinHash, rol);
    return findById(r.lastInsertRowid);
}

function actualizarPin(id, pinHash) {
    stmts.actualizarPin.run(pinHash, id);
}

function estaBloqueado(usuario) {
    if (!usuario || !usuario.bloqueado_hasta) return false;
    const hasta = new Date(usuario.bloqueado_hasta.replace(' ', 'T'));
    return hasta.getTime() > Date.now();
}

function registrarIntentoFallido(id) {
    const usuario = findById(id);
    if (!usuario) return null;

    const nuevos = usuario.intentos_fallidos + 1;
    const bloqueado = nuevos >= env.MAX_INTENTOS;
    const hasta = bloqueado
        ? aFormatoSQLite(new Date(Date.now() + env.BLOQUEO_MINUTOS * 60_000))
        : null;

    stmts.setFallos.run(nuevos, hasta, id);
    return { intentos_fallidos: nuevos, bloqueado };
}

function registrarIntentoExitoso(id) {
    stmts.setFallos.run(0, null, id);
}

function setActivo(id, activo = 1) {
    stmts.setActivo.run(activo ? 1 : 0, id);
}

function publico(usuario) {
    return {
        id: usuario.id,
        nombre: usuario.nombre,
        rol: usuario.rol,
        activo: usuario.activo,
    };
}

module.exports = {
    listarActivos,
    listarTodos,
    findById,
    findByNombre,
    findByRol,
    obtenerAdmin,
    crear,
    actualizarPin,
    estaBloqueado,
    registrarIntentoFallido,
    registrarIntentoExitoso,
    setActivo,
    publico,
};