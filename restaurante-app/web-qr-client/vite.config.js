import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [react()],
    // Rutas relativas: el dist se puede servir desde cualquier carpeta local
    base: './',
    server: {
        host: true,      // accesible desde el teléfono en la red local
        port: 5173,
    },
    build: {
        outDir: 'dist',
    },
});