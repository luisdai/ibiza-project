// ============================================================
//  scripts/verificar-sync.js — «¿el menú del cliente está conectado?»
//
//  Comprueba, contra tu Firebase DE VERDAD, el camino completo que hace
//  que un cambio de la tablet llegue al menú del QR:
//
//      tablet → PUT /productos → SQLite → Firestore → menú del cliente
//
//  Qué hace, sin tocar tus datos:
//    1. arranca el servidor con una COPIA de los datos del servidor
//       instalado (misma base, mismo .env) en un puerto de prueba;
//    2. mira lo que ve la tablet en Configuración → «Menú público»:
//       con qué cuenta escribe y si quedó algo pendiente;
//    3. crea un producto de prueba, comprueba que aparece SOLO en el menú
//       publicado, le cambia el precio y comprueba que el cambio viaja, y
//       lo borra (el documento también sale de Firestore).
//
//  Uso:
//      npm run verificar:sync
//      npm run verificar:sync -- --dir-datos "C:\ProgramData\IbiziServer"
//      npm run verificar:sync -- --probar-recuperacion
//
//  `--probar-recuperacion` simula además una instalación SIN credencial
//  (el fallo que dejaba el menú con los precios viejos para siempre) y
//  comprueba que el servidor se la consigue sola al arrancar. Esa prueba
//  crea una cuenta de servicio en tu proyecto de Firebase
//  (`sync-<equipo>-xxxxxx@ibiza-menu.local`), por eso es opcional.
//
//  Sale con código 1 si algo del camino está roto: sirve para saberlo sin
//  abrir la tablet.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ_BACKEND = path.join(__dirname, '..');

// ─── Argumentos ──────────────────────────────────────────────
const argv = process.argv.slice(2);
const opcion = (nombre, defecto = null) => {
    const i = argv.indexOf(nombre);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : defecto;
};
const DIR_DATOS = opcion('--dir-datos',
    path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'IbiziServer'));
const PROBAR_RECUPERACION = argv.includes('--probar-recuperacion');
const PUERTO = Number(opcion('--puerto', '4177'));
const PUERTO_B = PUERTO + 1;
const PIN = opcion('--pin', '9112');   // APP_PASSWORD sólo de esta prueba
const BASE = `http://127.0.0.1:${PUERTO}`;

let fallos = 0;
const ok = (t) => console.log(`  ✓ ${t}`);
const fallo = (t) => { console.log(`  ✗ ${t}`); fallos += 1; };

async function esperar(cb, { intentos = 40, esperaMs = 250 } = {}) {
    for (let i = 0; i < intentos; i += 1) {
        const r = await cb().catch(() => null);
        if (r) return r;
        await new Promise((s) => setTimeout(s, esperaMs));
    }
    return null;
}

