// ============================================================
//  controllers/productoController.js — catálogo editable (admin)
//
//  El panel de administración de la tablet usa estos endpoints para
//  cambiar nombres y precios, y para dar de alta un producto nuevo con
//  solo nombre, precio, imagen y categoría (creándola si no existe).
//
//  Todo es de administración: la tablet de meseros no los usa.
//
//  Además de tocar SQLite, cada cambio se publica en Cloud Firestore (el
//  menú que lee el cliente por QR). Esa publicación va EN SEGUNDO PLANO:
//  si la laptop está sin internet, guardar el producto funciona igual y el
//  fallo queda en logs/error.log (ver services/firestoreSync.js).
// ============================================================
const productoModel = require('../models/productoModel');
const categoriaModel = require('../models/categoriaModel');
const tasaModel = require('../models/tasaModel');
const historialPrecioModel = require('../models/historialPrecioModel');
const firestoreSync = require('../services/firestoreSync');
const imagenesCloud = require('../services/imagenesCloud');
const { validarMiniatura } = require('../services/miniaturas');
const { aCop, tasaDe, redondear } = require('../services/monedaService');
const { ApiError } = require('../middlewares/errorHandler');

const MAX_NOMBRE = 60;
const MAX_DESCRIPCION = 220;
const MAX_CATEGORIA = 40;
// El precio del menú está en PESOS: 100 millones es un techo de cordura
// (en dólares ese mismo tope sería 100.000).
const MAX_PRECIO_COP = 100000000;
const MAX_GRUPOS = 8;
const MAX_OPCIONES_GRUPO = 20;
const IMPRESORAS = ['bar', 'parrilla', 'ambas'];

// ─── Validaciones ───────────────────────────────────────────
function validarNombre(valor) {
    const nombre = String(valor ?? '').trim();
    if (nombre.length < 2) throw ApiError.badRequest('El nombre necesita al menos 2 letras');
    if (nombre.length > MAX_NOMBRE) throw ApiError.badRequest(`El nombre no puede pasar de ${MAX_NOMBRE} letras`);
    return nombre;
}

function validarDescripcion(valor) {
    if (valor === undefined || valor === null) return null;
    const texto = String(valor).trim();
    if (!texto) return null;
    if (texto.length > MAX_DESCRIPCION) throw ApiError.badRequest(`La descripción no puede pasar de ${MAX_DESCRIPCION} letras`);
    return texto;
}

// Precio en pesos: se acepta número o texto con coma decimal. También se
// acepta el punto o el espacio de los miles («26.000» / «26 000»), que es
// como la gente escribe los pesos.
// «26.000» / «26000» / «6,50» → número. Si TODOS los separadores son de
// miles (grupos de 3) se quitan: «3.400» son tres mil cuatrocientos, no 3,4
// (en pesos esa diferencia es enorme). Si hay un último grupo de 1-2
// dígitos, el separador es decimal: «6,50» = 6.5.
function parsearNumero(valor) {
    if (typeof valor !== 'string') return Number(valor);
    const limpio = valor.trim().replace(/\s/g, '');
    const miles = /^\d{1,3}([.,]\d{3})+$/.test(limpio);
    return Number(miles ? limpio.replace(/[.,]/g, '') : limpio.replace(',', '.'));
}

function validarNumeroPrecio(valor) {
    const numero = parsearNumero(valor);
    if (!Number.isFinite(numero)) throw ApiError.badRequest('El precio debe ser un número');
    if (numero < 0) throw ApiError.badRequest('El precio no puede ser negativo');
    if (numero > MAX_PRECIO_COP) throw ApiError.badRequest('El precio es demasiado alto');
    return numero;
}

// Precio del menú en pesos: el peso no tiene centavos.
function validarPrecio(valor) {
    return Math.round(validarNumeroPrecio(valor));
}

