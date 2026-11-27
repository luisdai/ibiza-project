// ============================================================
//  utils/inventario.mjs — lo que se puede decidir sin la pantalla
//
//  Aquí vive todo lo que la pantalla de inventario dibuja pero no
//  necesita React ni la red: cómo se escribe una cantidad, qué artículo
//  está en alerta, cómo se ordena la lista y cómo se lee un movimiento del
//  libro. Al ser puro se prueba con `node --test` (test/inventario.test.mjs)
//  sin abrir el navegador.
// ============================================================

// Medidas de uso corriente del local. La lista es sólo una ayuda para el
// selector: el administrador puede escribir la que quiera (por eso el campo
// es texto libre en el backend).
export const MEDIDAS = [
    'unidad', 'botella', 'lata', 'caja', 'paquete', 'kg', 'gramos', 'litros', 'ml',
];

// Medidas que ya van en plural cuando son más de una (las abreviadas no:
// «2 kg», «500 gramos»).
const INVARIABLES = new Set(['kg', 'gramos', 'litros', 'ml']);

// 12 → '12'; 1,5 → '1,5'; -2,25 → '-2,25'. Se cortan los decimales de
// arrastre de los flotantes (0,30000000000000004).
export function cantidadTexto(valor) {
    const n = Math.round(Number(valor ?? 0) * 1000) / 1000;
    if (!Number.isFinite(n)) return '0';
    return String(n).replace('.', ',');
}

// «6 botellas», «1 unidad», «2 kg». Es el texto que se ve al lado del
// nombre del artículo.
export function unidadesTexto(valor, medida = 'unidad') {
    const n = Math.round(Number(valor ?? 0) * 1000) / 1000;
    const unidad = String(medida ?? '').trim() || 'unidad';
    const plural = Math.abs(n) === 1 || INVARIABLES.has(unidad.toLowerCase());
    return `${cantidadTexto(n)} ${plural ? unidad : pluralDe(unidad)}`;
}

// Plural sencillo en español: vocal final → +s, consonante final → +es.
function pluralDe(unidad) {
    return /[aeiouáéíóú]$/i.test(unidad) ? `${unidad}s` : `${unidad}es`;
}

// Estado de un artículo: en negativo (se vendió más de lo que había) o por
// debajo del mínimo cargado. Es la única regla de color de la pantalla.
export function estadoDe(articulo) {
    const cantidad = Number(articulo?.cantidad ?? 0);
    const minimo = Number(articulo?.minimo ?? 0);
    if (cantidad < 0) {
        return { clave: 'negativo', etiqueta: 'Sin existencia', critico: true };
    }
    if (cantidad <= minimo) {
        return { clave: 'bajo', etiqueta: 'Existencia baja', critico: true };
    }
    return { clave: 'ok', etiqueta: '', critico: false };
}

// Lo que se está acabando va primero; dentro de cada grupo, por nombre.
// `filas` ya viene ordenada por nombre del servidor, así que el desempate
// es estable y la lista no baila entre cargas.
export function ordenarInventario(filas = []) {
    const peso = (a) => (estadoDe(a).clave === 'negativo' ? 0 : estadoDe(a).clave === 'bajo' ? 1 : 2);
    return [...filas]
        .map((f, i) => ({ f, i }))
        .sort((a, b) => peso(a.f) - peso(b.f) || a.i - b.i)
        .map(({ f }) => f);
}

// Filtro de búsqueda: por nombre del artículo o por el producto del menú
// que descuenta.
export function filtrarInventario(filas = [], texto = '') {
    const busca = String(texto ?? '').trim().toLowerCase();
    if (!busca) return filas;
    return filas.filter((a) =>
        String(a.nombre ?? '').toLowerCase().includes(busca) ||
        String(a.producto_nombre ?? '').toLowerCase().includes(busca));
}

// Pie de la pantalla: cuántos artículos, cuántos en alerta y cuánto vale lo
// que hay (costo unitario × existencia).
export function totalesDeInventario(filas = []) {
    return {
        articulos: filas.length,
        en_alerta: filas.filter((a) => estadoDe(a).critico).length,
        valor_cop: Math.round(filas.reduce(
            (acc, a) => acc + Number(a.costo_cop ?? 0) * Number(a.cantidad ?? 0), 0)),
    };
}

// Una fila del libro, en una línea: «Entrada · +6 botellas · Compra».
export function movimientoTexto(movimiento, medida = 'unidad') {
    const tipo = {
        entrada: 'Entrada',
        ajuste: 'Ajuste por conteo',
        comanda: 'Pedido',
        devolucion: 'Devolución',
    }[movimiento?.tipo] ?? 'Movimiento';
    const n = Number(movimiento?.cantidad ?? 0);
    const signo = n > 0 ? '+' : n < 0 ? '−' : '';
    return `${tipo} · ${signo}${unidadesTexto(Math.abs(n), medida)}`;
}
