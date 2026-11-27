const { Router } = require('express');
const tasaController = require('../controllers/tasaController');
const { authJWT, requireRol } = require('../middlewares/authJWT');

const router = Router();

// Todas las rutas de tasas requieren token válido
router.use(authJWT);

router.get('/', tasaController.listarHoy);
router.get('/historial', tasaController.historial);

// Modificaciones solo admin
router.post('/', requireRol('admin'), tasaController.crearOActualizar);
router.put('/:moneda', requireRol('admin'), tasaController.actualizar);

module.exports = router;