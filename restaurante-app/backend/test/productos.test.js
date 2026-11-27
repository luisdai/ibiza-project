// ============================================================
//  test/productos.test.js — catálogo editable (admin)
//  - Crear/editar productos: nombre, precio, imagen y categoría
//  - Categoría que no existe → se crea sola
//  - Opciones y modificadores por producto (JSON `opciones`)
//  - Subida de imágenes desde el dispositivo (base64)
// ============================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { startServer, request } = require('./helpers');
const db = require('../src/config/db');
const userModel = require('../src/models/userModel');
const bcrypt = require('bcryptjs');

let server, baseUrl, tokenAdmin, tokenMesero;

before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;

    const login = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '1234' } });
    tokenAdmin = login.json.token;

    userModel.crear({ nombre: 'Mesero Catálogo', pinHash: bcrypt.hashSync('9090', 4), rol: 'mesero' });
    const loginMesero = await request(baseUrl, '/api/v1/auth/pin', { method: 'POST', body: { pin: '9090' } });
    tokenMesero = loginMesero.json.token;
});

after(async () => {
    // Limpieza: los productos y categorías de prueba no deben quedar en la BD
    db.prepare("DELETE FROM productos WHERE nombre LIKE 'ZZ %'").run();
    db.prepare("DELETE FROM categorias WHERE nombre LIKE 'ZZ %'").run();
    await server.close();
});

// PNG 1x1 transparente (base64) para probar la subida de imágenes
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const GRUPOS_DEMO = [
    { nombre: 'Licor base', multiple: false, opciones: ['Vodka', 'Ron', 'Whisky', 'Tequila', 'Gin', 'Sin licor'] },
    { nombre: 'Preparación', multiple: false, opciones: ['Con hielo', 'Sin hielo', 'Poco hielo', 'Con azúcar', 'Sin azúcar'] },
];

test('el catálogo completo es solo para el administrador (403 al mesero)', async () => {
    const r = await request(baseUrl, '/api/v1/productos', { token: tokenMesero });
    assert.equal(r.status, 200, 'el mesero puede leer el catálogo para la pantalla de menú');

    const escribir = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenMesero,
        body: { nombre: 'ZZ No Autorizado', precio_usd: 1, categoria_nombre: 'ZZ Categoría' },
    });
    assert.equal(escribir.status, 403);
});

test('crear un producto con opciones y modificadores', async () => {
    const r = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: {
            nombre: 'ZZ Cóctel Personalizable',
            precio_usd: '7,50',
            descripcion: 'De prueba',
            imagen: '/uploads/cocteles/blue-ocean.jpg',
            categoria_nombre: 'ZZ Categoría Nueva',
            impresora: 'bar',
            opciones: GRUPOS_DEMO,
        },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.producto.precio_usd, 7.5, 'acepta coma decimal');
    assert.equal(r.json.producto.opciones.length, 2);
    assert.equal(r.json.producto.opciones[0].nombre, 'Licor base');
    assert.deepEqual(r.json.producto.opciones[0].opciones, ['Vodka', 'Ron', 'Whisky', 'Tequila', 'Gin', 'Sin licor']);
    assert.equal(r.json.producto.opciones[0].multiple, false);

    // En la BD quedó como texto JSON
    const fila = db.prepare('SELECT opciones FROM productos WHERE nombre = ?').get('ZZ Cóctel Personalizable');
    assert.equal(typeof fila.opciones, 'string');
    assert.equal(JSON.parse(fila.opciones).length, 2);
});

test('un producto sin opciones se guarda con la lista vacía', async () => {
    const r = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Simple', precio_usd: 3, categoria_id: db.prepare("SELECT id FROM categorias WHERE nombre = 'Parrillas'").get().id },
    });
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.producto.opciones, [], 'sin personalización');
});

test('las opciones se validan: grupo sin opciones → 400', async () => {
    const vacio = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: {
            nombre: 'ZZ Malo', precio_usd: 1, categoria_id: 1,
            opciones: [{ nombre: 'Licor base', multiple: false, opciones: [] }],
        },
    });
    assert.equal(vacio.status, 400);
    assert.match(vacio.json.error.message, /no tiene opciones/i);

    const repetido = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: {
            nombre: 'ZZ Malo 2', precio_usd: 1, categoria_id: 1,
            opciones: [
                { nombre: 'Licor base', opciones: ['Ron'] },
                { nombre: 'licor BASE', opciones: ['Vodka'] },
            ],
        },
    });
    assert.equal(repetido.status, 400);
    assert.match(repetido.json.error.message, /repetido/i);
});