// Precio del menú en PESOS. Manda `precio_cop`; por compatibilidad con las
// aplicaciones ya instaladas se sigue aceptando `precio_usd` (se convierte
// con la tasa del día). Devuelve null si el cuerpo no trae precio.
function precioCopDe(body) {
    const trae = (v) => v !== undefined && v !== null && v !== '';
    if (trae(body.precio_cop)) return validarPrecio(body.precio_cop);
    if (trae(body.precio_usd)) {
        const usd = validarNumeroPrecio(body.precio_usd);
        const { tasas } = tasaModel.tasasDeHoy();
        const cop = aCop(usd, 'USD', tasas);
        if (cop == null) {
            throw ApiError.badRequest('No hay tasa del peso registrada para convertir el precio');
        }
        return Math.round(cop);
    }
    return null;
}

// Espejo informativo en dólares del precio en pesos (columna heredada).
// La vista que se devuelve al cliente la recalcula el modelo en cada lectura.
function espejoUsd(precioCop) {
    const { tasas } = tasaModel.tasasDeHoy();
    const tasa = tasaDe('COP', tasas);
    if (!tasa) return redondear(precioCop);
    return redondear(precioCop / tasa);
}

// Tasa del peso (pesos por 1 USD) para recalcular precios.
function validarTasaCop(valor) {
    const tasa = parsearNumero(valor);
    if (!Number.isFinite(tasa) || tasa <= 0) {
        throw ApiError.badRequest('La tasa del peso debe ser un número mayor que 0');
    }
    if (tasa > MAX_PRECIO_COP) throw ApiError.badRequest('La tasa del peso es demasiado alta');
    return tasa;
}

// Tasa del peso que se está usando hoy en el menú.
function tasaCopDeHoy() {
    const { tasas } = tasaModel.tasasDeHoy();
    const tasa = tasaDe('COP', tasas);
    return tasa && tasa > 0 ? tasa : null;
}

// Deja el precio en el historial con su referencia en dólares (la tasa del
// día). Se llama en cada alta y en cada cambio de precio: es la memoria que
// permite recalcular en pesos cuando la tasa cambie sin mover el dólar.
function registrarPrecio(producto, { motivo = 'manual', usuarioId = null, precioUsd = null } = {}) {
    if (!producto) return null;
    const cop = Number(producto.precio_cop);
    if (!Number.isFinite(cop) || cop <= 0) return null;
    const tasa = tasaCopDeHoy();
    if (tasa == null) return null;
    return historialPrecioModel.registrar({
        productoId: producto.id,
        nombreProducto: producto.nombre,
        precioCop: cop,
        precioUsd: precioUsd != null ? precioUsd : cop / tasa,
        tasaUsdCop: tasa,
        motivo,
        usuarioId,
    });
}

// Imagen: ruta local que sirve /uploads o una URL http(s). Vacío = sin imagen.
function validarImagen(valor) {
    if (valor === undefined || valor === null) return null;
    const texto = String(valor).trim();
    if (!texto) return null;
    if (texto.length > 400) throw ApiError.badRequest('La ruta de la imagen es demasiado larga');
    if (!/^(\/uploads\/[\w./-]+|https?:\/\/\S+)$/i.test(texto)) {
        throw ApiError.badRequest('La imagen debe ser una ruta /uploads/… o una dirección http(s)');
    }
    return texto;
}

// Miniatura de la foto (data URL JPEG que arma la tablet). Es la que viaja
// a Firestore para que el menú de internet muestre la foto aunque el sitio
// publicado todavía no la tenga. `undefined` = no se toca; '' o null = se
// borra (producto sin foto).
function validarMiniaturaDe(body) {
    const r = validarMiniatura(body.imagen_min);
    if (!r.ok) throw ApiError.badRequest(r.motivo);
    return r.valor;
}

// Nombre de categoría: mismo criterio que el del producto pero con el
// límite de las categorías (se ven en unas "chips" estrechas).
function validarNombreCategoria(valor) {
    const nombre = String(valor ?? '').trim();
    if (nombre.length < 2) throw ApiError.badRequest('El nombre de la categoría necesita al menos 2 letras');
    if (nombre.length > MAX_CATEGORIA) throw ApiError.badRequest(`El nombre de la categoría no puede pasar de ${MAX_CATEGORIA} letras`);
    return nombre;
}

