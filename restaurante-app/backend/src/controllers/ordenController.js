// ============================================================
//  controllers/ordenController.js — cuentas, comandas y cobro
// ============================================================
const mesaModel = require('../models/mesaModel');
const ordenModel = require('../models/ordenModel');
const productoModel = require('../models/productoModel');
const pagoModel = require('../models/pagoModel');
const tasaModel = require('../models/tasaModel');
const monedaService = require('../services/monedaService');
const comandaService = require('../services/comandaService');
const { normalizarNombres, leerNombres } = require('../utils/personas');
const { ApiError } = require('../middlewares/errorHandler');

const METODOS = ['efectivo', 'tarjeta', 'transferencia', 'otro'];

// Tasas de respaldo cuando la consulta a tasas_cambio falla o viene vacía:
// se usa 1.0 (tasa base) para que la orden nunca se bloquee por esto.
const TASAS_DEFECTO = [
    { moneda: 'USD', tasa: 1.0 },
    { moneda: 'COP', tasa: 1.0 },
    { moneda: 'VES', tasa: 1.0 },
];

function parseId(valor) {
    const id = Number(valor);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('ID inválido');
    return id;
}

// Comensales de la cuenta: entero opcional entre 1 y 99 (null = sin definir)
function parsePersonas(valor) {
    if (valor === undefined || valor === null || valor === '') return null;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < 1 || n > 99) {
        throw ApiError.badRequest('personas debe ser un entero entre 1 y 99');
    }
    return n;
}

// Nombres de los comensales tal como los manda la app: un array de textos
// (uno por persona, vacío = sin nombre). Si el campo NO viene en el cuerpo
// se devuelve `undefined` para distinguir «no lo toques» de «bórralo».
function parseNombres(valor, personas) {
    if (valor === undefined) return undefined;
    if (valor === null) return null;
    if (!Array.isArray(valor)) {
        throw ApiError.badRequest('nombres debe ser una lista de textos (uno por persona)');
    }
    return normalizarNombres(valor, personas);
}

// Obtiene las tasas del día de forma segura: si la consulta a la BD falla
// o devuelve null/undefined/vacío, aplica las tasas por defecto (1.0) en
// lugar de lanzar una excepción o acceder a propiedades de algo indefinido.
function tasasDeHoySeguras() {
    try {
        const resultado = tasaModel.tasasDeHoy();
        const tasas = Array.isArray(resultado?.tasas) ? resultado.tasas : [];
        if (tasas.length > 0) return tasas;
        console.warn('[ordenes] Tasas del día vacías; usando tasas por defecto (1.0)');
        return TASAS_DEFECTO;
    } catch (error) {
        console.error('[ordenes] Error consultando tasas; usando tasas por defecto (1.0):', error);
        return TASAS_DEFECTO;
    }
}

// ─── POST /api/v1/ordenes  { mesa_id, personas? } → abrir cuenta ──
function abrir(req, res) {
    try {
        // 1) Validar que mesa_id sea un número entero positivo ANTES de tocar la BD
        const mesaId = parseId(req.body?.mesa_id);
        // Comensales: se usan para dividir la cuenta en partes iguales
        const personas = parsePersonas(req.body?.personas);

        // 2) Buscar la mesa
        const mesa = mesaModel.porId(mesaId);
        if (!mesa) throw ApiError.notFound('Mesa no encontrada');
        if (mesa.estado === 'inactiva') throw ApiError.badRequest('La mesa está inactiva');

        // 3) Si ya tiene una orden abierta, devolver esa en vez de crear otra
        //    (actualizando los comensales/nombres si llegan distintos)
        if (mesa.estado === 'ocupada') {
            const existente = ordenModel.abiertaDeMesa(mesa.id);
            if (existente) {
                const comensales = personas ?? existente.personas;
                const nombres = parseNombres(req.body?.nombres, comensales);
                const cambianPersonas = personas !== null && existente.personas !== personas;
                const actualizada = cambianPersonas || nombres !== undefined
                    ? ordenModel.setPersonas(existente.id, comensales, nombres)
                    : existente;
                return res.json({
                    ok: true,
                    creada: false,
                    orden: comandaService.formatearOrden(actualizada),
                });
            }
        }

        // 4) Tasas del día con respaldo por defecto (nunca lanzan)
        const tasas = tasasDeHoySeguras();
        const nombres = parseNombres(req.body?.nombres, personas);
        const { orden, creada } = ordenModel.abrirCuenta(mesa.id, req.user.id, tasas, personas, nombres);

        // NO marcamos la mesa como ocupada aquí.
        // Se marcará cuando se agregue al menos un ítem.
        return res.status(creada ? 201 : 200).json({
            ok: true,
            creada,
            orden: comandaService.formatearOrden(orden),
        });
    } catch (error) {
        // Errores controlados (400/404) → los responde el errorHandler global
        if (error instanceof ApiError) throw error;
        // Fallo real (BD, etc.): log descriptivo y 500 controlado
        console.error('[ordenes] Error al abrir la cuenta (POST /api/v1/ordenes):', error);
        return res.status(500).json({
            ok: false,
            error: { code: 'INTERNAL', message: 'Error interno del servidor' },
        });
    }
}

