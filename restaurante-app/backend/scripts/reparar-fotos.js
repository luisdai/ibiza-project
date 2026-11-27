#!/usr/bin/env node
// ============================================================
//  backend/scripts/reparar-fotos.js — las fotos rotas del menú se
//  arreglan solas con la copia que sí está en el servidor
// ============================================================
//
//  Una foto "rota" es un producto que apunta a `/uploads/…` y ese archivo
//  no está en el equipo. Es lo que deja el menú del cliente con el ícono y
//  al navegador pidiendo un respaldo que no existe:
//
//      Dragón Paradise → /uploads/productos/dragon-paradise-1789336424909.jpg
//                        (subida desde la tablet a otra máquina, ya no está)
//      …pero en el servidor SÍ está:
//                        /uploads/cocteles/dragon-paradise.jpg
//
//  El script busca esa copia (services/repararFotos.js) y reapunta al
//  producto. Repara los DOS catálogos:
//
//    · el del servidor (SQLite)          → lo que verá el menú del local;
//    · el publicado (Firestore)          → lo que ve el cliente por internet.
//
//  En Firestore sólo toca el campo `imagen` del producto: los precios y
//  nombres que sólo viven en la máquina del restaurante se quedan intactos.
//
//  Uso (desde la raíz del proyecto):
//    npm run fotos:reparar              ← arregla y publica el cambio
//    npm run fotos:reparar -- --dry     ← sólo muestra qué haría
// ============================================================
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const env = require('../src/config/env');
const productoModel = require('../src/models/productoModel');
const firestoreSync = require('../src/services/firestoreSync');
const repararFotos = require('../src/services/repararFotos');

const log = (...a) => console.log(...a);
const MAX_LISTADO = 15;

// El sitio que se sube a Firebase. Las fotos viajan dentro, en
// `dist/imagenes/…`; una foto que no está ahí es la que el cliente ve rota.
const DIST_IMAGENES = path.resolve(__dirname, '..', '..', 'web-qr-client', 'dist', 'imagenes');
const hayBuild = fs.existsSync(path.join(DIST_IMAGENES, '..', 'index.html'));

function ayuda() {
    log(`
🔧 fotos:reparar — reapunta las fotos que ya no existen a la copia que sí está

  node backend/scripts/reparar-fotos.js [opciones]

  --dry             Sólo muestra qué haría (no cambia nada)
  --solo-local      Repara únicamente el catálogo del servidor (SQLite)
  --solo-publicado  Repara únicamente el menú de internet (Firestore)
  --limpiar         A las fotos que no se pueden reparar les quita la ruta
                    rota, para que el menú muestre el ícono en vez de pedir
                    un archivo que no existe
  -h, --help        Esta ayuda

  Toma las fotos de: ${env.UPLOADS_DIR}
`);
}

function parsearArgs(args) {
    const o = { dry: false, local: true, publicado: true, limpiar: false, ayuda: false };
    for (const a of args) {
        if (a === '--dry' || a === '-n') o.dry = true;
        else if (a === '--solo-local') o.publicado = false;
        else if (a === '--solo-publicado') o.local = false;
        else if (a === '--limpiar') o.limpiar = true;
        else if (a === '--help' || a === '-h') o.ayuda = true;
        else throw new Error(`Opción desconocida: ${a}`);
    }
    return o;
}

function listar(items, texto) {
    for (const i of items.slice(0, MAX_LISTADO)) log(`     · ${texto(i)}`);
    if (items.length > MAX_LISTADO) log(`     … y ${items.length - MAX_LISTADO} más`);
}

// El catálogo del servidor tal como lo guarda SQLite.
function catalogoLocal() {
    return productoModel.listarTodos().map((p) => ({
        id: p.id,
        nombre: p.nombre,
        imagen: p.imagen,
    }));
}

// El catálogo que ve el cliente (lectura pública de Firestore).
async function catalogoPublicado() {
    if (!firestoreSync.habilitado()) return null;
    return (await firestoreSync.listarDocumentos('productos')).map((d) => ({
        id: d.id,
        nombre: d.nombre ?? d.id,
        imagen: d.imagen ?? null,
    }));
}

const relDeRuta = (imagen) => String(imagen).replace(/^\/uploads\/?/i, '').split('/');

// Existe el archivo de una ruta '/uploads/…' en el servidor de este equipo.
function existeEnServidor(imagen) {
    return fs.existsSync(path.join(env.UPLOADS_DIR, ...relDeRuta(imagen)));
}

