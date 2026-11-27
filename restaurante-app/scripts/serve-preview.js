// ============================================================
//  scripts/serve-preview.js — servidor estático local
//  Sirve un build web (por defecto frontend-tablet/dist) para
//  previsualizar la app sin depender de `expo start`.
//  Uso: node scripts/serve-preview.js [carpeta] [puerto]
// ============================================================
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', process.argv[2] || 'frontend-tablet/dist');
const PORT = Number(process.argv[3] || 8090);

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
};

http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    let archivo = path.join(ROOT, url === '/' ? 'index.html' : url);

    if (!archivo.startsWith(ROOT)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }

    // Intenta leer el archivo solicitado
    fs.readFile(archivo, (err, data) => {
        if (err) {
            // Si el archivo no existe (rutas de React / SPA), sirve index.html
            const fallbackIndex = path.join(ROOT, 'index.html');
            fs.readFile(fallbackIndex, (indexErr, indexData) => {
                if (indexErr) {
                    res.writeHead(404);
                    res.end('Not found: ' + url);
                    return;
                }
                res.writeHead(200, {
                    'Content-Type': MIME['.html'],
                    'Cache-Control': 'no-store',
                });
                res.end(indexData);
            });
            return;
        }

        res.writeHead(200, {
            'Content-Type': MIME[path.extname(archivo)] || 'application/octet-stream',
            'Cache-Control': 'no-store',
        });
        res.end(data);
    });
}).listen(PORT, '0.0.0.0', () => {
    console.log(`Preview listo en la red: http://0.0.0.0:${PORT} (carpeta: ${ROOT})`);
});