// ─── GET /api/v1/ordenes/abiertas ───────────────────────────
// Cada cuenta sale con los nombres de sus comensales ya en lista
// (`['Miguel', null]`), no como el texto JSON de la columna: quien consume
// la API no tiene que saber cómo se guarda.
function abiertas(req, res) {
    const ordenes = ordenModel.listarAbiertas().map((o) => ({
        ...o,
        nombres: leerNombres(o.nombres),
    }));
    return res.json({ ok: true, ordenes });
}

// ─── GET /api/v1/ordenes/reporte-dia ─────────────────────────
function reporteDia(req, res) {
    const reporte = ordenModel.reporteDelDia();
    return res.json({ ok: true, reporte });
}

// La cuenta completa tal como la consume la app: ítems + totales + cuenta
// (abonado, saldo y reparto). La usan el detalle y quitar un ítem, así que
// las dos respuestas no pueden discrepar.
function cuentaCompleta(orden) {
    const detalle = ordenModel.detalle(orden.id);
    const pagos = pagoModel.deOrden(orden.id);
    return {
        ...comandaService.formatearOrden(orden, detalle),
        cuenta: monedaService.resumenCuenta(
            orden.total_usd,
            pagos,
            monedaService.tasasDeOrden(orden),
            orden.personas,
            orden.total_cop,
            // Lo que pidió cada comensal, para dividir la cuenta por lo
            // pedido (no en partes iguales).
            monedaService.cargosPorPersona(detalle, orden.personas)
        ),
    };
}

// ─── GET /api/v1/ordenes/:id ────────────────────────────────
function detalle(req, res) {
    const orden = ordenModel.porId(parseId(req.params.id));
    if (!orden) throw ApiError.notFound('Orden no encontrada');
    return res.json({ ok: true, orden: cuentaCompleta(orden) });
}

// ─── POST /api/v1/ordenes/:id/items  { items } ──────────────
function agregarItems(req, res) {
    const orden = ordenModel.porId(parseId(req.params.id));
    if (!orden) throw ApiError.notFound('Orden no encontrada');
    if (orden.estado !== 'abierta') throw ApiError.badRequest('La orden no está abierta');

    const items = comandaService.validarItems(req.body?.items);
    const productos = productoModel.porIds(items.map((it) => Number(it.producto_id)));
    const map = new Map(productos.map((p) => [p.id, p]));
    const filas = comandaService.construirFilas(items, map);

    // La persona de cada ítem no puede pasarse de los comensales de la mesa
    // (si la cuenta todavía no tiene comensales definidos, se acepta igual).
    for (const f of filas) {
        if (f.persona != null && orden.personas && f.persona > orden.personas) {
            throw ApiError.badRequest(
                `La mesa tiene ${orden.personas} comensales: persona debe estar entre 1 y ${orden.personas}`
            );
        }
    }

    const { tasas } = tasaModel.tasasDeHoy();
    ordenModel.agregarItems(orden.id, filas, tasas);

    // Marcar mesa como ocupada solo cuando se agregan items
    mesaModel.ocupar(orden.mesa_id);

    const fresca = ordenModel.porId(orden.id);
    return res.status(201).json({
        ok: true,
        orden: comandaService.formatearOrden(fresca, ordenModel.detalle(orden.id)),
    });
}

