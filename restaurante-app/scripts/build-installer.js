#!/usr/bin/env node
// ============================================================
//  scripts/build-installer.js — pipeline del instalador (empaquetado)
//
//  Un solo comando deja listo `dist-installer/Instalador_IbiziServer.exe`,
//  el ejecutable que se entrega al cliente (sin Node, sin npm, sin código
//  fuente a la vista):
//
//    1. Compila el POS de la tablet   frontend-tablet (expo export) → dist/
//    2. Compila el menú QR            web-qr-client   (vite build)   → dist/
//    3. Compila el runner             backend (pkg)   → ibizi-runner.exe
//       (es TODO el servidor: API 4000 + POS tablet 8090 + menú QR 8092 en
//        un único proceso, por eso ya no se empaqueta ibizi-backend.exe)
//    4. Arma el payload        dist-installer/payload/…
//       (runner + addon nativo + winsw + POS tablet + menú QR + fotos + OTA)
//    5. Compila con Inno Setup scripts/installer.iss
//       → dist-installer/Instalador_IbiziServer.exe
//
//  Uso (desde la raíz del proyecto):
//    npm run build:installer
//    npm run build:installer -- --skip-web --skip-exe   (reusa lo ya compilado)
//    npm run build:installer -- --pack                  (sin Inno: solo el ZIP)
//
//  Requisitos en la laptop de DESARROLLO:
//    · Inno Setup 6.1+ (https://jrsoftware.org/isdl.php)  ← solo para el .exe
//    · El mismo Node mayor que el target de pkg (ver el chequeo de ABI abajo)
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..');
const BACKEND = path.join(RAIZ, 'backend');
const WEB_QR = path.join(RAIZ, 'web-qr-client');
const FRONTEND_TABLET = path.join(RAIZ, 'frontend-tablet');
const DIST_EXE = path.join(RAIZ, 'dist-exe');
const DIST_INSTALADOR = path.join(RAIZ, 'dist-installer');
const PAYLOAD = path.join(DIST_INSTALADOR, 'payload');
const ARCHIVO_ISS = path.join(__dirname, 'installer.iss');

// ABI (NODE_MODULE_VERSION) por versión mayor de Node: el addon nativo de
// SQLite que se copia al instalador TIENE que coincidir con el Node del .exe.
const ABI_POR_NODE = { 18: 108, 20: 115, 22: 127, 24: 137 };

// ─── Utilidades ──────────────────────────────────────────────
function abortar(mensaje) {
    console.error(`\n✗ ${mensaje}`);
    process.exit(1);
}

function titulo(texto) {
    console.log(`\n▶ ${texto}`);
}

function correr(comando, args, cwd) {
    console.log(`   $ ${comando} ${args.join(' ')}`);
    const r = spawnSync(`${comando} ${args.join(' ')}`, {
        cwd,
        stdio: 'inherit',
        shell: true,
    });
    if (r.error || r.status !== 0) {
        abortar(`falló «${comando} ${args.join(' ')}» (código ${r.status ?? '?'})`);
    }
}

function leerJson(archivo) {
    try {
        return JSON.parse(fs.readFileSync(archivo, 'utf8'));
    } catch {
        return null;
    }
}

function copiar(origen, destino, { siFalta = 'abortar' } = {}) {
    if (!fs.existsSync(origen)) {
        if (siFalta === 'saltar') return false;
        abortar(`falta el archivo/directorio: ${origen}`);
    }
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.cpSync(origen, destino, { recursive: true });
    return true;
}

