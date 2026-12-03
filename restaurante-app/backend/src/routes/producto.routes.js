// ============================================================
//  routes/producto.routes.js — catálogo editable (solo admin)
// ============================================================
const { Router } = require('express');
const productoController = require('../controllers/productoController');
const { authJWT, requireRol } = require('../middlewares/authJWT');

const router = Router();
router.use(authJWT);

// Consultar el catálogo completo (incluye productos apagados): admin y
// meseros pueden verlo, pero solo el admin lo modifica.
router.get('/', productoController.listar);
router.get('/categorias', productoController.listarCategorias);

// Historial de precios de venta: cada cambio con su referencia en dólares.
// Va antes de la ruta genérica para que no la confunda con un producto.
router.get('/historial-precios', productoController.historialPrecios);
// Recalcular el precio en pesos desde el historial cuando cambia la tasa
// del día: los precios en dólares se mantienen (solo admin).
router.post('/recalcular-precios', requireRol('admin'), productoController.recalcularPrecios);

router.post('/', requireRol('admin'), productoController.crear);
// «Si la categoría no está, que se pueda crear»: se crea sola al dar de
// alta un producto con `categoria_nombre`, o desde aquí explícitamente.
router.post('/categorias', requireRol('admin'), productoController.crearCategoria);
// Renombrar una categoría (y/o cambiar su impresora). Va antes de '/:id'
// para que no lo capture la ruta genérica del producto.
router.put('/categorias/:id', requireRol('admin'), productoController.actualizarCategoria);
// Quitar una categoría del menú (solo si ya no tiene productos). Igual que
// el PUT, va antes de '/:id' para que no lo capture la ruta del producto.
router.delete('/categorias/:id', requireRol('admin'), productoController.eliminarCategoria);
router.put('/:id', requireRol('admin'), productoController.actualizar);
// Quitar un producto del menú. El historial de comandas no se toca.
router.delete('/:id', requireRol('admin'), productoController.eliminar);

module.exports = router;
