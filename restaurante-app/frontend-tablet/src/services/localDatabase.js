// ============================================================
//  services/localDatabase.js — base de datos LOCAL (sin servidor)
//
//  Guarda todo en el dispositivo con AsyncStorage (o localStorage en
//  el navegador) y responde las mismas operaciones que el backend:
//  login por PIN, mesas y áreas, menú, comandas, cobros y administración.
// ============================================================
import { almacen } from './netLib';

// Cambiamos la clave a v2 para que la tablet cargue el nuevo menú real automáticamente
const CLAVE_DB = 'ibizi_offline_db_v2';
const CLAVE_SESION = 'ibizi_offline_sesion';

// ─── Usuarios de prueba (solo para el modo local) ───────────
export const USUARIOS_DEMO = [
    { id: 1, nombre: 'Administrador', rol: 'admin', pin: '8888' },
    { id: 2, nombre: 'Mesero Principal', rol: 'mesero', pin: '1234' },
];

// ─── Datos iniciales ────────────────────────────────────────
const AREAS_SEED = [
    { id: 1, nombre: 'Jardín', posicion: 2 },
    { id: 2, nombre: 'Interior', posicion: 1 },
    { id: 3, nombre: 'Barra', posicion: 3 },
];

const MESAS_SEED = [
    { id: 1, numero: '1', area_id: 2, capacidad: 4, estado: 'libre' },
    { id: 2, numero: '2', area_id: 2, capacidad: 4, estado: 'libre' },
    { id: 3, numero: '3', area_id: 2, capacidad: 4, estado: 'libre' },
    { id: 4, numero: '4', area_id: 2, capacidad: 4, estado: 'libre' },
    { id: 5, numero: '7', area_id: 1, capacidad: 4, estado: 'libre' },
    { id: 6, numero: '8', area_id: 1, capacidad: 4, estado: 'libre' },
    { id: 7, numero: '9', area_id: 1, capacidad: 6, estado: 'libre' },
    { id: 8, numero: '10', area_id: 1, capacidad: 8, estado: 'libre' },
    { id: 9, numero: 'B1', area_id: 3, capacidad: 1, estado: 'libre' },
    { id: 10, numero: 'B2', area_id: 3, capacidad: 1, estado: 'libre' },
    { id: 11, numero: 'B3', area_id: 3, capacidad: 1, estado: 'libre' },
    { id: 12, numero: 'B4', area_id: 3, capacidad: 1, estado: 'libre' },
    { id: 13, numero: 'B5', area_id: 3, capacidad: 1, estado: 'libre' },
    { id: 14, numero: 'B6', area_id: 3, capacidad: 1, estado: 'libre' },
].map((m) => ({ ...m, activo: 1, token_qr: `local${String(m.id).padStart(28, '0')}` }));

const CATEGORIAS_SEED = [
    { id: 1, nombre: 'Cócteles de la casa', impresora: 'bar', posicion: 1, activo: 1 },
    { id: 2, nombre: 'Piqueos y Antojitos', impresora: 'cocina', posicion: 2, activo: 1 },
    { id: 3, nombre: 'Picadas IBIZA', impresora: 'cocina', posicion: 3, activo: 1 },
    { id: 4, nombre: 'Bebidas', impresora: 'bar', posicion: 4, activo: 1 },
    { id: 5, nombre: 'Cervezas', impresora: 'bar', posicion: 5, activo: 1 },
    { id: 6, nombre: 'Narguiles', impresora: 'bar', posicion: 6, activo: 1 },
];

