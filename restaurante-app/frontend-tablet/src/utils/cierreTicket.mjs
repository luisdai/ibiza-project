// ============================================================
//  utils/cierreTicket.mjs — el papel del CIERRE DEL DÍA
//
//  Cuando el admin cierra la caja (Panel → Caja → «Cerrar caja») sale un
//  papel con el cierre completo del periodo que se acaba de cerrar:
//
//   · Totales recibidos por moneda (USD / COP / VES) y su equivalente.
//   · Lista de cuentas cobradas (mesa, mesero y lo cobrado por cuenta).
//   · Productos vendidos en el periodo (cantidad y total).
//
//  Es un documento DISTINTO de la cuenta y la factura del cliente (ver
//  documentoTicket.mjs): no va a la mesa, va a la caja. Aun así comparte
//  los helpers del papel (fila, línea, importes) para que salga igual en
//  la impresora de 80 mm que en la de 58 mm.
//
//  Módulo PURO (sin React, sin window, sin imports de config) para poder
//  probarlo con `node --test` (ver test/cierreTicket.test.mjs).
// ============================================================
import {
    ANCHO_PAPEL_80,
    filaDocumento,
    formatearMonto,
    lineaDocumento,
    normalizarAncho,
} from './documentoTicket.mjs';

export const TITULO_CIERRE = 'CIERRE DE CAJA';
export const NOMBRE_CIERRE_POR_DEFECTO = 'RESTAURANTE IBIZA';
export const MENSAJE_CIERRE_POR_DEFECTO = 'FIN DEL CIERRE DEL DIA';

// Monedas del cierre, en el orden en que se imprimen.
export const MONEDAS_CIERRE = ['USD', 'COP', 'VES'];

// El COP se maneja sin centavos (es la moneda del menú); USD y VES con dos.
export function decimalesMoneda(codigo) {
    return codigo === 'COP' ? 0 : 2;
}

// «USD 12,00» / «COP 24.000». Si el monto no es un número, sale 0.
export function montoMoneda(monto, codigo) {
    return `${codigo} ${formatearMonto(monto, decimalesMoneda(codigo))}`;
}

// «Mesa 7 (Jardín)» / «Mesa 7» / «Barra 3». El número de mesa lo manda el
// backend como texto; si no hay área, se muestra solo la mesa.
export function etiquetaCuenta(cuenta) {
    const area = cuenta?.area_nombre;
    if (!area) return cuenta?.area === 'Barra' ? `Barra ${cuenta?.mesa_numero}` : `Mesa ${cuenta?.mesa_numero ?? '-'}`;
    return area === 'Barra' ? `Barra ${cuenta?.mesa_numero}` : `Mesa ${cuenta?.mesa_numero} (${area})`;
}

// Lo recibido en cada moneda: lo que trae el cierre o, si no viene, el
// total guardado por moneda. Devuelve siempre las tres claves.
export function totalesPorMoneda(cierre) {
    const porMoneda = cierre?.total_por_moneda ?? {};
    return {
        USD: Number(porMoneda.USD ?? cierre?.total_usd ?? 0) || 0,
        COP: Number(porMoneda.COP ?? cierre?.total_cop ?? 0) || 0,
        VES: Number(porMoneda.VES ?? cierre?.total_ves ?? 0) || 0,
    };
}

// Texto plano del cierre del día: es lo que imprime el papel y lo que se
// ve en la vista previa (mismo formato, sale del mismo lugar).
// Convención: cada línea que se agrega ya trae su '\n' final.
export function textoCierre(cierre, { ancho = ANCHO_PAPEL_80 } = {}) {
    const a = normalizarAncho(ancho);
    const lineas = [];
    const linea = (texto) => lineas.push(`${texto}\n`);

    // Cabecera
    linea(String(cierre?.negocio ?? NOMBRE_CIERRE_POR_DEFECTO).toUpperCase());
    linea(`${TITULO_CIERRE}${cierre?.id != null ? ` #${cierre.id}` : ''}`);
    lineas.push(lineaDocumento('=', a));

    // Cuándo y quién
    if (cierre?.cerrado_en) linea(`Cerrado: ${cierre.cerrado_en}`);
    if (cierre?.desde) linea(`Desde:   ${cierre.desde}`);
    if (cierre?.usuario) linea(`Por:     ${cierre.usuario}`);
    if (cierre?.notas) linea(`Notas:   ${cierre.notas}`);
    lineas.push(lineaDocumento('-', a));

    // Resumen: cuántas cuentas y cuántos cobros
    lineas.push(filaDocumento('Cuentas', String(cierre?.ordenes ?? 0), a));
    lineas.push(filaDocumento('Cobros', String(cierre?.cobros ?? 0), a));
    lineas.push(lineaDocumento('-', a));

    // Totales recibidos por moneda + equivalente comparable
    linea('TOTALES POR MONEDA');
    const porMoneda = totalesPorMoneda(cierre);
    for (const codigo of MONEDAS_CIERRE) {
        lineas.push(filaDocumento(`  Recibido ${codigo}`, formatearMonto(porMoneda[codigo], decimalesMoneda(codigo)), a));
    }
    lineas.push(filaDocumento('  Equivalente', `${formatearMonto(cierre?.total_usd ?? 0)} USD`, a));
    lineas.push(lineaDocumento('-', a));

    // Cuentas cobradas: una fila por cuenta, con su mesero debajo
    const cuentas = cierre?.cuentas ?? [];
    linea(`CUENTAS COBRADAS (${cuentas.length})`);
    if (cuentas.length === 0) {
        linea('  (sin cuentas en el periodo)');
    } else {
        for (const c of cuentas) {
            lineas.push(filaDocumento(etiquetaCuenta(c), `${formatearMonto(c.total_usd)} USD`, a));
            if (c.mesero) linea(`   ${c.mesero}`);
        }
    }
    lineas.push(lineaDocumento('-', a));

    // Productos vendidos: cantidad y total en el periodo
    const productos = cierre?.productos ?? [];
    linea(`PRODUCTOS VENDIDOS (${productos.length})`);
    if (productos.length === 0) {
        linea('  (sin productos en el periodo)');
    } else {
        for (const p of productos) {
            lineas.push(filaDocumento(`${p.cantidad}x ${p.nombre}`, `${formatearMonto(p.total_usd)} USD`, a));
        }
    }
    lineas.push(lineaDocumento('=', a));

    // Pie
    for (const l of String(cierre?.mensaje ?? MENSAJE_CIERRE_POR_DEFECTO).split('\n')) {
        linea(l.toUpperCase());
    }
    return lineas.join('');
}

export default {
    TITULO_CIERRE,
    MONEDAS_CIERRE,
    textoCierre,
    etiquetaCuenta,
    totalesPorMoneda,
    montoMoneda,
};
