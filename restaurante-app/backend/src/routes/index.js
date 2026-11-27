// ============================================================
//  routes/index.js — monta todos los módulos bajo /api/v1
// ============================================================
const { Router } = require('express');
const { sanitizeBody } = require('../middlewares/sanitize');

const authRoutes = require('./auth.routes');
const tasaRoutes = require('./tasa.routes');
const areaRoutes = require('./area.routes');
const mesaRoutes = require('./mesa.routes');
const ordenRoutes = require('./orden.routes');
const calculadoraRoutes = require('./calculadora.routes');
const menuRoutes = require('./menu.routes');
const autopedidoRoutes = require('./autopedido.routes');
const impresionRoutes = require('./impresion.routes');
const imprimirComandaRoutes = require('./imprimirComanda.routes');
const cajaRoutes = require('./caja.routes');
const productoRoutes = require('./producto.routes');
const inventarioRoutes = require('./inventario.routes');
const versionRoutes = require('./version.routes');
const logsRoutes = require('./logs.routes');
const usuarioRoutes = require('./usuario.routes');
const configRoutes = require('./config.routes');
const autopedidoController = require('../controllers/autopedidoController');

const router = Router();

// Sanitización básica del cuerpo para toda la API
router.use(sanitizeBody);

router.use('/auth', authRoutes);
router.use('/tasas', tasaRoutes);
router.use('/areas', areaRoutes);
router.use('/mesas', mesaRoutes);
router.use('/ordenes', ordenRoutes);
router.use('/calculadora', calculadoraRoutes);
router.use('/menu', menuRoutes);
router.use('/autopedido', autopedidoRoutes);
router.use('/impresion', impresionRoutes);
router.use('/imprimir-comanda', imprimirComandaRoutes);
router.use('/caja', cajaRoutes);
// Catálogo editable desde el panel de administración
// (incluye /productos/categorias para crear categorías nuevas)
router.use('/productos', productoRoutes);
// Existencias del local: se descuentan solas al pedir (services/
// inventarioService.js) y se administran desde el panel del dueño.
router.use('/inventario', inventarioRoutes);
// Actualizaciones OTA del bundle web de la tablet (/api/version y
// /api/v1/version apuntan al mismo sitio)
router.use('/version', versionRoutes);

// Errores reportados por el cliente (tablet/QR) → logs\error.log
router.use('/logs', logsRoutes);

// Personal del restaurante: alta de meseros y asignación de PIN.
// Todo el router es sólo para administradores.
router.use('/usuarios', usuarioRoutes);

// Configuración de acceso remoto: URL pública del menú (Firebase Hosting +
// túnel de Cloudflare) y estado de puertos/túnel. La lectura es pública
// (la tablet arma los QR con ella); la escritura es sólo del admin.
router.use('/config', configRoutes);

// Alias corto para validar el token de la mesa del QR sin pasar por el
// resto de la API (/api/v1/validar-token?token=…). Equivale a
// /api/v1/autopedido/validar-token.
router.get('/validar-token', autopedidoController.validarToken);

module.exports = router;