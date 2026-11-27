// ============================================================
//  services/archivoEnv.js — escribir el .env del cliente
//
//  El PIN del administrador vive en la variable APP_PASSWORD del .env
//  (%PROGRAMDATA%\IbiziServer\.env en el .exe). Cuando el admin lo cambia
//  desde Configuración hay que GUARDARLO en ese archivo: si sólo se
//  cambiara en memoria, el próximo arranque del servicio volvería al PIN
//  viejo y el dueño se quedaría fuera de su propio sistema.
//
//  Actualización in-place: se reemplaza la línea que ya existe (o se añade
//  al final). Nunca se reescribe el archivo entero, para no perder los
//  comentarios ni el resto de la configuración del cliente.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

const env = require('../config/env');

// Escapa los caracteres especiales del nombre de la variable para el regex
const escaparRegex = (texto) => String(texto).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Devuelve la ruta del .env que se está usando (útil para logs y errores).
function rutaEnv() {
    return env.ENV_PATH;
}

// Guarda/actualiza `CLAVE=valor` en el .env. Devuelve la ruta escrita.
function guardarVariable(clave, valor) {
    const ruta = rutaEnv();
    let contenido = '';
    try {
        contenido = fs.readFileSync(ruta, 'utf8');
    } catch {
        // Primera vez (o archivo borrado): se crea con la cabecera.
        contenido = '# Configuración del servidor IBIZA — editable a mano\n';
    }

    const linea = `${clave}=${valor}`;
    const re = new RegExp(`^[ \\t]*${escaparRegex(clave)}[ \\t]*=.*$`, 'm');

    const nuevo = re.test(contenido)
        ? contenido.replace(re, linea)
        : `${contenido.replace(/\s*$/, '')}\n${linea}\n`;

    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.writeFileSync(ruta, nuevo, 'utf8');

    return ruta;
}

module.exports = { guardarVariable, rutaEnv };