test('editar un producto cambia precio, nombre y opciones', async () => {
    const creado = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Editable', precio_usd: 5, categoria_id: 1, opciones: GRUPOS_DEMO },
    });
    const id = creado.json.producto.id;

    const r = await request(baseUrl, `/api/v1/productos/${id}`, {
        method: 'PUT', token: tokenAdmin,
        body: {
            nombre: 'ZZ Editado',
            precio_usd: 8.25,
            opciones: [{ nombre: 'Sabor', multiple: true, opciones: ['Fresa', 'Mango'] }],
        },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.producto.nombre, 'ZZ Editado');
    assert.equal(r.json.producto.precio_usd, 8.25);
    assert.equal(r.json.producto.opciones.length, 1);
    assert.equal(r.json.producto.opciones[0].multiple, true);

    // Se pueden quitar del todo
    const limpio = await request(baseUrl, `/api/v1/productos/${id}`, {
        method: 'PUT', token: tokenAdmin, body: { opciones: [] },
    });
    assert.equal(limpio.status, 200);
    assert.deepEqual(limpio.json.producto.opciones, []);
});

test('el menú público (tablet y QR) lleva las opciones de cada producto', async () => {
    await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: {
            nombre: 'ZZ En el Menú', precio_usd: 6, categoria_nombre: 'ZZ Categoría Nueva',
            opciones: GRUPOS_DEMO,
        },
    });

    const menu = await request(baseUrl, '/api/v1/menu');
    assert.equal(menu.status, 200);

    const productos = menu.json.categorias.flatMap((c) => c.productos);
    const propio = productos.find((p) => p.nombre === 'ZZ En el Menú');
    assert.ok(propio, 'el producto nuevo aparece en el menú');
    assert.equal(propio.opciones.length, 2);
    assert.equal(propio.opciones[1].nombre, 'Preparación');

    // Los productos sin opciones igual traen el campo (array vacío)
    for (const p of productos) {
        assert.ok(Array.isArray(p.opciones), `${p.nombre} debe traer opciones como lista`);
    }
});

test('subir una imagen desde el dispositivo (base64) y reutilizarla', async () => {
    const subida = await request(baseUrl, '/api/v1/uploads/imagen', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Foto Prueba', datos: `data:image/png;base64,${PNG_1PX}` },
    });
    assert.equal(subida.status, 201, JSON.stringify(subida.json));
    // Nombre determinista (SIN marca de tiempo): subir otra vez reemplaza la
    // foto en vez de dejar una copia nueva que el menú publicado nunca tendría.
    assert.equal(subida.json.imagen, '/uploads/productos/zz-foto-prueba.png');

    // El archivo existe de verdad en el servidor
    const ruta = path.join(__dirname, '..', 'uploads', subida.json.imagen.replace('/uploads/', ''));
    assert.ok(fs.existsSync(ruta), 'la imagen quedó guardada en backend/uploads');

    // Subir de nuevo la MISMA foto no crea un archivo nuevo: la reemplaza.
    const otra = await request(baseUrl, '/api/v1/uploads/imagen', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Foto Prueba', datos: `data:image/png;base64,${PNG_1PX}` },
    });
    assert.equal(otra.json.imagen, subida.json.imagen);

    // Si el producto ya tiene foto, la nueva se guarda EN LA MISMA carpeta y
    // con el MISMO nombre del archivo que usa hoy (no una carpeta aparte).
    const encima = await request(baseUrl, '/api/v1/uploads/imagen', {
        method: 'POST', token: tokenAdmin,
        body: {
            nombre: 'ZZ Foto Prueba',
            imagen: '/uploads/cocteles/zz-foto-prueba.png',
            datos: `data:image/png;base64,${PNG_1PX}`,
        },
    });
    assert.equal(encima.json.imagen, '/uploads/cocteles/zz-foto-prueba.png');
    fs.unlinkSync(path.join(__dirname, '..', 'uploads', 'cocteles', 'zz-foto-prueba.png'));
    fs.unlinkSync(ruta); // limpieza

    // La ruta devuelta se puede guardar en el producto
    const producto = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Con Foto', precio_usd: 2, categoria_id: 1, imagen: subida.json.imagen },
    });
    assert.equal(producto.status, 201);
    assert.equal(producto.json.producto.imagen, subida.json.imagen);

    // Y aparece en la galería del servidor para reutilizar
    const galeria = await request(baseUrl, '/api/v1/uploads/imagenes', { token: tokenAdmin });
    assert.equal(galeria.status, 200);
    assert.ok(galeria.json.imagenes.some((i) => i.imagen === '/uploads/cocteles/blue-ocean.jpg'),
        'la galería lista las fotos ya guardadas');
});

