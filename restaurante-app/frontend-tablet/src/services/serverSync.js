// ============================================================
//  services/serverSync.js — conexión con el servidor (arranque)
//
//  Orden de arranque:
//
//   1. Última dirección guardada (rápido, sin escanear): si responde,
//      la app entra directo al Login.
//   2. Si no hay ninguna dirección guardada → pantalla para escribir
//      la IP (ConfigIpScreen); mientras tanto se busca sola en la red.
//   3. Si hay dirección pero no responde → la app entra en MODO LOCAL:
//      se puede seguir tomando pedidos (quedan en cola y se envían al
//      volver la conexión) y se reintenta en segundo plano cada 3 s.
//
//  BLINDADO: todo va en try/catch. Si algo falla, la app nunca se queda
//  en blanco ni bloqueada esperando al servidor.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { useServerStore } from '../store/useServerStore';
import {
    autoDescubrir,
    cancelarDescubrimiento,
    guardarIp,
    leerIpsGuardadasAsync,
    suscribirCambiosRed,
    urlApiDesdeIp,
} from './serverDiscovery';
import { usarServidorGuardado } from './conexion';
import { setApiUrl } from '../config';
import { actualizarPendientes, vaciarCola } from './offline';

const REINTENTO_MS = 3000;         // reintento en modo local / pidiendo IP
const ESCANEO_CADA = 4;            // cada N reintentos, un barrido completo

export function useServerSync() {
    const estado = useServerStore((s) => s.estado);
    const [paso, setPaso] = useState(0); // fuerza re-render del reintento

    const refs = useRef({ activo: true, ocupado: false, intentos: 0 }).current;

    useEffect(() => {
        refs.activo = true;
        cancelarDescubrimiento();

        // Aplica un servidor encontrado: persiste, actualiza Axios y el
        // store, y vuelca la cola de pedidos pendientes.
        const aplicar = (ip, metodo) => {
            try {
                if (!ip) return false;
                guardarIp(ip);
                const url = urlApiDesdeIp(ip);
                setApiUrl(url);
                useServerStore.getState().setServidor(ip, url, metodo);
                vaciarCola().catch(() => {});
                return true;
            } catch (e) {
                console.warn('[serverSync] Error al aplicar servidor:', e?.message ?? e);
                return false;
            }
        };

        // Un ciclo: dirección guardada → escaneo rápido → pedir IP o modo local.
        const arrancar = async () => {
            const store = useServerStore.getState();
            store.setEstado('verificando');
            try {
                if (await usarServidorGuardado({ tiempoMs: 1800 })) {
                    actualizarPendientes();
                    vaciarCola().catch(() => {});
                    return;
                }
            } catch (e) {
                console.warn('[serverSync] Falló la prueba de la dirección guardada:', e?.message ?? e);
            }

            // Sin servidor: ¿hay alguna dirección conocida para seguir en
            // modo local, o es el primer arranque?
            let guardadas = [];
            try {
                guardadas = await leerIpsGuardadasAsync();
            } catch { /* sin almacenamiento */ }

            if (!guardadas.length) {
                // Primer arranque: mostrar la pantalla de IP inmediatamente.
                // La ConfigIpScreen detecta la subred de la tablet con el
                // plugin RedLocal y ofrece IPs sugeridas. El escaneo largo
                // (autoDescubrir) se ejecuta solo cuando el usuario toca
                // "Buscar automáticamente".
                store.pedirIp();
            } else {
                store.setMotivo('sin_respuesta');
                store.setModoLocal(true);
                store.setEstado('sin_conexion');
                actualizarPendientes();
            }
            reintentar();
        };

        // Reintento con respaldo: prueba la dirección guardada (rápido) y,
        // de vez en cuando, un barrido completo de la red.
        const reintentar = () => {
            if (refs.ocupado) return;
            refs.ocupado = true;
            refs.intentos += 1;
            // Mientras la app pide la IP no se barre la red: el mesero está
            // escribiendo y la pantalla no debe desaparecer sola. El barrido
            // es para el caso "hay dirección pero dejó de responder".
            const tocaEscanear =
                useServerStore.getState().estado === 'sin_conexion' && refs.intentos % ESCANEO_CADA === 0;

            const terminar = () => {
                refs.ocupado = false;
                if (!refs.activo) return;
                const { estado: estadoActual } = useServerStore.getState();
                if (estadoActual === 'conectado' || estadoActual === 'verificando') return;
                setTimeout(() => {
                    if (refs.activo) {
                        setPaso((p) => p + 1);
                        reintentar();
                    }
                }, REINTENTO_MS);
            };

            (async () => {
                try {
                    // 1) Dirección guardada (barato)
                    if (await usarServidorGuardado({ tiempoMs: 1500 })) {
                        actualizarPendientes();
                        vaciarCola().catch(() => {});
                        return;
                    }
                    if (!tocaEscanear) return;
                    // 2) Barrido de la red (acotado por tiempo)
                    let r = { encontrado: false };
                    try {
                        r = await autoDescubrir({
                            onProgreso: (p, t, s) => useServerStore.getState().setProgreso(p, t, s),
                            onSubred: (s) => useServerStore.getState().setProgreso(0, 254, s),
                        });
                    } catch (e) {
                        console.warn('[serverSync] Escáner falló:', e?.message ?? e);
                    }
                    if (r?.encontrado) aplicar(r.ip, r.metodo ?? 'escaneo');
                } catch (e) {
                    console.warn('[serverSync] Error en el reintento:', e?.message ?? e);
                } finally {
                    terminar();
                }
            })();
        };

        arrancar();

        // Cambios de red: reintenta (con una espera corta, porque una
        // reconexión emite varios eventos seguidos). No se cancela el
        // escaneo en curso: en un hotspot que parpadea eso dejaba la app
        // "buscando" para siempre.
        let desuscribir = null;
        let temporizadorRed = null;
        try {
            desuscribir = suscribirCambiosRed(() => {
                if (!refs.activo) return;
                clearTimeout(temporizadorRed);
                temporizadorRed = setTimeout(() => {
                    if (!refs.activo) return;
                    const { estado: estadoActual, modoLocal } = useServerStore.getState();
                    if (estadoActual === 'conectado' && !modoLocal) {
                        // Ya conectado: solo comprueba que siga vivo.
                        usarServidorGuardado({ tiempoMs: 1500 }).then((ok) => {
                            if (!ok) {
                                useServerStore.getState().setMotivo('red');
                                useServerStore.getState().setModoLocal(true);
                                useServerStore.getState().setEstado('sin_conexion');
                                reintentar();
                            }
                        }).catch(() => {});
                        return;
                    }
                    reintentar();
                }, 1500);
            });
        } catch (e) {
            console.warn('[serverSync] No se pudo suscribir a cambios de red:', e?.message ?? e);
        }

        return () => {
            refs.activo = false;
            clearTimeout(temporizadorRed);
            cancelarDescubrimiento();
            try { desuscribir?.(); } catch { /* noop */ }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return { estado, paso };
}
