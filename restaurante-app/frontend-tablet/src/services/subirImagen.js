// ============================================================
//  services/subirImagen.js — elegir una foto del dispositivo
//
//  Abre el selector de archivos/galería del sistema y devuelve la
//  imagen ya codificada como Data URL, lista para mandarla al backend
//  (`POST /uploads/imagen`), que la guarda en el servidor y responde la
//  ruta que se escribe en el producto.
//
//  Funciona en la WebView de la APK (Capacitor) y en cualquier
//  navegador porque usa el `<input type="file">` del sistema. En un
//  entorno sin DOM (tests) devuelve null y la pantalla avisa.
// ============================================================

const ACEPTADOS = /^image\/(jpeg|png|webp)$/i;
const MAX_BYTES = 6 * 1024 * 1024; // igual que el backend

/**
 * Abre el selector de imágenes del dispositivo.
 * @returns {Promise<{nombre: string, datos: string} | null>} null si se
 *          cancela, o { error } si el archivo no sirve.
 */
export function elegirImagenDelDispositivo() {
    return new Promise((resolve) => {
        if (typeof document === 'undefined') {
            resolve({ error: 'Este dispositivo no permite elegir archivos' });
            return;
        }

        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.style.display = 'none';

        let resuelto = false;
        const terminar = (valor) => {
            if (resuelto) return;
            resuelto = true;
            try { input.remove(); } catch { /* ya estaba fuera */ }
            resolve(valor);
        };

        input.onchange = () => {
            const archivo = input.files?.[0];
            if (!archivo) {
                terminar(null);
                return;
            }
            if (!ACEPTADOS.test(archivo.type)) {
                terminar({ error: 'Formato no soportado: usa JPG, PNG o WEBP' });
                return;
            }
            if (archivo.size > MAX_BYTES) {
                terminar({ error: 'La imagen es muy grande (máximo 6 MB)' });
                return;
            }
            const lector = new FileReader();
            lector.onload = () => terminar({ nombre: archivo.name, datos: String(lector.result) });
            lector.onerror = () => terminar({ error: 'No se pudo leer la imagen' });
            lector.readAsDataURL(archivo);
        };

        // Si el usuario cierra el diálogo sin elegir, el navegador no
        // avisa: se resuelve al recuperar el foco.
        if (typeof window !== 'undefined') {
            window.addEventListener('focus', () => {
                setTimeout(() => {
                    if (!input.files?.length) terminar(null);
                }, 600);
            }, { once: true });
        }

        document.body.appendChild(input);
        input.click();
    });
}

export default { elegirImagenDelDispositivo };