// Opciones y modificadores: lista de grupos
//   [{ nombre: 'Licor base', multiple: false, opciones: ['Vodka', 'Ron'] }]
// Se guarda como JSON en productos.opciones. `[]` (o null) = sin
// personalización: el mesero agrega el producto directo.
function validarOpciones(valor) {
    if (valor === undefined) return undefined;
    if (valor === null || valor === '') return [];

    let grupos = valor;
    if (typeof grupos === 'string') {
        try {
            grupos = JSON.parse(grupos);
        } catch {
            throw ApiError.badRequest('Las opciones no tienen un formato válido');
        }
    }
    if (!Array.isArray(grupos)) throw ApiError.badRequest('Las opciones deben ser una lista de grupos');
    if (grupos.length > MAX_GRUPOS) throw ApiError.badRequest(`Máximo ${MAX_GRUPOS} grupos de opciones`);

    const limpios = [];
    const vistos = new Set();
    for (const grupo of grupos) {
        const nombre = String(grupo?.nombre ?? '').trim();
        if (nombre.length < 2) throw ApiError.badRequest('Cada grupo de opciones necesita un nombre');
        if (nombre.length > MAX_NOMBRE) throw ApiError.badRequest(`«${nombre}»: el nombre del grupo es muy largo`);

        const clave = nombre.toLowerCase();
        if (vistos.has(clave)) throw ApiError.badRequest(`El grupo «${nombre}» está repetido`);
        vistos.add(clave);

        const opciones = [...new Set((Array.isArray(grupo?.opciones) ? grupo.opciones : [])
            .map((o) => String(o ?? '').trim())
            .filter(Boolean))];
        if (!opciones.length) throw ApiError.badRequest(`El grupo «${nombre}» no tiene opciones`);
        if (opciones.length > MAX_OPCIONES_GRUPO) {
            throw ApiError.badRequest(`«${nombre}»: máximo ${MAX_OPCIONES_GRUPO} opciones`);
        }
        if (opciones.some((o) => o.length > MAX_NOMBRE)) {
            throw ApiError.badRequest(`«${nombre}»: una opción es demasiado larga`);
        }

        limpios.push({ nombre, multiple: !!grupo?.multiple, opciones });
    }
    return limpios;
}

// Categoría: llega `categoria_id` o `categoria_nombre` (se crea si no existe).
function resolverCategoria({ categoriaId, categoriaNombre, impresora }) {
    if (categoriaId !== undefined && categoriaId !== null && categoriaId !== '') {
        const id = Number(categoriaId);
        if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('Categoría inválida');
        const cat = categoriaModel.porId(id);
        if (!cat) throw ApiError.badRequest('La categoría indicada no existe');
        return cat;
    }

    const nombre = String(categoriaNombre ?? '').trim();
    if (nombre.length < 2) throw ApiError.badRequest('Indica la categoría del producto');
    if (nombre.length > MAX_CATEGORIA) throw ApiError.badRequest('El nombre de la categoría es muy largo');

    const existente = categoriaModel.porNombre(nombre);
    if (existente) return existente;

    const destino = IMPRESORAS.includes(impresora) ? impresora : 'bar';
    const creada = categoriaModel.crear({ nombre, impresora: destino });
    // Al menú público también: un producto cuyo tipo de plato crea la
    // categoría al vuelo quedaría invisible sin su documento.
    firestoreSync.sincronizarCategoriaEnSegundoPlano(creada);
    return creada;
}

// ─── GET /api/v1/productos  (admin) ─────────────────────────
// Catálogo completo (incluye productos apagados) agrupado por categoría.
function listar(req, res) {
    const categorias = categoriaModel.listar();
    const productos = productoModel.listarTodos();
    const agrupado = categorias.map((c) => ({
        ...c,
        productos: productos.filter((p) => p.categoria_id === c.id),
    }));
    return res.json({ ok: true, categorias: agrupado, productos });
}

