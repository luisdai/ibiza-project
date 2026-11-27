const { Router } = require('express');
const mesaController = require('../controllers/mesaController');
const { authJWT } = require('../middlewares/authJWT');

const router = Router();

router.get('/', authJWT, mesaController.listarAreas);

module.exports = router;