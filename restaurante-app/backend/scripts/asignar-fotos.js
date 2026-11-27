#!/usr/bin/env node
// ============================================================
//  backend/scripts/asignar-fotos.js — las fotos de la computadora
//  entran al menú (sin depender de Cloud Storage)
//
//  El dueño deja las fotos en la carpeta `imagenes/` del proyecto (una
//  subcarpeta por categoría, o sueltas) y nombra cada archivo como el
//  producto. Este script:
//
//    1. Empareja cada foto con su producto por NOMBRE
//       (services/fotosLocales.js).
//    2. Copia la foto al servidor en
//       `backend/uploads/<categoria>/<producto>.<ext>` y guarda esa ruta en
//       el producto (SQLite), que es la MISMA ruta que el menú publicado
//       encuentra dentro de su bundle (`/imagenes/…`).
//    3. Publica el catálogo en Firestore para que el menú de internet
//       apunte a la foto nueva (si no hay internet, lo dice y no rompe
//       nada: la foto ya quedó en el servidor).
//
//  Falta el último paso, que es un deploy: `npm run publicar:menu` en la
//  raíz hace todo esto y además publica el sitio (con las fotos dentro) en
//  Firebase Hosting.
//
//  Uso (desde la raíz del proyecto):
//    npm run fotos:asignar                       ← asigna y publica
//    npm run fotos:asignar -- --dry              ← sólo muestra qué haría
//    npm run fotos:asignar -- --reemplazar       ← cambia fotos ya puestas
//    npm run fotos:asignar -- --carpeta D:/fotos ← otra carpeta de fotos
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

const env = require('../src/config/env');
const productoModel = require('../src/models/productoModel');
const categoriaModel = require('../src/models/categoriaModel');
const firestoreSync = require('../src/services/firestoreSync');
const fotosLocales = require('../src/services/fotosLocales');

// `imagenes/` vive junto a `restaurante-app/` (igual que para el script de
// copia): ahí es donde el dueño deja las fotos nuevas.
const CARPETA_DEFECTO = path.resolve(__dirname, '..', '..', '..', 'imagenes');

const log = (...a) => console.log(...a);
const MAX_LISTADO = 10;   // listas largas se cortan con «… y N más»

function ayuda() {
    log(`
🖼️  fotos:asignar — fotos de la computadora → productos del menú

  node backend/scripts/asignar-fotos.js [opciones]

  --carpeta <ruta>   Carpeta de fotos (por defecto: imagenes/)
  --dry              Sólo muestra qué haría (no copia ni guarda nada)
  --reemplazar       También cambia la foto de productos que ya tenían OTRA
  --sin-publicar     No publica el catálogo en Firestore
  -h, --help         Esta ayuda

  La foto de cada producto es el archivo con su MISMO nombre:
      imagenes/cocteles/blue ocean.jpg   →   producto «Blue Ocean»
`);
}

function parsearArgs(args) {
    const o = { carpeta: CARPETA_DEFECTO, dry: false, reemplazar: false, publicar: true, ayuda: false };
    for (let i = 0; i < args.length; i += 1) {
        const a = args[i];
        if (a === '--dry' || a === '-n') o.dry = true;
        else if (a === '--reemplazar') o.reemplazar = true;
        else if (a === '--sin-publicar') o.publicar = false;
        else if (a === '--carpeta') {
            const valor = args[i + 1];
            if (!valor) throw new Error('--carpeta necesita una ruta');
            o.carpeta = path.resolve(valor);
            i += 1;
        } else if (a === '--help' || a === '-h') o.ayuda = true;
        else if (a.startsWith('-')) throw new Error(`Opción desconocida: ${a}`);
        else o.carpeta = path.resolve(a);
    }
    return o;
}

// ¿El archivo del servidor ya es idéntico al de la computadora?
function mismoArchivo(a, b) {
    try {
        return fs.readFileSync(a).equals(fs.readFileSync(b));
    } catch {
        return false;
    }
}

function listarLineas(items, texto, limite = MAX_LISTADO) {
    for (const item of items.slice(0, limite)) log(`       · ${texto(item)}`);
    if (items.length > limite) log(`       … y ${items.length - limite} más`);
}

