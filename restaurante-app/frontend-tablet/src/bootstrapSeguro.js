// ============================================================
//  src/bootstrapSeguro.js — red de seguridad de ARRANQUE
//
//  ¿Por qué existe?
//  El ErrorBoundary de React solo atrapa errores que ocurren DENTRO del
//  árbol ya montado. Si un módulo del bundle falla al EVALUARSE (un
//  plugin nativo que no existe, la conexión con la IP del servidor, una
//  librería que lanza al importar), React nunca llega a montar y queda
//  la temida pantalla blanca.
//
//  Este módulo NO importa nada (ni React, ni react-native, ni plugins):
//  así se puede evaluar siempre. Se importa como PRIMERA línea de
//  index.js, de modo que sus manejadores queden instalados antes de que
//  se evalúe App.js y todo su grafo de dependencias.
//
//  Qué hace:
//   1. Escucha `error` y `unhandledrejection` globales.
//   2. Arranca un vigilante (watchdog): si a los 8 s el contenedor de la
//      app sigue vacío, dibuja una vista de respaldo con botón Reintentar.
//   3. Nunca pisa una app que sí renderizó (solo actúa si #root está vacío).
//   4. En nativo (sin DOM) no hace nada: allí Capacitor/RN ya sirve el
//      bundle web, que es justo el caso que nos interesa cubrir.
// ============================================================

const ID_RESPALDO = 'ibizi-bootstrap-fallback';
const TIMEOUT_ARRANQUE_MS = 8000;

let instalado = false;
let mostrado = false;

// ¿El contenedor de la app sigue vacío (React no montó nada)?
function raizVacia() {
    try {
        if (typeof document === 'undefined') return true;
        const root = document.getElementById('root');
        if (!root) return true;
        return root.childElementCount === 0;
    } catch {
        return true;
    }
}

// Dibuja una vista de respaldo legible dentro de #root. Idempotente y
// seguro: si ya hay app renderizada o ya se mostró, no hace nada.
export function mostrarRespaldo(mensaje) {
    if (typeof document === 'undefined') return;
    if (mostrado || !raizVacia()) return;
    mostrado = true;

    try {
        const cont = document.getElementById('root') || document.body;
        if (!cont) return;

        // Se limpia el contenedor por si quedó un nodo a medias.
        while (cont.firstChild) cont.removeChild(cont.firstChild);

        const caja = document.createElement('div');
        caja.id = ID_RESPALDO;
        caja.setAttribute(
            'style',
            [
                'position:fixed',
                'inset:0',
                'display:flex',
                'flex-direction:column',
                'align-items:center',
                'justify-content:center',
                'gap:14px',
                'padding:32px',
                'box-sizing:border-box',
                'background:#f0fbfb',
                'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
                'text-align:center',
            ].join(';')
        );

        const titulo = document.createElement('div');
        titulo.textContent = 'No se pudo iniciar la aplicación';
        titulo.setAttribute('style', 'font-size:22px;font-weight:900;color:#0f766e;');

        const texto = document.createElement('div');
        texto.textContent =
            mensaje ||
            'La app encontró un problema al arrancar. Toca Reintentar para volver a cargarla.';
        texto.setAttribute('style', 'font-size:15px;color:#475569;max-width:420px;line-height:1.4;');

        const boton = document.createElement('button');
        boton.type = 'button';
        boton.textContent = 'Reintentar';
        boton.setAttribute(
            'style',
            [
                'margin-top:8px',
                'padding:14px 28px',
                'border:0',
                'border-radius:12px',
                'background:#0f766e',
                'color:#ffffff',
                'font-size:15px',
                'font-weight:800',
                'cursor:pointer',
            ].join(';')
        );
        boton.addEventListener('click', () => {
            try {
                location.reload();
            } catch {
                /* noop */
            }
        });

        caja.appendChild(titulo);
        caja.appendChild(texto);
        caja.appendChild(boton);
        cont.appendChild(caja);
    } catch {
        /* si ni esto se puede, no hay nada más que hacer */
    }
}

// Instala los manejadores globales y el watchdog. Idempotente.
export function instalarRedDeSeguridad() {
    if (instalado) return;
    instalado = true;
    if (typeof window === 'undefined') return; // entorno nativo: no aplica

    try {
        window.addEventListener('error', (evento) => {
            console.warn('[bootstrap] Error no capturado:', evento?.message ?? evento);
            if (raizVacia()) {
                mostrarRespaldo('La aplicación encontró un problema al iniciar.');
            }
        });

        window.addEventListener('unhandledrejection', (evento) => {
            console.warn('[bootstrap] Promesa rechazada sin manejar:', evento?.reason ?? evento);
            if (raizVacia()) {
                mostrarRespaldo('La aplicación encontró un problema al iniciar.');
            }
        });
    } catch {
        /* entorno sin addEventListener estándar */
    }

    // Vigilante: si React no montó nada en el tiempo previsto, se muestra
    // el respaldo. Se detiene en cuanto aparece cualquier render.
    try {
        const inicio = Date.now();
        const temporizador = setInterval(() => {
            if (!raizVacia()) {
                clearInterval(temporizador);
                return;
            }
            if (Date.now() - inicio > TIMEOUT_ARRANQUE_MS) {
                clearInterval(temporizador);
                mostrarRespaldo('La aplicación tardó demasiado en iniciar.');
            }
        }, 500);
    } catch {
        /* sin setInterval: se ignora */
    }
}

// Se auto-instala al importarse (importar este módulo ya protege el arranque).
instalarRedDeSeguridad();

export default { instalarRedDeSeguridad, mostrarRespaldo };
