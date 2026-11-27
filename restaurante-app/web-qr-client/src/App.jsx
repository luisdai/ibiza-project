// ============================================================
//  App.jsx — autopedido QR del cliente
//  1) Lee la mesa desde la URL del QR (?mesa_id / ?mesa / ?token).
//  2) Fija la mesa en el estado global (nunca se elige a mano).
//  3) Splash de entrada (una vez por sesión) y, debajo, DIRECTAMENTE el
//     menú digital: no hay pantalla intermedia que toque nada.
//
//     Antes había una bienvenida (la que pedía pulsar «Entrar») y se quitó:
//     el cliente escanea el QR, ve la animación y ya está pidiendo. La mesa
//     la sigue confirmando el servidor en `store/sesion.jsx` y se ve en la
//     cabecera del menú.
// ============================================================
import { useState } from 'react';
import { SesionProvider, useSesion } from './store/sesion';
import { NOMBRE_RESTAURANTE } from './config';
import Splash from './components/Splash';
import { almacenSesion, movimientoReducido, prepararSplash } from './utils/splash';
import MenuPage from './pages/MenuPage';

function Pantalla({ children }) {
    return <div className="pantalla-centrada">{children}</div>;
}

function Contenido() {
    const { mesa, cargando, error, errorCodigo } = useSesion();

    if (cargando) {
        return (
            <Pantalla>
                <div className="spinner" aria-hidden="true" />
                <p className="pantalla-texto">Buscando tu mesa…</p>
            </Pantalla>
        );
    }

    if (error || !mesa) {
        // Un fallo de red no se arregla escaneando otro QR: el menú SÍ se
        // abrió (el servidor web respondió) pero la API no contesta. Antes
        // los dos casos decían «Código QR no válido» y se buscaba el
        // problema en el sitio equivocado.
        const sinConexion = errorCodigo === 'CONEXION';
        return (
            <Pantalla>
                <div className="exito-icono">{sinConexion ? '📡' : '📱'}</div>
                <h1 className="pantalla-error">
                    {sinConexion ? 'Sin conexión con el servidor' : 'Código QR no válido'}
                </h1>
                <p className="exito-detalle">{error}</p>
                <p className="exito-nota">
                    {sinConexion
                        ? 'El menú abrió bien, pero la app no pudo hablar con el servidor del restaurante. Avisa al personal.'
                        : `Escanea el código QR que está sobre la mesa de ${NOMBRE_RESTAURANTE}.`}
                </p>
            </Pantalla>
        );
    }

    return <MenuPage />;
}

export default function App() {
    // La decisión se toma al montar y se marca en la sesión en ese mismo
    // momento: la primera carga enseña el splash y las siguientes de la
    // MISMA pestaña (recargar, volver del enlace de la cuenta) ya no.
    const [conSplash, setConSplash] = useState(() =>
        prepararSplash({ almacen: almacenSesion(), reducido: movimientoReducido() })
    );

    return (
        <SesionProvider>
            <Contenido />
            {/* Capa decorativa (`aria-hidden`): no bloquea nada más que los
                toques mientras tapa la pantalla, y se desmonta sola. */}
            {conSplash ? <Splash onTerminado={() => setConSplash(false)} /> : null}
        </SesionProvider>
    );
}
