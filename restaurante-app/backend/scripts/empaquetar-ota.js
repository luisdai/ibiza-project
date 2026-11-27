#!/usr/bin/env node
// ============================================================
//  scripts/empaquetar-ota.js — publica una versión del bundle web
//
//  Toma la carpeta `frontend-tablet/dist` (la que genera
//  `npm run build`) y la empaqueta en `backend/updates/`, que es lo
//  que sirve /api/version:
//
//      updates/bundle-1.0.1.zip     ← el bundle web (index.html en la raíz)
//      updates/version.json         ← el manifiesto que lee la tablet
//
//  Uso:
//      node scripts/empaquetar-ota.js              → sube el patch (1.0.0 → 1.0.1)
//      node scripts/empaquetar-ota.js 1.2.0        → publica esa versión
//      node scripts/empaquetar-ota.js 1.2.0 "notas de la versión"
//      node scripts/empaquetar-ota.js --estado     → muestra lo publicado
//
//  El .zip se escribe con un empaquetador propio (deflate de zlib):
//  no hace falta `zip`, ni `7z`, ni ninguna dependencia extra.
// ============================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const RAIZ_BACKEND = path.join(__dirname, '..');
const DIR_DIST = path.join(RAIZ_BACKEND, '..', 'frontend-tablet', 'dist');
const DIR_UPDATES = path.join(RAIZ_BACKEND, 'updates');
const MANIFIESTO = path.join(DIR_UPDATES, 'version.json');

// ─── CRC32 (lo exige el formato ZIP) ─────────────────────────
const TABLA_CRC = (() => {
    const tabla = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        tabla[n] = c;
    }
    return tabla;
})();

function crc32(buffer) {
    let c = -1;
    for (let i = 0; i < buffer.length; i++) c = TABLA_CRC[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
}

// Fecha/hora en formato MS-DOS (el ZIP no usa ISO)
function fechaDos(fecha) {
    const hora = ((fecha.getHours() << 11) | (fecha.getMinutes() << 5) | (fecha.getSeconds() / 2)) & 0xffff;
    const dia = (((fecha.getFullYear() - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate()) & 0xffff;
    return { hora, dia };
}

// Lista recursiva de archivos, con rutas relativas y separador '/'
function listarArchivos(dir, base = dir) {
    const salida = [];
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
        const completo = path.join(dir, entrada.name);
        if (entrada.isDirectory()) {
            salida.push(...listarArchivos(completo, base));
        } else {
            salida.push({
                completo,
                relativa: path.relative(base, completo).split(path.sep).join('/'),
            });
        }
    }
    return salida;
}

// ZIP con deflate (mismo formato que produce cualquier compresor)
function crearZip(archivos) {
    const locales = [];
    const central = [];
    let offset = 0;

    for (const { completo, relativa } of archivos) {
        const contenido = fs.readFileSync(completo);
        const comprimido = zlib.deflateRawSync(contenido, { level: 9 });
        const usarDeflate = comprimido.length < contenido.length;
        const datos = usarDeflate ? comprimido : contenido;
        const { hora, dia } = fechaDos(fs.statSync(completo).mtime);
        const crc = crc32(contenido);
        const nombre = Buffer.from(relativa, 'utf8');

        const cabecera = Buffer.alloc(30);
        cabecera.writeUInt32LE(0x04034b50, 0); // firma
        cabecera.writeUInt16LE(20, 4); // versión necesaria
        cabecera.writeUInt16LE(0x0800, 6); // nombres en UTF-8
        cabecera.writeUInt16LE(usarDeflate ? 8 : 0, 8); // compresión
        cabecera.writeUInt16LE(hora, 10);
        cabecera.writeUInt16LE(dia, 12);
        cabecera.writeUInt32LE(crc, 14);
        cabecera.writeUInt32LE(datos.length, 18);
        cabecera.writeUInt32LE(contenido.length, 22);
        cabecera.writeUInt16LE(nombre.length, 26);
        cabecera.writeUInt16LE(0, 28); // sin campos extra

        locales.push(cabecera, nombre, datos);

        const entrada = Buffer.alloc(46);
        entrada.writeUInt32LE(0x02014b50, 0); // firma del directorio central
        entrada.writeUInt16LE(20, 4); // versión que lo creó
        entrada.writeUInt16LE(20, 6); // versión necesaria
        entrada.writeUInt16LE(0x0800, 8);
        entrada.writeUInt16LE(usarDeflate ? 8 : 0, 10);
        entrada.writeUInt16LE(hora, 12);
        entrada.writeUInt16LE(dia, 14);
        entrada.writeUInt32LE(crc, 16);
        entrada.writeUInt32LE(datos.length, 20);
        entrada.writeUInt32LE(contenido.length, 24);
        entrada.writeUInt16LE(nombre.length, 28);
        entrada.writeUInt16LE(0, 30); // extra
        entrada.writeUInt16LE(0, 32); // comentario
        entrada.writeUInt16LE(0, 34); // disco
        entrada.writeUInt16LE(0, 36); // atributos internos
        entrada.writeUInt32LE(0x81a40000, 38); // atributos externos (0644)
        entrada.writeUInt32LE(offset, 42); // offset del encabezado local

        central.push(entrada, nombre);
        offset += cabecera.length + nombre.length + datos.length;
    }

    const centralBuffer = Buffer.concat(central);
    const fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0);
    fin.writeUInt16LE(0, 4);
    fin.writeUInt16LE(0, 6);
    fin.writeUInt16LE(archivos.length, 8);
    fin.writeUInt16LE(archivos.length, 10);
    fin.writeUInt32LE(centralBuffer.length, 12);
    fin.writeUInt32LE(offset, 16);
    fin.writeUInt16LE(0, 20);

    return Buffer.concat([...locales, centralBuffer, fin]);
}

// ─── Versión publicada actualmente ───────────────────────────
function versionPublicada() {
    try {
        return String(JSON.parse(fs.readFileSync(MANIFIESTO, 'utf8')).version ?? '') || null;
    } catch {
        return null;
    }
}

function siguientePatch(version) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? ''));
    if (!m) return '1.0.1';
    return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

