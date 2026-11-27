// ============================================================
//  controllers/impresionUsbController.js — impresora USB de la PC
//
//  GET  /api/v1/impresion/usb            → impresoras instaladas en la
//                                          computadora del servidor
//  POST /api/v1/impresion/usb/imprimir   → { impresora, base64 } con los
//                                          bytes ESC/POS, o
//                                          { impresora, prueba: true }
//
//  La tablet manda los MISMOS bytes que usaría por Bluetooth: el papel
//  sale idéntico, sólo cambia por dónde viaja. Si Windows no puede
//  imprimir, se responde 200 con `impreso: false` y el motivo en
//  `error`, que es lo que la tablet ya sabe mostrar.
// ============================================================
const impresoraUsb = require('../services/impresoraUsbService');
const { ApiError } = require('../middlewares/errorHandler');
const { registrarError, formatearError } = require('../services/logger');

// Un ticket con logo ronda las decenas de kB; 1 MB es holgado y evita que
// una petición enorme llene el disco de la computadora.
const MAX_BYTES = 1024 * 1024;

async function listar(req, res) {
    const datos = await impresoraUsb.listarImpresoras();
    return res.json({
        ok: true,
        ...datos,
        predeterminada: impresoraUsb.datosImpresora().nombre,
    });
}

function bytesDePeticion(cuerpo) {
    if (cuerpo?.prueba) return impresoraUsb.bytesPrueba();

    const base64 = cuerpo?.base64;
    if (typeof base64 !== 'string' || !base64.trim()) {
        throw ApiError.badRequest('Falta el ticket: manda { base64 } o { prueba: true }');
    }
    const datos = Buffer.from(base64, 'base64');
    if (!datos.length) throw ApiError.badRequest('El ticket llegó vacío (base64 inválido)');
    if (datos.length > MAX_BYTES) throw ApiError.badRequest('El ticket es demasiado grande para imprimirlo por USB');
    return datos;
}

async function imprimir(req, res) {
    try {
        const impresora = String(req.body?.impresora ?? '').trim();
        if (!impresora) throw ApiError.badRequest('Falta el nombre de la impresora USB');

        const datos = bytesDePeticion(req.body);
        const resultado = await impresoraUsb.imprimirRaw({ impresora, bytes: datos });

        // Sólo se registra en el log cuando falla: si sale bien, el ruido no
        // ayuda a nadie (y el ticket trae datos del cliente).
        if (!resultado.impreso) {
            registrarError('impresion:usb', `impresora=${impresora} bytes=${datos.length} → ${resultado.error}`);
        }

        return res.json({ ok: true, ...resultado });
    } catch (error) {
        if (error instanceof ApiError) {
            return res.status(error.status).json({
                ok: false,
                error: { code: error.code, message: error.message },
            });
        }
        registrarError('impresion:usb', `petición inválida → ${formatearError(error)}`);
        return res.status(500).json({
            ok: false,
            error: { code: 'IMPRESION_USB_ERROR', message: 'No se pudo imprimir por USB. Revisa logs\\error.log' },
        });
    }
}

module.exports = { listar, imprimir };