// Existe dentro del sitio publicado (lo que el cliente carga de verdad).
// Si esta computadora no tiene el build, se revisa contra el servidor: es lo
// único que se puede afirmar.
function existeEnSitio(imagen) {
    if (!hayBuild) return existeEnServidor(imagen);
    return fs.existsSync(path.join(DIST_IMAGENES, ...relDeRuta(imagen)));
}

// Rutas ('cocteles/dragon-paradise.jpg') que algún catálogo ya usa. Sirven
// para desempatar cuando el mismo producto tiene versión .jpg y .png.
function rutasConocidas(...catalogos) {
    const set = new Set();
    for (const catalogo of catalogos) {
        for (const p of catalogo ?? []) {
            const imagen = String(p?.imagen ?? '').trim();
            if (/^\/uploads\//i.test(imagen)) set.add(imagen.replace(/^\/uploads\/?/i, '').toLowerCase());
        }
    }
    return set;
}

// ─── Reparación ──────────────────────────────────────────────
// `guardar(producto, imagen)` hace el cambio; `dry` no llama a nadie.
async function repararEn({ rotulo, productos, disponibles, existe, conocidas, guardar, dry, limpiar }) {
    const plan = repararFotos.planDeReparacion({ productos, disponibles, existe, conocidas });
    const { arreglos, yaBien } = plan;

    log(`\n${rotulo}`);
    log(`   ${productos.length} producto(s) · con foto: ${productos.length - plan.sinFoto.length}`
        + ` · al día: ${yaBien.length} · a reparar: ${arreglos.length}`
        + ` · sin foto parecida: ${plan.sinArreglo.length}`);

    if (arreglos.length) {
        log('');
        for (const a of arreglos) log(`   ✓ ${a.producto.nombre}: ${a.de} → ${a.a}   (${a.motivo})`);
    }

    if (plan.sinArreglo.length) {
        log('');
        log(`   ⚠ ${plan.sinArreglo.length} producto(s) apuntan a una foto que no está y no hay copia parecida:`);
        listar(plan.sinArreglo, (s) => `${s.producto.nombre} → ${s.de}`);
        if (limpiar) log('     Se les quita la ruta rota (el menú mostrará el ícono, sin pedir un archivo que no existe).');
        else log('     Se arreglan subiendo la foto otra vez desde la tablet (Menú y Precios → producto → foto).');
    }

    if (dry || !(arreglos.length || (limpiar && plan.sinArreglo.length))) return { arreglados: 0, fallos: 0 };

    let arreglados = 0;
    const fallos = [];
    for (const a of arreglos) {
        try {
            await guardar(a.producto, a.a);
            arreglados += 1;
        } catch (e) {
            fallos.push(`${a.producto.nombre}: ${e.message}`);
        }
    }
    if (limpiar) {
        for (const s of plan.sinArreglo) {
            try {
                await guardar(s.producto, null);
                arreglados += 1;
            } catch (e) {
                fallos.push(`${s.producto.nombre}: ${e.message}`);
            }
        }
    }
    for (const f of fallos) log(`   ✗ ${f}`);
    return { arreglados, fallos: fallos.length };
}

// ─── Huérfanas y copias ──────────────────────────────────────
// Fotos del servidor que no usa NINGÚN producto del catálogo local. No se
// borran solas (puede ser la foto que el dueño acaba de dejar lista para
// asignar), pero saber que están explica por qué el sitio pesa de más.
//
// De paso se buscan copias EXACTAS: el mismo archivo repetido con otro
// nombre engorda el sitio publicado y suele esconder una foto mal asignada
// (dos platos distintos enseñando la misma imagen).
function inventario(disponibles, catalogoLocalActual) {
    const usadas = new Set(
        catalogoLocalActual
            .map((p) => String(p.imagen ?? '').replace(/^\/uploads\/?/i, '').toLowerCase())
            .filter(Boolean)
    );
    const huerfanas = disponibles.filter((d) => !usadas.has(d.rel.toLowerCase()));

    const porHuella = new Map();
    const nombreDeRuta = new Map(
        catalogoLocalActual.map((p) => [String(p.imagen ?? '').toLowerCase(), p.nombre])
    );
    for (const d of disponibles) {
        let huella = '';
        try {
            huella = `${d.bytes}:${crypto.createHash('md5').update(fs.readFileSync(d.archivo)).digest('hex')}`;
        } catch { /* archivo borrado en el medio */ }
        if (!huella) continue;
        if (!porHuella.has(huella)) porHuella.set(huella, []);
        porHuella.get(huella).push(d);
    }

    const copias = [...porHuella.values()]
        .filter((g) => g.length > 1)
        .map((g) => g.map((d) => ({
            rel: d.rel,
            producto: nombreDeRuta.get(d.imagen.toLowerCase()) || null,
        })));

    return { huerfanas, copias };
}

async function principal() {
    const op = parsearArgs(process.argv.slice(2));
    if (op.ayuda) return ayuda();

    log('\n🔧 Fotos del menú: buscar rutas rotas y dejarlas apuntando a la foto real');
    log(`   Servidor de fotos: ${env.UPLOADS_DIR}`);
    if (op.dry) log('   🔎 Simulación: no se cambia nada');

    const disponibles = repararFotos.listarDisponibles(env.UPLOADS_DIR);
    log(`   Fotos disponibles en el servidor: ${disponibles.length}`);
    if (!disponibles.length) {
        log('\n⚠ No hay fotos en el servidor. Nada que reparar.');
        return 1;
    }

    const local = catalogoLocal();
    let publicado = null;
    if (op.publicado) {
        try {
            publicado = await catalogoPublicado();
        } catch (e) {
            log(`   ⚠ No se pudo leer el menú publicado (${e.message}): se repara sólo el del servidor.`);
        }
    }

    let arreglados = 0;
    let fallos = 0;

    const conocidas = rutasConocidas(local, publicado);

    if (op.local) {
        const r = await repararEn({
            rotulo: '🗄️  Catálogo del servidor (SQLite)',
            productos: local,
            disponibles,
            existe: existeEnServidor,
            conocidas,
            dry: op.dry,
            limpiar: false,   // el servidor local no se queda sin foto: se elige otra
            guardar: async (p, imagen) => { productoModel.actualizar(p.id, { imagen }); },
        });
        arreglados += r.arreglados;
        fallos += r.fallos;
    }

    if (publicado) {
        const r = await repararEn({
            rotulo: `🌐 Menú de internet (Firestore) — se compara con ${hayBuild ? 'el sitio compilado' : 'el servidor'}`,
            productos: publicado,
            disponibles,
            existe: existeEnSitio,
            conocidas,
            dry: op.dry,
            limpiar: op.limpiar,
            guardar: async (p, imagen) => { await firestoreSync.cambiarImagenProductoFirestore(p.id, imagen); },
        });
        arreglados += r.arreglados;
        fallos += r.fallos;
    }

    const { huerfanas, copias } = inventario(disponibles, local);

    if (copias.length) {
        log(`\n📄 ${copias.length} grupo(s) de archivos con el MISMO contenido (la misma foto repetida):`);
        for (const grupo of copias.slice(0, MAX_LISTADO)) {
            log(`     · ${grupo.map((g) => `${g.rel}${g.producto ? ` (${g.producto})` : ''}`).join('  =  ')}`);
        }
        log('     Un archivo repetido engorda el sitio y casi siempre esconde una foto mal elegida.');
    }

    if (huerfanas.length) {
        log(`\n🧹 ${huerfanas.length} foto(s) del servidor que no usa ningún producto:`);
        listar(huerfanas, (h) => `${h.rel}`);
        log('     No se borran solas: pueden ser fotos recién dejadas listas para asignar.');
    }

    log('');
    if (op.dry) {
        log('🔎 Simulación terminada: nada cambió. Quita --dry para aplicarlo.');
        return 0;
    }
    log(arreglados ? `✅ ${arreglados} foto(s) reparada(s) en el menú publicado.` : '✅ No había nada que reparar.');
    if (arreglados) {
        log('   Siguiente paso: `npm run publicar:menu` para que el menú de internet');
        log('   las muestre (copia las fotos al sitio y lo publica en Firebase Hosting).');
    }
    return fallos ? 1 : 0;
}

// `process.exitCode` y no `process.exit()`: el proceso termina solo cuando
// se cierran las conexiones de Firestore (forzarlo en Windows revienta con
// «Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)»).
principal()
    .then((codigo) => { process.exitCode = codigo || 0; })
    .catch((e) => {
        console.error(`\n✗ ${e.message}`);
        process.exitCode = 1;
    });
