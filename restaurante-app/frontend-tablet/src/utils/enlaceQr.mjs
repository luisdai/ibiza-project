// ============================================================
//  utils/enlaceQr.mjs — dirección del menú y enlace del QR
//
//  De aquí sale EL ENLACE QUE SE IMPRIME en el QR de cada mesa. Vive en un
//  módulo puro (sin React, sin window) porque es el dato que más se rompe:
//  antes, una dirección pública terminaba como
//  `https://ibiza-menu.web.app:8092/…` (hosting + puerto local) o como
//  `http://…` desde una página https (bloqueado por el navegador).
//
//  La mesa viaja como `?mesa=N`, donde N es su NÚMERO VISIBLE (el de la
//  tarjeta del salón: «Mesa 2»), NO su id interno. Los dos NO coinciden en
//  todas las instalaciones (el id es el orden de inserción en la base), así
//  que un QR armado con el id abriría otra mesa. El backend resuelve la mesa
//  por ese número (`GET /autopedido/mesa?mesa=2`) y el token del QR ya no
//  hace falta: no se valida (ver `autopedidoController.resolverMesa`).
//
//  REGLAS (en este orden):
//
//   · Empieza por `https://` o `http://` → se usa TAL CUAL, sin añadir
//     puerto. Es una URL completa y manda lo que el dueño escribió:
//         https://ibiza-menu.web.app  →  https://ibiza-menu.web.app/?mesa=2
//
//   · Un dominio público sin esquema (`ibiza-menu.web.app`) → HTTPS, sin
//     puerto: es Firebase Hosting, y ahí un :8092 no existe.
//         ibiza-menu.web.app          →  https://ibiza-menu.web.app/?mesa=2
//
//   · Una IP o un host de la red local → HTTP + puerto del menú (8092 por
//     defecto). Es el modo offline de siempre:
//         192.168.1.50                →  http://192.168.1.50:8092/?mesa=2
//         192.168.1.50:8080           →  http://192.168.1.50:8080/?mesa=2
//         servidor / laptop.local     →  http://servidor:8092/?mesa=2
//
//   · Nada configurado → la IP del servidor que sirve la app, puerto 8092.
//
//  PRECEDENCIA de las fuentes: menú público (lo publica el servidor) →
//  dirección configurada en la tablet → host local.
// ============================================================

export const PUERTO_MENU_LOCAL = 8092;

const RE_IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
// Dominio público: etiquetas alfanuméricas y una extensión de 2+ letras.
const RE_DOMINIO = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i;

// ¿Es una IPv4 válida? (0-255 en cada octeto)
export function esIpv4(valor) {
    const m = RE_IPV4.exec(String(valor ?? '').trim());
    if (!m) return false;
    return m.slice(1).every((n) => Number(n) <= 255);
}