// Conversión base: Tasa COP de referencia = 4,000 COP por 1 USD.
// El menú vive en PESOS (`precio_cop`); `precio_usd` se conserva como la
// vista en dólares con esta tasa de referencia, igual que hace el backend.
const TASA_COP_REFERENCIA = 4000;
const PRODUCTOS_SEED = [
    // --- CÓCTELES DE LA CASA (Categoría 1) ---
    ['Beso de Ángel', 7.00, 1, 'Leche de coco, ron de coco y limón'],
    ['Blue Océan', 7.00, 1, 'Tequila, agua de coco y limón'],
    ['Bob Marley', 7.00, 1, 'Granadina, piña, blue curacao y ron de coco'],
    ['Dragón Paradise', 7.50, 1, 'Mezcla tropical exótica de la casa'],
    ['Ibiza Black Flame', 7.50, 1, 'Cóctel especial con el toque secreto Ibiza'],
    ['Ibiza Tropical', 7.50, 1, 'Combinación cítrica y dulce de frutas'],
    ['Margarita Ibiza', 7.00, 1, 'Tequila, triple sec y limón al estilo Ibiza'],
    ['Sun Kiss', 6.50, 1, 'Bebida suave y frutal'],

    // --- PIQUEOS Y ANTOJITOS (Categoría 2) ---
    ['Tequeños', 2.50, 2, 'Travesuras crujientes rellenas de queso (10k COP)'],
    ['Empanadas', 4.25, 2, 'Mini empanadas mixtas: 3 carne mechada y 3 de pollo (17k COP)'],
    ['Crispy Chicharrón', 5.75, 2, 'Chicharrón crujiente con guacamole fresco y cremoso (23k COP)'],
    ['IBIZA BBQ Wings', 6.75, 2, 'Alitas de pollo doradas y jugosas bañadas en salsa BBQ de la casa - 6 unid (27k COP)'],

    // --- PICADAS IBIZA (Categoría 3) ---
    ['Picada 1 Persona', 6.75, 3, 'Carne, pollo, chorizo y arepita frita (27k COP)'],
    ['Picada para 2 Personas', 9.50, 3, 'Carne, pollo, chicharrón, chorizo, papitas colombianas y arepitas fritas (38k COP)'],
    ['Picada 4 Personas', 12.50, 3, 'Carne, pollo, chicharrón, chorizo, papitas colombianas y arepitas fritas (50k COP)'],

    // --- BEBIDAS (Categoría 4) ---
    ['Coca-Cola Personal', 0.75, 4, 'Gaseosa personal (3k COP)'],
    ['Coca-Cola 1.25L', 1.50, 4, 'Gaseosa 1.25 Litros (6k COP)'],
    ['Coca-Cola 2L', 2.00, 4, 'Gaseosa 2 Litros (8k COP)'],
    ['Coca-Cola de Lata', 0.88, 4, 'Lata 350ml (3,500 COP)'],
    ['7up', 0.75, 4, 'Gaseosa personal (3k COP)'],
    ['Malta', 0.75, 4, 'Bebida de malta (3k COP)'],
    ['Caroreña Lata', 1.38, 4, 'Sangría en lata (5,500 COP)'],
    ['Lipton', 1.25, 4, 'Té helado (5k COP)'],
    ['Gatorade Azul', 1.25, 4, 'Bebida hidratante (5k COP)'],
    ['Soda', 0.50, 4, 'Agua carbonatada (2k COP)'],
    ['Aguas Personales', 0.75, 4, 'Agua mineral (3k COP)'],

    // --- CERVEZAS (Categoría 5) ---
    ['Light Botella', 0.75, 5, 'Cerveza en botella (3k COP)'],
    ['Light Lata', 1.08, 5, 'Cerveza en lata (4,300 COP)'],
    ['Light Negra', 0.75, 5, 'Cerveza negra (3k COP)'],
    ['Solera Azul Lata', 1.00, 5, 'Cerveza Premium en lata (4k COP)'],
    ['Solera Verde Lata', 1.00, 5, 'Cerveza Premium en lata (4k COP)'],
    ['Solera Verde Botella', 0.88, 5, 'Cerveza Premium en botella (3,500 COP)'],
    ['Cubo de 10 Cervezas', 8.88, 5, 'Balde con 10 cervezas nacionales (35,500 COP)'],

    // --- NARGUILES (Categoría 6) ---
    ['Hookah Servicio (1 refill + 1/2 carbón)', 3.75, 6, 'Servicio de hookah con 1 refill y medio carbón (15k COP)'],
    ['Hookah Servicio (2 refills)', 5.75, 6, 'Servicio de hookah completo con 2 refills (23k COP)'],
].map(([nombre, precio_usd, categoria_id, descripcion, opciones = []], i) => ({
    id: i + 1,
    categoria_id,
    nombre,
    descripcion,
    precio_cop: Math.round(precio_usd * TASA_COP_REFERENCIA),
    precio_usd,
    imagen: null,
    opciones,
    disponible: 1,
    activo: 1,
}));

