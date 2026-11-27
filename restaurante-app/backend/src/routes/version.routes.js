const { Router } = require('express');
const versionController = require('../controllers/versionController');

const router = Router();

// Público: la tablet lo consulta al arrancar, sin token (puede estar
// sin sesión y sin servidor configurado). Solo expone la versión y la
// ruta del .zip, ningún dato de la operación.
router.get('/', versionController.version);
router.get('/bundle/:archivo', versionController.bundle);

module.exports = router;