// ─── Miniatura de la foto (menú del QR) ────────────────────
// Es lo único que hace que una foto subida en el restaurante se vea en el
// menú de internet sin volver a publicar el sitio: viaja con el producto a
// Firestore (ver services/miniaturas.js).
const MINIATURA = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';

test('la foto de un producto se puede guardar con su miniatura', async () => {
    const creado = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: {
            nombre: 'ZZ Con Miniatura', precio_cop: 12000, categoria_id: 1,
            imagen: '/uploads/cocteles/blue-ocean.jpg', imagen_min: MINIATURA,
        },
    });
    assert.equal(creado.status, 201, JSON.stringify(creado.json));
    assert.equal(creado.json.producto.imagen_min, MINIATURA);

    // Y vuelve a salir en el catálogo que lee la tablet (con eso sabe qué
    // fotos siguen sin publicarse).
    const lista = await request(baseUrl, '/api/v1/productos', { token: tokenAdmin });
    const enLista = lista.json.productos.find((p) => p.id === creado.json.producto.id);
    assert.equal(enLista.imagen_min, MINIATURA);
});

test('cambiar la foto BORRA la miniatura vieja (el menú no muestra la foto anterior)', async () => {
    const creado = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: {
            nombre: 'ZZ Cambia Foto', precio_cop: 9000, categoria_id: 1,
            imagen: '/uploads/cocteles/blue-ocean.jpg', imagen_min: MINIATURA,
        },
    });
    const id = creado.json.producto.id;
    assert.equal(creado.json.producto.imagen_min, MINIATURA);

    // Otra foto, sin miniatura nueva: la vieja ya no corresponde.
    const cambiado = await request(baseUrl, `/api/v1/productos/${id}`, {
        method: 'PUT', token: tokenAdmin,
        body: { imagen: '/uploads/cocteles/mojito-limon.jpg' },
    });
    assert.equal(cambiado.status, 200, JSON.stringify(cambiado.json));
    assert.equal(cambiado.json.producto.imagen_min, null);

    // Guardar el mismo precio (sin tocar la foto) NO borra la miniatura.
    const conMini = await request(baseUrl, `/api/v1/productos/${id}`, {
        method: 'PUT', token: tokenAdmin,
        body: { imagen: '/uploads/cocteles/blue-ocean.jpg', imagen_min: MINIATURA },
    });
    assert.equal(conMini.json.producto.imagen_min, MINIATURA);
    const precio = await request(baseUrl, `/api/v1/productos/${id}`, {
        method: 'PUT', token: tokenAdmin,
        body: { precio_cop: 13500 },
    });
    assert.equal(precio.json.producto.precio_cop, 13500);
    assert.equal(precio.json.producto.imagen_min, MINIATURA, 'un cambio de precio no toca la foto');
});

test('una miniatura que no es una imagen se rechaza', async () => {
    const r = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Miniatura Mala', precio_cop: 5000, categoria_id: 1, imagen_min: 'no-es-imagen' },
    });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /base64/);
});

test('la subida rechaza lo que no es una imagen', async () => {
    const r = await request(baseUrl, '/api/v1/uploads/imagen', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'no-es-imagen', datos: Buffer.from('esto no es una imagen').toString('base64') },
    });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /Formato no soportado/i);
});

// ─── Eliminar productos ─────────────────────────────────────
async function crearProductoDemo(nombre) {
    const r = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: { nombre, precio_cop: 15000, categoria_id: 1 },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.producto.id;
}

test('el administrador elimina un producto y desaparece del menú', async () => {
    const id = await crearProductoDemo('ZZ A Borrar');

    const borrado = await request(baseUrl, `/api/v1/productos/${id}`, { method: 'DELETE', token: tokenAdmin });
    assert.equal(borrado.status, 200, JSON.stringify(borrado.json));
    assert.match(borrado.json.mensaje, /se quitó del menú/);

    // Fuera del catálogo del admin…
    const catalogo = await request(baseUrl, '/api/v1/productos', { token: tokenAdmin });
    assert.ok(!catalogo.json.productos.some((p) => p.id === id), 'no está en el catálogo');
    // …de la base…
    assert.equal(db.prepare('SELECT id FROM productos WHERE id = ?').get(id), undefined, 'se borró de la BD');
    // …y del menú que ve el cliente (tablet y QR)
    const menu = await request(baseUrl, '/api/v1/menu');
    const enMenu = menu.json.categorias.flatMap((c) => c.productos).some((p) => p.id === id);
    assert.equal(enMenu, false, 'no aparece en el menú');
});