// ¿Es un host de la red local (o la propia laptop)?
export function esHostLocal(host) {
    const h = String(host ?? '').trim().toLowerCase();
    if (!h) return false;
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
    if (h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home')) return true;
    if (esIpv4(h)) {
        return /^(10\.|192\.168\.|127\.|169\.254\.)/.test(h)
            || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
    }
    // Un nombre simple SIN puntos (p. ej. `servidor`) es de la red local.
    // Se exige que sea un nombre de host legítimo: así «a b» no cuela.
    return /^[a-z0-9]([a-z0-9_-]*[a-z0-9])?$/.test(h);
}

// ¿Parece un dominio público (Firebase u otro hosting)?
export function pareceDominioPublico(valor) {
    const v = String(valor ?? '').trim().replace(/\/+$/, '');
    if (!v || v.includes(' ') || v.includes('/')) return false;
    if (esIpv4(v) || esHostLocal(v)) return false;
    const sinPuerto = v.replace(/:\d+$/, '');   // `sitio.web.app:8092` → `sitio.web.app`
    return RE_DOMINIO.test(sinPuerto);
}

// Interpreta lo que el dueño escribió y devuelve una dirección canónica.
//   { ok, valor, tipo: 'url' | 'local' | '', puerto, error }
export function normalizarDireccionMenu(valor, { puertoLocal = PUERTO_MENU_LOCAL } = {}) {
    const original = String(valor ?? '').trim();
    if (!original) return { ok: true, valor: '', tipo: '', puerto: null, error: null };

    const error = (mensaje) => ({ ok: false, valor: original, tipo: '', puerto: null, error: mensaje });
    const MENSAJE = 'Escribe una IP (192.168.1.50) o una dirección web (https://ibiza-menu.web.app)';

    // 1) URL completa: se respeta TAL CUAL (https o http, con o sin puerto).
    //    Ojo: la barra final se quita DESPUÉS de mirar el esquema; si no,
    //    «http://» se quedaría como «http:» y parecería un host válido.
    if (/^https?:\/\//i.test(original)) {
        const sinEsquema = original.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
        const host = sinEsquema.split(/[/?#]/)[0];
        const nombreHost = host.split(':')[0];
        if (!nombreHost || !/^[a-z0-9.-]+$/i.test(nombreHost) || esIpv4Invalida(nombreHost)) {
            return error('La dirección no parece válida');
        }
        return { ok: true, valor: original.replace(/\/+$/, ''), tipo: 'url', puerto: null, error: null };
    }

    const bruto = original.replace(/\/+$/, '');

    // 2) IP o host de la red local, con puerto opcional (`192.168.1.50:8080`).
    //    Es el modo offline: http + puerto (8092 por defecto).
    const [host, puertoTexto] = bruto.split(':');
    if (host && (esIpv4(host) || esHostLocal(host))) {
        const puerto = puertoTexto ? Number.parseInt(puertoTexto, 10) : null;
        if (puertoTexto && (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535)) {
            return error('El puerto debe estar entre 1 y 65535');
        }
        return { ok: true, valor: host, tipo: 'local', puerto, error: null };
    }

    // 3) Un dominio público sin esquema → HTTPS y SIN puerto (Firebase
    //    Hosting no escucha en :8092). Se admite también con ruta
    //    (`ibiza-menu.web.app/menu`) y con el puerto viejo pegado.
    const [hostPublico, resto] = bruto.split(/\/(.*)/s);
    if (pareceDominioPublico(hostPublico)) {
        const limpio = hostPublico.replace(/:\d+$/, '');
        return {
            ok: true,
            valor: `https://${limpio}${resto ? `/${resto}` : ''}`,
            tipo: 'url',
            puerto: null,
            error: null,
        };
    }

    return error(MENSAJE);
}

// `999.1.1.1` tiene forma de IP pero no lo es: se rechaza en las URLs.
function esIpv4Invalida(valor) {
    return RE_IPV4.test(valor) && !esIpv4(valor);
}

// Base (sin `?mesa`) del enlace del menú, según la fuente que manda.
//   · menuUrlPublica → la que publica el servidor (Firebase/túnel)
//   · qrHost/qrPuerto → la configurada en esta tablet
//   · hostLocal → el host que sirve la app (la IP del servidor)
export function baseMenuCliente({ menuUrlPublica = '', qrHost = '', qrPuerto = null, hostLocal = '' } = {}) {
    const puerto = Number(qrPuerto) || PUERTO_MENU_LOCAL;

    const publica = normalizarDireccionMenu(menuUrlPublica, { puertoLocal: puerto });
    if (publica.ok && publica.valor) return publica.valor;

    const configurada = normalizarDireccionMenu(qrHost, { puertoLocal: puerto });
    if (configurada.ok && configurada.valor) {
        // URL completa (https) → tal cual, sin puerto. IP/host local → con puerto.
        if (configurada.tipo === 'url') return configurada.valor;
        return `http://${configurada.valor}:${configurada.puerto || puerto}`;
    }

    if (hostLocal) return `http://${hostLocal}:${puerto}`;
    return '';
}

// El enlace final que se imprime: `…/?mesa=N`, con el NÚMERO VISIBLE de la
// mesa. Devuelve null si la mesa no trae número o si no hay ninguna base (sin
// base no se inventa una dirección rota).
export function enlaceQrDeMesa(mesa, opciones = {}) {
    const numero = String(mesa?.numero ?? '').trim();
    if (!numero) return null;
    const base = baseMenuCliente(opciones);
    if (!base) return null;

    // Soporta una base con ruta o query (`https://sitio/web` o `…?x=1`).
    const separador = base.includes('?') ? '&' : '/?';
    return `${base}${separador}mesa=${encodeURIComponent(numero)}`;
}

// Texto de ayuda para la pantalla de Configuración: cómo quedará el enlace.
export function ejemploEnlace(opciones = {}, numero = 1) {
    return enlaceQrDeMesa({ numero }, opciones);
}
