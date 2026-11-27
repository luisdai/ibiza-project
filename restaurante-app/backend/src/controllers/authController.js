// ============================================================
//  controllers/authController.js — autenticación por PIN
//  - PIN de 4 dígitos exactos, verificado con bcrypt
//  - Anti fuerza bruta: capa por IP (middleware + service)
//    y capa por usuario (persistida en BD, opcional vía usuario_id)
//  - `POST /auth/autorizacion`: un mesero pide el PIN del administrador
//    para una acción sensible (modificar/cancelar una cuenta). Devuelve
//    una autorización de vida corta, no el PIN ni una sesión de admin.
// ============================================================
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const env = require('../config/env');
const userModel = require('../models/userModel');
const attempts = require('../services/loginAttempts');
const { guardarVariable } = require('../services/archivoEnv');
const { ApiError } = require('../middlewares/errorHandler');

const PIN_REGEX = /^\d{4}$/;
const PIN_MSJ = 'El PIN debe tener 4 dígitos';

// Minutos que dura una autorización de supervisor (cancelar una cuenta)
const AUTORIZACION_MINUTOS = 2;

// ─── Clave global del administrador ─────────────────────────
// Es el PIN del DUEÑO: entra siempre como administrador (Configuración,
// Reportes, tasas, catálogo). Vive en APP_PASSWORD (o ADMIN_PIN como alias)
// del .env del cliente y el admin puede cambiarla desde Configuración.
//
// Los MESEROS ya NO entran con esta clave: cada uno tiene su propio PIN en
// la base de datos (usuarios con rol 'mesero') y su sesión sólo alcanza
// Mesas, Menú y pedir. Ambos caminos conviven: primero se prueba la clave
// global y, si no coincide, los PINes de la BD.
//
// Se lee en cada petición (no una vez al cargar el módulo) porque el admin
// la puede cambiar con la aplicación en marcha: congelarla en una constante
// dejaría el PIN nuevo sin efecto hasta reiniciar el servicio.
const claveGlobal = () => String(env.APP_PASSWORD || '').trim();
const hayClaveGlobal = () => claveGlobal().length > 0;

// Usuario con el que se firma la sesión al entrar con la clave global: el
// administrador (o, si la BD aún no lo tiene, el primer usuario activo).
function usuarioDeClaveGlobal() {
    return userModel.obtenerAdmin() || userModel.listarActivos()[0] || null;
}

// ─── POST /api/v1/auth/pin  { pin, usuario_id? } ────────────
function login(req, res, next) {
    try {
        const pin = String(req.body?.pin ?? '').trim();
        const usuarioId = req.body?.usuario_id ? Number(req.body.usuario_id) : null;
        const ip = req.ip;

        if (!PIN_REGEX.test(pin)) {
            throw ApiError.badRequest(PIN_MSJ);
        }

        // 1) Clave global del sistema (APP_PASSWORD / ADMIN_PIN): la llave
        //    del local, válida tanto para el rol admin como para el mesero.
        // 2) Si no coincide (o no hay clave global), los PINes de la BD.
        // bcrypt.compareSync es síncrono; la tabla es pequeña (staff local).
        let usuario = null;
        let viaClaveGlobal = false;
        if (hayClaveGlobal() && pin === claveGlobal()) {
            usuario = usuarioDeClaveGlobal();
            viaClaveGlobal = true;
        }
        if (!usuario) {
            for (const u of userModel.listarActivos()) {
                if (bcrypt.compareSync(pin, u.pin_hash)) {
                    usuario = u;
                    break;
                }
            }
        }

        // ── PIN incorrecto ──
        if (!usuario) {
            attempts.registrarFallo(ip);                          // bloqueo por IP (15 min tras 4 fallos)
            if (usuarioId) userModel.registrarIntentoFallido(usuarioId); // bloqueo por usuario (opcional)
            throw ApiError.unauthorized('PIN incorrecto');
        }

        // ── Usuario con bloqueo vigente (persistido en BD) ──
        // La clave global no se bloquea: es la llave del dueño del local y
        // bloquearla dejaría el restaurante sin poder entrar. Los intentos
        // fallidos por IP los sigue contando el middleware bruteForce.
        if (!viaClaveGlobal && userModel.estaBloqueado(usuario)) {
            throw ApiError.locked('Usuario bloqueado temporalmente por intentos fallidos');
        }

        // ── Éxito: limpia contadores y firma JWT ──
        attempts.limpiar(ip);
        userModel.registrarIntentoExitoso(usuario.id);

        const token = jwt.sign(
            { sub: String(usuario.id), rol: usuario.rol },
            env.JWT_SECRET,
            { expiresIn: env.JWT_EXPIRES_IN }
        );

        return res.json({
            ok: true,
            token,
            expira_en: env.JWT_EXPIRES_IN,
            usuario: userModel.publico(usuario),
        });
    } catch (err) {
        return next(err);
    }
}

