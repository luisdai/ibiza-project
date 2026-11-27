// ============================================================
//  middlewares/errorHandler.js — errores estandarizados
//  Todo error NO esperado (500) queda en <LOGS_DIR>/error.log con la
//  ruta, el método y la traza: en la laptop del cliente eso es
//  C:\ProgramData\IbiziServer\logs\error.log.
// ============================================================
const { registrarError, formatearError } = require('../services/logger');

class ApiError extends Error {
    constructor(status, message, code = 'ERROR', extra = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.extra = extra;
        this.retryAfter = null;
    }

    static badRequest(message) {
        return new ApiError(400, message, 'BAD_REQUEST');
    }

    static unauthorized(message = 'No autorizado') {
        return new ApiError(401, message, 'UNAUTHORIZED');
    }

    static forbidden(message = 'Acceso denegado') {
        return new ApiError(403, message, 'FORBIDDEN');
    }

    static notFound(message = 'No encontrado') {
        return new ApiError(404, message, 'NOT_FOUND');
    }

    static locked(message = 'Cuenta bloqueada temporalmente') {
        return new ApiError(423, message, 'ACCOUNT_LOCKED');
    }

    static tooManyRequests(message, retryAfterSegundos = 60) {
        const err = new ApiError(429, message, 'RATE_LIMITED');
        err.retryAfter = retryAfterSegundos;
        return err;
    }
}

function notFoundHandler(req, res) {
    res.status(404).json({
        ok: false,
        error: {
            code: 'NOT_FOUND',
            message: `Ruta ${req.method} ${req.originalUrl} no encontrada`,
        },
    });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
    if (err instanceof ApiError) {
        if (err.retryAfter) {
            res.set('Retry-After', String(err.retryAfter));
        }
        return res.status(err.status).json({
            ok: false,
            error: { code: err.code, message: err.message, ...err.extra },
        });
    }

    // Errores de sintaxis JSON (los manda el cliente: no ensucian el log
    // de errores, pero sí se registran para poder depurar un payload roto).
    if (err.type === 'entity.parse.failed') {
        registrarError(
            'http:400',
            `${req.method} ${req.originalUrl} → JSON inválido: ${err.message}`
        );
        return res.status(400).json({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'JSON inválido en el cuerpo de la petición' },
        });
    }

    // better-sqlite3 / otros errores inesperados
    registrarError(
        'http:500',
        `${req.method} ${req.originalUrl} → ${formatearError(err)}`
    );
    res.status(500).json({
        ok: false,
        error: { code: 'INTERNAL', message: 'Error interno del servidor' },
    });
}

module.exports = { ApiError, notFoundHandler, errorHandler };