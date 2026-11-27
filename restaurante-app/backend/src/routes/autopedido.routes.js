const { Router } = require('express');
const autopedidoController = require('../controllers/autopedidoController');

const router = Router();

// Público: la mesa se identifica por id/número (el token del QR no se valida)
router.get('/mesa', autopedidoController.mesaInfo);
// Alias explícito para la tablet: mismo comportamiento que /mesa, con
// `valido: true` en la respuesta cuando la mesa se pudo resolver.
router.get('/validar-token', autopedidoController.validarToken);
router.post('/comanda', autopedidoController.recepcionarComanda);

module.exports = router;