// ─── DELETE /api/v1/ordenes/:id/items/:itemId ───────────────
// Quita UN ítem de la cuenta ("este plato no lo pedimos"). Es una
// modificación de la cuenta ya enviada, así que exige autorización del
// administrador cuando quien la hace es un mesero (ver la ruta).
//
// `?cantidad=1` resta SÓLO una unidad (un «x2» pasa a «x1» y la línea sigue
// en la cuenta); sin el parámetro sale la línea completa. Si se piden más
// unidades de las que hay, sale la línea entera.
//
// La cuenta NO se cierra si se quita el último ítem: se queda abierta y
// vacía, con la mesa libre, para que se pueda volver a pedir o cancelarla.
// (La app muestra «0 ítems» y el botón de cancelar al lado.)
function quitarItem(req, res) {
    const ordenId = parseId(req.params.id);
    const itemId = parseId(req.params.itemId);

    const orden = ordenModel.porId(ordenId);
    if (!orden) throw ApiError.notFound('Orden no encontrada');
    if (orden.estado !== 'abierta') {
        throw ApiError.badRequest(
            orden.estado === 'pagada'
                ? 'La cuenta ya está cobrada: no se le pueden quitar ítems'
                : 'La cuenta está cancelada: no se le pueden quitar ítems'
        );
    }

    const crudo = req.query?.cantidad ?? req.body?.cantidad;
    let unidades = null;
    if (crudo !== undefined && crudo !== null && crudo !== '') {
        const n = Number(crudo);
        if (!Number.isInteger(n) || n < 1 || n > 999) {
            throw ApiError.badRequest('cantidad debe ser un entero entre 1 y 999');
        }
        unidades = n;
    }

    const quitado = ordenModel.quitarItem(ordenId, itemId, unidades);
    if (!quitado) throw ApiError.notFound('Ese ítem no pertenece a esta cuenta');

    // Sin ítems la mesa vuelve a estar libre (el espejo de `ocupar` cuando se
    // agrega el primero): si no, quedaría una mesa "ocupada" con la cuenta
    // en cero y no se podría volver a abrir desde el mapa.
    if (quitado.quedan === 0) mesaModel.liberar(orden.mesa_id);

    const fresca = ordenModel.porId(ordenId);
    return res.json({
        ok: true,
        quitado: {
            id: quitado.item.id,
            nombre: quitado.item.nombre_producto,
            // Cuántas unidades salieron de la cuenta y cuántas quedan en la
            // línea (0 = la línea ya no está).
            cantidad: quitado.quitar,
            linea: quitado.item.cantidad,
            restante: quitado.restante,
            subtotal_usd: quitado.item.subtotal_usd,
        },
        orden: cuentaCompleta(fresca),
    });
}

// ─── POST /api/v1/ordenes/:id/pagar ─────────────────────────
//   { moneda, monto_recibido, metodo?, parcial? }
// - Si el monto cubre el saldo pendiente, cierra la cuenta y libera la mesa.
// - Si no lo cubre y `parcial: true`, registra un abono y deja la cuenta
//   abierta para completar el resto (en esta u otra moneda).
// - Si no lo cubre y no se pidió abono parcial, responde 400 (evita
//   registrar un cobro incompleto por un monto mal tecleado).
function pagar(req, res) {
    const orden = ordenModel.porId(parseId(req.params.id));
    if (!orden) throw ApiError.notFound('Orden no encontrada');
    if (orden.estado !== 'abierta') throw ApiError.badRequest('La orden no está abierta');

    const moneda = monedaService.validarMoneda(req.body?.moneda);
    const montoRecibido = Number(req.body?.monto_recibido);
    if (!Number.isFinite(montoRecibido) || montoRecibido <= 0) {
        throw ApiError.badRequest('monto_recibido debe ser un número mayor que 0');
    }
    const metodo = req.body?.metodo || 'efectivo';
    if (!METODOS.includes(metodo)) {
        throw ApiError.badRequest(`método inválido. Válidos: ${METODOS.join(', ')}`);
    }
    const permitirParcial = req.body?.parcial === true;

    // Comensal que paga su parte (opcional, para dividir la cuenta)
    const persona = req.body?.persona === undefined || req.body?.persona === null
        ? null
        : parsePersonas(req.body.persona);
    if (persona !== null && orden.personas && persona > orden.personas) {
        throw ApiError.badRequest(
            `La mesa tiene ${orden.personas} comensales: persona debe estar entre 1 y ${orden.personas}`
        );
    }

    // Saldo pendiente según los abonos ya registrados (en pesos, la moneda
    // de la cuenta; el equivalente en dólares se lleva al lado)
    const tasas = monedaService.tasasDeOrden(orden);
    const previos = pagoModel.deOrden(orden.id);
    const resumenPrevio = monedaService.resumenCuenta(
        orden.total_usd, previos, tasas, orden.personas, orden.total_cop,
        monedaService.cargosPorPersona(ordenModel.detalle(orden.id), orden.personas)
    );
    if (resumenPrevio.saldo_usd <= 0 && !(resumenPrevio.saldo_cop > 0)) {
        throw ApiError.badRequest('La cuenta no tiene saldo pendiente');
    }

    const calculo = monedaService.calcularPago({
        saldoUsd: resumenPrevio.saldo_usd,
        saldoCop: resumenPrevio.saldo_cop,
        monedaPago: moneda,
        montoRecibido,
        tasas,
    });

    if (!calculo.cubre && !permitirParcial) {
        throw ApiError.badRequest(
            `El monto recibido no alcanza: faltan ${calculo.faltante} ${calculo.moneda}`
        );
    }
    if (!calculo.cubre && calculo.monto_usd_aplicado <= 0) {
        throw ApiError.badRequest(
            `El monto es demasiado bajo: no alcanza a representar 1 centavo de USD en ${moneda}`
        );
    }

    const pago = pagoModel.registrar({
        ordenId: orden.id,
        usuarioId: req.user.id,
        metodo,
        moneda,
        montoRecibido: calculo.monto_recibido,
        montoTotal: calculo.monto_aplicado,
        montoCop: calculo.monto_cop_aplicado,
        montoUsd: calculo.monto_usd_aplicado,
        persona,
        vuelto: calculo.vuelto,
    });

    if (calculo.cubre) {
        ordenModel.marcarPagada(orden.id);
        mesaModel.liberar(orden.mesa_id);
    }

    const fresca = ordenModel.porId(orden.id);
    const tasasFinales = monedaService.tasasDeOrden(fresca);
    const cuenta = monedaService.resumenCuenta(
        fresca.total_usd,
        pagoModel.deOrden(orden.id),
        tasasFinales,
        fresca.personas,
        fresca.total_cop,
        monedaService.cargosPorPersona(ordenModel.detalle(orden.id), fresca.personas)
    );

    return res.json({
        ok: true,
        mensaje: calculo.cubre
            ? 'Orden pagada. ¡Gracias!'
            : `Abono registrado. Resta ${cuenta.saldo_cop ?? cuenta.saldo_usd} COP`,
        orden_estado: fresca.estado,
        cuenta,
        pago: {
            id: pago.id,
            orden_id: pago.orden_id,
            metodo: pago.metodo,
            moneda: pago.moneda_pagada,
            monto_recibido: pago.monto_recibido,
            monto_total: pago.monto_total,
            monto_cop: pago.monto_cop,
            monto_usd: pago.monto_usd,
            persona: pago.persona,
            vuelto: pago.vuelto,
            creado_en: pago.creado_en,
        },
        vuelto_info: calculo,
        totales: monedaService.totalesDeOrden(fresca),
    });
}

