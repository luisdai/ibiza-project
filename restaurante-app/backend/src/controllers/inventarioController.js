// ============================================================
//  controllers/inventarioController.js — inventario (solo admin)
//
//  La pantalla de administración de la tablet usa estos endpoints para
//  cargar las existencias del local, corregirlas y ver el historial. El
//  descuento por pedido NO pasa por aquí: ocurre solo, dentro de la
//  comanda (services/inventarioService.js). Tampoco se consulta desde el
//  cobro: al cliente se le restan productos de su cuenta, no existencias.
//
//  Todo el router exige rol admin: el mesero no ve el inventario.
// ============================================================
const inventarioModel = require('../models/inventarioModel');
const inventarioService = require('../services/inventarioService');
const productoModel = require('../models/productoModel');
const { ApiError } = require('../middlewares/errorHandler');

const MAX_NOMBRE = 60;
const MAX_MEDIDA = 16;
const MAX_PROVEEDOR = 60;
const MAX_NOTAS = 220;
// Tope de cordura: 100.000 unidades y 100 millones de pesos por unidad.
const MAX_CANTIDAD = 100000;
const MAX_COSTO_COP = 100000000;

// ─── Validaciones ───────────────────────────────────────────
function validarNombre(valor) {
    const nombre = String(valor ?? '').trim();
    if (nombre.length < 2) throw ApiError.badRequest('El nombre necesita al menos 2 letras');
    if (nombre.length > MAX_NOMBRE) throw ApiError.badRequest(`El nombre no puede pasar de ${MAX_NOMBRE} letras`);
    return nombre;
}

function validarMedida(valor) {
    const medida = String(valor ?? '').trim() || 'unidad';
    if (medida.length > MAX_MEDIDA) throw ApiError.badRequest(`La medida no puede pasar de ${MAX_MEDIDA} letras`);
    return medida;
}

// Número con coma o punto decimal («1,5» y «1.5» valen igual). `defecto`
// sólo se usa cuando el campo no viene; vacío = 0.
function numero(valor, { defecto = 0, min = 0, max = MAX_CANTIDAD, nombre = 'cantidad' } = {}) {
    if (valor === undefined || valor === null || valor === '') return defecto;
    const n = typeof valor === 'string' ? Number(valor.trim().replace(/\s/g, '').replace(',', '.')) : Number(valor);
    if (!Number.isFinite(n)) throw ApiError.badRequest(`"${nombre}" debe ser un número`);
    if (n < min) throw ApiError.badRequest(`"${nombre}" no puede ser negativo`);
    if (n > max) throw ApiError.badRequest(`"${nombre}" es demasiado alto`);
    return Math.round(n * 1000) / 1000;
}

// Fecha 'YYYY-MM-DD' (la del día si no viene). Se acepta también el
// timestamp ISO que manda un selector de fecha y se recorta a su día.
function validarFecha(valor) {
    if (valor === undefined || valor === null || valor === '') {
        return new Date().toLocaleDateString('en-CA');   // en-CA = YYYY-MM-DD
    }
    const texto = String(valor).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
        throw ApiError.badRequest('La fecha de ingreso debe ser AAAA-MM-DD');
    }
    return texto;
}

function textoOpcional(valor, max, nombre) {
    if (valor === undefined || valor === null) return null;
    const texto = String(valor).trim();
    if (!texto) return null;
    if (texto.length > max) throw ApiError.badRequest(`"${nombre}" no puede pasar de ${max} letras`);
    return texto;
}

// Producto del menú que descuenta este artículo (opcional). Se valida
// contra el catálogo para responder 400 con el motivo y no un error de
// clave foránea.
function validarProducto(valor) {
    if (valor === undefined || valor === null || valor === '' || valor === 0) return null;
    const id = Number(valor);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('"producto_id" inválido');
    if (!productoModel.porId(id)) throw ApiError.badRequest('Ese producto del menú no existe');
    return id;
}

// Los campos del artículo que llegan en el cuerpo del POST/PUT. En el PUT
// sólo se devuelven los que vinieron: así se puede cambiar un precio sin
// tocar la existencia.
function camposDe(body, { obligatorios }) {
    const campos = {};
    const trae = (c) => Object.prototype.hasOwnProperty.call(body, c);

    if (obligatorios || trae('nombre')) campos.nombre = validarNombre(body.nombre);
    if (obligatorios || trae('medida')) campos.medida = validarMedida(body.medida);
    if (obligatorios || trae('cantidad')) campos.cantidad = numero(body.cantidad, { nombre: 'cantidad' });
    if (obligatorios || trae('minimo')) campos.minimo = numero(body.minimo, { nombre: 'minimo' });
    if (obligatorios || trae('descuento')) campos.descuento = numero(body.descuento, { defecto: 1, nombre: 'descuento' });
    if (obligatorios || trae('producto_id')) campos.producto_id = validarProducto(body.producto_id);
    if (obligatorios || trae('costo_cop')) campos.costo_cop = numero(body.costo_cop, { max: MAX_COSTO_COP, nombre: 'costo_cop' });
    if (obligatorios || trae('proveedor')) campos.proveedor = textoOpcional(body.proveedor, MAX_PROVEEDOR, 'proveedor');
    if (obligatorios || trae('fecha_ingreso')) campos.fecha_ingreso = validarFecha(body.fecha_ingreso);
    if (obligatorios || trae('notas')) campos.notas = textoOpcional(body.notas, MAX_NOTAS, 'notas');

    return campos;
}

