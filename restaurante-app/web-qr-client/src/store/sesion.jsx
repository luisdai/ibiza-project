// ============================================================
//  store/sesion.jsx — estado global de la sesión del cliente
//  Detecta la mesa desde los parámetros de la URL del QR
//  (?token=… & ?mesa_id=5 & ?mesa=5) y la deja FIJA en el estado
//  global: el cliente nunca elige mesa manualmente.
//
//  La mesa la CONFIRMA el servidor (`GET /autopedido/mesa`), pero si el
//  backend local está apagado o el túnel de Cloudflare no responde, la
//  sesión NO se bloquea: se usa la mesa que viene en la URL (provisional,
//  `sinValidar`) y el cliente entra al menú, que vive en Firestore y sí
//  funciona. El fallo NO se le muestra al cliente (el menú tiene que verse
//  limpio): queda en la consola del navegador para diagnóstico. Un 404 del
//  servidor («esa mesa no existe») sí bloquea: ahí hay que revisar el QR.
//  Usa React Context (sin dependencias externas).
// ============================================================
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { esFalloDeConexion, mesaDesdeQr } from '../utils/mesaQr';

const SesionContext = createContext(null);

// Lee los parámetros de la URL con la mesa del QR
export function leerParametrosQr() {
    const params = new URLSearchParams(window.location.search);
    return {
        token: (params.get('token') || params.get('t') || '').trim(),
        mesaId: Number(params.get('mesa_id') || 0) || null,
        numero: (params.get('mesa') || params.get('numero') || '').trim() || null,
    };
}

export function SesionProvider({ children }) {
    const [qr] = useState(leerParametrosQr);
    const [mesa, setMesa] = useState(null);
    const [cliente, setCliente] = useState('');
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(null);
    // 'CONEXION' = no se llegó al servidor; 'MESA' = el servidor respondió
    // que esa mesa/QR no sirve. La interfaz cambia el titular con esto:
    // un fallo de red no se arregla escaneando otro QR.
    const [errorCodigo, setErrorCodigo] = useState(null);

    useEffect(() => {
        const { token, mesaId, numero } = qr;

        if (!token && !mesaId && !numero) {
            setError('Este enlace no incluye la mesa. Escanea el código QR que está sobre tu mesa.');
            setErrorCodigo('MESA');
            setCargando(false);
            return;
        }

        // La mesa se identifica por id o número y el token va de extra.
        // El backend ya NO valida el token, así que mandarlo sólo no sirve
        // de nada: lo importante es que viaje mesa_id / numero. Mandarlo
        // igualmente no estorba (se ignora si hay mesa).
        const params = [];
        if (mesaId) params.push(`mesa_id=${mesaId}`);
        if (numero) params.push(`numero=${encodeURIComponent(numero)}`);
        if (token) params.push(`token=${encodeURIComponent(token)}`);
        const query = params.join('&');

        let activo = true;
        api.get(`/autopedido/mesa?${query}`)
            .then((data) => {
                if (!activo) return;
                setMesa(data.mesa);
                setError(null);
                setErrorCodigo(null);
            })
            .catch((e) => {
                if (!activo) return;
                const codigo = e.codigo || 'MESA';
                const respaldo = mesaDesdeQr(qr);

                // El servidor no contesta (apagado, sin internet, túnel
                // caído) pero el enlace SÍ trae la mesa: se entra al menú
                // con esa mesa provisional. El menú viene de Firestore, así
                // que no hay ninguna razón para dejar al cliente en una
                // pantalla de error.
                //
                // El cliente NO ve ningún mensaje: sólo se registra en la
                // consola, que es donde sirve para diagnosticar.
                if (esFalloDeConexion(codigo, e.status) && respaldo) {
                    console.warn(
                        `[mesa] el servidor no confirmó la mesa (${codigo}: ${e?.message}). ` +
                        `Se continúa con la mesa de la URL (${respaldo.motivo}).`
                    );
                    setMesa(respaldo.mesa);
                    setError(null);
                    setErrorCodigo(null);
                    return;
                }

                // Datos: el servidor respondió que esa mesa no sirve.
                setError(e.message);
                setErrorCodigo(codigo);
            })
            .finally(() => {
                if (activo) setCargando(false);
            });

        return () => { activo = false; };
    }, [qr]);

    const valor = useMemo(
        () => ({
            qr, mesa, cliente, setCliente, cargando, error, errorCodigo,
            // true = la mesa salió del enlace, el servidor no la confirmó.
            mesaSinValidar: !!mesa?.sinValidar,
        }),
        [qr, mesa, cliente, cargando, error, errorCodigo]
    );

    return <SesionContext.Provider value={valor}>{children}</SesionContext.Provider>;
}

export function useSesion() {
    const ctx = useContext(SesionContext);
    if (!ctx) throw new Error('useSesion debe usarse dentro de <SesionProvider>');
    return ctx;
}