const TASAS_SEED = [
    { moneda: 'USD', tasa: 1, fecha: hoy() },
    { moneda: 'COP', tasa: TASA_COP_REFERENCIA, fecha: hoy() },
    { moneda: 'VES', tasa: 36.5, fecha: hoy() },
];

function hoy() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function estadoInicial() {
    return {
        areas: AREAS_SEED,
        mesas: MESAS_SEED,
        categorias: CATEGORIAS_SEED,
        productos: PRODUCTOS_SEED,
        tasas: TASAS_SEED,
        ordenes: [],
        detalles: [],   
        pagos: [],      
        siguiente_orden: 1000,
        siguiente_detalle: 1,
        siguiente_producto: 100,
        siguiente_categoria: 10,
    };
}

// ─── Estado en memoria + persistencia ───────────────────────
let db = null;
let cargando = null;

function persistir() {
    try {
        almacen.setItem(CLAVE_DB, JSON.stringify(db)).catch(() => {});
    } catch { /* sin almacenamiento */ }
}

export async function abrirBaseLocal({ reiniciar = false } = {}) {
    if (cargando && !reiniciar) return cargando;
    cargando = (async () => {
        try {
            const crudo = reiniciar ? null : await almacen.getItem(CLAVE_DB);
            db = crudo ? JSON.parse(crudo) : estadoInicial();
        } catch {
            db = estadoInicial();
        }
        persistir();
        return db;
    })();
    return cargando;
}

export async function reiniciarBaseLocal() {
    db = estadoInicial();
    cargando = Promise.resolve(db);
    persistir();
    await almacen.removeItem?.(CLAVE_SESION).catch?.(() => {});
    return db;
}

function base() {
    if (!db) db = estadoInicial();
    return db;
}

// ─── Utilidades ─────────────────────────────────────────────
const redondear = (n) => Math.round(Number(n) * 100) / 100;
const fechaHora = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

const areaDe = (mesa) => base().areas.find((a) => a.id === mesa.area_id);
const productoDe = (id) => base().productos.find((p) => p.id === Number(id));

function itemsDe(ordenId) {
    return base().detalles.filter((d) => d.orden_id === ordenId);
}

function pagosDe(ordenId) {
    return base().pagos.filter((p) => p.orden_id === ordenId);
}

function totalesDe(ordenId) {
    const items = itemsDe(ordenId);
    const total_usd = redondear(items.reduce((s, i) => s + i.subtotal_usd, 0));
    // El importe de la cuenta en pesos (la moneda del menú sale del propio ítem)
    const total_cop = redondear(items.reduce((s, i) => s + (i.subtotal_cop ?? 0), 0));
    const pagado_usd = redondear(pagosDe(ordenId).reduce((s, p) => s + p.monto_usd, 0));
    const pagado_cop = redondear(pagosDe(ordenId).reduce((s, p) => s + (p.monto_cop ?? 0), 0));
    return {
        total_usd,
        total_cop,
        pagado_usd,
        pagado_cop,
        saldo_usd: redondear(Math.max(total_usd - pagado_usd, 0)),
        saldo_cop: redondear(Math.max(total_cop - pagado_cop, 0)),
    };
}