// ─── POST /api/v1/productos  (admin) ────────────────────────
// Crea un producto. Si la categoría no existe, la crea.
function crear(req, res) {
    const body = req.body ?? {};
    const categoria = resolverCategoria({
        categoriaId: body.categoria_id,
        categoriaNombre: body.categoria_nombre ?? body.categoria,
        impresora: body.impresora,
    });

    const nombre = validarNombre(body.nombre);
    if (productoModel.yaExiste(categoria.id, nombre)) {
        throw ApiError.badRequest(`Ya existe «${nombre}» en ${categoria.nombre}`);
    }

    const precioCop = precioCopDe(body);
    if (precioCop == null) throw ApiError.badRequest('Indica el precio en pesos');

    const producto = productoModel.crear({
        categoriaId: categoria.id,
        nombre,
        descripcion: validarDescripcion(body.descripcion),
        precioCop,
        precioUsd: espejoUsd(precioCop),
        imagen: validarImagen(body.imagen),
        imagenMin: validarMiniaturaDe(body) ?? null,
        opciones: validarOpciones(body.opciones) ?? [],
        disponible: body.disponible === 0 ? 0 : 1,
    });

    // Primer precio del producto: queda en el historial con su referencia
    // en dólares, que es la que se conservará si cambia la tasa.
    registrarPrecio(producto, { motivo: 'inicial', usuarioId: req.user?.id });

    // La categoría también: si nació en este alta, su documento tiene que
    // existir en Firestore o el producto quedaría fuera del menú público.
    firestoreSync.sincronizarCategoriaEnSegundoPlano(categoria);
    firestoreSync.sincronizarProductoEnSegundoPlano(producto);
    // Si la foto elegida vive en el servidor (la galería), se publica sola
    // en el menú del cliente: el dueño no tiene que subirla dos veces.
    imagenesCloud.publicarProductoEnSegundoPlano(producto);

    return res.status(201).json({
        ok: true,
        mensaje: `${producto.nombre} agregado a ${categoria.nombre}`,
        producto: { ...producto, categoria_nombre: categoria.nombre },
    });
}

// ─── PUT /api/v1/productos/:id  (admin) ─────────────────────
// Edita lo que llegue: nombre, descripción, precio, imagen, categoría,
// disponibilidad o si el producto está activo en el menú.
function actualizar(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('ID inválido');

    const actual = productoModel.porId(id);
    if (!actual) throw ApiError.notFound('Producto no encontrado');

    const body = req.body ?? {};
    const campos = {};

    if (body.nombre !== undefined) {
        campos.nombre = validarNombre(body.nombre);
        const categoriaDestino = body.categoria_id !== undefined
            ? Number(body.categoria_id)
            : actual.categoria_id;
        if (productoModel.yaExiste(categoriaDestino, campos.nombre)) {
            const otro = productoModel.listarTodos().find(
                (p) => p.categoria_id === categoriaDestino
                    && p.nombre.toLowerCase() === campos.nombre.toLowerCase()
                    && p.id !== id
            );
            if (otro) throw ApiError.badRequest(`Ya existe «${campos.nombre}» en esa categoría`);
        }
    }
    if (body.descripcion !== undefined) campos.descripcion = validarDescripcion(body.descripcion);
    const precioCop = precioCopDe(body);
    if (precioCop != null) {
        campos.precio_cop = precioCop;
        // Espejo heredado: se mantiene para las consultas que aún leen
        // `precio_usd` de la tabla (la vista que se devuelve se recalcula).
        campos.precio_usd = espejoUsd(precioCop);
    }
    if (body.imagen !== undefined) campos.imagen = validarImagen(body.imagen);
    if (body.imagen_min !== undefined) {
        campos.imagen_min = validarMiniaturaDe(body);
    } else if (campos.imagen !== undefined && campos.imagen !== actual.imagen) {
        // La foto cambió y no vino una miniatura nueva en el mismo guardado:
        // se borra la vieja. Sin esto el menú de internet seguiría mostrando
        // la foto anterior (que ya no es la del producto).
        campos.imagen_min = null;
    }
    if (body.opciones !== undefined) {
        campos.opciones = JSON.stringify(validarOpciones(body.opciones) ?? []);
    }
    if (body.disponible !== undefined) campos.disponible = body.disponible ? 1 : 0;
    if (body.activo !== undefined) campos.activo = body.activo ? 1 : 0;

    if (body.categoria_id !== undefined) {
        const cat = resolverCategoria({ categoriaId: body.categoria_id });
        campos.categoria_id = cat.id;
    } else if (body.categoria_nombre !== undefined) {
        const cat = resolverCategoria({ categoriaNombre: body.categoria_nombre, impresora: body.impresora });
        campos.categoria_id = cat.id;
    }

    if (!Object.keys(campos).length) throw ApiError.badRequest('No hay nada que actualizar');

    const producto = productoModel.actualizar(id, campos);

    // Si el dueño cambió el precio a mano, el historial guarda el nuevo
    // importe con su referencia en dólares (la tasa del día).
    if (campos.precio_cop !== undefined && Number(actual.precio_cop) !== Number(producto.precio_cop)) {
        registrarPrecio(producto, { motivo: 'manual', usuarioId: req.user?.id });
    }

    firestoreSync.sincronizarProductoEnSegundoPlano(producto);
    // Cambiar la foto por una de la galería del servidor también la publica
    // en el menú del cliente (sólo actúa si la ruta es local).
    imagenesCloud.publicarProductoEnSegundoPlano(producto);

    return res.json({ ok: true, mensaje: `${producto.nombre} actualizado`, producto });
}

