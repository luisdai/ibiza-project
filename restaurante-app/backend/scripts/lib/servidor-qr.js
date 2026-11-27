// ============================================================
//  backend/scripts/lib/servidor-qr.js — servidor estático (SPA)
//
//  Módulo reutilizable que arranca `ibizi-runner.exe` DENTRO DEL MISMO
//  proceso que la API para servir dos carpetas ya compiladas:
//
//    · 8090 → frontend-tablet/dist  (interfaz del POS: meseros/admin)
//    · 8092 → web-qr-client/dist    (menú interactivo del cliente)
//
//  También se puede lanzar solo con `--qr`. Sirve cualquier ruta y, si el
//  archivo no existe, devuelve index.html (las dos apps son SPA:
//  /?mesa=5 navega en cliente).
// ============================================================
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.map': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
    '.wasm': 'application/wasm',
};

// Arranca un servidor estático para una SPA ya compilada.
//   · directorio: carpeta con index.html
//   · puerto:     puerto TCP (8090 tablet · 8092 menú QR)
//   · host:       SIEMPRE 0.0.0.0 para que la tablet de la red lo vea
//   · nombre:     etiqueta para los mensajes («Interfaz de la tablet»…)
// Devuelve el http.Server.
function iniciarServidorEstatico({ directorio, puerto, host = '0.0.0.0', nombre = 'App' }) {
    const ROOT = path.resolve(directorio);
    const INDEX = path.join(ROOT, 'index.html');

    if (!fs.existsSync(INDEX)) {
        throw new Error(
            `No existe la app compilada en ${INDEX}.\\n` +
            '  Genera el build:  cd frontend-tablet && npx expo export --platform web\\n' +
            '                    cd web-qr-client  && npm run build'
        );
    }

    const servir = (res, archivo, codigo, tipo) => {
        // El bundle cambia con cada OTA/actualización: nada de caché, la
        // tablet tiene que recibir SIEMPRE la versión que sirve la laptop.
        res.writeHead(codigo, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
        res.end(fs.readFileSync(archivo));
    };

    const server = http.createServer((req, res) => {
        try {
            const url = decodeURIComponent(String(req.url).split('?')[0]);
            const archivo = path.join(ROOT, url === '/' ? 'index.html' : url);

            // Evita salir de la carpeta con ../ o rutas absolutas
            if (!archivo.startsWith(ROOT)) {
                res.writeHead(403);
                return res.end('Forbidden');
            }

            if (fs.existsSync(archivo) && fs.statSync(archivo).isFile()) {
                return servir(res, archivo, 200, MIME[path.extname(archivo)] || 'application/octet-stream');
            }
            // SPA: cualquier ruta desconocida la resuelve el index
            return servir(res, INDEX, 200, MIME['.html']);
        } catch (e) {
            res.writeHead(500);
            res.end(`Error sirviendo ${nombre}: ${e.message}`);
        }
        return undefined;
    });

    server.listen(puerto, host, () => {
        console.log(`🌐 ${nombre} disponible en http://${host}:${puerto}  (carpeta: ${ROOT})`);
    });

    return server;
}

// Alias histórico: el menú QR del cliente se sirve con el mismo módulo.
function iniciarServidorQr({ directorio, puerto = 8092, host = '0.0.0.0', nombre = 'Menú QR' } = {}) {
    return iniciarServidorEstatico({ directorio, puerto, host, nombre });
}

module.exports = { iniciarServidorEstatico, iniciarServidorQr };
