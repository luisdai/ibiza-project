// ============================================================
//  utils/documentoTicket.mjs — el papel que sale por la impresora
//
//  Hay DOS documentos para el cliente y NO son el mismo papel:
//
//   · CUENTA (pre-cuenta) — «cuánto llevo pedido». La pide el mesero
//     desde la mesa para que el cliente revise antes de pagar. Lleva
//     ítems, total y, si ya hubo abonos, cuánto queda por cubrir.
//     NO es comprobante: lo dice en el pie.
//
//   · FACTURA — se imprime cuando el pago se confirmó (la cuenta quedó
//     cerrada). Es el papel de lo ya pagado.
//
//  Ambos comparten cuerpo (ítems y totales) y se diferencian en la
//  cabecera, la etiqueta del total y el pie. Esos rótulos viven AQUÍ,
//  no repartidos por las pantallas, para que el papel de la impresora
//  (escpos.js) y la vista previa no puedan decir cosas distintas.
//
//  Módulo PURO (sin React, sin window, sin imports) para poder probarlo
//  con `node --test` (ver test/documentoTicket.test.mjs).
// ============================================================

export const TIPO_FACTURA = 'factura';
export const TIPO_CUENTA = 'cuenta';

// Ancho del papel en CARACTERES de la fuente A de la térmica:
//   · 58 mm → 32 columnas (el rollo de bolsillo)
//   · 80 mm → 48 columnas (la térmica de mostrador, la que imprime la factura)
// La app guarda cuál usa la impresora de la factura (usePrinterStore.anchoPapel)
// y lo pasa a estas funciones. `ANCHO_DOCUMENTO` queda como ancho de REFERENCIA
// del módulo (los documentos viejos y las pruebas no cambian de golpe).
export const ANCHO_DOCUMENTO = 32;
export const ANCHO_PAPEL_58 = 32;
export const ANCHO_PAPEL_80 = 48;

// La factura que se entrega al cliente va por defecto a la térmica de 80 mm
// (la del mostrador). Es el ancho que resuelve «la factura sale mal».
export const ANCHO_PAPEL_POR_DEFECTO = ANCHO_PAPEL_80;

// Las opciones que ve el dueño en Configuración, de la más ancha a la más
// angosta (la de 80 mm primero, que es la recomendada).
export const OPCIONES_ANCHO_PAPEL = [
    { mm: 80, ancho: ANCHO_PAPEL_80, etiqueta: '80 mm · 48 columnas' },
    { mm: 58, ancho: ANCHO_PAPEL_58, etiqueta: '58 mm · 32 columnas' },
];

// Sanea el ancho configurado: cualquier valor vacío, cero o absurdo cae al
// ancho de referencia. Sin esto, un dato mal guardado dejaría el papel sin
// columnas (una línea de 0 caracteres rompería el armado del documento).
export function normalizarAncho(valor, porDefecto = ANCHO_DOCUMENTO) {
    const n = Math.trunc(Number(valor));
    if (!Number.isFinite(n) || n < 20 || n > 128) return porDefecto;
    return n;
}

export const MENSAJE_FACTURA_POR_DEFECTO =
    '¡Gracias por elegirnos!\nEsperamos que haya disfrutado\nsu experiencia en IBIZA.';

// El pie de la pre-cuenta: deja claro que ese papel no es un comprobante
// de pago (el cliente todavía puede pedir más y nadie ha cobrado aún).
export const MENSAJE_CUENTA_POR_DEFECTO =
    'CUENTA PARA REVISIÓN\nNO ES COMPROBANTE DE PAGO';

// ¿El documento es la pre-cuenta? Cualquier cosa que no diga «cuenta»
// se trata como factura (documentos viejos sin `tipo` siguen saliendo
// como factura, que es lo que eran).
export function esCuenta(doc) {
    return doc?.tipo === TIPO_CUENTA;
}

// Rótulo de la cabecera del papel
export function tituloDocumento(doc) {
    return esCuenta(doc) ? 'CUENTA DEL CLIENTE' : 'FACTURA DE CONSUMO';
}