// Lee un documento como lo hace el menú del cliente: sin sesión, porque la
// lectura de Firestore es pública.
async function leerDocNube(coleccion, id) {
    const res = await fetch(
        `https://firestore.googleapis.com/v1/projects/ibiza-menu/databases/(default)/documents/${coleccion}/${id}`
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore respondió ${res.status}`);
    const data = await res.json();
    const campos = {};
    for (const [k, v] of Object.entries(data.fields ?? {})) {
        campos[k] = 'stringValue' in v ? v.stringValue
            : 'integerValue' in v ? Number(v.integerValue)
                : 'doubleValue' in v ? Number(v.doubleValue)
                    : 'booleanValue' in v ? v.booleanValue
                        : 'nullValue' in v ? null
                            : v;
    }
    return campos;
}

async function api(ruta, { metodo = 'GET', cuerpo, token, base = BASE } = {}) {
    const res = await fetch(`${base}${ruta}`, {
        method: metodo,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const texto = await res.text();
    let data = {};
    try { data = texto ? JSON.parse(texto) : {}; } catch { data = { bruto: texto }; }
    return { status: res.status, data };
}

// Arranca el backend apuntando a una carpeta de datos concreta (como el
// .exe), con los puertos de prueba para no chocar con el servidor real.
function arrancarServidor(dirDatos, puerto, puertoTablet, puertoQr) {
    const salida = [];
    const hijo = spawn(process.execPath, [path.join(RAIZ_BACKEND, 'src', 'app.js')], {
        cwd: RAIZ_BACKEND,
        env: {
            ...process.env,
            NODE_ENV: 'production',
            // La credencial del .env del repositorio (si la hay) no debe
            // colarse: en el .exe esa ruta no existe y queremos probar
            // exactamente la que trae la instalación. Los valores del .env
            // de la carpeta de datos sí se aplican (dotenv con override).
            FIRESTORE_SYNC_EMAIL: '',
            FIRESTORE_SYNC_PASSWORD: '',
            FIRESTORE_SYNC_TOKEN: '',
            IBIZI_DATA_DIR: dirDatos,
            DB_PATH: path.join(dirDatos, 'database', 'restaurante.db'),
            UPLOADS_DIR: path.join(dirDatos, 'uploads'),
            UPDATES_DIR: path.join(dirDatos, 'updates'),
            LOGS_DIR: path.join(dirDatos, 'logs'),
            PORT: String(puerto),
            TABLET_PORT: String(puertoTablet),
            QR_PORT: String(puertoQr),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    hijo.stdout.on('data', (d) => salida.push(String(d)));
    hijo.stderr.on('data', (d) => salida.push(String(d)));
    process.on('exit', () => { try { hijo.kill('SIGKILL'); } catch { /* ya murió */ } });
    return { hijo, salida };
}

(async () => {
    if (!fs.existsSync(path.join(DIR_DATOS, '.env'))) {
        console.error(`✗ No hay una instalación en ${DIR_DATOS}`);
        console.error('  Pasa la carpeta correcta con: npm run verificar:sync -- --dir-datos "C:\\ruta"');
        process.exit(1);
    }

    // Copia de los datos reales (base + .env) a un temporal: la prueba no
    // toca la base del restaurante ni el catálogo de verdad.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ibizi-verificar-'));
    const bd = path.join(tmp, 'database');
    fs.mkdirSync(bd, { recursive: true });
    for (const archivo of ['restaurante.db', 'restaurante.db-wal', 'restaurante.db-shm']) {
        const origen = path.join(DIR_DATOS, 'database', archivo);
        if (fs.existsSync(origen)) fs.copyFileSync(origen, path.join(bd, archivo));
    }
    fs.copyFileSync(path.join(DIR_DATOS, '.env'), path.join(tmp, '.env'));
    fs.appendFileSync(path.join(tmp, '.env'), `\nAPP_PASSWORD=${PIN}\n`);

    console.log(`Datos de ${DIR_DATOS}`);
    console.log(`Copia de prueba en ${tmp}`);
    console.log(`Arrancando el servidor en el puerto ${PUERTO}…\n`);

    const { hijo, salida } = arrancarServidor(tmp, PUERTO, 8590, 8592);
    try {
        if (!await esperar(async () => (await api('/api/v1/health')).status === 200)) {
            fallo('el servidor no arrancó');
            console.log(salida.join(''));
            return;
        }
        ok('el servidor arranca');

        const login = await api('/api/v1/auth/pin', { metodo: 'POST', cuerpo: { pin: PIN } });
        const token = login.data?.token;
        if (!token) { fallo(`no se pudo entrar como admin (${login.status})`); return; }

        // ── 1. Lo que muestra la tablet ──────────────────────
        const estado = (await api('/api/v1/config/firestore', { token })).data;
        console.log('\n── Configuración → «Menú público (precios del QR)»');
        console.log(`   proyecto   : ${estado.proyecto ?? '(sin configurar)'}`);
        console.log(`   escritura  : ${estado.credencial_detalle?.tipo}${estado.credencial_detalle?.email ? ` (${estado.credencial_detalle.email})` : ''}`);
        console.log(`   publicación: ${estado.ultima_publicacion ?? '—'} · pendiente: ${estado.pendiente} · reintentos: ${estado.reintentos}`);
        console.log(`   último error: ${estado.ultimo_error ? `${estado.ultimo_error.mensaje} (${estado.ultimo_error.en})` : 'ninguno'}`);

        if (!estado.habilitado) fallo('la publicación del menú está apagada (FIRESTORE_SYNC=off)');
        else if (estado.credencial_detalle?.tipo === 'anonima') {
            fallo('el servidor escribe SIN credencial: Firestore rechaza cada cambio y el cliente ve los precios viejos');
            console.log('     → arréglalo con: ibizi-runner.exe --sync-credencial (o desde la tablet, «Conectar el menú público»)');
        } else ok('el servidor tiene cuenta de escritura');

        // ── 2. Un cambio de la tablet llega al menú publicado ─
        const categorias = (await api('/api/v1/productos/categorias', { token })).data.categorias ?? [];
        if (!categorias.length) { fallo('la copia de la base no tiene categorías'); return; }
        const categoria = categorias[0];

        const nuevo = await api('/api/v1/productos', {
            metodo: 'POST', token,
            cuerpo: { categoria_id: categoria.id, nombre: 'ZZ PRUEBA SYNC', precio_cop: 1234 },
        });
        const id = nuevo.data?.producto?.id;
        if (!id) { fallo(`no se pudo crear el producto de prueba (${nuevo.status}: ${JSON.stringify(nuevo.data)})`); return; }
        console.log(`\n── Un cambio de la tablet (producto de prueba #${id} en «${categoria.nombre}»)`);

        const enNube = await esperar(async () => leerDocNube('productos', id));
        if (!enNube) fallo('el producto nuevo NO llegó al menú publicado (el cliente no lo vería)');
        else ok(`aparece solo en el menú publicado (${enNube.precio_cop} COP)`);

        await api(`/api/v1/productos/${id}`, { metodo: 'PUT', token, cuerpo: { precio_cop: 4321 } });
        const cambio = await esperar(async () => {
            const d = await leerDocNube('productos', id);
            return d && Number(d.precio_cop) === 4321 ? d : null;
        });
        if (!cambio) fallo('el precio nuevo NO se publicó: el cliente seguiría viendo el viejo');
        else ok('el precio nuevo viaja solo al menú publicado');

        await api(`/api/v1/productos/${id}`, { metodo: 'DELETE', token });
        const borrado = await esperar(async () => (await leerDocNube('productos', id)) === null);
        if (!borrado) fallo(`el producto de prueba #${id} quedó publicado (bórralo en la consola de Firebase)`);
        else ok('producto de prueba borrado también del menú (no queda basura)');

        // ── 3. (Opcional) instalación sin credencial ─────────
        if (PROBAR_RECUPERACION) {
            console.log('\n── Instalación SIN credencial (--probar-recuperacion)');
            try { hijo.kill('SIGKILL'); } catch { /* ya murió */ }
            await new Promise((s) => setTimeout(s, 800));

            const limpio = fs.readFileSync(path.join(tmp, '.env'), 'utf8')
                .split('\n').filter((l) => !/^FIRESTORE_SYNC_(EMAIL|PASSWORD|TOKEN)=/.test(l)).join('\n');
            fs.writeFileSync(path.join(tmp, '.env'), limpio, 'utf8');

            const b = arrancarServidor(tmp, PUERTO_B, 8591, 8593);
            try {
                const vivo = await esperar(async () => {
                    const res = await fetch(`http://127.0.0.1:${PUERTO_B}/api/v1/health`);
                    return res.status === 200;
                });
                if (!vivo) { fallo('el servidor no arrancó sin credencial'); return; }

                const reparada = await esperar(async () => {
                    const texto = fs.readFileSync(path.join(tmp, '.env'), 'utf8');
                    return /^FIRESTORE_SYNC_EMAIL=.+@ibiza-menu\.local$/m.test(texto) ? texto : null;
                }, { intentos: 40, esperaMs: 300 });
                if (!reparada) fallo('el servidor NO se dio credencial solo (el menú se quedaría congelado)');
                else ok(`se dio credencial sola y la guardó (${/^FIRESTORE_SYNC_EMAIL=(.+)$/m.exec(reparada)[1]})`);
            } finally {
                try { b.hijo.kill('SIGKILL'); } catch { /* ya murió */ }
            }
        }
    } finally {
        try { hijo.kill('SIGKILL'); } catch { /* ya murió */ }
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* la base puede seguir abierta */ }
    }
})()
    .then(() => {
        console.log(fallos
            ? `\n✗ ${fallos} comprobación(es) fallida(s): los cambios de la tablet no están llegando al menú del cliente.`
            : '\n✓ El menú del cliente está conectado: los cambios de la tablet se publican solos.');
        process.exit(fallos ? 1 : 0);
    })
    .catch((e) => { console.error('ERROR', e); process.exit(1); });
