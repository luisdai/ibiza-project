// ============================================================
//  services/firestoreMapa.js — documentos de Firestore → menú de la UI
//
//  Módulo PURO (no importa el SDK de Firebase ni toca la red): traduce lo
//  que hay en las colecciones `categorias` / `productos` al MISMO formato
//  que devolvía `GET /api/v1/menu` del backend, para que la interfaz
//  (tarjetas, carrito, precios en pesos) no tenga que cambiar:
//
//      { ok, moneda_base: 'COP', tasas: [...], categorias: [ { …productos } ] }
//
//  ── Forma de los documentos ──────────────────────────────────
//  categorias/{id}  { nombre, impresora, activa, orden }
//  productos/{id}   { categoria_id, nombre, descripcion, precio_cop,
//                     imagen, opciones, disponible, activo, orden }
//  config/tasas     { tasas: [{ moneda, tasa }] }
//
//  El ID del documento es el ID numérico de SQLite (`String(id)`): el
//  pedido viaja al backend local como `producto_id`, así que si el id
//  dejara de ser ese número, la comanda pediría un producto inexistente.
//
//  ── Regla de precio ──────────────────────────────────────────
//  El precio verdadero es `precio_cop` (pesos). La vista en dólares se
//  DERIVA aquí con la tasa del día y SIN redondear, igual que hace el
//  backend (services/monedaService.js). Redondear en medio del camino
//  devolvía «faltan 20 COP» al cobrar.
// ============================================================

// Tipos de impresora válidos (los mismos del backend); cualquier otra cosa
// cae a 'bar' para que la tablet nunca reciba un destino desconocido.
const IMPRESORAS = ['bar', 'parrilla', 'ambas'];

function numero(valor) {
    if (valor === null || valor === undefined || valor === '') return null;
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
}

// Texto recortado o null (Firestore puede traer un string vacío).
function texto(valor) {
    if (valor === null || valor === undefined) return null;
    const t = String(valor).trim();
    return t === '' ? null : t;
}

// El id del documento: número si es numérico (paridad con SQLite), si no,
// el string tal cual. La UI compara ids para elegir la categoría activa y
// el carrito manda `producto_id` al backend, así que el tipo importa.
export function idDeDoc(docId) {
    const s = String(docId ?? '').trim();
    if (s === '') return null;
    return /^\d+$/.test(s) ? Number(s) : s;
}

// ─── Tasas ───────────────────────────────────────────────────
// Acepta el documento `config/tasas` o un array directo. Devuelve siempre
// un array de { moneda, tasa } con tasas positivas y sin duplicados.
export function tasasDeDoc(doc) {
    const crudo = Array.isArray(doc) ? doc : doc?.tasas;
    const lista = Array.isArray(crudo) ? crudo : [];
    const vistas = new Set();
    const tasas = [];
    for (const t of lista) {
        const moneda = String(t?.moneda ?? '').toUpperCase().trim();
        const tasa = numero(t?.tasa);
        if (!moneda || tasa == null || tasa <= 0 || vistas.has(moneda)) continue;
        vistas.add(moneda);
        tasas.push({ moneda, tasa });
    }
    // El USD es la base del sistema de tasas: si falta, se agrega en 1.
    if (!vistas.has('USD')) tasas.push({ moneda: 'USD', tasa: 1 });
    return tasas;
}

function tasaDe(moneda, tasas) {
    return tasas.find((t) => t.moneda === moneda)?.tasa ?? null;
}

// Vista en dólares de un precio definido en pesos (sin redondear, igual
// que el backend). Sin tasa de pesos no se puede derivar: null.
export function precioUsdDesdeCop(precioCop, tasas) {
    const cop = numero(precioCop);
    const tasa = tasaDe('COP', tasas);
    if (cop == null || tasa == null || tasa <= 0) return null;
    return cop / tasa;
}

