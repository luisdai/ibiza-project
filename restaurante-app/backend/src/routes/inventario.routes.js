// ============================================================
//  routes/inventario.routes.js — inventario (solo admin)
//
//  Todo el router es de administración: el mesero no ve las existencias
//  ni puede tocarlas. El descuento por pedido no se pide desde aquí
//  (ocurre dentro de la comanda), así que el mesero nunca necesita estas
//  rutas para vender.
// ============================================================
const { Router } = require('express');
const inventarioController = require('../controllers/inventarioController');
const { authJWT, requireRol } = require('../middlewares/authJWT');

const router = Router();
router.use(authJWT, requireRol('admin'));

router.get('/', inventarioController.listar);
// 'movimientos' va antes de cualquier '/:id' para que no lo capture.
router.get('/:id/movimientos', inventarioController.movimientos);

router.post('/', inventarioController.crear);
router.put('/:id', inventarioController.actualizar);
router.delete('/:id', inventarioController.eliminar);

// Movimientos a mano: llegó mercancía (entrada) o conteo físico (ajuste).
router.post('/:id/entrada', inventarioController.entrada);
router.post('/:id/ajuste', inventarioController.ajuste);

module.exports = router;
