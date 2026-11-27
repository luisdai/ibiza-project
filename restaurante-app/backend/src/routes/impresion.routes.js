const { Router } = require('express');
const impresionController = require('../controllers/impresionController');
const impresionUsbController = require('../controllers/impresionUsbController');
const { authJWT } = require('../middlewares/authJWT');

const router = Router();
router.use(authJWT);

// Solo el mesero/admin genera tickets de impresión
router.post('/comanda', impresionController.comanda);

// Impresora USB conectada a la computadora del servidor (Windows).
// GET  /impresion/usb            → qué impresoras tiene instaladas
// POST /impresion/usb/imprimir   → { impresora, base64 } | { impresora, prueba }
router.get('/usb', impresionUsbController.listar);
router.post('/usb/imprimir', impresionUsbController.imprimir);

module.exports = router;