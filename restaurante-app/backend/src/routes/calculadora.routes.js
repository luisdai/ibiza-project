const { Router } = require('express');
const calculadoraController = require('../controllers/calculadoraController');
const { authJWT } = require('../middlewares/authJWT');

const router = Router();

router.get('/vuelto', authJWT, calculadoraController.calcularVuelto);

module.exports = router;