// ─── DELETE /api/v1/productos/:id  (admin) ─────────────────
// Quita el producto del menú. Las comandas ya hechas NO se tocan: cada
// línea guarda su nombre y su precio, así que el historial y la caja
// siguen cuadrando (sólo `producto_id` pasa a NULL).
function eliminar(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('ID inválido');

    const producto = productoModel.porId(id);
    if (!producto) throw ApiError.notFound('Producto no encontrado');

    const { borrados, usos } = productoModel.eliminar(id);
    if (!borrados) throw ApiError.notFound('Producto no encontrado');

    // Se borra del menú público también (en SQLite ya no está).
    firestoreSync.borrarProductoEnSegundoPlano(id);

    return res.json({
        ok: true,
        mensaje: usos > 0
            ? `${producto.nombre} se quitó del menú (${usos} comanda(s) anteriores lo conservan en el historial)`
            : `${producto.nombre} se quitó del menú`,
        producto_id: id,
        usos,
    });
}

// ─── GET /api/v1/productos/historial-precios  (admin) ───────
// Cada precio guardado con su referencia en dólares y la tasa del momento.
// Sin `producto_id` devuelve los últimos movimientos de todo el menú.
function historialPrecios(req, res) {
    let productoId = null;
    if (req.query.producto_id !== undefined && req.query.producto_id !== '') {
        productoId = Number(req.query.producto_id);
        if (!Number.isInteger(productoId) || productoId <= 0) {
            throw ApiError.badRequest('ID de producto inválido');
        }
    }
    return res.json({
        ok: true,
        producto_id: productoId,
        historial: historialPrecioModel.listar({ productoId, limite: req.query.limite }),
    });
}

