#!/usr/bin/env node
// ============================================================
//  scripts/setup-network.js — FASE 2: gestión de IP y menú QR
//
//  Deja lista la red del restaurante (servidor local + tablets):
//
//    1. Detecta la IP local de la máquina (Wi-Fi / Ethernet) con
//       `os.networkInterfaces()`, o usa la que se pase por parámetro.
//    2. La guarda en `backend/.env` (IP_LOCAL, QR_HOST, QR_PORT) y en
//       `web-qr-client/src/config.js` (constante IP_SERVIDOR).
//    3. Fija el puerto 8092 del menú QR.
//    4. Si hay `CLOUDFLARE_TOKEN` en `backend/.env`, permite exponer el
//       menú por `cloudflared` (túnel online) y usa el hostname público
//       para el QR. Sin token (o sin internet) se usa la IP privada.
//
//  Uso:
//    node scripts/setup-network.js                    → detecta y guarda
//    node scripts/setup-network.js 192.168.1.50       → fuerza esa IP
//    node scripts/setup-network.js --puerto 8092      → puerto del QR
//    node scripts/setup-network.js --dry-run          → muestra sin escribir
//    node scripts/setup-network.js --tunnel           → + arranca cloudflared
//    node scripts/setup-network.js --help
// ============================================================
const { spawn, spawnSync } = require('node:child_process');
const {
    ENV_BACKEND,
    CONFIG_QR,
    esIpv4Valida,
    detectarIpLocal,
    parseEnv,
    leerArchivo,
    actualizarEnv,
    actualizarBloque,
    bloqueIpJs,
    leerConfigRed,
    PUERTO_BACKEND,
    PUERTO_QR_DEFECTO,
} = require('../backend/scripts/lib/comun');

// ─── Argumentos ──────────────────────────────────────────────
function parsearArgs(args) {
    const o = { ip: null, puerto: null, dryRun: false, tunnel: false, ayuda: false };
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--dry-run' || a === '-n') o.dryRun = true;
        else if (a === '--tunnel') o.tunnel = true;
        else if (a === '--help' || a === '-h') o.ayuda = true;
        else if (a === '--puerto' || a === '-p') o.puerto = args[++i];
        else if (!a.startsWith('-')) o.ip = a;
        else throw new Error(`Opción desconocida: ${a}`);
    }
    return o;
}

function ayuda() {
    console.log(`
🌐  setup-network — configura la IP del servidor y el menú QR

  node scripts/setup-network.js [IP] [opciones]

  IP                 IPv4 a usar (sin ella se detecta automáticamente)
  -p, --puerto N     Puerto del menú QR (por defecto ${PUERTO_QR_DEFECTO})
  -n, --dry-run      Muestra el resultado sin escribir archivos
      --tunnel       Arranca cloudflared en paralelo (si hay CLOUDFLARE_TOKEN)
  -h, --help         Esta ayuda

  Escribe en:
    backend/.env                     → IP_LOCAL, QR_HOST, QR_PORT
    web-qr-client/src/config.js      → export const IP_SERVIDOR = '<IP>'
`);
}

// ─── Cloudflare Tunnel ───────────────────────────────────────
function cloudflaredDisponible() {
    const r = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' });
    return !r.error && r.status === 0;
}

const RE_TRYCLOUDFLARE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

