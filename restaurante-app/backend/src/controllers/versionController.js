// ============================================================
//  controllers/versionController.js — actualizaciones OTA
//
//  La tablet (con @capgo/capacitor-updater) pregunta aquí si hay un
//  bundle web nuevo:
//
//    GET /api/version                  → manifiesto { version, url, ... }
//    GET /api/version/bundle/:archivo  → descarga el .zip del bundle
//
//  El manifiesto lo escribe `scripts/empaquetar-ota.js` en
//  `backend/updates/version.json` junto al .zip. Se lee del disco en
//  cada petición (con caché por fecha de modificación), así que se puede
//  publicar una versión nueva SIN reiniciar el servidor.
//
//  Si no hay manifiesto, responde 200 con `version: null`: la tablet
//  entiende "no hay nada nuevo" y arranca normal (nunca es un error).
// ============================================================
const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const { ApiError } = require('../middlewares/errorHandler');

// Carpeta de bundles OTA. En desarrollo backend/updates/; empaquetado (.exe),
// la carpeta escribible del cliente — así se pueden publicar versiones nuevas
// copiando un .zip sin recompilar el ejecutable. La resuelve config/env.js.
const UPDATES_DIR = env.UPDATES_DIR;
const MANIFIESTO = path.join(UPDATES_DIR, 'version.json');

// Nombre de archivo aceptado: bundle-1.2.3.zip (sin rutas ni '..')
const ARCHIVO_VALIDO = /^[A-Za-z0-9._-]+\.zip$/;

let cache = { mtimeMs: 0, datos: null };

// Lee (y cachea por mtime) el manifiesto. Devuelve null si no existe
// o si está mal formado: el chequeo de actualización nunca debe romper.
function leerManifiesto() {
    let stat;
    try {
        stat = fs.statSync(MANIFIESTO);
    } catch {
        return null; // todavía no se ha publicado ninguna versión
    }

    if (cache.datos && cache.mtimeMs === stat.mtimeMs) return cache.datos;

    let datos = null;
    try {
        const crudo = JSON.parse(fs.readFileSync(MANIFIESTO, 'utf8'));
        const version = String(crudo.version ?? '').trim();
        if (version) {
            const archivo = String(crudo.archivo ?? `bundle-${version}.zip`).trim();
            datos = {
                version,
                // Ruta RELATIVA a propósito: cada tablet la resuelve contra
                // su propio servidor (IP del hotspot, LAN o túnel), así el
                // mismo manifiesto sirve en cualquier red.
                url: `/api/version/bundle/${archivo}`,
                archivo,
                checksum: crudo.checksum ? String(crudo.checksum) : undefined,
                notas: crudo.notas ? String(crudo.notas) : undefined,
                obligatoria: crudo.obligatoria === true,
                fecha: crudo.fecha ? String(crudo.fecha) : stat.mtime.toISOString(),
                tamano: Number.isInteger(crudo.tamano) ? crudo.tamano : undefined,
            };
        }
    } catch (e) {
        console.warn(`[version] version.json ilegible: ${e.message}`);
    }

    cache = { mtimeMs: stat.mtimeMs, datos };
    return datos;
}

// GET /api/version — manifiesto público (lo consulta la tablet al arrancar)
function version(req, res) {
    const manifiesto = leerManifiesto();
    if (!manifiesto) {
        // Sin publicaciones: respuesta válida para que la app siga de largo
        return res.json({ ok: true, version: null, url: null, notas: 'sin actualizaciones publicadas' });
    }
    return res.json({ ok: true, ...manifiesto });
}

// GET /api/version/bundle/:archivo — descarga del .zip
function bundle(req, res, next) {
    const archivo = String(req.params.archivo ?? '');
    if (!ARCHIVO_VALIDO.test(archivo)) {
        return next(ApiError.badRequest('Nombre de archivo inválido'));
    }

    // path.basename + validación evitan cualquier salida del directorio
    const ruta = path.join(UPDATES_DIR, path.basename(archivo));
    if (!fs.existsSync(ruta)) {
        return next(ApiError.notFound('Bundle no encontrado'));
    }

    res.set('Content-Type', 'application/zip');
    res.set('Cache-Control', 'no-store');
    return res.sendFile(ruta, (err) => (err && !res.headersSent ? next(err) : undefined));
}

module.exports = { version, bundle, UPDATES_DIR };
