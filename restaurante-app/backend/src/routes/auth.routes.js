const { Router } = require('express');
const authController = require('../controllers/authController');
const { authJWT, requireRol } = require('../middlewares/authJWT');
const { bruteForce } = require('../middlewares/bruteForce');

const router = Router();

// Login por PIN (protegido contra fuerza bruta por IP).
// · El PIN de APP_PASSWORD entra como ADMINISTRADOR.
// · Cada mesero entra con su propio PIN (rol 'mesero', acceso limitado).
router.post('/pin', bruteForce, authController.login);

// Cambiar el PIN del administrador (Configuración → Seguridad).
// Sólo un admin y exigiendo el PIN actual.
router.post('/clave', authJWT, requireRol('admin'), bruteForce, authController.cambiarClaveAdmin);

// Autorización de supervisor: el mesero pide el PIN del administrador
// para modificar/cancelar una cuenta. Requiere sesión (mesero o admin).
router.post('/autorizacion', authJWT, bruteForce, authController.autorizar);

// Datos del usuario autenticado
router.get('/me', authJWT, authController.me);

module.exports = router;