// ============================================================
//  services/escpos.js — builder ESC/POS puro JavaScript
//  Convierte un ticket (generado por el backend) en los bytes
//  que entiende una impresora térmica de 80 mm.
//  Es 100% puro JS: testeable en Node y en web sin hardware.
//
//  El TEXTO del papel no vive aquí: sale de `utils/documentoTicket.mjs`,
//  el módulo puro que también usan las pruebas y que distingue la CUENTA
//  del cliente (pre-cuenta: «cuánto llevo pedido», no es comprobante) de
//  la FACTURA (lo que ya se pagó). Aquí sólo se convierten esas líneas a
//  bytes ESC/POS.
// ============================================================
import {
    ANCHO_DOCUMENTO,
    ANCHO_PAPEL_80,
    filaDocumento,
    formatearMonto,
    importeItem,
    lineaDocumento,
    lineasAbonos,
    lineasItems,
    mensajeDocumento,
    normalizarAncho,
    textoDocumento,
    tituloDocumento,
    etiquetaTotal,
    totalPrincipal,
} from '../utils/documentoTicket.mjs';
import { textoCierre } from '../utils/cierreTicket.mjs';
import { limpiarComanda } from '../utils/textoTicket.mjs';

// Constantes de comandos ESC/POS
const ESC = 0x1b;
const GS = 0x1d;

// Mapa CP850 para los acentos del español (común en impresoras térmicas)
const CP850 = {
    'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3,
    'ñ': 0xa4, 'ü': 0x81, '¿': 0xa8, '¡': 0xa6, '°': 0xf8,
    'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9,
    'Ñ': 0xa5, 'Ü': 0x9a, 'º': 0xf8, '€': 0xd5, '·': 0xfa,
    '—': 0x2d, '–': 0x2d, '“': 0x22, '”': 0x22, '‘': 0x27, '’': 0x27,
};

// Codifica texto a bytes CP850 (fallback: '?' para caracteres raros)
function encodeCP850(texto) {
    const bytes = [];
    for (const ch of String(texto)) {
        const cp = CP850[ch];
        if (cp !== undefined) {
            bytes.push(cp);
        } else {
            const code = ch.charCodeAt(0);
            bytes.push(code < 256 ? code : 0x3f); // '?'
        }
    }
    return bytes;
}

// ─── Base64 → bytes ─────────────────────────────────────────
// El mapa de bits del logo viaja en base64 dentro de un módulo JS
// (assets/logoRaster.js). `atob` existe en el WebView y en el
// navegador; si falta (Hermes pelado) se decodifica a mano.
function bytesDeBase64(base64) {
    const texto = String(base64 ?? '').replace(/\s+/g, '');
    if (!texto) return new Uint8Array(0);

    if (typeof atob === 'function') {
        const binario = atob(texto);
        const salida = new Uint8Array(binario.length);
        for (let i = 0; i < binario.length; i++) salida[i] = binario.charCodeAt(i);
        return salida;
    }

    const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const salida = [];
    let acumulador = 0;
    let bits = 0;
    for (const ch of texto) {
        if (ch === '=') break;
        const valor = ALFABETO.indexOf(ch);
        if (valor < 0) continue;
        acumulador = (acumulador << 6) | valor;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            salida.push((acumulador >> bits) & 0xff);
        }
    }
    return Uint8Array.from(salida);
}