test('eliminar un producto NO rompe las comandas ya hechas', async () => {
    const id = await crearProductoDemo('ZZ Con Historia');

    // Una cuenta vieja con este producto (como quedó en el histórico)
    const mesa = db.prepare('SELECT id FROM mesas ORDER BY id LIMIT 1').get().id;
    const orden = db.prepare("INSERT INTO ordenes (mesa_id, estado) VALUES (?, 'pagada')").run(mesa);
    db.prepare(`
        INSERT INTO orden_detalles
            (orden_id, producto_id, nombre_producto, cantidad,
             precio_unitario_cop, subtotal_cop, precio_unitario_usd, subtotal_usd)
        VALUES (?, ?, 'ZZ Con Historia', 2, 15000, 30000, 3.6, 7.2)
    `).run(orden.lastInsertRowid, id);

    const borrado = await request(baseUrl, `/api/v1/productos/${id}`, { method: 'DELETE', token: tokenAdmin });
    assert.equal(borrado.status, 200);
    assert.equal(borrado.json.usos, 1, 'informa que había una comanda con ese producto');

    const linea = db.prepare('SELECT * FROM orden_detalles WHERE orden_id = ?').get(orden.lastInsertRowid);
    assert.ok(linea, 'la línea de la comanda sigue existiendo');
    assert.equal(linea.nombre_producto, 'ZZ Con Historia', 'conserva el nombre histórico');
    assert.equal(linea.subtotal_cop, 30000, 'conserva el importe en pesos');
    assert.equal(linea.producto_id, null, 'queda sin producto asociado');

    // Limpieza de la cuenta de prueba
    db.prepare('DELETE FROM orden_detalles WHERE orden_id = ?').run(orden.lastInsertRowid);
    db.prepare('DELETE FROM ordenes WHERE id = ?').run(orden.lastInsertRowid);
});

test('un mesero no puede eliminar productos (403)', async () => {
    const id = await crearProductoDemo('ZZ Intocable');

    const r = await request(baseUrl, `/api/v1/productos/${id}`, { method: 'DELETE', token: tokenMesero });
    assert.equal(r.status, 403);
    assert.ok(db.prepare('SELECT id FROM productos WHERE id = ?').get(id), 'el producto sigue ahí');
});

test('eliminar un producto inexistente → 404', async () => {
    const r = await request(baseUrl, '/api/v1/productos/999999', { method: 'DELETE', token: tokenAdmin });
    assert.equal(r.status, 404);
    assert.match(r.json.error.message, /no encontrado/i);
});

// ─── Renombrar categorías ───────────────────────────────────
test('renombrar una categoría conserva sus productos', async () => {
    const creado = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Producto de Cat', precio_cop: 9000, categoria_nombre: 'ZZ Cat Vieja' },
    });
    const idCat = creado.json.producto.categoria_id;

    const r = await request(baseUrl, `/api/v1/productos/categorias/${idCat}`, {
        method: 'PUT', token: tokenAdmin,
        body: { nombre: 'ZZ Cat Nueva', impresora: 'parrilla' },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.categoria.nombre, 'ZZ Cat Nueva');
    assert.equal(r.json.categoria.impresora, 'parrilla', 'también cambia la impresora');
    assert.equal(r.json.categoria.productos, 1, 'sigue teniendo su producto');

    // El producto no se movió de categoría y el menú muestra el nombre nuevo
    const producto = db.prepare('SELECT categoria_id FROM productos WHERE nombre = ?').get('ZZ Producto de Cat');
    assert.equal(producto.categoria_id, idCat);

    const menu = await request(baseUrl, '/api/v1/menu');
    const enMenu = menu.json.categorias.find((c) => c.id === idCat);
    assert.equal(enMenu.nombre, 'ZZ Cat Nueva');
    assert.equal(enMenu.impresora, 'parrilla');
    assert.ok(enMenu.productos.some((p) => p.nombre === 'ZZ Producto de Cat'));
});