const idDe = (valor) => {
    const id = Number(valor);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('id inválido');
    return id;
};

// ─── GET /api/v1/inventario ─────────────────────────────────
function listar(req, res) {
    return res.json({
        ok: true,
        inventario: inventarioModel.listar(),
        resumen: inventarioModel.resumen(),
    });
}

// ─── GET /api/v1/inventario/:id/movimientos ─────────────────
function movimientos(req, res) {
    const id = idDe(req.params.id);
    if (!inventarioModel.porId(id)) throw ApiError.notFound('Artículo de inventario no encontrado');
    const limite = Math.min(Math.max(Number(req.query.limite) || 50, 1), 200);
    return res.json({ ok: true, movimientos: inventarioModel.movimientos(id, limite) });
}

// ─── POST /api/v1/inventario ────────────────────────────────
function crear(req, res) {
    const campos = camposDe(req.body ?? {}, { obligatorios: true });
    if (inventarioModel.yaExiste(campos.nombre)) {
        throw ApiError.badRequest(`Ya hay un artículo llamado «${campos.nombre}»`);
    }
    // La existencia inicial entra como movimiento: el stock de un artículo
    // siempre es la suma de su libro.
    const articulo = inventarioModel.crearConEntrada(campos, req.user?.id ?? null);
    return res.status(201).json({ ok: true, articulo });
}

// ─── PUT /api/v1/inventario/:id ─────────────────────────────
// Editar los datos del artículo. `cantidad` NO se cambia por aquí (sería un
// ajuste invisible en el libro): para eso están /entrada y /ajuste.
function actualizar(req, res) {
    const id = idDe(req.params.id);
    const actual = inventarioModel.porId(id);
    if (!actual) throw ApiError.notFound('Artículo de inventario no encontrado');

    const campos = camposDe(req.body ?? {}, { obligatorios: false });
    delete campos.cantidad;
    if (campos.nombre && inventarioModel.yaExiste(campos.nombre, id)) {
        throw ApiError.badRequest(`Ya hay un artículo llamado «${campos.nombre}»`);
    }
    return res.json({ ok: true, articulo: inventarioModel.actualizar(id, campos) });
}

// ─── DELETE /api/v1/inventario/:id ──────────────────────────
// Quita el artículo del inventario (y con él su historial de movimientos).
// Las cuentas ya cobradas no se tocan.
function eliminar(req, res) {
    const id = idDe(req.params.id);
    if (!inventarioModel.porId(id)) throw ApiError.notFound('Artículo de inventario no encontrado');
    const { borrados } = inventarioModel.eliminar(id);
    return res.json({ ok: true, borrados });
}

// ─── POST /api/v1/inventario/:id/entrada ────────────────────
// Llegó mercancía: suma existencia.
function entrada(req, res) {
    const id = idDe(req.params.id);
    const cantidad = numero(req.body?.cantidad, { nombre: 'cantidad' });
    if (!(cantidad > 0)) throw ApiError.badRequest('La entrada debe ser mayor que cero');
    const articulo = inventarioService.registrarEntrada(id, cantidad, {
        motivo: textoOpcional(req.body?.motivo, MAX_NOTAS, 'motivo'),
        usuarioId: req.user?.id ?? null,
    });
    return res.json({ ok: true, articulo });
}

// ─── POST /api/v1/inventario/:id/ajuste ─────────────────────
// Conteo físico: el número contado en el local manda y la diferencia queda
// en el libro como ajuste (es donde se ven las mermas).
function ajuste(req, res) {
    const id = idDe(req.params.id);
    const conteo = numero(req.body?.cantidad, { nombre: 'cantidad' });
    const articulo = inventarioService.ajustarConteo(id, conteo, {
        motivo: textoOpcional(req.body?.motivo, MAX_NOTAS, 'motivo'),
        usuarioId: req.user?.id ?? null,
    });
    return res.json({ ok: true, articulo });
}

module.exports = { listar, movimientos, crear, actualizar, eliminar, entrada, ajuste };