class BufferEscPos {
    constructor() {
        this._bytes = [];
    }
    push(...bytes) {
        this._bytes.push(...bytes);
        return this;
    }
    texto(texto, { bold = false, dobleAltura = false } = {}) {
        if (bold) this.push(ESC, 0x45, 1);        // ESC E 1 → negrita ON
        if (dobleAltura) this.push(ESC, 0x21, 0x30); // ESC ! 0x30 → doble altura + ancho
        this.push(...encodeCP850(texto));
        if (dobleAltura) this.push(ESC, 0x21, 0x00);
        if (bold) this.push(ESC, 0x45, 0);        // ESC E 0 → negrita OFF
        return this;
    }
    linea() {
        return this.push(0x0a);
    }
    alimentar(n = 1) {
        for (let i = 0; i < n; i++) this.push(0x0a);
        return this;
    }
    centrar() {
        return this.push(ESC, 0x61, 1);           // ESC a 1 → centrado
    }
    izquierda() {
        return this.push(ESC, 0x61, 0);           // ESC a 0 → izquierda
    }
    cortar() {
        return this.push(GS, 0x56, 0);            // GS V 0 → corte parcial
    }
    // Mapa de bits monocromo (GS v 0). `bitmap` = { ancho, alto, datos }
    // donde `datos` es base64 con las filas empaquetadas MSB-first y
    // 1 = punto negro. La impresora lo recorre de arriba a abajo.
    raster(bitmap) {
        if (!bitmap?.datos) return this;
        const ancho = Number(bitmap.ancho) || 0;
        const alto = Number(bitmap.alto) || 0;
        const bytesFila = Math.ceil(ancho / 8);
        const datos = bytesDeBase64(bitmap.datos);
        if (!bytesFila || !alto || datos.length < bytesFila * alto) return this;

        this.push(GS, 0x76, 0x30, 0x00,                // GS v 0 0 → modo normal
            bytesFila & 0xff, (bytesFila >> 8) & 0xff, // ancho en bytes (little endian)
            alto & 0xff, (alto >> 8) & 0xff);          // alto en puntos
        for (const byte of datos.subarray(0, bytesFila * alto)) this.push(byte);
        return this;
    }
    inicializar() {
        return this.push(ESC, 0x40);              // ESC @ → reset
    }
    bytes() {
        return Uint8Array.from(this._bytes);
    }
}

// ─── Construcción del ticket completo ────────────────────────
// Recibe un ticket del backend ({ titulo, mesa_numero, area_nombre,
// orden_id, creado_en, items, subtotal_usd }) y devuelve Uint8Array.
//
// El texto pasa por `limpiarComanda`: la comanda va SIN tildes ni eñes
// (las térmicas del local no están en CP850 y las imprimen como símbolos
// raros). La factura/cuenta NO se toca: conserva sus tildes.
export function construirTicketBytes(ticket, { ancho = ANCHO_DOCUMENTO } = {}) {
    const a = normalizarAncho(ancho);
    const t = limpiarComanda(ticket);
    const b = new BufferEscPos();
    b.inicializar();

    // Cabecera centrada y en negrita
    b.centrar().texto(t.titulo, { bold: true }).linea();
    b.centrar().texto('RESTAURANTE IBIZA', { bold: true }).linea();
    b.centrar().texto('Comanda de cocina').linea().alimentar(1);

    b.izquierda().texto(`Mesa: ${t.mesa_numero ?? '-'}`).linea();
    if (t.area_nombre) b.texto(`Area: ${t.area_nombre}`).linea();
    b.texto(`Cuenta: #${t.orden_id}`).linea();
    if (t.creado_en) b.texto(`Fecha: ${t.creado_en}`).linea();
    b.texto('-'.repeat(a)).linea();

    // Ítems
    for (const item of t.items) {
        const lineaItem = `${item.cantidad}x ${item.nombre}`;
        b.texto(lineaItem, { bold: true }).linea();
        if (item.notas) b.texto(`   NOTA: ${item.notas}`).linea();
        // El importe va en pesos (la moneda del menú)
        const precio = importeEnPesos(item);
        b.texto(precio.padStart(Math.max(8, a - 8), ' ')).linea();
        b.linea();
    }

    b.texto('-'.repeat(a)).linea();
    b.texto(`Subtotal: ${importeEnPesos({ subtotal_cop: t.subtotal_cop, subtotal_usd: t.subtotal_usd })}`, { bold: true }).linea();
    b.alimentar(3);
    b.cortar();
    return b.bytes();
}

