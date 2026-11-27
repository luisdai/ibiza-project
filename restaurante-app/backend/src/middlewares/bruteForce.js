// ============================================================
//  middlewares/bruteForce.js — bloquea la petición si el IP
//  está en período de bloqueo por intentos fallidos.
// ============================================================
const attempts = require('../services/loginAttempts');
const { ApiError } = require('./errorHandler');

function bruteForce(req, res, next) {
    const estado = attempts.estado(req.ip);

    if (estado.bloqueado) {
        const segundos = Math.max(1, Math.ceil((estado.hasta - Date.now()) / 1000));
        const minutos = Math.ceil(segundos / 60);
        return next(ApiError.tooManyRequests(
            `Demasiados intentos fallidos. Intenta de nuevo en ${minutos} min.`,
            segundos
        ));
    }
    return next();
}

module.exports = { bruteForce };