// Rótulo de la línea del total. En la cuenta es lo que FALTA pagar; en
// la factura, lo que se cobró.
export function etiquetaTotal(doc) {
    return esCuenta(doc) ? 'TOTAL A PAGAR' : 'TOTAL';
}

// Pie del papel: el que venga en el documento o el de su tipo.
export function mensajeDocumento(doc) {
    const propio = String(doc?.mensaje ?? '').trim();
    if (propio) return propio;
    return esCuenta(doc) ? MENSAJE_CUENTA_POR_DEFECTO : MENSAJE_FACTURA_POR_DEFECTO;
}

// Monto con separador de miles y coma decimal (es-VE). Si el entorno no
// trae Intl, se cae a toFixed sin romper la impresión.
export function formatearMonto(valor, decimales = 2) {
    const n = Number(valor);
    if (!Number.isFinite(n)) return '—';
    try {
        return n.toLocaleString('es-VE', {
            minimumFractionDigits: decimales,
            maximumFractionDigits: decimales,
        });
    } catch {
        return n.toFixed(decimales);
    }
}

// Parte un texto en líneas de `ancho` caracteres sin cortar palabras
// cuando se puede (la descripción de un ítem puede ser larga). Una palabra
// más larga que el papel se corta a lo bruto: mejor eso que una línea
// enrollada en medio del ticket.
export function envolver(texto, ancho = ANCHO_DOCUMENTO) {
    const palabras = String(texto ?? '').split(/\s+/).filter(Boolean);
    if (palabras.length === 0) return [''];

    const partes = [];
    let actual = '';
    for (const palabra of palabras) {
        let resto = palabra;
        while (resto.length > ancho) {
            if (actual) { partes.push(actual); actual = ''; }
            partes.push(resto.slice(0, ancho));
            resto = resto.slice(ancho);
        }
        const candidato = actual ? `${actual} ${resto}` : resto;
        if (candidato.length <= ancho) {
            actual = candidato;
        } else {
            partes.push(actual);
            actual = resto;
        }
    }
    partes.push(actual);
    return partes;
}

// Coloca la izquierda y la derecha en la misma línea si caben; si no,
// manda el importe a la línea siguiente alineado a la derecha. La parte
// izquierda se envuelve si no cabe, para que NINGUNA línea pase del ancho
// del papel (una línea larga se enrolla y descoloca las columnas).
// Devuelve SIEMPRE el texto con su salto de línea final incluido.
export function filaDocumento(izquierda, derecha, ancho = ANCHO_DOCUMENTO) {
    const a = normalizarAncho(ancho);
    const der = String(derecha ?? '');
    const partes = envolver(izquierda, a);
    const ultima = partes.pop();

    const salida = partes.map((p) => `${p}\n`);
    if (ultima.length + 1 + der.length <= a) {
        salida.push(`${ultima}${' '.repeat(a - ultima.length - der.length)}${der}\n`);
    } else {
        salida.push(`${ultima}\n${der.padStart(a)}\n`);
    }
    return salida.join('');
}

export function lineaDocumento(caracter = '-', ancho = ANCHO_DOCUMENTO) {
    return `${caracter.repeat(normalizarAncho(ancho))}\n`;
}

// Importe de una línea de la cuenta: en PESOS (la moneda del menú) y,
// si el documento es viejo y no los trae, en dólares.
export function importeItem(fila) {
    if (fila?.subtotal_cop != null) return `${formatearMonto(fila.subtotal_cop, 0)} COP`;
    return `${formatearMonto(fila?.subtotal_usd ?? 0)} USD`;
}

// El total que sale en grande: en PESOS, que es la moneda del menú.
export function totalPrincipal(totales) {
    if (totales?.total_cop != null) return `${formatearMonto(totales.total_cop, 0)} COP`;
    return `${formatearMonto(totales?.total_usd ?? 0)} USD`;
}

