const { Router } = require('express');
const menuController = require('../controllers/menuController');

const router = Router();

// Público: lo consume la Web App QR del cliente
router.get('/', menuController.menu);

module.exports = router;