test('no se puede renombrar a una categoría que ya existe (400)', async () => {
    const idCat = db.prepare("SELECT id FROM categorias WHERE nombre = 'Parrillas'").get().id;
    const r = await request(baseUrl, `/api/v1/productos/categorias/${idCat}`, {
        method: 'PUT', token: tokenAdmin, body: { nombre: 'Bebidas' },
    });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /Ya existe una categoría/i);

    const sigue = db.prepare('SELECT nombre FROM categorias WHERE id = ?').get(idCat);
    assert.equal(sigue.nombre, 'Parrillas', 'no se cambió nada');
});

// ─── Eliminar categorías ───────────────────────────────────
test('eliminar una categoría vacía la quita del catálogo y del menú', async () => {
    const creada = await request(baseUrl, '/api/v1/productos/categorias', {
        method: 'POST', token: tokenAdmin, body: { nombre: 'ZZ Cat Borrable' },
    });
    assert.equal(creada.status, 201, JSON.stringify(creada.json));
    const idCat = creada.json.categoria.id;

    const r = await request(baseUrl, `/api/v1/productos/categorias/${idCat}`, {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.match(r.json.mensaje, /eliminada del menú/i);
    assert.equal(r.json.categoria_id, idCat);

    assert.equal(db.prepare('SELECT id FROM categorias WHERE id = ?').get(idCat), undefined,
        'ya no está en la base');

    const catalogo = await request(baseUrl, '/api/v1/productos', { token: tokenAdmin });
    assert.ok(!catalogo.json.categorias.some((c) => c.id === idCat), 'tampoco en la tablet');

    const menu = await request(baseUrl, '/api/v1/menu');
    assert.ok(!menu.json.categorias.some((c) => c.id === idCat), 'ni en el menú del cliente');
});

test('una categoría con productos NO se elimina (400) y no pierde nada', async () => {
    // Los productos sin categoría se quedarían sin impresora (la impresora
    // vive en la categoría), así que el servidor se niega y dice cuántos son.
    const creado = await request(baseUrl, '/api/v1/productos', {
        method: 'POST', token: tokenAdmin,
        body: { nombre: 'ZZ Producto Con Cat', precio_cop: 8000, categoria_nombre: 'ZZ Cat Con Productos' },
    });
    const idCat = creado.json.producto.categoria_id;

    const r = await request(baseUrl, `/api/v1/productos/categorias/${idCat}`, {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.match(r.json.error.message, /1 producto/i);
    assert.match(r.json.error.message, /ZZ Cat Con Productos/);
    assert.match(r.json.error.message, /Muévelos a otra categoría/i);

    assert.ok(db.prepare('SELECT id FROM categorias WHERE id = ?').get(idCat), 'la categoría sigue');
    assert.ok(db.prepare('SELECT id FROM productos WHERE nombre = ?').get('ZZ Producto Con Cat'),
        'y el producto también');
});

test('eliminar categoría valida el id, la existencia y el rol', async () => {
    const malId = await request(baseUrl, '/api/v1/productos/categorias/abc', {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(malId.status, 400);

    const inexistente = await request(baseUrl, '/api/v1/productos/categorias/999999', {
        method: 'DELETE', token: tokenAdmin,
    });
    assert.equal(inexistente.status, 404);
    assert.match(inexistente.json.error.message, /no encontrada/i);

    const mesero = await request(baseUrl, '/api/v1/productos/categorias/1', {
        method: 'DELETE', token: tokenMesero,
    });
    assert.equal(mesero.status, 403, 'el mesero no borra categorías');
    assert.ok(db.prepare('SELECT id FROM categorias WHERE id = 1').get(), 'y no se borró nada');
});

test('renombrar valida el nombre, el id y el rol', async () => {
    const corto = await request(baseUrl, '/api/v1/productos/categorias/1', {
        method: 'PUT', token: tokenAdmin, body: { nombre: 'x' },
    });
    assert.equal(corto.status, 400);

    const vacio = await request(baseUrl, '/api/v1/productos/categorias/1', {
        method: 'PUT', token: tokenAdmin, body: {},
    });
    assert.equal(vacio.status, 400);
    assert.match(vacio.json.error.message, /nada que actualizar/i);

    const inexistente = await request(baseUrl, '/api/v1/productos/categorias/999999', {
        method: 'PUT', token: tokenAdmin, body: { nombre: 'ZZ Cualquiera' },
    });
    assert.equal(inexistente.status, 404);

    const mesero = await request(baseUrl, '/api/v1/productos/categorias/1', {
        method: 'PUT', token: tokenMesero, body: { nombre: 'ZZ Del Mesero' },
    });
    assert.equal(mesero.status, 403);
});