function ordenPublica(orden) {
    const mesa = base().mesas.find((m) => m.id === orden.mesa_id) ?? {};
    const items = itemsDe(orden.id).map((i) => ({
        producto_id: i.producto_id,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_unitario_cop: i.precio_unitario_cop ?? null,
        subtotal_cop: i.subtotal_cop ?? null,
        precio_unitario_usd: i.precio_unitario_usd,
        subtotal_usd: i.subtotal_usd,
        notas: i.notas ?? null,
    }));
    const { total_usd, total_cop, pagado_usd, pagado_cop, saldo_usd, saldo_cop } = totalesDe(orden.id);
    return {
        id: orden.id,
        mesa_id: orden.mesa_id,
        mesa_numero: mesa.numero ?? String(orden.mesa_id),
        area_nombre: areaDe(mesa)?.nombre ?? '',
        estado: orden.estado,
        personas: orden.personas ?? null,
        creado_en: orden.creado_en,
        items,
        totales: { total_usd, total_cop, subtotal_usd: total_usd },
        cuenta: {
            total_usd,
            total_cop,
            pagado_usd,
            pagado_cop,
            saldo_usd,
            saldo_cop,
            saldo_por_moneda: { COP: saldo_cop },
            abonos: pagosDe(orden.id).map((p) => ({
                moneda: p.moneda,
                monto: p.monto,
                monto_usd: p.monto_usd,
                monto_cop: p.monto_cop ?? null,
                metodo: p.metodo,
                persona: p.persona ?? null,
                fecha: p.fecha,
            })),
        },
    };
}

// ─── Sesión / login ─────────────────────────────────────────
export function loginLocal(pin) {
    const usuario = USUARIOS_DEMO.find((u) => u.pin === String(pin));
    if (!usuario) return null;
    const sesion = {
        token: `local-${usuario.rol}-${Date.now()}`,
        usuario: { id: usuario.id, nombre: usuario.nombre, rol: usuario.rol, activo: 1 },
    };
    try { almacen.setItem(CLAVE_SESION, JSON.stringify(sesion)).catch(() => {}); } catch { /* noop */ }
    return sesion;
}

// ─── Lecturas ───────────────────────────────────────────────
export function listarAreas() {
    return [...base().areas].sort((a, b) => a.posicion - b.posicion);
}

export function listarMesas(areaId = null) {
    const b = base();
    return b.mesas
        .filter((m) => (areaId ? m.area_id === Number(areaId) : true))
        .map((m) => {
            const abierta = b.ordenes.find((o) => o.mesa_id === m.id && o.estado === 'abierta');
            const { total_usd } = abierta ? totalesDe(abierta.id) : { total_usd: 0 };
            return {
                ...m,
                area_nombre: areaDe(m)?.nombre ?? '',
                area_posicion: areaDe(m)?.posicion ?? 0,
                estado: abierta ? 'ocupada' : m.estado,
                total_acumulado_usd: redondear(total_usd),
                orden_id: abierta?.id ?? null,
                personas: abierta?.personas ?? null,
            };
        });
}

export function detalleMesa(id) {
    const mesa = listarMesas().find((m) => m.id === Number(id));
    if (!mesa) return null;
    const abierta = base().ordenes.find((o) => o.mesa_id === mesa.id && o.estado === 'abierta');
    return { mesa, orden_abierta: abierta ? ordenPublica(abierta) : null };
}

export function menuLocal() {
    const b = base();
    return {
        ok: true,
        moneda_base: 'USD',
        tasas: b.tasas,
        categorias: [...b.categorias]
            .filter((c) => c.activo)
            .sort((a, b2) => a.posicion - b2.posicion)
            .map((c) => ({
                id: c.id,
                nombre: c.nombre,
                impresora: c.impresora,
                productos: b.productos
                    .filter((p) => p.categoria_id === c.id && p.activo)
                    .map((p) => ({
                        id: p.id, 
                        nombre: p.nombre, 
                        descripcion: p.descripcion,
                        precio_cop: p.precio_cop,
                        precio_usd: p.precio_usd, 
                        imagen: p.imagen,
                        opciones: p.opciones ?? [],
                        disponible: p.disponible,
                        activo: p.activo
                    })),
            })),
    };
}

