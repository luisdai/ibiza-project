const { Router } = require('express');
const ordenController = require('../controllers/ordenController');
const { authJWT, requireRol, autorizacionAdmin } = require('../middlewares/authJWT');

const router = Router();
router.use(authJWT);

router.post('/', ordenController.abrir);
router.get('/abiertas', ordenController.abiertas); // antes de /:id
// Reportes: sólo el administrador. Un mesero no ve las ventas del día
// (el guard va en el servidor, no sólo escondiendo el botón).
router.get('/reporte-dia', requireRol('admin'), ordenController.reporteDia);
router.get('/:id', ordenController.detalle);
router.post('/:id/items', ordenController.agregarItems);
// Comensales y sus nombres: los cambia el salón desde el menú (agregar una
// persona más, ponerle nombre…). No es una modificación de importes, así
// que no pide autorización de admin como quitar un ítem o cancelar.
router.patch('/:id/personas', ordenController.actualizarPersonas);
// Quitar UN ítem (o restarle unidades con ?cantidad=N) también es
// modificar una cuenta ya enviada: el admin entra directo, el mesero manda
// el PIN del admin (X-Autorizacion).
router.delete('/:id/items/:itemId', autorizacionAdmin, ordenController.quitarItem);
router.post('/:id/pagar', ordenController.pagar);
// Cancelar ("modificar") una cuenta ya enviada exige autorización: el
// admin entra directo; el mesero manda el PIN del admin (X-Autorizacion).
router.post('/:id/cancelar', autorizacionAdmin, ordenController.cancelar);
// Cancelar una cuenta VACÍA no: la app la usa al salir del menú sin pedir.
router.post('/:id/cancelar-vacia', ordenController.cancelarVacia);

module.exports = router;