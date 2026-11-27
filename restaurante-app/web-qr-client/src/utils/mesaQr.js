// ============================================================
//  utils/mesaQr.js — la mesa del QR y su respaldo sin servidor (puro)
//
//  El cliente puede llegar por tres vías: `?mesa_id=5`, `?mesa=5` (o
//  `?numero=5`) o sólo `?token=…`. Lo normal es que el servidor confirme la
//  mesa (`GET /api/v1/autopedido/mesa`) y de ahí salgan su número y su área.
//
//  El problema: si el backend local está apagado o el túnel de Cloudflare no
//  responde, esa confirmación falla… y el cliente se quedaba mirando
//  «Sin conexión con el servidor» con el menú YA servido desde Firestore y
//  funcionando. Este módulo construye una mesa «provisional» con lo que SÍ
//  viene en la URL y decide cuándo esa provisionalidad es aceptable:
//
//    · fallo de RED o del túnel (5xx, timeout, sin conexión) → se sigue al menú
//    · 404/400 del servidor («esa mesa no existe»)            → se bloquea
//
//  El cliente NO ve ningún mensaje por esto: el menú se muestra limpio y el
//  fallo queda en la consola del navegador (ver `store/sesion.jsx`).
//
//  Sin imports (ni de red ni de configuración) para poder probarlo con
//  `node --test`, igual que `services/fuenteMenu.js`.
// ============================================================

// ¿Este fallo se arregla esperando (o con el QR de otra mesa)? No:
//   CONEXION → no se llegó al servidor (o el túnel devolvió 5xx)
//   CONFIG   → el menú no tiene configurada la dirección de la API
// Un 404/400 sí es un dato: el servidor contestó que esa mesa no sirve.
export function esFalloDeConexion(codigo, status = null) {
    const c = String(codigo ?? '').toUpperCase();
    if (c === 'CONEXION' || c === 'CONFIG') return true;

    // Defensa extra: un 5xx sin código (proxy del túnel, Cloudflare Error
    // 1033 con la laptop apagada) también es «el servidor no está».
    const s = Number(status);
    return Number.isFinite(s) && s >= 500;
}

// El número de mesa tal como se escribe en la URL: «5» → 5 (para que la
// interfaz y el JSON viajen igual que con el backend), «A1» → 'A1'.
export function numeroMesa(valor) {
    const s = String(valor ?? '').trim();
    if (!s) return null;
    return /^\d+$/.test(s) ? Number(s) : s;
}

// Mesa «provisional» armada sólo con la URL del QR.
// Devuelve `null` si el enlace no trae NI id NI número NI token (ahí no hay
// nada que inventar: es un enlace sin mesa y se avisa como tal).
export function mesaDesdeQr({ token = '', mesaId = null, numero = '' } = {}) {
    const idNum = Number(mesaId);
    const id = Number.isInteger(idNum) && idNum > 0 ? idNum : null;
    const num = numeroMesa(numero);
    const t = String(token ?? '').trim();

    if (id == null && num == null && !t) return null;

    return {
        mesa: {
            id,
            // Sin número en el enlace, el id de la mesa es el mejor dato
            // disponible (el QR impreso por la tablet los comparte).
            numero: num ?? (id != null ? id : null),
            area_nombre: '',
            sinValidar: true, // el servidor NO la confirmó
        },
        motivo: id != null ? 'id' : num != null ? 'numero' : 'token',
    };
}

// Campos que identifican la mesa en el pedido. `recepcionarComanda` del
// backend acepta `mesa_id` o `numero`, así que la mesa provisional puede
// pedir igual en cuanto el servidor vuelva (antes se mandaba `mesa_id: null`
// y la comanda se perdía).
export function identificacionPedido(mesa, token = '') {
    const campos = {};

    const id = Number(mesa?.id);
    if (Number.isInteger(id) && id > 0) {
        campos.mesa_id = id;
    } else {
        const num = numeroMesa(mesa?.numero);
        if (num != null) campos.numero = num;
    }

    const t = String(token ?? '').trim();
    if (t) campos.mesa_token = t;

    return campos;
}

// Texto de la mesa para la cabecera y la bienvenida. Con la mesa provisional
// no hay área: «Mesa 7» a secas (antes salía «Mesa 7 · »).
export function etiquetaMesa(mesa) {
    if (!mesa) return '';
    const num = numeroMesa(mesa.numero);
    if (num == null) return 'Tu mesa';
    const area = String(mesa.area_nombre ?? '').trim();
    return area ? `Mesa ${num} · ${area}` : `Mesa ${num}`;
}