// Lanza cloudflared en primer plano mostrando la URL pública.
// · Con token: túnel persistente (la URL la fija el dashboard →
//   CLOUDFLARE_HOSTNAME en el .env).
// · Sin token: quick tunnel temporal a localhost:<puerto>; la URL
//   trycloudflare.com aparece en la salida.
function iniciarTunel({ token, puerto, hostnameCf }) {
    if (!cloudflaredDisponible()) {
        console.error('\n✗ cloudflared no está instalado o no está en el PATH.');
        console.error('  Descárgalo: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
        process.exitCode = 1;
        return;
    }

    const args = token
        ? ['tunnel', '--no-autoupdate', 'run', '--token', token]
        : ['tunnel', '--no-autoupdate', '--url', `http://localhost:${puerto}`];

    console.log(`\n▶ cloudflared ${token ? '(túnel por token)' : `(quick tunnel → localhost:${puerto})`}`);
    if (token && hostnameCf) {
        console.log(`   URL pública del menú: https://${hostnameCf}/?mesa=…`);
    } else if (!token) {
        console.log('   Esperando la URL pública… (Ctrl+C para cortar)');
    }

    const hijo = spawn('cloudflared', args, { stdio: ['ignore', 'pipe', 'pipe'] });

    hijo.stdout.on('data', (buf) => {
        const texto = buf.toString();
        process.stdout.write(texto);
        const m = RE_TRYCLOUDFLARE.exec(texto);
        if (m) console.log(`\n✅ URL pública del menú: ${m[0]}/?mesa=…\n`);
    });
    hijo.stderr.on('data', (buf) => process.stderr.write(buf));
    hijo.on('error', (err) => console.error(`✗ cloudflared: ${err.message}`));
    hijo.on('exit', (code) => console.log(`\ncloudflared terminó (código ${code}).`));

    process.on('SIGINT', () => {
        hijo.kill();
        process.exit(0);
    });
}

// ─── Flujo principal ─────────────────────────────────────────
function principal() {
    const op = parsearArgs(process.argv.slice(2));
    if (op.ayuda) return ayuda();

    if (op.ip && !esIpv4Valida(op.ip)) {
        console.error(`✗ IP inválida: "${op.ip}". Usa formato IPv4 (ej. 192.168.1.50).`);
        process.exitCode = 1;
        return;
    }

    const detectada = detectarIpLocal();
    const ip = op.ip || detectada?.ip;
    if (!ip) {
        console.error('✗ No se detectó ninguna IP local activa.');
        console.error('  Conéctate a la Wi-Fi/Ethernet del restaurante o pasa la IP:');
        console.error('    node scripts/setup-network.js 192.168.1.50');
        process.exitCode = 1;
        return;
    }

    const configPrevia = leerConfigRed();
    const puerto = Number.parseInt(op.puerto ?? '', 10) || configPrevia.puertoQr || PUERTO_QR_DEFECTO;
    if (puerto < 1 || puerto > 65535) {
        console.error(`✗ Puerto inválido: ${puerto}`);
        process.exitCode = 1;
        return;
    }

    // ¿Menú online (túnel) u offline (IP privada)?
    const envPrevio = parseEnv(leerArchivo(ENV_BACKEND));
    const token = envPrevio.CLOUDFLARE_TOKEN || '';
    const hostnameCf = envPrevio.CLOUDFLARE_HOSTNAME || '';
    const conTunel = Boolean(token);
    const hostQr = conTunel && hostnameCf ? hostnameCf : ip;

    console.log('\n🌐 Configuración de red del restaurante');
    console.log(`   IP local        ${ip}${op.ip ? ' (manual)' : ` (detectada en "${detectada.nombre}")`}`);
    console.log(`   Backend         http://${ip}:${PUERTO_BACKEND}/api/v1`);
    console.log(`   Menú QR local   http://${ip}:${puerto}/?mesa=1`);
    console.log(`   QR_HOST         ${hostQr}`);
    if (conTunel) {
        console.log(`   Túnel cloudflare activo → https://${hostnameCf || '<define CLOUDFLARE_HOSTNAME>'}/`);
    } else {
        console.log('   Túnel cloudflare inactivo (sin CLOUDFLARE_TOKEN en backend/.env)');
        console.log('     → el QR usará la IP privada: modo 100% offline');
    }

    if (op.dryRun) {
        console.log('\n(dry-run) No se escribió ningún archivo.');
        console.log('   Se escribiría: backend/.env → ' +
            `IP_LOCAL=${ip} QR_HOST=${hostQr} QR_PORT=${puerto}`);
        console.log(`   Se escribiría: web-qr-client/src/config.js → IP_SERVIDOR='${ip}'`);
        return;
    }

    // 1) Variables del backend
    actualizarEnv(ENV_BACKEND, {
        IP_LOCAL: ip,
        QR_HOST: hostQr,
        QR_PORT: puerto,
    });
    console.log(`\n✓ backend/.env                  IP_LOCAL=${ip}  QR_HOST=${hostQr}  QR_PORT=${puerto}`);

    // 2) Config del menú QR (la constante que usa el build de Vite)
    actualizarBloque(CONFIG_QR, bloqueIpJs(ip));
    console.log(`✓ web-qr-client/src/config.js   IP_SERVIDOR='${ip}'`);

    console.log('\n   La tablet toma esta IP al compilar (Fase 4):');
    console.log('     npm run build:prod -- 1.0.4');

    // 3) Túnel opcional
    if (op.tunnel) {
        iniciarTunel({ token, puerto, hostnameCf });
    } else if (conTunel) {
        console.log('\n   Para exponer el menú en internet ahora:');
        console.log('     node scripts/setup-network.js --tunnel');
    }
}

try {
    principal();
} catch (e) {
    console.error(`\n✗ ${e.message}`);
    process.exitCode = 1;
}
