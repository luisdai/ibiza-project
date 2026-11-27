// ============================================================
//  routes/logs.routes.js — reporte de errores del cliente
//  Público: lo usa la tablet antes de tener sesión (fallo de arranque o
//  de impresión). Ver controllers/logsController.js.
// ============================================================
const { Router } = require('express');
const logsController = require('../controllers/logsController');

const router = Router();

router.post('/cliente', logsController.reportar);

module.exports = router;