export function tasasLocal() {
    return { ok: true, tasas: base().tasas };
}

export function listarOrdenesAbiertas() {
    return base().ordenes
        .filter((o) => o.estado === 'abierta')
        .map((o) => ordenPublica(o));
}

export function detalleOrden(id) {
    const orden = base().ordenes.find((o) => o.id === Number(id));
    return orden ? ordenPublica(orden) : null;
}

// ─── CRUD Menú y Productos (Gestión Manual Offline) ───────
export function guardarProducto(productoData) {
    const b = base();
    let prod = null;

    if (productoData.id) {
        prod = b.productos.find((p) => p.id === Number(productoData.id));
    }

    if (prod) {
        // Actualizar existente
        prod.nombre = productoData.nombre ?? prod.nombre;
        prod.categoria_id = Number(productoData.categoria_id ?? prod.categoria_id);
        prod.descripcion = productoData.descripcion ?? prod.descripcion;
        if (productoData.precio_cop !== undefined) {
            prod.precio_cop = Math.round(Number(productoData.precio_cop) || 0);
            prod.precio_usd = redondear(prod.precio_cop / TASA_COP_REFERENCIA);
        } else if (productoData.precio_usd !== undefined) {
            prod.precio_usd = Number(productoData.precio_usd);
            prod.precio_cop = Math.round(prod.precio_usd * TASA_COP_REFERENCIA);
        }
        prod.imagen = productoData.imagen ?? prod.imagen;
        prod.disponible = productoData.disponible !== undefined ? (productoData.disponible ? 1 : 0) : prod.disponible;
    } else {
        // Crear nuevo
        prod = {
            id: b.siguiente_producto++,
            categoria_id: Number(productoData.categoria_id || 1),
            nombre: productoData.nombre || 'Nuevo Producto',
            descripcion: productoData.descripcion || '',
            precio_cop: Math.round(Number(productoData.precio_cop ?? (Number(productoData.precio_usd) || 0) * TASA_COP_REFERENCIA) || 0),
            precio_usd: Number(productoData.precio_usd ?? (Number(productoData.precio_cop) || 0) / TASA_COP_REFERENCIA),
            imagen: productoData.imagen || null,
            opciones: [],
            disponible: 1,
            activo: 1,
        };
        b.productos.push(prod);
    }

    persistir();
    return { ok: true, producto: prod };
}

export function eliminarProducto(id) {
    const b = base();
    const index = b.productos.findIndex((p) => p.id === Number(id));
    if (index !== -1) {
        b.productos[index].activo = 0; // Desactivación lógica
        persistir();
    }
    return { ok: true };
}

export function toggleDisponibleProducto(id) {
    const b = base();
    const prod = b.productos.find((p) => p.id === Number(id));
    if (prod) {
        prod.disponible = prod.disponible ? 0 : 1;
        persistir();
    }
    return { ok: true, disponible: prod?.disponible };
}

export function guardarCategoria(catData) {
    const b = base();
    let cat = catData.id ? b.categorias.find((c) => c.id === Number(catData.id)) : null;

    if (cat) {
        cat.nombre = catData.nombre ?? cat.nombre;
        cat.impresora = catData.impresora ?? cat.impresora;
    } else {
        cat = {
            id: b.siguiente_categoria++,
            nombre: catData.nombre || 'Nueva Categoría',
            impresora: catData.impresora || 'bar',
            posicion: b.categorias.length + 1,
            activo: 1,
        };
        b.categorias.push(cat);
    }

    persistir();
    return { ok: true, categoria: cat };
}