// ─── QR nativo ESC/POS (GS ( k ) ─────────────────────────────
// Genera los bytes que imprimen un código QR directamente desde
// el texto (sin bitmap): la impresora lo codifica sola. Útil para
// imprimir el QR del menú de la mesa y pegarlo en la mesa.
// Secuencia estándar: seleccionar modelo → tamaño → corrección →
// almacenar datos → imprimir.
export function construirQrBytes(url) {
    const datos = encodeCP850(url);
    const n = datos.length + 3;
    const pl = n & 0xff;
    const ph = (n >> 8) & 0xff;
    return Uint8Array.from([
        ESC, 0x40,                                          // ESC @ inicializar
        GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00, // modelo QR 2
        GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06,       // tamaño de módulo 6
        GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x30,       // corrección L ('0')
        GS, 0x28, 0x6b, pl, ph, 0x31, 0x50, 0x30,           // almacenar datos
        ...datos,
        GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,       // imprimir QR
        ESC, 0x40,
        0x0a, 0x0a, 0x0a,
        GS, 0x56, 0x00,                                     // corte
    ]);
}

// Importe de una línea en PESOS (la moneda del menú). Los documentos
// viejos (o un ítem sin precio en pesos) caen a la vista en dólares para
// no dejar la línea vacía.
const importeEnPesos = importeItem;

// ─── CUENTA / FACTURA DEL CLIENTE (papel para el cliente) ───
// OJO: el documento es del TOTAL de la cuenta. NO lleva nada del
// reparto entre comensales (ni «Persona 1», ni cuotas, ni qué pagó
// cada uno): eso se usa en pantalla para cobrar, no se imprime.
// El armado vive en `utils/factura.js` (armarFactura / armarCuenta) y
// las palabras del papel, en `utils/documentoTicket.mjs`.
const filaFactura = filaDocumento;
const lineaFactura = lineaDocumento;

// Texto plano del documento (factura o cuenta): es lo que se ve en la
// vista previa y lo que devuelve la Impresora Virtual. Mismo formato que
// el papel, porque sale del mismo módulo. `ancho` (columnas) decide el
// papel: 48 para la térmica de 80 mm de la factura, 32 para 58 mm.
export function textoPlanoFactura(documento, { ancho = ANCHO_DOCUMENTO } = {}) {
    return textoDocumento(documento, { ancho });
}

// Bytes ESC/POS del documento completo (cuenta o factura), con el logo en
// mapa de bits. La cabecera, la etiqueta del total y el pie cambian según
// `documento.tipo` (ver utils/documentoTicket.mjs).
export function construirFacturaBytes(documento, { ancho = ANCHO_DOCUMENTO } = {}) {
    const a = normalizarAncho(ancho);
    const b = new BufferEscPos();
    const t = documento?.totales ?? {};
    b.inicializar();

    // Logo centrado (GS v 0). Si la impresora no soportara mapas de bits,
    // el resto del documento sale igual: son bytes independientes.
    if (documento?.logo?.datos) {
        b.centrar().raster(documento.logo).alimentar(1);
    }

    b.centrar()
        .texto(String(documento?.negocio ?? 'RESTAURANTE IBIZA').toUpperCase(), { bold: true, dobleAltura: true })
        .linea();
    b.centrar().texto(tituloDocumento(documento)).linea().alimentar(1);

    // Los helpers ya devuelven la línea con su '\n' final, así que
    // aquí NO se agrega otro salto (dejaría una línea en blanco).
    b.izquierda();
    b.texto(lineaFactura('=', a));
    b.texto(`Cuenta: #${documento?.numero ?? '-'}`).linea();
    b.texto(`Mesa: ${documento?.mesa ?? '-'}${documento?.area ? ` (${documento.area})` : ''}`).linea();
    if (documento?.mesero) b.texto(`Atendido por: ${documento.mesero}`).linea();
    if (documento?.fecha) b.texto(`Fecha: ${documento.fecha}`).linea();
    b.texto(lineaFactura('-', a));

    // Cabecera de columnas + ítems
    b.texto(filaFactura('CANT DESCRIPCION', 'IMPORTE', a));
    b.texto(lineaFactura('-', a));
    // Los ítems: agrupados por persona cuando la cuenta se dividió (el
    // mismo armado que la vista previa, para que papel y pantalla coincidan).
    for (const l of lineasItems(documento, a)) b.texto(l);

    // Total en grande (en PESOS, la moneda del menú) y debajo las
    // equivalencias del día en dólares y bolívares.
    b.texto(lineaFactura('-', a));
    // El total sale en DOBLE ancho/alto (`ESC ! 0x30`): cada carácter ocupa
    // DOS columnas, así que la línea se arma a la mitad del ancho para que
    // no se enrolle (24 columnas → 48 en la de 80 mm, 16 → 32 en la de 58).
    const anchoTotal = Math.max(16, Math.floor(a / 2));
    b.texto(filaFactura(etiquetaTotal(documento), totalPrincipal(t), anchoTotal), { bold: true, dobleAltura: true });
    if (t.total_cop != null) b.texto(filaFactura('  en USD', formatearMonto(t.total_usd), a));
    if (t.total_ves != null) b.texto(filaFactura('  en Bs.', formatearMonto(t.total_ves), a));
    // En la pre-cuenta, lo ya abonado y lo que queda por cubrir
    for (const l of lineasAbonos(documento, a)) b.texto(l);
    b.texto(lineaFactura('=', a));

    // Pie del papel (centrado y en negrita)
    b.centrar().alimentar(1);
    for (const l of mensajeDocumento(documento).split('\n')) {
        b.centrar().texto(l.toUpperCase(), { bold: true }).linea();
    }

    b.izquierda().alimentar(3);
    b.cortar();
    return b.bytes();
}

