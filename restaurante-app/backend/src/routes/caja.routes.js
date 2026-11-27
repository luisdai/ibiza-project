const { Router } = require('express');
const cajaController = require('../controllers/cajaController');
const { authJWT, requireRol } = require('../middlewares/authJWT');

const router = Router();
router.use(authJWT);

// El cierre de caja es cosa de administración
router.get('/pendiente', requireRol('admin'), cajaController.pendiente);
router.get('/cierres', requireRol('admin'), cajaController.listar);
router.get('/cierres/:id', requireRol('admin'), cajaController.detalle);
router.post('/cierre', requireRol('admin'), cajaController.cerrar);

module.exports = router;