// ─── GET /api/v1/auth/me ────────────────────────────────────
function me(req, res) {
    return res.json({ ok: true, usuario: userModel.publico(req.user) });
}

// ─── POST /api/v1/auth/autorizacion  { pin } ────────────────
// El mesero pide al administrador su PIN para "modificar la orden"
// (cancelar una cuenta). Si el PIN es de un admin se devuelve un token
// de autorización de vida corta que se manda en el header X-Autorizacion.
// Nunca se devuelve el PIN ni se cambia la sesión del mesero.
function autorizar(req, res, next) {
    try {
        const pin = String(req.body?.pin ?? '').trim();
        if (!PIN_REGEX.test(pin)) throw ApiError.badRequest(PIN_MSJ);

        // Vale tanto el PIN de un administrador de la BD como la clave global
        // del sistema (.env): es la misma llave que abre la sesión.
        const admin = hayClaveGlobal() && pin === claveGlobal()
            ? usuarioDeClaveGlobal()
            : userModel.listarActivos().find(
                (u) => u.rol === 'admin' && bcrypt.compareSync(pin, u.pin_hash)
            );

        if (!admin) {
            // Se cuenta como intento fallido: sin límite, un PIN de 4
            // dígitos se adivina en minutos.
            attempts.registrarFallo(req.ip);
            throw ApiError.forbidden('PIN de administrador incorrecto');
        }

        if (userModel.estaBloqueado(admin)) {
            throw ApiError.locked('El administrador está bloqueado temporalmente');
        }

        attempts.limpiar(req.ip);

        const autorizacion = jwt.sign(
            { scope: 'autorizacion', admin_id: String(admin.id) },
            env.JWT_SECRET,
            { expiresIn: `${AUTORIZACION_MINUTOS}m` }
        );

        return res.json({
            ok: true,
            autorizacion,
            valida_minutos: AUTORIZACION_MINUTOS,
            admin: userModel.publico(admin),
        });
    } catch (err) {
        return next(err);
    }
}

// ─── POST /api/v1/auth/clave  { pin_actual, pin_nuevo } ─────
// Cambia el PIN del ADMINISTRADOR (la clave global del sistema) desde
// Configuración → Seguridad. Exige el PIN actual: una tablet con sesión
// abierta y sin vigilancia no debe poder dejar al dueño fuera.
//
// Se guarda en TRES sitios, y los tres importan:
//   1. env.APP_PASSWORD (en memoria) → el login lo acepta al instante,
//      sin reiniciar el servicio.
//   2. El .env del cliente → sobrevive al reinicio del servidor.
//   3. El usuario admin de la BD → sigue valiendo si alguien borra el .env
//      (y así el PIN viejo de la BD tampoco queda como puerta trasera).
function cambiarClaveAdmin(req, res, next) {
    try {
        const actual = String(req.body?.pin_actual ?? '').trim();
        const nuevo = String(req.body?.pin_nuevo ?? '').trim();

        if (!PIN_REGEX.test(nuevo)) throw ApiError.badRequest('El PIN nuevo debe tener 4 dígitos');
        if (nuevo === actual) {
            throw ApiError.badRequest('El PIN nuevo debe ser distinto del actual');
        }

        const admin = userModel.obtenerAdmin();
        const valeGlobal = hayClaveGlobal() && actual === claveGlobal();
        const valeBd = admin ? bcrypt.compareSync(actual, admin.pin_hash) : false;

        if (!valeGlobal && !valeBd) {
            // Cuenta como intento fallido: sin esto, una sesión robada
            // tendría intentos ilimitados para adivinar el PIN actual.
            attempts.registrarFallo(req.ip);
            throw ApiError.forbidden('El PIN actual no es correcto');
        }

        const hash = bcrypt.hashSync(nuevo, 10);
        if (admin) userModel.actualizarPin(admin.id, hash);

        guardarVariable('APP_PASSWORD', nuevo);
        // DEFAULT_ADMIN_PIN sólo se usa al crear la BD por primera vez: se
        // alinea para que un reinstale no resucite el PIN viejo.
        guardarVariable('DEFAULT_ADMIN_PIN', nuevo);
        env.APP_PASSWORD = nuevo;

        attempts.limpiar(req.ip);
        return res.json({ ok: true, mensaje: 'PIN del administrador actualizado' });
    } catch (err) {
        return next(err);
    }
}

module.exports = { login, me, autorizar, cambiarClaveAdmin, PIN_MSJ };