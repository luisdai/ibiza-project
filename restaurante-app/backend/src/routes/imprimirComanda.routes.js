const { Router } = require('express');
const imprimirComandaController = require('../controllers/imprimirComandaController');
const { authJWT } = require('../middlewares/authJWT');

const router = Router();
router.use(authJWT);

// POST /api/v1/imprimir-comanda  { orden_id } | { prueba: true }
router.post('/', imprimirComandaController.imprimirComanda);

module.exports = router;