// ─── PATCH /api/v1/ordenes/:id/personas ─────────────────────
// Cambia los comensales y/o sus nombres en una cuenta abierta. Es lo que
// usa el salón al agregar una persona más desde el menú o al ponerle el
// nombre («Miguel» en vez de «Persona 1»).
function actualizarPersonas(req, res) {
    const orden = ordenModel.porId(parseId(req.params.id));
    if (!orden) throw ApiError.notFound('Orden no encontrada');
    if (orden.estado !== 'abierta') throw ApiError.badRequest('La cuenta no está abierta');

    const personas = req.body?.personas === undefined
        ? orden.personas
        : parsePersonas(req.body.personas);
    const nombres = parseNombres(req.body?.nombres, personas);

    // No se puede dejar la mesa con menos comensales de los que ya pidieron
    // o abonaron: esos importes quedarían sin dueño.
    const usadas = ordenModel.personasUsadas(orden.id);
    if (personas !== null && usadas > personas) {
        throw ApiError.badRequest(
            `La cuenta ya tiene cargado lo de la persona ${usadas}: no puede quedar en ${personas}`
        );
    }

    // Si el cuerpo no trae `nombres`, se conservan los que ya tenía la cuenta.
    const nombresFinales = nombres === undefined ? leerNombres(orden.nombres) : nombres;
    const actualizada = ordenModel.setPersonas(orden.id, personas, nombresFinales);
    return res.json({ ok: true, orden: comandaService.formatearOrden(actualizada) });
}

// ─── POST /api/v1/ordenes/:id/cancelar ──────────────────────
function cancelar(req, res) {
    const orden = ordenModel.porId(parseId(req.params.id));
    if (!orden) throw ApiError.notFound('Orden no encontrada');
    if (orden.estado !== 'abierta') throw ApiError.badRequest('La orden no está abierta');

    ordenModel.marcarCancelada(orden.id);
    mesaModel.liberar(orden.mesa_id);

    return res.json({ ok: true, mensaje: 'Orden cancelada', orden_id: orden.id });
}

// ─── POST /api/v1/ordenes/:id/cancelar-vacia ───────────────
function cancelarVacia(req, res) {
    const ordenId = parseId(req.params.id);
    const cancelada = ordenModel.cancelarVaciaSiAplica(ordenId);
    if (cancelada) {
        const orden = ordenModel.porId(ordenId);
        if (orden) mesaModel.liberar(orden.mesa_id);
        return res.json({ ok: true, mensaje: 'Orden vacía cancelada', cancelada: true });
    }
    return res.json({ ok: true, cancelada: false, mensaje: 'La orden tiene items, no se canceló' });
}

module.exports = {
    abrir,
    abiertas,
    reporteDia,
    detalle,
    agregarItems,
    quitarItem,
    actualizarPersonas,
    pagar,
    cancelar,
    cancelarVacia,
};