// ─── CIERRE DEL DÍA (papel de la caja) ──────────────────────
// El texto sale de utils/cierreTicket.mjs, el MISMO que dibuja la vista
// previa: aquí solo se convierte a bytes ESC/POS. La cabecera (negocio y
// título) va centrada y en negrita; el resto se imprime tal cual, ya
// alineado al ancho del papel.
export function construirCierreBytes(cierre, { ancho = ANCHO_PAPEL_80 } = {}) {
    const a = normalizarAncho(ancho);
    const b = new BufferEscPos();
    b.inicializar();

    const lineas = textoCierre(cierre, { ancho: a }).split('\n');
    // El split deja un '' final (el último '\n'): no se imprime.
    if (lineas.length && lineas[lineas.length - 1] === '') lineas.pop();

    lineas.forEach((linea, i) => {
        if (i < 2) b.centrar().texto(linea, { bold: true }).linea();
        else b.izquierda().texto(linea).linea();
    });

    b.izquierda().alimentar(3);
    b.cortar();
    return b.bytes();
}

// Vista previa legible del ticket (se muestra cuando no hay
// impresora conectada o en desarrollo/web).
export function textoPlano(ticket, { ancho = ANCHO_DOCUMENTO } = {}) {
    const a = normalizarAncho(ancho);
    const sep = '='.repeat(a);
    const lineas = [
        sep,
        ticket.titulo,
        sep,
        `Mesa: ${ticket.mesa_numero ?? '-'}${ticket.area_nombre ? ` (${ticket.area_nombre})` : ''}`,
        `Cuenta: #${ticket.orden_id}`,
        `Fecha: ${ticket.creado_en ?? '-'}`,
        '-'.repeat(a),
    ];
    for (const i of ticket.items ?? []) {
        const fila = `${i.cantidad}x ${i.nombre}`;
        lineas.push(`${fila.padEnd(Math.max(8, a - 8), '.')} ${i.subtotal_usd.toFixed(2)} USD`);
        if (i.notas) lineas.push(`   NOTA: ${i.notas}`);
    }
    lineas.push('-'.repeat(a));
    lineas.push(`Subtotal: ${(ticket.subtotal_usd ?? 0).toFixed(2)} USD`);
    return lineas.join('\n');
}