// ─── POST /api/v1/productos/recalcular-precios  (admin) ─────
// Cambió la tasa del peso (p. ej. de 3.100 a 3.400). Los precios NO se
// mueven en dólares: cada producto conserva la referencia en USD de su
// última fila del historial y desde ahí se calcula el precio en pesos con
// la tasa NUEVA. La respuesta trae, producto por producto, lo que había y
// lo que quedó, para que el dueño lo revise en pantalla.
function recalcularPrecios(req, res) {
    const body = req.body ?? {};
    const { fecha, tasas } = tasaModel.tasasDeHoy();
    const tasaAnterior = tasaDe('COP', tasas);

    const traeTasa = body.tasa_cop !== undefined && body.tasa_cop !== null && body.tasa_cop !== '';
    const tasaNueva = traeTasa ? validarTasaCop(body.tasa_cop) : tasaAnterior;
    if (!Number.isFinite(tasaNueva) || tasaNueva <= 0) {
        throw ApiError.badRequest('Indica la tasa del peso (pesos por 1 USD)');
    }

    // La tasa nueva se guarda primero: si no, las vistas en dólares del
    // menú seguirían saliendo con la vieja y el dueño vería dos números.
    if (tasaNueva !== tasaAnterior) {
        tasaModel.upsertTasa({ moneda: 'COP', tasa: tasaNueva, fecha });
        const { tasas: renovadas } = tasaModel.tasasDeHoy(fecha);
        firestoreSync.sincronizarTasasEnSegundoPlano(renovadas, fecha);
    }

    const referencias = historialPrecioModel.referencias();
    const productos = productoModel.listarTodos().filter((p) => Number(p.precio_cop) > 0);
    const usuarioId = req.user?.id ?? null;
    const cambios = [];

    for (const producto of productos) {
        const anterior = Number(producto.precio_cop);
        const referencia = referencias.get(producto.id);
        const usd = referencia && Number(referencia.precio_usd) > 0
            ? Number(referencia.precio_usd)
            : anterior / tasaNueva;

        // Producto sin historial (base recién migrada): su precio de hoy es
        // la referencia en dólares; se registra y no se mueve.
        const sinHistorial = !referencia;
        const nuevoCop = sinHistorial ? Math.round(anterior) : Math.round(usd * tasaNueva);
        const cambio = nuevoCop !== Math.round(anterior);

        if (cambio) {
            const actualizado = productoModel.actualizar(producto.id, {
                precio_cop: nuevoCop,
                precio_usd: redondear(nuevoCop / tasaNueva),
            });
            historialPrecioModel.registrar({
                productoId: producto.id,
                nombreProducto: actualizado?.nombre ?? producto.nombre,
                precioCop: nuevoCop,
                precioUsd: usd,
                tasaUsdCop: tasaNueva,
                motivo: 'recalculo',
                usuarioId,
            });
            // El menú del cliente (QR) se publica en segundo plano.
            firestoreSync.sincronizarProductoEnSegundoPlano(actualizado);
        } else if (sinHistorial) {
            registrarPrecio(producto, { motivo: 'inicial', usuarioId, precioUsd: usd });
        }

        cambios.push({
            producto_id: producto.id,
            nombre: producto.nombre,
            precio_cop_anterior: Math.round(anterior),
            precio_cop_nuevo: nuevoCop,
            diferencia_cop: nuevoCop - Math.round(anterior),
            precio_usd: redondear(usd),
            // Dólares de referencia con toda su precisión y la tasa con la
            // que se guardaron: es la cuenta que se muestra en pantalla
            // (16.000 @ 3.100 = 5,1613 USD → × 3.400 = 17.548).
            precio_usd_referencia: usd,
            tasa_referencia: referencia ? Number(referencia.tasa_usd_cop) : tasaNueva,
            cambio,
            sin_historial: sinHistorial,
        });
    }

    const actualizados = cambios.filter((c) => c.cambio);
    const resumen = {
        productos: cambios.length,
        actualizados: actualizados.length,
        cambiados: actualizados.length,
        tasa_anterior: tasaAnterior,
        tasa_nueva: tasaNueva,
        total_cop_antes: cambios.reduce((a, c) => a + c.precio_cop_anterior, 0),
        total_cop_despues: cambios.reduce((a, c) => a + c.precio_cop_nuevo, 0),
        total_usd: redondear(cambios.reduce((a, c) => a + c.precio_usd, 0)),
    };

    return res.json({
        ok: true,
        mensaje: actualizados.length
            ? `${actualizados.length} precio${actualizados.length === 1 ? '' : 's'} recalculado${actualizados.length === 1 ? '' : 's'} con la tasa ${tasaNueva} (sin mover el precio en dólares)`
            : `Los ${cambios.length} precios ya estaban calculados con la tasa ${tasaNueva}: el precio en dólares no se mueve y en pesos quedan igual`,
        tasa_usd_cop: tasaNueva,
        fecha,
        resumen,
        cambios,
    });
}