// Borra una categoría del catálogo local (modo sin servidor). Igual que el
// backend, se NIEGA si todavía tiene productos: se quedarían sin categoría
// (y sin impresora, que vive en la categoría).
export function eliminarCategoria(id) {
    const b = base();
    const numero = Number(id);
    const cat = b.categorias.find((c) => c.id === numero);
    if (!cat) return { error: 'Categoría no encontrada', status: 404 };

    const productos = b.productos.filter((p) => Number(p.categoria_id) === numero).length;
    if (productos > 0) {
        return {
            error: `«${cat.nombre}» todavía tiene ${productos} producto${productos === 1 ? '' : 's'}. `
                + 'Muévelos a otra categoría o elimínalos antes de borrarla.',
            status: 400,
        };
    }

    b.categorias = b.categorias.filter((c) => c.id !== numero);
    persistir();
    return {
        ok: true,
        mensaje: `Categoría «${cat.nombre}» eliminada del menú`,
        categoria_id: numero,
    };
}

// ─── Escrituras de Órdenes y Pagos ──────────────────────────
export function abrirOrden({ mesa_id, personas = null }) {
    const b = base();
    const mesa = b.mesas.find((m) => m.id === Number(mesa_id));
    if (!mesa) return { error: 'La mesa no existe', status: 404 };

    const yaAbierta = b.ordenes.find((o) => o.mesa_id === mesa.id && o.estado === 'abierta');
    if (yaAbierta) return { orden: ordenPublica(yaAbierta) };

    const orden = {
        id: b.siguiente_orden++,
        mesa_id: mesa.id,
        estado: 'abierta',
        personas: Number(personas) > 0 ? Number(personas) : null,
        creado_en: fechaHora(),
    };
    b.ordenes.push(orden);
    persistir();
    return { orden: ordenPublica(orden) };
}

export function agregarItemsLocal(ordenId, items, menu = null) {
    const b = base();
    const orden = b.ordenes.find((o) => o.id === Number(ordenId));
    if (!orden) return { error: 'Orden no encontrada', status: 404 };
    if (orden.estado !== 'abierta') return { error: 'La cuenta ya está cerrada', status: 400 };

    const agregados = [];
    for (const item of items ?? []) {
        const producto = productoDe(item.producto_id);
        if (!producto) return { error: `Producto ${item.producto_id} no existe`, status: 400 };
        const cantidad = Math.max(1, Number(item.cantidad) || 1);
        const precioCop = Number(producto.precio_cop) || 0;
        const precioUsd = Number(producto.precio_usd) || 0;
        const detalle = {
            id: b.siguiente_detalle++,
            orden_id: orden.id,
            producto_id: producto.id,
            nombre: producto.nombre,
            cantidad,
            precio_unitario_cop: precioCop,
            subtotal_cop: redondear(precioCop * cantidad),
            precio_unitario_usd: precioUsd,
            subtotal_usd: redondear(precioUsd * cantidad),
            notas: item.notas ?? null,
        };
        b.detalles.push(detalle);
        agregados.push(detalle);
    }

    const mesa = b.mesas.find((m) => m.id === orden.mesa_id);
    if (mesa) mesa.estado = 'ocupada';

    void menu;
    persistir();
    return { items: agregados.map((i) => ({
        producto_id: i.producto_id, nombre: i.nombre, cantidad: i.cantidad,
        precio_unitario_cop: i.precio_unitario_cop, subtotal_cop: i.subtotal_cop,
        precio_unitario_usd: i.precio_unitario_usd, subtotal_usd: i.subtotal_usd, notas: i.notas,
    })) };
}

