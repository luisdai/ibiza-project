// ============================================================
//  controllers/autopedidoController.js — comanda desde Web QR
//  Endpoints PÚBLICOS. La mesa se identifica por su id (?mesa_id=5) o su
//  número (?mesa=5); el token de 32 hex que viaja en el QR impreso ya NO
//  se valida (ver `resolverMesa`).
// ============================================================
const mesaModel = require('../models/mesaModel');
const ordenModel = require('../models/ordenModel');
const productoModel = require('../models/productoModel');
const tasaModel = require('../models/tasaModel');
const comandaService = require('../services/comandaService');
const { ApiError } = require('../middlewares/errorHandler');

// Resuelve la mesa indicada por el QR.
//
// El token del QR YA NO SE VALIDA (pedido explícito del cliente): la mesa
// manda por su id (?mesa_id=5) o su número (?mesa=5) y el token se ignora.
// Así un QR impreso con un token regenerado, caducado o directamente
// ausente sigue abriendo el menú en vez de mostrar «Código QR no válido».
// El token sólo se usa como última vía para identificar la mesa cuando la
// URL no trae ni id ni número.
function resolverMesa({ token, mesaId, numero }) {
    const id = Number(mesaId);
    if (Number.isInteger(id) && id > 0) {
        const mesa = mesaModel.porId(id);
        if (!mesa) throw ApiError.notFound('Mesa no encontrada');
        return mesa;
    }

    const num = String(numero ?? '').trim();
    if (num) {
        const mesa = mesaModel.porNumero(num);
        if (!mesa) throw ApiError.notFound(`No existe la mesa ${num}`);
        return mesa;
    }

    const t = String(token ?? '').trim();
    if (t) {
        const mesa = mesaModel.porToken(t);
        if (!mesa) throw ApiError.notFound('Mesa no encontrada para este código QR');
        return mesa;
    }

    throw ApiError.badRequest('El código QR no incluye token ni número de mesa');
}

// GET /api/v1/autopedido/mesa?token=... | ?mesa_id=5 | ?mesa=5
// La Web QR identifica la mesa (número y área) para mostrar la bienvenida
// sin exponer la cuenta.
function mesaInfo(req, res) {
    const mesa = resolverMesa({
        token: req.query?.token,
        mesaId: req.query?.mesa_id,
        numero: req.query?.numero ?? req.query?.mesa,
    });
    if (mesa.estado === 'inactiva') throw ApiError.badRequest('La mesa está inactiva');

    return res.json({
        ok: true,
        mesa: { id: mesa.id, numero: mesa.numero, area_nombre: mesa.area_nombre },
    });
}

// GET /api/v1/autopedido/validar-token?token=… | ?mesa_id=5 | ?mesa=5
// Alias explícito de `mesaInfo` para cuando la tablet/el QR sólo quiere
// comprobar que el token de la mesa es válido (sin pedir el menú). La
// respuesta incluye `valido: true` y la mesa decodificada; si el token no
// existe o no tiene el formato correcto (32 hex) lanza 404/400, así que
// un `ok` con 200 implica que el token es bueno.
function validarToken(req, res) {
    const mesa = resolverMesa({
        token: req.query?.token,
        mesaId: req.query?.mesa_id,
        numero: req.query?.numero ?? req.query?.mesa,
    });
    if (mesa.estado === 'inactiva') throw ApiError.badRequest('La mesa está inactiva');

    return res.json({
        ok: true,
        valido: true,
        mesa: { id: mesa.id, numero: mesa.numero, area_nombre: mesa.area_nombre },
    });
}

// POST /api/v1/autopedido/comanda
// body: { mesa_token? | mesa_id? | numero?, cliente?, items: [{ producto_id, cantidad, notas? }] }
function recepcionarComanda(req, res) {
    const mesa = resolverMesa({
        token: req.body?.mesa_token,
        mesaId: req.body?.mesa_id,
        numero: req.body?.numero,
    });
    if (mesa.estado === 'inactiva') throw ApiError.badRequest('La mesa está inactiva');

    const cliente = String(req.body?.cliente ?? '').trim().slice(0, 60);

    const items = comandaService.validarItems(req.body?.items);
    const productos = productoModel.porIds(items.map((it) => Number(it.producto_id)));
    const filas = comandaService.construirFilas(items, new Map(productos.map((p) => [p.id, p])));

    // El nombre del cliente (opcional) se adjunta a la comanda para que el
    // mesero/la cocina lo vean en el primer ítem del ticket.
    if (cliente && filas.length > 0) {
        filas[0].notas = filas[0].notas ? `Cliente: ${cliente} | ${filas[0].notas}` : `Cliente: ${cliente}`;
    }

    const { tasas } = tasaModel.tasasDeHoy();
    // Cuenta abierta por el cliente (usuario NULL) o reutiliza la abierta por el mesero
    const { orden } = ordenModel.abrirCuenta(mesa.id, null, tasas);
    ordenModel.agregarItems(orden.id, filas, tasas);
    mesaModel.ocupar(mesa.id);

    const fresca = ordenModel.porId(orden.id);
    return res.status(201).json({
        ok: true,
        cliente: cliente || null,
        mensaje: 'Comanda recibida. ¡Gracias por tu pedido!',
        orden: comandaService.formatearOrden(fresca, ordenModel.detalle(orden.id)),
    });
}

module.exports = { mesaInfo, validarToken, recepcionarComanda };