// ¿Hay con qué calcular los precios en la vista activa? El menú del
// cliente muestra pesos, así que necesita la tasa COP (o, en su defecto,
// que cada producto traiga ya su `precio_usd` publicado).
export function hayTasasUtilizables(tasas) {
    return tasaDe('COP', tasas) != null || tasaDe('USD', tasas) != null;
}

// ─── Documentos individuales ─────────────────────────────────

export function normalizarCategoria(docId, datos = {}) {
    const impresora = String(datos.impresora ?? '').toLowerCase().trim();
    return {
        id: idDeDoc(docId),
        nombre: texto(datos.nombre) ?? 'Sin nombre',
        impresora: IMPRESORAS.includes(impresora) ? impresora : 'bar',
        activa: datos.activa === undefined && datos.activo === undefined
            ? true
            : (datos.activa ?? datos.activo) !== false && (datos.activa ?? datos.activo) !== 0,
        orden: numero(datos.orden) ?? numero(datos.posicion) ?? null,
    };
}

export function normalizarProducto(docId, datos = {}, tasas = []) {
    let precioCop = numero(datos.precio_cop);
    // Precio en pesos: el de Firestore manda; si el documento sólo trae la
    // vista en dólares (documento antiguo), se convierte con la tasa.
    let precioUsd = numero(datos.precio_usd);
    if (precioCop != null) {
        const derivado = precioUsdDesdeCop(precioCop, tasas);
        if (derivado != null) precioUsd = derivado;
    } else {
        const tasaCop = tasaDe('COP', tasas);
        if (precioUsd != null && tasaCop) precioCop = precioUsd * tasaCop;
    }

    return {
        id: idDeDoc(docId),
        categoria_id: idDeDoc(datos.categoria_id),
        nombre: texto(datos.nombre) ?? 'Producto',
        descripcion: texto(datos.descripcion),
        precio_cop: precioCop,
        precio_usd: precioUsd,
        imagen: texto(datos.imagen),
        opciones: Array.isArray(datos.opciones) ? datos.opciones : [],
        disponible: datos.disponible === undefined ? true : datos.disponible !== false && datos.disponible !== 0,
        activo: datos.activo === undefined ? true : datos.activo !== false && datos.activo !== 0,
        orden: numero(datos.orden) ?? null,
    };
}

// ─── Armado del menú ─────────────────────────────────────────
// `categorias` y `productos` son arrays de { id, ...datos } (ya mapeados
// desde el snapshot). Se filtran en memoria (no en la consulta) por dos
// razones: así no hace falta un índice compuesto en Firestore y el
// resultado es idéntico al `WHERE activo = 1 AND disponible = 1` de SQLite.
function ordenar(a, b) {
    const oa = a.orden ?? Number.MAX_SAFE_INTEGER;
    const ob = b.orden ?? Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    const ia = typeof a.id === 'number' ? a.id : Number.MAX_SAFE_INTEGER;
    const ib = typeof b.id === 'number' ? b.id : Number.MAX_SAFE_INTEGER;
    return ia - ib;
}

export function agruparMenu({ categorias = [], productos = [], tasas = [] } = {}) {
    const tasasLimpias = tasasDeDoc(tasas);
    const cats = categorias
        .map((c) => normalizarCategoria(c.id, c))
        .filter((c) => c.id !== null && c.activa)
        .sort(ordenar);

    const idsCategorias = new Set(cats.map((c) => c.id));
    const prods = productos
        .map((p) => normalizarProducto(p.id, p, tasasLimpias))
        .filter((p) => p.id !== null && p.disponible && p.activo && idsCategorias.has(p.categoria_id))
        .sort(ordenar);

    return {
        ok: true,
        moneda_base: 'COP',
        fuente: 'firestore',
        tasas: tasasLimpias,
        categorias: cats.map((c) => ({
            ...c,
            productos: prods.filter((p) => p.categoria_id === c.id),
        })),
    };
}
