// ============================================================
//  controllers/menuController.js — menú público (Web QR)
//  Solo datos de catálogo; no expone precios ni datos sensibles
//  más allá del menú. Las comandas se validan en el servidor.
// ============================================================
const productoModel = require('../models/productoModel');
const tasaModel = require('../models/tasaModel');

// GET /api/v1/menu → categorías con productos + tasas del día
function menu(req, res) {
    const tasas = tasaModel.tasasDeHoy();
    return res.json({
        ok: true,
        moneda_base: 'USD',
        tasas: tasas.tasas,
        categorias: productoModel.menuAgrupado(),
    });
}

module.exports = { menu };