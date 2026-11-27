const { Router } = require('express');
const mesaController = require('../controllers/mesaController');
const { authJWT } = require('../middlewares/authJWT');

const router = Router();
router.use(authJWT);

router.get('/', mesaController.listar);
router.get('/:id/qr', mesaController.qrDeMesa);
router.get('/:id', mesaController.detalle);
router.post('/:id/token-qr', mesaController.regenerarToken);

module.exports = router;