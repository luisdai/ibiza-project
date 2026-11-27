// ============================================================
//  routes/usuario.routes.js — personal del restaurante (solo admin)
//  El mesero NO puede crear usuarios ni PINes, ni siquiera el suyo:
//  los asigna el administrador desde Configuración → Seguridad.
// ============================================================
const { Router } = require('express');
const usuarioController = require('../controllers/usuarioController');
const { authJWT, requireRol } = require('../middlewares/authJWT');

const router = Router();

router.use(authJWT);
router.use(requireRol('admin'));

router.get('/', usuarioController.listar);
router.post('/', usuarioController.crear);
router.put('/:id/pin', usuarioController.asignarPin);
router.put('/:id/activo', usuarioController.cambiarActivo);

module.exports = router;