async function principal() {
    const op = parsearArgs(process.argv.slice(2));
    if (op.ayuda) return ayuda();

    const fotos = fotosLocales.listarFotos(op.carpeta);
    const rel = path.relative(path.resolve(__dirname, '..', '..', '..'), op.carpeta) || op.carpeta;

    log('🖼️  Fotos de la computadora → menú del cliente');
    log(`   Carpeta: ${rel.split(path.sep).join('/')}`);
    if (op.dry) log('   🔎 Simulación: no se copia ni se guarda nada');

    if (!fotos.length) {
        log(`   ⚠ No hay imágenes en esa carpeta.`);
        log('     Deja las fotos ahí (una subcarpeta por categoría) y vuelve a intentar.');
        return 0;
    }

    const productos = productoModel.listarTodos();
    const plan = fotosLocales.planDeAsignacion({
        productos,
        categorias: categoriaModel.listar(),
        fotos,
        reemplazar: op.reemplazar,
    });

    log(`   ${fotos.length} imagen(es) en la carpeta · ${plan.asignaciones.length} para asignar`);

    // ─── Copiar y guardar ────────────────────────────────────
    let copiadas = 0;
    let iguales = 0;
    let guardadas = 0;
    const fallos = [];
    const fallidas = new Set();   // asignaciones que no se pudieron completar

    const detalles = new Map();   // asignación → cómo quedó («nueva», «actualizada»…)
    const publicables = [];       // productos cuya ruta quedó distinta (para Firestore)

    for (const a of plan.asignaciones) {
        const destino = path.join(env.UPLOADS_DIR, ...a.destinoRel.split('/'));
        const yaEsta = fs.existsSync(destino);
        const contenidoIgual = yaEsta && mismoArchivo(destino, a.foto.ruta);
        const cambiaRuta = String(a.producto.imagen ?? '').trim() !== a.imagen;

        detalles.set(a,
            !yaEsta ? 'nueva'
                : contenidoIgual ? (cambiaRuta ? 'ya estaba en el servidor' : 'ya estaba al día')
                    : 'actualizada (el archivo cambió)');
        if (contenidoIgual) iguales += 1;
        else copiadas += 1;
        if (cambiaRuta) guardadas += 1;

        if (op.dry) continue;

        try {
            if (!contenidoIgual) {
                fs.mkdirSync(path.dirname(destino), { recursive: true });
                fs.copyFileSync(a.foto.ruta, destino);
            }
            // La ruta del producto sólo se toca si cambió de verdad.
            if (cambiaRuta) publicables.push(productoModel.actualizar(a.producto.id, { imagen: a.imagen }));
        } catch (e) {
            fallos.push(`${a.producto.nombre}: ${e.message}`);
            fallidas.add(a);
            if (contenidoIgual) iguales -= 1;
            else copiadas -= 1;
            if (cambiaRuta) guardadas -= 1;
        }
    }

    // ─── Informe ─────────────────────────────────────────────
    log('');
    if (plan.asignaciones.length) {
        const hechas = plan.asignaciones.filter((a) => !fallidas.has(a));
        log(`   ✓ ${hechas.length} foto(s) asignada(s)` + (op.dry ? ' (simulación)' : ''));
        for (const a of hechas.slice(0, MAX_LISTADO)) {
            log(`       ${a.producto.nombre} → ${a.imagen}   (${detalles.get(a)}, desde ${a.foto.relativo})`);
            if (a.reemplaza) log(`         ↳ deja de usar ${a.producto.imagen}`);
            if (a.candidatas > 1) log(`         ⚠ había ${a.candidatas} fotos con ese nombre: se eligió la de la categoría`);
        }
        if (hechas.length > MAX_LISTADO) log(`       … y ${hechas.length - MAX_LISTADO} más`);
        const verbo = op.dry ? 'se copiarían' : 'copiadas';
        const destinoRel = path.relative(process.cwd(), env.UPLOADS_DIR).split(path.sep).join('/');
        if (copiadas) log(`   ✓ ${copiadas} archivo(s) ${verbo} a ${destinoRel || 'uploads'}`);
        if (iguales) log(`   · ${iguales} ya estaban idénticas en el servidor`);
    } else {
        log('   · Ninguna foto coincide con el nombre de un producto.');
    }

    if (plan.conFoto.length) {
        log(`   · ${plan.conFoto.length} producto(s) ya tenían otra foto (usa --reemplazar para cambiarla):`);
        listarLineas(plan.conFoto, (c) => `${c.producto.nombre} → hoy ${c.imagen} · quedaría ${c.propuesta}`);
    }
    if (plan.intocables.length) {
        log(`   · ${plan.intocables.length} producto(s) con una foto de otro sitio (no se tocan):`);
        listarLineas(plan.intocables, (c) => `${c.producto.nombre} → ${c.imagen}`);
    }
    if (plan.sinProducto.length) {
        log(`   · ${plan.sinProducto.length} foto(s) sin producto (el nombre no coincide con ninguno):`);
        listarLineas(plan.sinProducto, (f) => f.relativo);
    }
    if (plan.sinFoto.length) {
        log(`   · ${plan.sinFoto.length} producto(s) siguen sin foto:`);
        listarLineas(plan.sinFoto, (p) => p.nombre);
    }
    for (const f of fallos) log(`   ✗ ${f}`);

    // ─── Menú de internet (Firestore) ────────────────────────
    const cambios = copiadas + guardadas;
    if (op.dry || !cambios || !op.publicar) {
        if (op.publicar && cambios && !op.dry) log('   · (no se pidió publicar el catálogo)');
        return fallos.length ? 1 : 0;
    }

    // Sólo se publican los productos que cambiaron: publicar el catálogo
    // completo desde esta computadora podría pisar en Firestore datos que
    // sólo tiene el servidor del local (nombres, precios, productos nuevos).
    let publicados = 0;
    const erroresPublicar = [];
    for (const producto of publicables) {
        try {
            await firestoreSync.sincronizarProductoFirestore(producto);
            publicados += 1;
        } catch (e) {
            erroresPublicar.push(`${producto.nombre}: ${e.message}`);
        }
    }

    if (publicados) {
        log(`   ✓ ${publicados} producto(s) publicados en el menú de internet (Firestore)`);
        log('     Falta el último paso: `npm run publicar:menu` copia las fotos al sitio y lo publica en Firebase.');
    }
    for (const e of erroresPublicar.slice(0, 3)) {
        log(`   ⚠ no se pudo publicar en Firestore → ${e}`);
    }
    if (erroresPublicar.length) {
        log('     Las fotos ya quedaron en el servidor local; revisa internet y vuelve a intentar.');
        return 1;
    }

    return fallos.length ? 1 : 0;
}

principal()
    .then((codigo) => process.exit(codigo || 0))
    .catch((e) => {
        console.error(`\n✗ ${e.message}`);
        process.exit(1);
    });
