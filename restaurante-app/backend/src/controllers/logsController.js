// ============================================================
//  controllers/logsController.js — reporte de errores del cliente
//
//  La tablet (APK) imprime la factura con su impresora Bluetooth: ese
//  flujo NO pasa por el backend, así que si falla no habría forma de
//  verlo en la laptop. Con `POST /api/v1/logs/cliente` la app envía el
//  error y el servidor lo escribe en el MISMO archivo que todo lo demás:
//      C:\ProgramData\IbiziServer\logs\error.log
//
//  Endpoint público a propósito: en el restaurante no hay usuario para
//  reportar un fallo de arranque (el error ocurre antes de tener sesión).
//  El cuerpo se limita y se recorta para que no pueda llenar el disco.
// ============================================================
const { registrarError } = require('../services/logger');

const MAX_CONTEXTO = 600;
const MAX_MENSAJE = 1500;

// POST /api/v1/logs/cliente  { origen?, mensaje, contexto?, version? }
function reportar(req, res) {
    const origen = String(req.body?.origen ?? 'cliente').trim().slice(0, 40) || 'cliente';
    const mensaje = String(req.body?.mensaje ?? '').trim().slice(0, MAX_MENSAJE);
    const version = String(req.body?.version ?? '').trim().slice(0, 24);

    let contexto = '';
    if (req.body?.contexto !== undefined) {
        try {
            contexto = String(
                typeof req.body.contexto === 'string'
                    ? req.body.contexto
                    : JSON.stringify(req.body.contexto)
            ).slice(0, MAX_CONTEXTO);
        } catch {
            contexto = '(contexto no serializable)';
        }
    }

    if (!mensaje) {
        return res.status(400).json({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'Falta el mensaje del error' },
        });
    }

    // La IP ayuda a saber QUÉ tablet falla cuando hay varias en el local.
    const cabecera = [
        `origen=${origen}`,
        version ? `v${version}` : null,
        `ip=${req.ip}`,
        contexto ? `contexto=${contexto}` : null,
    ].filter(Boolean).join(' · ');

    registrarError(`tablet:${cabecera}`, mensaje);
    return res.json({ ok: true });
}

module.exports = { reportar };
