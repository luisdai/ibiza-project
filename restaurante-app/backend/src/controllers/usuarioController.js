// ============================================================
//  controllers/usuarioController.js — personal del restaurante
//
//  Todo esto es SÓLO para el administrador (requireRol('admin') en las
//  rutas). Sirve para dar de alta meseros y asignarles su PIN desde
//  Configuración → Seguridad, sin consola ni scripts.
//
//  El PIN del administrador NO se cambia por aquí: vive en la clave
//  global del sistema y tiene su propio endpoint (POST /auth/clave), que
//  además exige el PIN actual. Tener dos caminos para la misma llave
//  dejaría el .env y la base de datos contradiciéndose.
//
//  Un mesero queda con acceso LIMITADO: su sesión sirve para Mesas, Menú
//  y pedir. Reportes, Configuración, tasas y catálogo se lo rechaza el
//  propio servidor (requireRol('admin')), no sólo la interfaz.
// ============================================================
const bcrypt = require('bcryptjs');

const userModel = require('../models/userModel');
const { ApiError } = require('../middlewares/errorHandler');

const PIN_REGEX = /^\d{4}$/;
const PIN_MSJ = 'El PIN debe tener 4 dígitos';
const ROLES = ['admin', 'mesero'];

// GET /api/v1/usuarios
function listar(req, res) {
    return res.json({ ok: true, usuarios: userModel.listarTodos() });
}

// POST /api/v1/usuarios  { nombre, pin, rol? }
function crear(req, res) {
    const nombre = String(req.body?.nombre ?? '').trim();
    const pin = String(req.body?.pin ?? '').trim();
    const rol = String(req.body?.rol ?? 'mesero').trim();

    if (nombre.length < 2 || nombre.length > 40) {
        throw ApiError.badRequest('El nombre debe tener entre 2 y 40 caracteres');
    }
    if (!PIN_REGEX.test(pin)) throw ApiError.badRequest(PIN_MSJ);
    if (!ROLES.includes(rol)) throw ApiError.badRequest(`Rol inválido. Válidos: ${ROLES.join(', ')}`);

    if (userModel.findByNombre(nombre)) {
        throw ApiError.badRequest(`Ya existe un usuario llamado «${nombre}»`);
    }

    // Dos personas no pueden compartir PIN: con PINes repetidos, el login
    // no puede saber quién entró y el reporte de quién atendió una mesa
    // dejaría de ser fiable.
    if (yaUsadoPorOtro(pin, null)) {
        throw ApiError.badRequest('Ese PIN ya lo usa otro usuario. Elige otro.');
    }

    const usuario = userModel.crear({ nombre, pinHash: bcrypt.hashSync(pin, 10), rol });
    return res.status(201).json({ ok: true, usuario: userModel.publico(usuario) });
}

// PUT /api/v1/usuarios/:id/pin  { pin }
function asignarPin(req, res) {
    const usuario = buscar(req.params.id);
    const pin = String(req.body?.pin ?? '').trim();

    if (!PIN_REGEX.test(pin)) throw ApiError.badRequest(PIN_MSJ);
    if (usuario.rol === 'admin') {
        throw ApiError.badRequest(
            'El PIN del administrador se cambia en Configuración → Seguridad (o con POST /auth/clave)'
        );
    }
    if (yaUsadoPorOtro(pin, usuario.id)) {
        throw ApiError.badRequest('Ese PIN ya lo usa otro usuario. Elige otro.');
    }

    userModel.actualizarPin(usuario.id, bcrypt.hashSync(pin, 10));
    return res.json({ ok: true, usuario: userModel.publico(usuario) });
}

// PUT /api/v1/usuarios/:id/activo  { activo }
// Un mesero que sale del local se DESACTIVA (no se borra): así su PIN deja
// de servir pero sus cuentas y cobros siguen en el historial.
function cambiarActivo(req, res) {
    const usuario = buscar(req.params.id);
    const activo = req.body?.activo === true || req.body?.activo === 1;

    if (usuario.rol === 'admin') {
        const adminsActivos = userModel.findByRol('admin').filter((u) => u.id !== usuario.id);
        if (!activo && adminsActivos.length === 0) {
            throw ApiError.badRequest('No puedes desactivar al único administrador');
        }
    }

    userModel.setActivo(usuario.id, activo ? 1 : 0);
    return res.json({ ok: true, usuario: userModel.publico({ ...usuario, activo: activo ? 1 : 0 }) });
}

// ─── Ayudas ──────────────────────────────────────────────────
function buscar(valor) {
    const id = Number(valor);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('ID inválido');
    const usuario = userModel.findById(id);
    if (!usuario) throw ApiError.notFound('Usuario no encontrado');
    return usuario;
}

// ¿Otro usuario ya tiene ese PIN? Compara contra los PINes de la BD (bcrypt).
// `exceptoId` deja fuera al usuario que se está editando.
function yaUsadoPorOtro(pin, exceptoId) {
    for (const u of userModel.listarTodos()) {
        if (exceptoId && u.id === exceptoId) continue;
        const completo = userModel.findById(u.id);
        if (completo && bcrypt.compareSync(pin, completo.pin_hash)) return true;
    }
    return false;
}

module.exports = { listar, crear, asignarPin, cambiarActivo };