// ─── Comprobaciones previas ──────────────────────────────────
function revisarAbi(target) {
    const mayor = Number.parseInt(/(?:^|-)node(\d+)/.exec(target)?.[1] ?? '', 10);
    const abiEsperada = ABI_POR_NODE[mayor];
    const abiLocal = Number(process.versions.modules);

    if (!abiEsperada) {
        console.warn(`   ⚠️  No conozco el ABI de Node ${mayor}; no puedo validar el addon nativo.`);
        return;
    }
    if (abiEsperada !== abiLocal) {
        abortar(
            `El target de pkg es «${target}» (Node ${mayor}, ABI ${abiEsperada}) pero este Node es ` +
            `${process.versions.node} (ABI ${abiLocal}).\n` +
            '  El addon nativo de SQLite se compila para el Node instalado, así que el .exe fallaría\n' +
            '  con NODE_MODULE_VERSION al arrancar.\n' +
            `  Solución: usa Node ${mayor} (nvm use ${mayor}) o cambia «pkg.targets» en backend/package.json.\n` +
            '  Si sabes lo que haces: --ignorar-node'
        );
    }
}

function buscarIscc() {
    if (process.env.ISCC && fs.existsSync(process.env.ISCC)) return process.env.ISCC;

    const enPath = spawnSync('where ISCC', { shell: true, encoding: 'utf8' });
    if (enPath.status === 0) {
        const primera = String(enPath.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
        if (primera && fs.existsSync(primera)) return primera;
    }

    const candidatos = [
        process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Inno Setup 6', 'ISCC.exe'),
        process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Inno Setup 6', 'ISCC.exe'),
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Inno Setup 6', 'ISCC.exe'),
        process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Inno Setup 5', 'ISCC.exe'),
    ].filter(Boolean);

    return candidatos.find((p) => fs.existsSync(p)) || null;
}

// ─── Pasos ───────────────────────────────────────────────────
// POS de la tablet: es el MISMO bundle que se sirve en 8090 (laptop) y el
// que va dentro de la APK, así que aquí se genera una vez y se reutiliza.
function pasoTablet(opciones) {
    const dist = path.join(FRONTEND_TABLET, 'dist', 'index.html');
    if (opciones.skipWeb) {
        titulo('1/5 POS de la tablet: se reutiliza el build existente (--skip-web)');
        if (!fs.existsSync(dist)) {
            abortar('No existe frontend-tablet/dist/index.html; quita --skip-web.');
        }
        return;
    }
    titulo('1/5 Compilando el POS de la tablet (expo export --platform web)');
    correr('npx', ['expo', 'export', '--platform', 'web'], FRONTEND_TABLET);
}

function pasoWebQr(opciones) {
    if (opciones.skipWeb) {
        titulo('2/5 Menú QR: se reutiliza el build existente (--skip-web)');
        if (!fs.existsSync(path.join(WEB_QR, 'dist', 'index.html'))) {
            abortar('No existe web-qr-client/dist/index.html; quita --skip-web.');
        }
        return;
    }
    titulo('2/5 Compilando el menú QR del cliente (vite build)');
    correr('npm', ['run', 'build'], WEB_QR);
}

function pasoRunner(opciones) {
    titulo('3/5 Compilando el servidor único (pkg → ibizi-runner.exe)');
    if (opciones.skipExe) {
        console.log('   (--skip-exe: se reutiliza dist-exe/ibizi-runner.exe)');
    } else {
        correr('npm', ['run', 'build:runner'], BACKEND);
    }

    // El runner es TODO el sistema: API + menú QR en un solo proceso y un
    // solo servicio de Windows. Ya no se compila/empaqueta ibizi-backend.exe
    // (sigue disponible con `npm run build:exe` para pruebas sueltas).
    if (!fs.existsSync(path.join(DIST_EXE, 'ibizi-runner.exe'))) {
        abortar('No se generó dist-exe/ibizi-runner.exe. Revisa el build de pkg.');
    }
}

function pasoPayload() {
    titulo('4/5 Armando el payload del instalador (dist-installer/payload)');
    fs.rmSync(PAYLOAD, { recursive: true, force: true });
    fs.mkdirSync(PAYLOAD, { recursive: true });

    // El único ejecutable del cliente
    copiar(path.join(DIST_EXE, 'ibizi-runner.exe'), path.join(PAYLOAD, 'ibizi-runner.exe'));
    console.log('   ✓ ibizi-runner.exe');

    // Addon nativo: debe ir como archivo real junto al .exe
    const addon = path.join(BACKEND, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
    copiar(addon, path.join(PAYLOAD, 'native', 'better_sqlite3.node'));
    console.log('   ✓ native/better_sqlite3.node');

    // winsw.exe: el wrapper que registra los servicios de Windows
    const winswDir = path.join(BACKEND, 'node_modules', 'node-windows', 'bin', 'winsw');
    if (!fs.existsSync(path.join(winswDir, 'winsw.exe'))) {
        abortar('Falta node_modules/node-windows/bin/winsw/winsw.exe.\n' +
            '  Instálalo con:  cd backend && npm install');
    }
    copiar(path.join(winswDir, 'winsw.exe'), path.join(PAYLOAD, 'bin', 'winsw.exe'));
    copiar(path.join(winswDir, 'winsw.exe.config'), path.join(PAYLOAD, 'bin', 'winsw.exe.config'), { siFalta: 'saltar' });
    console.log('   ✓ bin/winsw.exe');

    // cloudflared.exe (OPCIONAL): publica la API local en internet para que
    // el menú servido desde Firebase Hosting pueda pedir comanda. Si está
    // en dist-exe/ viaja en el instalador y la laptop del cliente no tiene
    // que descargar nada (`ibizi-runner.exe --tunel <TOKEN>`).
    const cloudflared = path.join(DIST_EXE, 'cloudflared.exe');
    if (fs.existsSync(cloudflared)) {
        copiar(cloudflared, path.join(PAYLOAD, 'bin', 'cloudflared.exe'));
        console.log('   ✓ bin/cloudflared.exe  (túnel de Cloudflare)');
    } else {
        console.log('   · sin cloudflared.exe: el túnel es opcional (se instala aparte)');
    }

    // Interfaz de la tablet (POS web) ya compilada: se sirve en 8090
    // para que la laptop del cliente use EXACTAMENTE la misma interfaz
    // que las tablets, sin instalar nada.
    const distTablet = path.join(FRONTEND_TABLET, 'dist');
    if (fs.existsSync(path.join(distTablet, 'index.html'))) {
        copiar(distTablet, path.join(PAYLOAD, 'web-tablet'));
        console.log('   ✓ web-tablet/');
    } else {
        console.warn('   ⚠️  Falta frontend-tablet/dist: el puerto 8090 quedará vacío.');
        console.warn('       Genéralo con:  cd frontend-tablet && npx expo export --platform web');
    }

    // Menú QR compilado
    copiar(path.join(WEB_QR, 'dist'), path.join(PAYLOAD, 'web-qr'));
    console.log('   ✓ web-qr/');

    // Semillas del primer arranque (fotos y bundle OTA)
    copiar(path.join(BACKEND, 'uploads'), path.join(PAYLOAD, 'uploads'), { siFalta: 'saltar' });
    console.log('   ✓ uploads/');

    const updatesOk = copiar(path.join(BACKEND, 'updates'), path.join(PAYLOAD, 'updates'), { siFalta: 'saltar' });
    if (updatesOk) {
        console.log('   ✓ updates/');
    } else {
        console.warn('   ⚠️  No hay backend/updates: la tablet no tendrá bundle OTA inicial.');
        console.warn('       Publícalo con:  npm run build:prod -- <version>');
    }
}

function pasoInstalador(opciones, version) {
    titulo('5/5 Compilando el instalador');

    if (opciones.pack) {
        const zip = path.join(DIST_INSTALADOR, `IbiziServer-payload-${version}.zip`);
        console.log('   (--pack: sin Inno Setup, se empaqueta el payload en un ZIP)');
        correr('powershell', [
            '-NoProfile', '-Command',
            `"Compress-Archive -Path '${PAYLOAD}\\*' -DestinationPath '${zip}' -Force"`,
        ], RAIZ);
        return zip;
    }

    const iscc = buscarIscc();
    if (!iscc) {
        abortar(
            'No se encontró ISCC.exe (Inno Setup Compiler).\n' +
            '  Instálalo en la laptop de desarrollo: https://jrsoftware.org/isdl.php\n' +
            '  (el cliente NO lo necesita: recibe ya el Instalador_IbiziServer.exe)\n' +
            '  Mientras tanto, para probar el payload:  npm run build:installer -- --pack'
        );
    }
    console.log(`   ISCC: ${iscc}`);

    correr(`"${iscc}"`, [
        `"${ARCHIVO_ISS}"`,
        `/DAppVersion=${version}`,
        `/DSalidaDir=${DIST_INSTALADOR}`,
        `/DPayloadDir=${PAYLOAD}`,
    ], RAIZ);

    return path.join(DIST_INSTALADOR, 'Instalador_IbiziServer.exe');
}

// ─── Entrada ─────────────────────────────────────────────────
function principal() {
    const args = process.argv.slice(2);
    const opciones = {
        skipWeb: args.includes('--skip-web'),
        skipExe: args.includes('--skip-exe'),
        pack: args.includes('--pack'),
        ignorarNode: args.includes('--ignorar-node'),
        ayuda: args.includes('--help') || args.includes('-h'),
    };

    if (opciones.ayuda) {
        console.log(`
📦  build:installer — instalador único para la laptop del cliente

  npm run build:installer [opciones]

  --skip-web      No recompilar las apps web (POS tablet y menú QR): reusa
                  frontend-tablet/dist y web-qr-client/dist
  --skip-exe      No recompilar los .exe (reusa dist-exe/)
  --pack          Sin Inno Setup: empaqueta el payload en un ZIP
  --ignorar-node  Saltarse el chequeo de ABI del addon nativo
  -h, --help      Esta ayuda

  Salida: dist-installer/Instalador_IbiziServer.exe
`);
        return;
    }

    const pkgConfig = leerJson(path.join(BACKEND, 'package.json'))?.pkg ?? {};
    const target = String(pkgConfig.targets?.[0] ?? 'node24-win-x64');
    const version = String(leerJson(path.join(BACKEND, 'updates', 'version.json'))?.version ?? '1.0.0');

    console.log('\n📦 Build del instalador IBIZA Server (un solo .exe / un solo servicio)');
    console.log(`   Versión: ${version}`);
    console.log(`   Target:  ${target}   (Node local: ${process.versions.node})`);
    console.log(`   Salida:  ${DIST_INSTALADOR}`);

    titulo('0/5 Comprobando el entorno');
    if (!opciones.ignorarNode) revisarAbi(target);
    console.log(`   ✓ Node ${process.versions.node} compatible con ${target}`);
    if (process.platform !== 'win32') {
        console.warn('   ⚠️  El instalador de Windows se compila mejor en Windows (ISCC + rutas).');
    }

    pasoTablet(opciones);
    pasoWebQr(opciones);
    pasoRunner(opciones);
    pasoPayload();
    const salida = pasoInstalador(opciones, version);

    const mb = fs.existsSync(salida) ? (fs.statSync(salida).size / 1024 / 1024).toFixed(1) : '?';
    console.log('\n✅ Instalador listo.');
    console.log(`   ${salida}  (${mb} MB)`);
    console.log('\n   En la laptop del cliente: doble clic y listo.');
    console.log('   Instala en C:\\Program Files\\IbiziServer y registra UN solo');
    console.log('   servicio, IbiziService: API en 4000, POS tablet en 8090 y menú');
    console.log('   QR en 8092, todos en el mismo proceso (ibizi-runner.exe) y');
    console.log('   enlazados a 0.0.0.0.');
    console.log('\n   Menú público en internet (opcional, tras instalar):');
    console.log('     ibizi-runner.exe --tunel <TOKEN> --menu-publico https://<sitio>.web.app');
    console.log('     ibizi-runner.exe --tunel-estado        (comprobar el túnel)');
    console.log('   El .exe resultante se ejecuta en Windows x64.');
}

try {
    principal();
} catch (e) {
    abortar(e.message);
}