// Líneas de abonos de la pre-cuenta: sólo salen si ya se abonó algo, y
// siempre con el saldo que queda. Así el cliente ve «esto llevo, esto
// ya pagué, esto me falta».
export function abonosDocumento(doc) {
    const pagadoCop = doc?.cuenta?.pagado_cop ?? doc?.pagado_cop;
    const saldoCop = doc?.cuenta?.saldo_cop ?? doc?.saldo_cop;
    const pagadoUsd = Number(doc?.cuenta?.pagado_usd ?? doc?.pagado_usd ?? 0);
    if (!(pagadoUsd > 0) && !(Number(pagadoCop) > 0)) return [];

    const filas = [{
        izquierda: '  Abonado',
        derecha: pagadoCop != null
            ? `${formatearMonto(pagadoCop, 0)} COP`
            : `${formatearMonto(pagadoUsd)} USD`,
    }];
    if (saldoCop != null) {
        filas.push({ izquierda: '  SALDO A PAGAR', derecha: `${formatearMonto(saldoCop, 0)} COP` });
    } else if (doc?.cuenta?.saldo_usd != null) {
        filas.push({ izquierda: '  SALDO A PAGAR', derecha: `${formatearMonto(doc.cuenta.saldo_usd)} USD` });
    }
    return filas;
}

// Las mismas filas, ya formateadas como líneas del papel (al ancho que se
// le pase: 32 columnas para 58 mm, 48 para 80 mm).
export function lineasAbonos(doc, ancho = ANCHO_DOCUMENTO) {
    return abonosDocumento(doc).map((f) => filaDocumento(f.izquierda, f.derecha, ancho));
}

// ─── Ítems por persona ──────────────────────────────────────
// Cuando la cuenta se abrió con varios comensales y cada quién pidió lo
// suyo, los ítems llevan `persona`. Aquí se agrupan para que el resumen y
// el papel muestren «PERSONA 1 / PERSONA 2» (o su NOMBRE, si `nombres` los
// trae) con su subtotal. Si ningún ítem tiene persona, se devuelve UN solo
// grupo (el formato de siempre).
// `nombres`: el array de nombres de la cuenta (índice 0 = persona 1).
export function agruparPorPersona(items, nombres = null) {
    const lista = items ?? [];
    const conPersonas = lista.some((it) => it?.persona != null);
    if (!conPersonas) {
        return [{
            persona: null,
            nombre: null,
            compartido: false,
            items: lista,
            subtotal_cop: lista.some((it) => it.subtotal_cop != null)
                ? lista.reduce((a, it) => a + (Number(it.subtotal_cop) || 0), 0)
                : null,
            subtotal_usd: lista.reduce((a, it) => a + (Number(it.subtotal_usd) || 0), 0),
        }];
    }

    const grupos = new Map();
    for (const it of lista) {
        const p = it?.persona != null ? Number(it.persona) : null;
        if (!grupos.has(p)) grupos.set(p, []);
        grupos.get(p).push(it);
    }
    // Personas 1..N en orden y, al final, lo compartido (sin persona).
    const claves = [...grupos.keys()].sort((x, y) => {
        if (x == null) return 1;
        if (y == null) return -1;
        return x - y;
    });
    return claves.map((p) => {
        const suyos = grupos.get(p);
        const conCop = suyos.some((it) => it.subtotal_cop != null);
        return {
            persona: p,
            // El nombre del comensal, si la cuenta lo tiene
            nombre: p == null ? null : (nombres?.[p - 1] || null),
            compartido: p == null,
            items: suyos,
            subtotal_cop: conCop
                ? suyos.reduce((a, it) => a + (Number(it.subtotal_cop) || 0), 0)
                : null,
            subtotal_usd: suyos.reduce((a, it) => a + (Number(it.subtotal_usd) || 0), 0),
        };
    });
}

