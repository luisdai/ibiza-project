// ============================================================
//  services/impresoraRedService.js — impresión ESC/POS por red LAN
//  Usa node-thermal-printer sobre TCP/IP (puerto 9100 habitual).
//  Configuración vía .env:
//    PRINTER_HOST=192.168.1.50   (vacío → modo vista previa)
//    PRINTER_PORT=9100
//    PRINTER_TYPE=epson | star
//  Si no hay impresora configurada, devuelve el ticket armado
//  (texto + datos) con `impreso: false` — la tablet puede
//  imprimirlo por Bluetooth en su lugar.
// ============================================================
const { Printer, Types } = require('node-thermal-printer');
const env = require('../config/env');

const NOMBRE_RESTAURANTE = 'RESTAURANTE IBIZA';

function formatearMonto(monto, moneda, decimales = 2) {
    const n = Number(monto) || 0;
    const texto = n.toLocaleString('es-VE', {
        minimumFractionDigits: decimales,
        maximumFractionDigits: decimales,
    });
    return `${moneda} ${texto}`;
}

// Construye el ticket en texto plano (también sirve de vista previa).
// `orden` debe traer: mesa_numero, area_nombre, mesero, creado_en, id,
// items [{ nombre_producto, cantidad, notas }] y totales { USD, COP, VES }.
function textoTicket(orden) {
    const sep = '-'.repeat(42);
    const lineas = [];
    lineas.push(' '.repeat(9) + NOMBRE_RESTAURANTE);
    lineas.push(sep);
    lineas.push(`Mesa: ${orden.mesa_numero ?? '-'}${orden.area_nombre ? ` (${orden.area_nombre})` : ''}`);
    lineas.push(`Mesero: ${orden.mesero || '—'}`);
    lineas.push(`Hora: ${orden.creado_en ?? new Date().toLocaleString()}`);
    lineas.push(`Cuenta: #${orden.id}`);
    lineas.push(sep);
    for (const it of orden.items ?? []) {
        const fila = `${it.cantidad}x ${it.nombre_producto}`;
        lineas.push(fila);
        if (it.notas) lineas.push(`   NOTA: ${it.notas}`);
    }
    lineas.push(sep);
    lineas.push('Totales:');
    lineas.push(`  ${formatearMonto(orden.totales?.USD, 'USD')}`);
    lineas.push(`  ${formatearMonto(orden.totales?.COP, 'COP', 0)}`);
    lineas.push(`  ${formatearMonto(orden.totales?.VES, 'VES')}`);
    lineas.push(sep);
    lineas.push('¡Gracias por su visita!');
    return lineas.join('\n');
}

function configurada() {
    return Boolean(env.PRINTER_HOST);
}

function datosImpresora() {
    return {
        host: env.PRINTER_HOST || null,
        puerto: env.PRINTER_PORT,
        tipo: env.PRINTER_TYPE,
        ancho: 42,
    };
}

// Imprime el ticket en la impresora de red. Devuelve
// { impreso, modo, texto, error? }.
async function imprimirOrden(orden) {
    const texto = textoTicket(orden);
    if (!configurada()) {
        return { impreso: false, modo: 'preview', texto, impresora: datosImpresora() };
    }

    let printer;
    try {
        const esEpson = env.PRINTER_TYPE !== 'star';
        printer = new Printer({
            type: esEpson ? Types.EPSON : Types.STAR,
            interface: `tcp://${env.PRINTER_HOST}:${env.PRINTER_PORT}`,
            width: 42,
            characterSet: 'PC850_MULTILINGUAL',
        });

        await printer.init();
        printer.alignCenter();
        printer.bold(true);
        printer.println(NOMBRE_RESTAURANTE);
        printer.bold(false);
        printer.println('='.repeat(42));
        printer.alignLeft();
        printer.println(`Mesa: ${orden.mesa_numero ?? '-'}${orden.area_nombre ? ` (${orden.area_nombre})` : ''}`);
        printer.println(`Mesero: ${orden.mesero || '—'}`);
        printer.println(`Hora: ${orden.creado_en ?? new Date().toLocaleString()}`);
        printer.println(`Cuenta: #${orden.id}`);
        printer.println('-'.repeat(42));
        for (const it of orden.items ?? []) {
            printer.println(`${it.cantidad}x ${it.nombre_producto}`);
            if (it.notas) printer.println(`   NOTA: ${it.notas}`);
        }
        printer.println('-'.repeat(42));
        printer.println('Totales:');
        printer.println(`  ${formatearMonto(orden.totales?.USD, 'USD')}`);
        printer.println(`  ${formatearMonto(orden.totales?.COP, 'COP', 0)}`);
        printer.println(`  ${formatearMonto(orden.totales?.VES, 'VES')}`);
        printer.println('-'.repeat(42));
        printer.println('¡Gracias por su visita!');
        printer.cut();
        await printer.execute();
        return { impreso: true, modo: 'red', texto, impresora: datosImpresora() };
    } catch (error) {
        console.error('[imprimir-comanda] Error imprimiendo en la impresora de red:', error);
        return {
            impreso: false,
            modo: 'error',
            error: String(error?.message ?? error),
            texto,
            impresora: datosImpresora(),
        };
    }
}

module.exports = { imprimirOrden, textoTicket, configurada, datosImpresora };