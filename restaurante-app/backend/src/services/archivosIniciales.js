// ============================================================
//  services/archivosIniciales.js — siembra de datos al primer arranque
//
//  Empaquetado con @yao-pkg/pkg, el instalador mete las fotos del catálogo
//  y el bundle OTA dentro del .exe (snapshot de solo lectura). La app, en
//  cambio, trabaja sobre carpetas escribibles (ver config/env.js), así que
//  en el primer arranque se copia ese contenido UNA sola vez.
//
//  Si la carpeta destino ya tiene archivos no se toca nada: las fotos que
//  suba el restaurante (o un bundle OTA publicado después) nunca se pisan.
//
//  Eso deja un hueco: una instalación que YA existe no recibe NUNCA las
//  fotos nuevas que traiga una versión posterior del instalador. Para eso
//  está `completarDesdeAssets`, que se llama justo después: copia sólo los
//  archivos que FALTAN (nunca sobrescribe nada), así que las fotos nuevas
//  aparecen en la tablet sin poder pisar una que el restaurante ya tenga.
//
//  En desarrollo origen y destino son la misma carpeta: las funciones no
//  hacen nada y el comportamiento es el de siempre.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

// Copia recursiva de un árbol de archivos (sobrescribiendo por nombre).
// Con `soloFaltantes` se salta todo archivo que ya exista en el destino:
// es el modo «completar» (no pisa nunca lo que hizo el restaurante).
// Devuelve cuántos archivos copió.
function copiarArbol(origen, destino, { soloFaltantes = false } = {}) {
    let copiados = 0;
    for (const entrada of fs.readdirSync(origen, { withFileTypes: true })) {
        const de = path.join(origen, entrada.name);
        const a = path.join(destino, entrada.name);
        if (entrada.isDirectory()) {
            fs.mkdirSync(a, { recursive: true });
            copiados += copiarArbol(de, a, { soloFaltantes });
        } else {
            if (soloFaltantes && fs.existsSync(a)) continue;
            fs.copyFileSync(de, a);
            copiados += 1;
        }
    }
    return copiados;
}

function contarArchivos(dir) {
    let total = 0;
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
        total += entrada.isDirectory()
            ? contarArchivos(path.join(dir, entrada.name))
            : 1;
    }
    return total;
}

// Siembra `destino` desde `origen` solo si el destino está vacío o no existe.
// Devuelve cuántos archivos copió (0 si no hizo nada).
function sembrarDesdeAssets(destino, origen) {
    try {
        if (!origen || !destino) return 0;
        if (path.resolve(origen) === path.resolve(destino)) return 0; // dev: misma carpeta
        if (!fs.existsSync(origen)) return 0;

        const yaTieneDatos = fs.existsSync(destino) && fs.readdirSync(destino).length > 0;
        if (yaTieneDatos) return 0;

        fs.mkdirSync(destino, { recursive: true });
        copiarArbol(origen, destino);

        const copiados = contarArchivos(destino);
        console.log(`[arranque] sembrados ${copiados} archivos iniciales en ${destino}`);
        return copiados;
    } catch (e) {
        // Sembrar es una comodidad, no un requisito: nunca debe impedir arrancar.
        console.warn(`[arranque] no se pudo sembrar ${destino}: ${e.message}`);
        return 0;
    }
}

// Completa una carpeta YA sembrada con los archivos que trae una versión
// nueva del instalador. Copia sólo lo que falta: un archivo que ya esté en
// el destino (foto que subió el restaurante, bundle OTA más nuevo) se deja
// intacto. Idempotente: en el arranque siguiente no encuentra nada que hacer.
// Devuelve cuántos archivos copió.
function completarDesdeAssets(destino, origen) {
    try {
        if (!origen || !destino) return 0;
        if (path.resolve(origen) === path.resolve(destino)) return 0; // dev: misma carpeta
        if (!fs.existsSync(origen)) return 0;
        if (!fs.existsSync(destino)) return sembrarDesdeAssets(destino, origen);

        const copiados = copiarArbol(origen, destino, { soloFaltantes: true });
        if (copiados) console.log(`[arranque] completados ${copiados} archivo(s) que faltaban en ${destino}`);
        return copiados;
    } catch (e) {
        // Completar es una comodidad, no un requisito: nunca debe impedir arrancar.
        console.warn(`[arranque] no se pudo completar ${destino}: ${e.message}`);
        return 0;
    }
}

module.exports = { sembrarDesdeAssets, completarDesdeAssets, contarArchivos };