// Líneas de UN ítem (nombre + importe y, si la cantidad es > 1, el unitario).
function lineasDeItem(it, ancho) {
    const filas = [filaDocumento(`${it.cantidad}x ${it.nombre}`, importeItem(it), ancho)];
    if (Number(it.cantidad) > 1 && (it.precio_unitario_cop != null || it.precio_unitario_usd != null)) {
        const unitario = it.precio_unitario_cop != null
            ? `${formatearMonto(it.precio_unitario_cop, 0)} COP`
            : `${formatearMonto(it.precio_unitario_usd)} USD`;
        filas.push(`   ${it.cantidad} x ${unitario}\n`);
    }
    return filas;
}

// Los ítems del documento como líneas del papel (cada una con su '\n'),
// agrupados por persona cuando la cuenta se dividió. Lo usan la vista
// previa/texto plano (textoDocumento) y los bytes ESC/POS, así el papel y
// la pantalla no pueden decir cosas distintas.
export function lineasItems(doc, ancho = ANCHO_DOCUMENTO) {
    const a = normalizarAncho(ancho);
    const grupos = agruparPorPersona(doc?.items, doc?.nombres ?? null);
    const dividido = grupos.length > 1 || grupos[0]?.persona != null;
    const salida = [];

    for (const g of grupos) {
        if (dividido) {
            const titulo = g.compartido
                ? 'COMPARTIDO'
                : (g.nombre ? g.nombre.toUpperCase() : `PERSONA ${g.persona}`);
            salida.push(`-- ${titulo} ${'-'.repeat(Math.max(0, a - titulo.length - 4))}\n`);
        }
        for (const it of g.items) salida.push(...lineasDeItem(it, a));
        if (dividido) {
            const subtotal = g.subtotal_cop != null
                ? `${formatearMonto(g.subtotal_cop, 0)} COP`
                : `${formatearMonto(g.subtotal_usd)} USD`;
            salida.push(filaDocumento('  Subtotal', subtotal, a));
        }
    }
    return salida;
}

// Texto plano del documento: es lo que se ve en la vista previa y lo que
// devuelve la Impresora Virtual. Mismo formato que el papel.
// Convención: cada línea que se agrega ya trae su '\n' final.
export function textoDocumento(doc, { ancho = ANCHO_DOCUMENTO } = {}) {
    const a = normalizarAncho(ancho);
    const t = doc?.totales ?? {};
    const lineas = [];
    const linea = (texto) => lineas.push(`${texto}\n`);

    if (doc?.logo) linea('[ LOGO IBIZA ]');
    linea(String(doc?.negocio ?? 'RESTAURANTE IBIZA').toUpperCase());
    linea(tituloDocumento(doc));
    lineas.push(lineaDocumento('=', a));
    linea(`Cuenta: #${doc?.numero ?? '-'}`);
    linea(`Mesa: ${doc?.mesa ?? '-'}${doc?.area ? ` (${doc.area})` : ''}`);
    if (doc?.mesero) linea(`Atendido por: ${doc.mesero}`);
    if (doc?.fecha) linea(`Fecha: ${doc.fecha}`);
    lineas.push(lineaDocumento('-', a));
    lineas.push(filaDocumento('CANT DESCRIPCION', 'IMPORTE', a));
    lineas.push(lineaDocumento('-', a));

    // Los ítems (agrupados por persona si la cuenta se dividió)
    lineas.push(...lineasItems(doc, a));

    // El TOTAL grande va en PESOS y debajo las equivalencias del día
    lineas.push(lineaDocumento('-', a));
    lineas.push(filaDocumento(etiquetaTotal(doc), totalPrincipal(t), a));
    if (t.total_cop != null) lineas.push(filaDocumento('  en USD', formatearMonto(t.total_usd), a));
    if (t.total_ves != null) lineas.push(filaDocumento('  en Bs.', formatearMonto(t.total_ves), a));
    lineas.push(...lineasAbonos(doc, a));
    lineas.push(lineaDocumento('=', a));
    for (const l of mensajeDocumento(doc).split('\n')) {
        linea(l.toUpperCase());
    }
    return lineas.join('');
}

export default {
    textoDocumento,
    tituloDocumento,
    etiquetaTotal,
    mensajeDocumento,
    esCuenta,
    filaDocumento,
    abonosDocumento,
    agruparPorPersona,
    lineasItems,
};