// ─── Categorías ─────────────────────────────────────────────
function listarCategorias(req, res) {
    return res.json({ ok: true, categorias: categoriaModel.listar() });
}

// POST /api/v1/categorias  (admin) — «si no está, que se pueda crear»
function crearCategoria(req, res) {
    const body = req.body ?? {};
    const nombre = validarNombre(body.nombre);
    const impresora = IMPRESORAS.includes(body.impresora) ? body.impresora : 'bar';

    const existente = categoriaModel.porNombre(nombre);
    if (existente) {
        return res.status(200).json({ ok: true, mensaje: `${existente.nombre} ya existía`, categoria: existente });
    }
    const categoria = categoriaModel.crear({ nombre, impresora });
    firestoreSync.sincronizarCategoriaEnSegundoPlano(categoria);
    return res.status(201).json({ ok: true, mensaje: `Categoría ${categoria.nombre} creada`, categoria });
}

// PUT /api/v1/productos/categorias/:id  (admin) — renombrar la categoría
// (y/o cambiar su impresora). Los productos NO se mueven: siguen colgando
// del mismo id, sólo cambia el nombre que se ve en el menú.
function actualizarCategoria(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('ID inválido');

    const actual = categoriaModel.porId(id);
    if (!actual) throw ApiError.notFound('Categoría no encontrada');

    const body = req.body ?? {};
    const campos = {};

    if (body.nombre !== undefined) {
        const nombre = validarNombreCategoria(body.nombre);
        const repetida = categoriaModel.porNombre(nombre);
        if (repetida && repetida.id !== id) {
            throw ApiError.badRequest(`Ya existe una categoría llamada «${repetida.nombre}»`);
        }
        campos.nombre = nombre;
    }
    if (body.impresora !== undefined) {
        if (!IMPRESORAS.includes(body.impresora)) {
            throw ApiError.badRequest('La impresora debe ser bar, parrilla o ambas');
        }
        campos.impresora = body.impresora;
    }
    if (!Object.keys(campos).length) throw ApiError.badRequest('No hay nada que actualizar');

    const categoria = categoriaModel.actualizar(id, campos);
    firestoreSync.sincronizarCategoriaEnSegundoPlano(categoria);
    const productos = productoModel.listarTodos().filter((p) => p.categoria_id === id).length;
    return res.json({
        ok: true,
        mensaje: `Categoría «${categoria.nombre}» actualizada`,
        categoria: { ...categoria, productos },
    });
}

// DELETE /api/v1/productos/categorias/:id  (admin) — quitar una categoría
// del menú. NO se borra si todavía tiene productos: esos quedarían sin
// categoría (y sin impresora, que es de la categoría). El mensaje dice
// cuántos son para que se puedan mover o eliminar primero.
function eliminarCategoria(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('ID inválido');

    const categoria = categoriaModel.porId(id);
    if (!categoria) throw ApiError.notFound('Categoría no encontrada');

    const productos = categoriaModel.contarProductos(id);
    if (productos > 0) {
        throw ApiError.badRequest(
            `«${categoria.nombre}» todavía tiene ${productos} producto${productos === 1 ? '' : 's'}. `
            + 'Muévelos a otra categoría o elimínalos antes de borrarla.'
        );
    }

    const { borrados } = categoriaModel.eliminar(id);
    if (!borrados) throw ApiError.notFound('Categoría no encontrada');

    // Se quita del menú publicado en internet también: si se quedara allí,
    // el cliente vería una categoría vacía que ya no existe en el local.
    firestoreSync.borrarCategoriaEnSegundoPlano(id);

    return res.json({
        ok: true,
        mensaje: `Categoría «${categoria.nombre}» eliminada del menú`,
        categoria_id: id,
    });
}

module.exports = {
    listar,
    crear,
    actualizar,
    eliminar,
    recalcularPrecios,
    historialPrecios,
    listarCategorias,
    crearCategoria,
    actualizarCategoria,
    eliminarCategoria,
};