export function pagarLocal(ordenId, pago, tasas) {
    const b = base();
    const orden = b.ordenes.find((o) => o.id === Number(ordenId));
    if (!orden) return { error: 'Orden no encontrada', status: 404 };

    const moneda = String(pago?.moneda ?? 'USD').toUpperCase();
    const monto = Number(pago?.monto_recibido);
    if (!Number.isFinite(monto) || monto <= 0) return { error: 'Monto inválido', status: 400 };

    const tasasActuales = tasas ?? b.tasas;
    const tasa = Number(tasasActuales.find?.((t) => t.moneda === moneda)?.tasa ?? 1) || 1;
    const tasaCop = Number(tasasActuales.find?.((t) => t.moneda === 'COP')?.tasa ?? TASA_COP_REFERENCIA) || TASA_COP_REFERENCIA;
    const montoUsd = redondear(moneda === 'USD' ? monto : monto / tasa);

    const { saldo_usd, saldo_cop } = totalesDe(orden.id);
    const pagoUsd = redondear(Math.min(montoUsd, saldo_usd));
    // El importe aplicado en pesos (la moneda de la cuenta)
    const pagoCop = redondear(Math.min(
        moneda === 'COP' ? monto : montoUsd * tasaCop,
        saldo_cop
    ), 0);

    b.pagos.push({
        orden_id: orden.id,
        moneda,
        monto: redondear(monto),
        monto_cop: pagoCop,
        monto_usd: pagoUsd,
        metodo: pago?.metodo ?? 'efectivo',
        persona: pago?.persona ?? null,
        fecha: fechaHora(),
    });

    const restante = redondear(saldo_usd - pagoUsd);
    if (restante <= 0.005) {
        orden.estado = 'pagada';
        const mesa = b.mesas.find((m) => m.id === orden.mesa_id);
        if (mesa) mesa.estado = 'libre';
    }

    persistir();
    const pública = ordenPublica(orden);
    return { orden_estado: orden.estado, cuenta: pública.cuenta, orden: pública };
}

export function cancelarOrdenLocal(ordenId) {
    const b = base();
    const orden = b.ordenes.find((o) => o.id === Number(ordenId));
    if (!orden) return { error: 'Orden no encontrada', status: 404 };
    orden.estado = 'cancelada';
    const mesa = b.mesas.find((m) => m.id === orden.mesa_id);
    if (mesa) mesa.estado = 'libre';
    persistir();
    return { ok: true, mensaje: 'Orden cancelada' };
}

export function reporteDiaLocal() {
    const b = base();
    const ventas = b.ordenes
        .filter((o) => b.pagos.some((p) => p.orden_id === o.id))
        .map((o) => {
            const pública = ordenPublica(o);
            return {
                id: o.id,
                numero: pública.mesa_numero,
                area_nombre: pública.area_nombre,
                pagado_usd: pública.cuenta.pagado_usd,
                cobros: b.pagos.filter((p) => p.orden_id === o.id).length,
                ultimo_cobro_en: b.pagos.filter((p) => p.orden_id === o.id).slice(-1)[0]?.fecha ?? null,
            };
        });
    const total = redondear(ventas.reduce((s, v) => s + v.pagado_usd, 0));
    return {
        desde: null,
        ordenes: b.ordenes.map(ordenPublica),
        ventas,
        total_ordenes: b.ordenes.length,
        ordenes_pagadas: b.ordenes.filter((o) => o.estado === 'pagada').length,
        ordenes_canceladas: b.ordenes.filter((o) => o.estado === 'cancelada').length,
        ordenes_abiertas: b.ordenes.filter((o) => o.estado === 'abierta').length,
        total_vendido_usd: total,
        total_vendido_por_moneda: { USD: total, COP: 0, VES: 0 },
        por_metodo: {},
    };
}

export default {
    abrirBaseLocal,
    reiniciarBaseLocal,
    USUARIOS_DEMO,
    loginLocal,
    listarAreas,
    listarMesas,
    detalleMesa,
    menuLocal,
    tasasLocal,
    listarOrdenesAbiertas,
    detalleOrden,
    guardarProducto,
    eliminarProducto,
    toggleDisponibleProducto,
    guardarCategoria,
    abrirOrden,
    agregarItemsLocal,
    pagarLocal,
    cancelarOrdenLocal,
    reporteDiaLocal,
};