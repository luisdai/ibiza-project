// ============================================================
//  components/FotoProducto.jsx — la foto de un producto
//
//  Prueba las URLs de `candidatosImagen` en orden (copia del menú → CDN →
//  backend del local) y, si todas fallan, deja el ícono. Es lo que garantiza
//  que el cliente NUNCA vea el icono roto de «imagen no encontrada»: una
//  foto que no existe se convierte en el emoji del producto.
//
//  Se usa igual en la tarjeta y en el detalle, así que las dos vistas no
//  pueden divergir en qué foto muestran.
//
//  ÚLTIMO RECURSO: si ninguna copia del sitio responde, se pide la miniatura
//  que viaja por Firestore (`fotos/<id>`, ver services/fotosMenu.js). Es la
//  foto que el restaurante subió y que el sitio publicado todavía no tiene:
//  sin esto, esa foto quedaba para siempre en el ícono genérico.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { candidatosImagen } from '../utils/imagen';
import { MEDIA_BASE, MEDIA_RESPALDO } from '../config';
import { miniaturaDeProducto } from '../services/fotosMenu';

export default function FotoProducto({
    producto, className, classNameEmoji = '', emoji, loading = 'lazy',
}) {
    const urls = useMemo(
        () => candidatosImagen(producto, { base: MEDIA_BASE, respaldo: MEDIA_RESPALDO }),
        [producto]
    );

    const [intento, setIntento] = useState(0);
    const [miniatura, setMiniatura] = useState('');
    const clave = urls.join('|');

    // Producto distinto (o menú recargado): se vuelve a empezar por la
    // primera URL en vez de arrastrar los intentos del anterior.
    useEffect(() => {
        setIntento(0);
        setMiniatura('');
    }, [clave]);

    // Se agotaron las copias del sitio: se busca la miniatura de Firestore.
    // Sólo entonces, así que un producto cuya foto sí está publicada nunca
    // paga esta lectura.
    useEffect(() => {
        if (intento < urls.length || !urls.length) return undefined;
        let vivo = true;
        miniaturaDeProducto(producto).then((url) => {
            if (vivo && url) setMiniatura(url);
        });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [intento, urls.length, producto?.id, producto?.imagen]);

    if (miniatura) {
        return <img src={miniatura} alt={producto?.nombre ?? ''} className={className} />;
    }

    if (intento >= urls.length) {
        return <span className={classNameEmoji}>{emoji}</span>;
    }

    return (
        <img
            src={urls[intento]}
            alt={producto?.nombre ?? ''}
            className={className}
            loading={loading}
            onError={() => setIntento((n) => n + 1)}
        />
    );
}
