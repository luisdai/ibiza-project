// ============================================================
//  middlewares/authJWT.js — verificación de token y roles
// ============================================================
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const userModel = require('../models/userModel');
const { ApiError } = require('./errorHandler');

function authJWT(req, res, next) {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
        return next(ApiError.unauthorized('Token no proporcionado'));
    }

    try {
        const payload = jwt.verify(token, JWT_SECRET);
        const user = userModel.findById(payload.sub);

        if (!user || user.activo !== 1) {
            return next(ApiError.unauthorized('Usuario inválido o desactivado'));
        }

        req.user = user;
        return next();
    } catch (err) {
        return next(ApiError.unauthorized('Token inválido o expirado'));
    }
}

// Guard de roles: requireRol('admin') o requireRol('admin', 'mesero')
function requireRol(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.rol)) {
            return next(ApiError.forbidden('No tienes permisos para esta acción'));
        }
        return next();
    };
}

// Guard de acciones sensibles (cancelar/modificar una cuenta): pasa si el
// usuario es administrador o si trae una autorización de supervisor.
// La emite POST /auth/autorizacion cuando un admin teclea su PIN, dura
// unos minutos y se manda en el header `X-Autorizacion`. Así el mesero
// puede hacer la acción puntual sin tener permisos de admin.
function autorizacionAdmin(req, res, next) {
    if (req.user?.rol === 'admin') return next();

    const token = req.headers['x-autorizacion'];
    if (!token) {
        return next(ApiError.forbidden('Necesitas el PIN del administrador para esta acción'));
    }

    try {
        const payload = jwt.verify(token, JWT_SECRET);
        if (payload.scope !== 'autorizacion') {
            return next(ApiError.forbidden('Autorización inválida'));
        }
        req.autorizadoPor = payload.admin_id;
        return next();
    } catch {
        return next(ApiError.forbidden('La autorización expiró o no es válida'));
    }
}

module.exports = { authJWT, requireRol, autorizacionAdmin };