function estado() {
    const version = versionPublicada();
    if (!version) {
        console.log('📦 Sin versiones publicadas todavía.');
        console.log(`   Ejecuta: node scripts/empaquetar-ota.js`);
        return;
    }
    const manifiesto = JSON.parse(fs.readFileSync(MANIFIESTO, 'utf8'));
    const zap = path.join(DIR_UPDATES, `bundle-${version}.zip`);
    const kb = fs.existsSync(zap) ? `${(fs.statSync(zap).size / 1024 / 1024).toFixed(2)} MB` : '⚠️  falta el .zip';
    console.log(`📦 Versión publicada: ${version}  (${kb})`);
    console.log(`   checksum: ${manifiesto.checksum}`);
    console.log(`   fecha:    ${manifiesto.fecha}`);
    console.log(`   notas:    ${manifiesto.notas || '—'}`);
}

// ─── Publicar ────────────────────────────────────────────────
function publicar(versionPedida, notas) {
    if (!fs.existsSync(path.join(DIR_DIST, 'index.html'))) {
        console.error(`❌ No existe ${DIR_DIST}\\index.html`);
        console.error('   Genera el bundle primero:  cd frontend-tablet && npm run build');
        process.exit(1);
    }

    const version = versionPedida || siguientePatch(versionPublicada());

    if (!/^[0-9A-Za-z._-]+$/.test(version)) {
        console.error('❌ Versión inválida. Usa algo como 1.0.1');
        process.exit(1);
    }

    const archivos = listarArchivos(DIR_DIST);
    const zip = crearZip(archivos);

    fs.mkdirSync(DIR_UPDATES, { recursive: true });
    const archivo = `bundle-${version}.zip`;
    fs.writeFileSync(path.join(DIR_UPDATES, archivo), zip);

    const manifiesto = {
        version,
        archivo,
        checksum: crypto.createHash('sha256').update(zip).digest('hex'),
        notas: notas || '',
        obligatoria: false,
        fecha: new Date().toISOString(),
        tamano: zip.length,
    };
    fs.writeFileSync(MANIFIESTO, `${JSON.stringify(manifiesto, null, 4)}\n`);

    console.log(`✅ Bundle OTA publicado: ${version}`);
    console.log(`   archivos: ${archivos.length}`);
    console.log(`   zip:      updates/${archivo}  (${(zip.length / 1024 / 1024).toFixed(2)} MB)`);
    console.log(`   checksum: ${manifiesto.checksum.slice(0, 16)}…`);
    console.log('');
    console.log('   La tablet lo verá al abrir la app (GET /api/version).');
}

// ─── Entrada ─────────────────────────────────────────────────
const [arg1, arg2] = process.argv.slice(2);
if (arg1 === '--estado' || arg1 === 'estado' || arg1 === 'listar') {
    estado();
} else {
    publicar(arg1, arg2);
}
