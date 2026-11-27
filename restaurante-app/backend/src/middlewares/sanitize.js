// ============================================================
//  middlewares/sanitize.js — limpieza básica del cuerpo
//  La protección principal contra inyección SQL son las
//  consultas preparadas (better-sqlite3) en los models.
// ============================================================

function sanitizeBody(req, res, next) {
    const body = req.body;
    if (body && typeof body === 'object') {
        for (const key of Object.keys(body)) {
            const value = body[key];
            if (typeof value === 'string') {
                // elimina bytes nulos y espacios sobrantes
                body[key] = value.replace(/\0/g, '').trim();
            }
        }
    }
    next();
}

module.exports = { sanitizeBody };