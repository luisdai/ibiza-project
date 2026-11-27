#!/usr/bin/env node
// ============================================================
//  backend/scripts/setup-client-laptop.js — servidor único del cliente
//
//  Se compila con @yao-pkg/pkg a `ibizi-runner.exe` y es TODO el sistema
//  en la laptop: UN proceso y UN servicio de Windows (se acabó la pareja
//  IbiziBackendService + IbiziQRService, que se peleaba por los puertos y
//  moría con Error 1067 sin dejar rastro).
//
//  · `--server` (por defecto) Levanta en ESTE mismo proceso:
//        · la API del backend                 → puerto 4000, en 0.0.0.0
//        · la interfaz de la tablet (POS Web) → puerto 8090, en 0.0.0.0
//        · el menú QR del cliente (web-qr)    → puerto 8092, en 0.0.0.0
//      además abre el firewall, deja los errores en logs\error.log y abre
//      la interfaz local en el navegador. Doble clic y listo.
//
//  · `--setup`  Lo ejecuta Inno Setup al terminar de copiar los archivos
//               (como Administrador, oculto):
//                 1. Detecta la IP local de la laptop del cliente.
//                 2. Escribe %PROGRAMDATA%\IbiziServer\.env (JWT, PIN del
//                    administrador, IP y puertos).
//                 3. Retira los DOS servicios de la arquitectura anterior
//                    (IbiziBackendService e IbiziQRService), si existen.
//                 4. Registra UN único servicio: IbiziService.
//                 5. Abre los puertos 4000, 8090 y 8092 en el Firewall.
//
//  Otros modos: `--uninstall`, `--stop` (lo usa el instalador antes de
//  sobrescribir los .exe al actualizar) y `--qr` (sólo el menú, para
//  diagnósticos). `--help` muestra todo.
//
//  El cliente NUNCA necesita Node ni npm: todo va dentro del .exe.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

// ─── `--dir-datos` se aplica ANTES de cargar la configuración ───
// El .env, la base de datos y las carpetas de datos se resuelven en cuanto
// se carga `config/env.js` (y en el .exe esa carpeta sale de
// IBIZI_DATA_DIR). Si se fijara más abajo —al interpretar las opciones— los
// modos leerían la carpeta por defecto (%PROGRAMDATA%\IbiziServer) y el flag
// quedaría de adorno: `--dir-datos` parecería aceptado y no haría nada.
(function aplicarDirDatosTemprano() {
    const i = process.argv.indexOf('--dir-datos');
    const valor = i >= 0 ? String(process.argv[i + 1] || '').trim() : '';
    if (valor && !valor.startsWith('-')) process.env.IBIZI_DATA_DIR = path.resolve(valor);
})();

const { detectarIpLocal, esIpv4Valida, parseEnv, upsertEnv } = require('./lib/comun');
// Sólo la constante: aquí dentro ya hay una `env` local (el .env del cliente
// recién leído) y no conviene mezclarlas.
const { MENU_PUBLICO_DEFECTO } = require('../src/config/env');
const { iniciarServidorEstatico, iniciarServidorQr } = require('./lib/servidor-qr');
const {
    instalarServicio,
    desinstalarServicio,
    nombreWrapper,
    ejecutar,
} = require('./lib/servicios-windows');
const {
    configurarManejadoresGlobales,
    formatearError,
    asegurarFirewall,
    quitarFirewall,
    abrirNavegador,
} = require('./lib/sistema');
const tunel = require('./lib/cloudflared');

const PUERTO_BACKEND = 4000;
const PUERTO_TABLET = 8090;
const PUERTO_QR = 8092;
// Los tres puertos que hay que abrir en el Firewall para que las tablets de
// la red lleguen al POS (8090), al menú del cliente (8092) y a la API (4000).
const PUERTOS_SISTEMA = [PUERTO_BACKEND, PUERTO_TABLET, PUERTO_QR];

// Puertos efectivos (por si el cliente los cambió con --puerto*)
const puertosSistema = (o) => [o.puerto, o.puertoTablet, o.puertoQr];
// Las tablets tienen que poder llegar: SIEMPRE 0.0.0.0, nunca localhost.
const HOST = '0.0.0.0';

const NOMBRE_SERVICIO = 'IbiziService';
// Servicios de la arquitectura anterior (dos servicios winsw): se retiran
// al instalar y al desinstalar para no dejar servicios huérfanos que
// ocupen 4000/8092 y provoquen justamente el Error 1067.
const SERVICIOS_HEREDADOS = ['IbiziBackendService', 'IbiziQRService'];

const EMAQUETADO = Boolean(process.pkg);

// ─── Argumentos ──────────────────────────────────────────────
// Valor de una opción que puede quedarse sin él (`--tunel` sin token): si lo
// que viene después es otra opción (o nada), devuelve '' sin comérsela. Así
// «--tunel --dir-datos X» da un error claro de token ausente en vez de
// «Opción desconocida: X».
function valorOpcional(args, i) {
    const siguiente = args[i + 1];
    if (siguiente === undefined || String(siguiente).startsWith('--')) {
        return { valor: '', consumidos: 0 };
    }
    return { valor: String(siguiente).trim(), consumidos: 1 };
}

function parsearArgs(args) {
    const o = {
        modo: 'server',
        detallado: true,
        sinServicios: false,
        sinFirewall: false,
        sinNavegador: false,
        pin: null,          // null = conservar el del cliente / usar 1234
        pinMesero: '5678',
        puerto: PUERTO_BACKEND,
        puertoQr: PUERTO_QR,
        puertoQrExplicito: false,
        puertoTablet: PUERTO_TABLET,
        puertoTabletExplicito: false,
        dirQr: null,
        dirTablet: null,
        dirInstalacion: null,
        dirDatos: null,
        tokenTunel: null,       // --tunel <TOKEN>
        hostTunel: '',          // --tunel-host menu.midominio.com
        menuPublico: null,      // --menu-publico https://sitio.web.app
        corsExtra: null,        // --cors https://a,https://b
        syncEmail: '',          // --sync-email <correo de la cuenta de menú>
        syncPassword: '',       // --sync-password <clave de esa cuenta>
        sinSync: false,         // --sin-sync: no tocar la credencial del menú
        ayuda: false,
        log: null,          // lo inyecta el arranque (logs\error.log)
    };

    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        switch (a) {
            case '--server': o.modo = 'server'; break;
            case '--setup': o.modo = 'setup'; break;
            case '--qr': o.modo = 'qr'; break;
            case '--uninstall': o.modo = 'uninstall'; break;
            case '--stop': o.modo = 'stop'; break;
            case '--tunel': {
                o.modo = 'tunel';
                const v = valorOpcional(args, i);
                o.tokenTunel = v.valor;
                i += v.consumidos;
                break;
            }
            case '--tunel-quitar': o.modo = 'tunel-quitar'; break;
            case '--tunel-estado': o.modo = 'tunel-estado'; break;
            case '--tunel-rapido': o.modo = 'tunel-rapido'; break;
            case '--publicar-menu': o.modo = 'publicar-menu'; break;
            case '--publicar-imagenes': o.modo = 'publicar-imagenes'; break;
            case '--sync-credencial': case '--conectar-menu': o.modo = 'sync-credencial'; break;
            case '--sync-email': o.syncEmail = String(args[++i] ?? '').trim(); break;
            case '--sync-password': o.syncPassword = String(args[++i] ?? ''); break;
            case '--sin-sync': o.sinSync = true; break;
            case '--tunel-host': {
                const v = valorOpcional(args, i);
                o.hostTunel = v.valor;
                i += v.consumidos;
                break;
            }
            case '--menu-publico': {
                const v = valorOpcional(args, i);
                o.menuPublico = v.valor;
                i += v.consumidos;
                break;
            }
            case '--cors': {
                const v = valorOpcional(args, i);
                o.corsExtra = v.valor;
                i += v.consumidos;
                break;
            }
            case '--silent': case '-s': o.detallado = false; break;
            case '--sin-servicios': o.sinServicios = true; break;
            case '--sin-firewall': o.sinFirewall = true; break;
            case '--no-browser': o.sinNavegador = true; break;
            case '--pin': o.pin = String(args[++i] ?? '').trim(); break;
            case '--pin-mesero': o.pinMesero = String(args[++i] ?? '').trim(); break;
            case '--puerto': o.puerto = Number.parseInt(args[++i], 10) || PUERTO_BACKEND; break;
            case '--puerto-qr':
                o.puertoQr = Number.parseInt(args[++i], 10) || PUERTO_QR;
                o.puertoQrExplicito = true;
                break;
            case '--puerto-tablet':
                o.puertoTablet = Number.parseInt(args[++i], 10) || PUERTO_TABLET;
                o.puertoTabletExplicito = true;
                break;
            case '--dir-qr': o.dirQr = args[++i]; break;
            case '--dir-tablet': o.dirTablet = args[++i]; break;
            case '--dir-instalacion': o.dirInstalacion = args[++i]; break;
            case '--dir-datos': o.dirDatos = args[++i]; break;
            case '--help': case '-h': o.ayuda = true; break;
            default: throw new Error(`Opción desconocida: ${a}`);
        }
    }
    return o;
}

function ayuda() {
    console.log(`
🍽️  ibizi-runner — servidor local IBIZA (un solo proceso, un solo servicio)

  ibizi-runner.exe                        arranca TODO: API 4000 + tablet 8090 + menú QR 8092
  ibizi-runner.exe --setup [opciones]     configura la laptop del cliente
  ibizi-runner.exe --stop                 detiene el servicio (no borra nada)
  ibizi-runner.exe --uninstall            elimina el servicio y el firewall
  ibizi-runner.exe --qr                   sólo el menú QR (diagnóstico)

  ── Menú público (Firebase Hosting + Cloudflare Tunnel) ──
  ibizi-runner.exe --tunel <TOKEN> [--tunel-host HOST] [--menu-publico URL]
                     publica la API por el túnel y lo registra como servicio
                     de Windows (arranca con el equipo). TOKEN = panel de
                     Cloudflare → Networks → Tunnels → Install connector.
                     Ej.: --tunel <TOKEN> --menu-publico https://ibizi.web.app
  ibizi-runner.exe --tunel-estado          ¿está instalado/activo el túnel?
  ibizi-runner.exe --tunel-rapido          túnel temporal de prueba (sin token)
  ibizi-runner.exe --tunel-quitar          retira el servicio del túnel

  ── Menú del cliente (Cloud Firestore) ──
  ibizi-runner.exe --publicar-menu         sube TODO el catálogo local a
                     Firestore (la primera vez, o para ponerse al día).
                     Cada cambio de producto/categoría/tasa se publica solo;
                     esto es la subida completa a mano. Si el servidor no
                     tiene cuenta de escritura, la consigue aquí mismo.
  ibizi-runner.exe --sync-credencial       (alias --conectar-menu)
                     consigue la cuenta de escritura del menú público y la
                     guarda en el .env del cliente. Es el arreglo de
                     «Missing or insufficient permissions»: sin credencial,
                     las reglas de Firestore rechazan cada precio y el menú
                     del cliente se queda con los precios anteriores.
  --sync-email C     Cuenta de Firebase Auth a usar (por defecto se crea
                     sync@ibiza-menu.local).
  --sync-password C  Clave de esa cuenta, si ya existe.
  --sin-sync         No tocar la credencial del menú público.

  ── Fotos del menú ──
  Las fotos normales NO se suben a ningún servicio: viajan DENTRO del sitio
  publicado y se preparan en la computadora de desarrollo con
  «npm run publicar:menu» (asigna las fotos de imagenes/, compila el menú
  y publica en Firebase Hosting). Este modo es sólo para el día que se
  active Cloud Storage (requiere el plan Blaze):

  ibizi-runner.exe --publicar-imagenes     sube a Cloud Storage las fotos
                     que todavía viven en el servidor local.

  --pin N            PIN del ADMINISTRADOR (acceso total). Por defecto se
                     conserva el del cliente y, si no hay, se usa 1234.
                     Se cambia desde la tablet: Configuración → Seguridad.
  --pin-mesero N     PIN del mesero inicial en la BD      (por defecto 5678)
                     Acceso limitado: Mesas, Menú y pedir. Después se dan
                     de alta los demás desde Configuración → Seguridad.
  --puerto N         Puerto de la API                     (por defecto 4000)
  --puerto-tablet N  Puerto de la interfaz de la tablet   (por defecto 8090)
  --puerto-qr N      Puerto del menú QR                   (por defecto 8092)
  --dir-tablet DIR   Carpeta de la tablet compilada       (por defecto <app>\\web-tablet)
  --dir-qr DIR       Carpeta del menú compilado           (por defecto <app>\\web-qr)
  --dir-datos DIR    Carpeta escribible de datos          (por defecto %PROGRAMDATA%\\IbiziServer)
  --menu-publico URL URL pública del menú (Firebase) que usan los QR.
                     En una instalación nueva es
                     https://ibiza-menu.web.app; pásale "" para que los QR
                     vuelvan a la IP del restaurante (modo offline).
  --cors LISTA       Orígenes extra permitidos por CORS (separados por coma)
  --no-browser       No abrir la interfaz en el navegador
  --sin-firewall     No tocar las reglas del Firewall de Windows
  --sin-servicios    Sólo escribir la configuración (no registrar el servicio)
  --silent           Sin salida por consola (lo usa el instalador)
`);
}

// ─── Rutas de la instalación ─────────────────────────────────
function calcularRutas(opciones) {
    // Empaquetado: la carpeta del .exe (C:\Program Files\IbiziServer). En
    // desarrollo (node suelto) se asume la raíz del proyecto, para poder
    // probar el flujo sin compilar.
    const dirInstalacion = path.resolve(
        opciones.dirInstalacion
        || (EMAQUETADO ? path.dirname(process.execPath) : path.resolve(__dirname, '..', '..'))
    );

    // Igual que el backend: la config y los datos del cliente viven en
    // %PROGRAMDATA%\IbiziServer (siempre escribibles y fuera del .exe).
    const dirDatos = path.resolve(
        opciones.dirDatos
        || process.env.IBIZI_DATA_DIR
        || path.join(process.env.PROGRAMDATA || process.env.APPDATA || os.tmpdir(), 'IbiziServer')
    );

    // En el .exe las apps van en <app>\web-qr y <app>\web-tablet; en
    // desarrollo, en los builds del propio repo (así `node … --server`
    // funciona sin trucos ni recompilar nada).
    const dirQrPorDefecto = EMAQUETADO
        ? path.join(dirInstalacion, 'web-qr')
        : path.resolve(__dirname, '..', '..', 'web-qr-client', 'dist');

    const dirTabletPorDefecto = EMAQUETADO
        ? path.join(dirInstalacion, 'web-tablet')
        : path.resolve(__dirname, '..', '..', 'frontend-tablet', 'dist');

    return {
        dirInstalacion,
        dirDatos,
        dirBin: path.join(dirInstalacion, 'bin'),
        exeRunner: path.join(dirInstalacion, 'ibizi-runner.exe'),
        dirTablet: path.resolve(opciones.dirTablet || dirTabletPorDefecto),
        dirQr: path.resolve(opciones.dirQr || dirQrPorDefecto),
        archivoEnv: path.join(dirDatos, '.env'),
    };
}

// El ejecutable del runner y sus argumentos. En desarrollo (`node archivo.js`)
// hay que anteponer el propio script para que winsw tenga algo que ejecutar.
function runner(args) {
    return {
        ejecutable: process.execPath,
        argumentos: EMAQUETADO ? args : [path.resolve(__filename), ...args],
    };
}

// ─── Configuración del cliente (%PROGRAMDATA%\IbiziServer\.env) ──
function escribirConfiguracion(rutas, opciones, ip) {
    fs.mkdirSync(rutas.dirDatos, { recursive: true });

    const existente = fs.existsSync(rutas.archivoEnv) ? fs.readFileSync(rutas.archivoEnv, 'utf8') : '';
    const previo = parseEnv(existente);

    // Nunca se regenera un JWT_SECRET ya existente: invalidaría todas las
    // sesiones abiertas de las tablets.
    const secreto = previo.JWT_SECRET || crypto.randomBytes(48).toString('hex');

    // La clave global (PIN del ADMINISTRADOR; los meseros tienen el suyo en
    // la BD) NO se pisa al actualizar: si el cliente ya la cambió desde
    // Configuración → Seguridad, un `--setup` de actualización la conserva.
    // Sólo `--pin` la fuerza.
    const candidato = opciones.pin || previo.APP_PASSWORD || previo.ADMIN_PIN || previo.DEFAULT_ADMIN_PIN || '1234';
    const pinAdmin = /^\d{4}$/.test(String(candidato)) ? String(candidato) : '1234';

    // Igual con los puertos de las apps estáticas: se respetan los del
    // cliente salvo que se pasen explícitamente.
    const puertoQr = opciones.puertoQrExplicito
        ? opciones.puertoQr
        : (Number.parseInt(previo.QR_PORT, 10) || opciones.puertoQr);
    const puertoTablet = opciones.puertoTabletExplicito
        ? opciones.puertoTablet
        : (Number.parseInt(previo.TABLET_PORT, 10) || opciones.puertoTablet);

    // URL pública del menú (Firebase Hosting) que usan los QR de las mesas.
    // Se conserva la del cliente salvo que se pase --menu-publico. En una
    // instalación nueva (sin la clave en el .env) se escribe el menú público
    // por defecto, que es donde escanean los clientes; `--menu-publico ''`
    // (o borrarla desde Configuración) devuelve los QR a la IP local.
    const menuPublico = opciones.menuPublico !== null && opciones.menuPublico !== undefined
        ? String(opciones.menuPublico).trim()
        : (previo.PUBLIC_MENU_URL !== undefined ? previo.PUBLIC_MENU_URL : MENU_PUBLICO_DEFECTO);

    // Orígenes extra de CORS (dominio propio del menú). Igual: se conservan.
    const corsExtra = opciones.corsExtra !== null && opciones.corsExtra !== undefined
        ? String(opciones.corsExtra).trim()
        : (previo.CORS_ORIGINS || '');

    const cabecera = existente
        ? ''
        : '# Configuración del servidor IBIZA — la escribe el instalador (editable)\n';

    const contenido = cabecera + upsertEnv(existente, {
        NODE_ENV: 'production',
        PORT: PUERTO_BACKEND,
        HOST,
        JWT_SECRET: secreto,
        // PIN del administrador: entra con acceso total. Los meseros usan
        // su propio PIN (usuarios.rol = 'mesero') y quedan limitados.
        APP_PASSWORD: pinAdmin,
        DEFAULT_ADMIN_PIN: pinAdmin,
        DEFAULT_MESERO_PIN: previo.DEFAULT_MESERO_PIN || opciones.pinMesero || '5678',
        DB_PATH: path.join(rutas.dirDatos, 'database', 'restaurante.db'),
        IBIZI_DATA_DIR: rutas.dirDatos,
        IP_LOCAL: ip,
        QR_HOST: ip,
        QR_PORT: puertoQr,
        TABLET_PORT: puertoTablet,
        // Menú público (Firebase) y orígenes extra de CORS. El túnel ya
        // publica la API por HTTPS: aquí sólo se guarda a dónde apuntan
        // los QR y qué dominios pueden llamar a la API.
        PUBLIC_MENU_URL: menuPublico,
        CORS_ORIGINS: corsExtra,
    });

    fs.writeFileSync(rutas.archivoEnv, contenido, 'utf8');
    return {
        archivo: rutas.archivoEnv,
        pinAdmin,
        puertoQr,
        puertoTablet,
        menuPublico,
        secretoNuevo: !previo.JWT_SECRET,
    };
}

// ─── El ÚNICO servicio del sistema ───────────────────────────
function definicionServicio(rutas, opciones) {
    // `--silent --no-browser`: un servicio no tiene consola ni debe abrir
    // navegadores al arrancar Windows; --server es el modo explícito.
    const r = runner([
        '--server',
        '--silent',
        '--no-browser',
        '--puerto', String(PUERTO_BACKEND),
        '--puerto-tablet', String(opciones.puertoTablet),
        '--puerto-qr', String(opciones.puertoQr),
        '--dir-tablet', rutas.dirTablet,
        '--dir-qr', rutas.dirQr,
        '--dir-datos', rutas.dirDatos,
    ]);

    return {
        nombre: NOMBRE_SERVICIO,
        descripcion: 'IBIZA Restaurante — servidor local (API 4000 + tablet 8090 + menú QR 8092)',
        ejecutable: r.ejecutable,
        argumentos: r.argumentos,
        workingDirectory: rutas.dirDatos,
        env: {
            NODE_ENV: 'production',
            IBIZI_DATA_DIR: rutas.dirDatos,
            PORT: String(PUERTO_BACKEND),
            HOST,
            QR_PORT: String(opciones.puertoQr),
            TABLET_PORT: String(opciones.puertoTablet),
        },
    };
}

// ─── Migración: retirar los dos servicios de la arquitectura anterior ──
function retirarServiciosHeredados(opciones, rutas) {
    for (const nombre of SERVICIOS_HEREDADOS) {
        const r = desinstalarServicio(nombre, { dataDir: rutas.dirDatos });
        if (r.mensaje === 'no estaba instalado') continue;
        if (opciones.detallado) console.log(`· Servicio anterior ${nombre}: ${r.mensaje}`);
    }
}

// ─── Modos ───────────────────────────────────────────────────
// ¿El cliente ya configuró el túnel de Cloudflare? (token en el .env)
function hayTunelConfigurado(rutas) {
    return Boolean(tokenTunel(rutas));
}

function tokenTunel(rutas) {
    try {
        return parseEnv(fs.readFileSync(rutas.archivoEnv, 'utf8')).CLOUDFLARE_TOKEN || '';
    } catch {
        return '';
    }
}

// Registra (o re-registra) el servicio del túnel con el token que ya está en
// el .env. Se llama desde `--setup`: una actualización del instalador no
// borra el servicio, pero un formateo, un antivirus o un cambio de equipo
// sí, y el cliente no tiene por qué volver a pegar el token.
function asegurarTunel(opciones, rutas) {
    const token = tokenTunel(rutas);
    if (!token) return null;

    const estado = tunel.servicioEstado();
    if (estado.instalado) return { ok: true, mensaje: `servicio «${tunel.SERVICIO}» ya registrado (${estado.detalle})` };

    const exe = tunel.buscarCloudflared({ dirInstalacion: rutas.dirInstalacion, binDir: rutas.dirBin });
    if (!exe) return { ok: false, mensaje: 'hay token pero falta bin\\cloudflared.exe' };

    return tunel.instalarServicio({ token, cloudflared: exe, log: opciones.log });
}

async function modoSetup(opciones, rutas) {
    const detectada = detectarIpLocal();
    const ip = detectada?.ip;

    if (!esIpv4Valida(ip)) {
        console.warn('⚠️  No se detectó una IP de red local; el QR deberá apuntar a la IP manualmente.');
    } else if (opciones.detallado) {
        console.log(`🌐 IP local detectada: ${ip}  (interfaz "${detectada.nombre}")`);
    }

    const config = escribirConfiguracion(rutas, opciones, ip || '127.0.0.1');
    opciones.puertoQr = config.puertoQr;
    opciones.puertoTablet = config.puertoTablet;
    if (opciones.detallado) {
        console.log(`✓ Configuración escrita en ${config.archivo}`);
        if (config.secretoNuevo) console.log('✓ JWT_SECRET generado para esta instalación');
        console.log(`✓ Clave global del sistema (admin y mesero): ${config.pinAdmin}`);
        console.log(`✓ URL pública del menú (QR): ${config.menuPublico || 'IP local (sin menú público)'}`);
    }

    if (opciones.sinServicios) {
        if (opciones.detallado) console.log('· Servicio omitido (--sin-servicios)');
        return 0;
    }

    // 1) Fuera la arquitectura de dos servicios: si seguían registrados,
    //    arrancaban en paralelo con el nuevo y se peleaban por los puertos.
    retirarServiciosHeredados(opciones, rutas);

    // 2) Firewall: lo hace el runner para que valga igual al instalar, al
    //    actualizar y al ejecutar el .exe a mano.
    if (!opciones.sinFirewall) {
        const fw = asegurarFirewall({ puertos: puertosSistema(opciones), log: opciones.log });
        if (opciones.detallado) console.log(`${fw.ok ? '✓' : '⚠️ '} Firewall: ${fw.mensaje}`);
    }

    // 3) El servicio único.
    const r = instalarServicio(definicionServicio(rutas, opciones), {
        dataDir: rutas.dirDatos,
        winswDir: rutas.dirBin,
    });
    if (opciones.detallado || !r.ok) console.log(`${r.ok ? '✓' : '✗'} ${r.nombre}: ${r.mensaje}`);
    if (!r.ok) return 1;

    // 4) Túnel de Cloudflare: si ya estaba configurado, se vuelve a registrar
    //    (idempotente) para que un --setup de actualización no lo deje caído.
    const t = asegurarTunel(opciones, rutas);
    if (t && opciones.detallado) console.log(`${t.ok ? '✓' : '⚠️ '} Túnel: ${t.mensaje}`);

    // 5) Credencial del menú público: sin ella, cada precio guardado en la
    //    tablet se queda en 403 y el menú del cliente no se actualiza NUNCA
    //    (el dueño no lo sabe: la tablet dice «guardado»). Se consigue aquí,
    //    al instalar, para que el sistema arranque ya conectado. Es
    //    best-effort: sin internet el instalador no puede fallar por esto.
    if (!opciones.sinSync) {
        if (opciones.detallado) console.log('▶ Conectando el menú público (Cloud Firestore)…');
        await asegurarCredencialSync(opciones, rutas, { crear: true });
    }

    if (opciones.detallado) {
        console.log('\n✅ Servidor IBIZA instalado y en marcha (un solo servicio).');
        console.log(`   Tablet (interfaz): http://${ip || 'localhost'}:${opciones.puertoTablet}/`);
        console.log(`   Menú QR (cliente): http://${ip || 'localhost'}:${opciones.puertoQr}/`);
        console.log(`   API:               http://${ip || 'localhost'}:${PUERTO_BACKEND}/health`);
        if (config.menuPublico) {
            console.log(`   Menú público (QR): ${config.menuPublico}`);
        }
        if (hayTunelConfigurado(rutas)) {
            console.log('   Túnel Cloudflare:  configurado (los QR pueden apuntar al menú de Firebase)');
        }
        console.log('   Arranca solo con Windows y se reinicia si falla.');
    }
    return 0;
}

// Detiene el servicio SIN eliminarlo: es lo que hace el instalador antes de
// sobreescribir los .exe al actualizar. Incluye los servicios anteriores.
function modoDetener(opciones, rutas) {
    for (const nombre of [NOMBRE_SERVICIO, ...SERVICIOS_HEREDADOS]) {
        const dir = path.join(rutas.dirDatos, 'servicios', nombre);
        const wrapper = path.join(dir, nombreWrapper(nombre));
        if (!fs.existsSync(wrapper)) continue;

        if (!ejecutar(`"${wrapper}" stop`).ok) {
            if (opciones.detallado) console.log(`· ${nombre}: no estaba en ejecución`);
            continue;
        }
        ejecutar(`"${wrapper}" waitforstop`);
        if (opciones.detallado) console.log(`✓ ${nombre} detenido`);
    }
    return 0;
}

function modoDesinstalar(opciones, rutas) {
    let fallos = 0;
    for (const nombre of [NOMBRE_SERVICIO, ...SERVICIOS_HEREDADOS]) {
        const r = desinstalarServicio(nombre, { dataDir: rutas.dirDatos });
        if (opciones.detallado) console.log(`${r.ok ? '✓' : '✗'} ${nombre}: ${r.mensaje}`);
        if (!r.ok) fallos++;
    }
    if (!opciones.sinFirewall) {
        const fw = quitarFirewall({ log: opciones.log });
        if (opciones.detallado) console.log(`✓ Firewall: ${fw.mensaje}`);
    }
    if (opciones.detallado) {
        console.log('\n· Los datos (base de datos, fotos, configuración) NO se han borrado:');
        console.log(`  ${rutas.dirDatos}`);
    }
    return fallos;
}

// ─── Menú público: túnel de Cloudflare + Firebase Hosting ─────
//
//  El menú del cliente se publica en Firebase Hosting (HTTPS, sin abrir
//  puertos en el router). La API sigue viviendo en esta laptop, así que se
//  publica con `cloudflared` como SERVICIO de Windows: arranca con el
//  equipo y se reinicia solo, igual que IbiziService.
//
//  Todo lo que necesita saber el resto del sistema se guarda en el .env
//  del cliente (%PROGRAMDATA%\IbiziServer\.env):
//    CLOUDFLARE_TOKEN     → el token del túnel (para saber que está puesto)
//    CLOUDFLARE_HOSTNAME  → hostname público, para mostrarlo y para CORS
//    PUBLIC_MENU_URL      → URL del menú que usan los QR (Firebase)
function escribirAjustesTunel(rutas, opciones) {
    fs.mkdirSync(rutas.dirDatos, { recursive: true });
    const existente = fs.existsSync(rutas.archivoEnv) ? fs.readFileSync(rutas.archivoEnv, 'utf8') : '';

    const contenido = upsertEnv(existente, {
        CLOUDFLARE_TOKEN: opciones.tokenTunel || undefined,
        CLOUDFLARE_HOSTNAME: opciones.hostTunel || undefined,
        PUBLIC_MENU_URL: opciones.menuPublico || undefined,
        CORS_ORIGINS: opciones.corsExtra || undefined,
    });
    fs.writeFileSync(rutas.archivoEnv, contenido, 'utf8');
    return rutas.archivoEnv;
}

function modoTunel(opciones, rutas) {
    if (!opciones.tokenTunel) {
        console.error('\n✗ Falta el TOKEN del túnel.\n' +
            '   Sácalo del panel de Cloudflare:  Zero Trust → Networks → Tunnels →\n' +
            '   tu túnel → «Install connector» (Windows) y copia el token.\n\n' +
            '   ibizi-runner.exe --tunel <TOKEN> --menu-publico https://<sitio>.web.app');
        return 1;
    }

    const exe = tunel.buscarCloudflared({ dirInstalacion: rutas.dirInstalacion, binDir: rutas.dirBin });
    if (!exe) {
        console.error('\n✗ No se encontró cloudflared.exe.\n' +
            '   Descárgalo (cloudflared-windows-amd64.exe) y cópialo como\n' +
            `   ${path.join(rutas.dirBin, 'cloudflared.exe')}\n` +
            '   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
        return 1;
    }

    // La configuración primero: si el token está mal, al menos queda escrito
    // para revisarlo sin repetir el comando.
    escribirAjustesTunel(rutas, opciones);

    const r = tunel.instalarServicio({ token: opciones.tokenTunel, cloudflared: exe, log: opciones.log });
    if (opciones.detallado || !r.ok) console.log(`${r.ok ? '✓' : '✗'} Túnel: ${r.mensaje}`);
    if (!r.ok) return 1;

    if (opciones.detallado) {
        const host = opciones.hostTunel || '<tu-dominio-del-túnel>';
        console.log(`   cloudflared: ${exe}${tunel.version(exe) ? ` (v${tunel.version(exe)})` : ''}`);
        console.log(`   API pública:  https://${host}/api/v1/health`);
        console.log(`   Menú público:  ${opciones.menuPublico || '(los QR siguen usando la IP local)'}`);
        console.log('\n   Comprueba desde cualquier navegador que la API responde:');
        console.log(`     https://${host}/api/v1/health`);
        console.log('\n   Si usas un dominio propio para el menú, añádelo también a CORS:');
        console.log('     ibizi-runner.exe --tunel-estado           (ver qué falta)');
    }
    return 0;
}

function modoTunelEstado(opciones, rutas) {
    const exe = tunel.buscarCloudflared({ dirInstalacion: rutas.dirInstalacion, binDir: rutas.dirBin });
    const estado = tunel.servicioEstado();
    const env = parseEnv(fs.existsSync(rutas.archivoEnv) ? fs.readFileSync(rutas.archivoEnv, 'utf8') : '');

    console.log('\n🔎 Estado del menú público (Firebase + Cloudflare Tunnel)');
    console.log(`   cloudflared        ${exe ? `${exe}${tunel.version(exe) ? ` (v${tunel.version(exe)})` : ''}` : 'NO INSTALADO'}`);
    console.log(`   servicio Windows   ${estado.detalle}`);
    console.log(`   token configurado  ${env.CLOUDFLARE_TOKEN ? 'sí' : 'no'}`);
    console.log(`   hostname del túnel ${env.CLOUDFLARE_HOSTNAME || '(sin definir)'}`);
    console.log(`   URL del menú (QR)  ${env.PUBLIC_MENU_URL || '(vacía: los QR usan la IP local)'}`);
    console.log(`   CORS extra         ${env.CORS_ORIGINS || '(ninguno)'}`);
    if (!env.PUBLIC_MENU_URL) {
        console.log('\n   Para que los QR apunten al menú de Firebase:');
        console.log('     ibizi-runner.exe --setup --menu-publico https://<sitio>.web.app');
    }
    return estado.instalado ? 0 : 1;
}

function modoTunelQuitar(opciones, rutas) {
    const r = tunel.quitarServicio({
        cloudflared: tunel.buscarCloudflared({ dirInstalacion: rutas.dirInstalacion, binDir: rutas.dirBin }),
        log: opciones.log,
    });
    if (opciones.detallado) {
        console.log(`${r.ok ? '✓' : '✗'} ${r.mensaje}`);
        console.log('· El .env conserva el token por si quieres volver a activarlo.');
    }
    return r.ok ? 0 : 1;
}

// Túnel temporal SIN token, para probar el menú publicado antes de tener el
// túnel con nombre. Imprime la URL aleatoria `*.trycloudflare.com`.
function modoTunelRapido(opciones, rutas) {
    const r = tunel.iniciarTunelRapido({ puerto: opciones.puerto, log: opciones.log });
    if (!r.ok) {
        console.error(`\n✗ ${r.mensaje}`);
        return 1;
    }
    if (opciones.detallado) {
        console.log('\n▶ Túnel temporal abierto. Espera la URL pública (Ctrl+C para cortarlo).');
        console.log('   Copia esa URL en web-qr-client/public/config.js (apiUrl) y publica');
        console.log('   el menú en Firebase:  firebase deploy --only hosting');
    }
    return 0;
}

// ─── Credencial de escritura del menú público ───────────────
// El fallo más silencioso de todo el sistema: las reglas de Firestore
// exigen `request.auth != null`, y si el servidor no tiene cuenta escribe
// anónimo, recibe «Missing or insufficient permissions» en CADA precio y el
// menú del cliente se queda con los precios viejos mientras la tablet dice
// «guardado» (es justo lo que muestra la tarjeta «Menú público» de
// Configuración, con los reintentos subiendo).
//
// `asegurarCredencialSync` resuelve la causa: crea la cuenta de servicio del
// menú (sync@ibiza-menu.local) con una clave aleatoria y la guarda en el
// .env del cliente, así que sobrevive a las actualizaciones del instalador.
// Si ya hay credencial, sólo la verifica con un login real.
async function asegurarCredencialSync(opciones, rutas, { crear = true, silencioso = false } = {}) {
    process.env.IBIZI_DATA_DIR = rutas.dirDatos;
    const credencialMenu = require('../src/services/credencialMenu');
    const antes = credencialMenu.estadoCredencial();

    let r;
    try {
        r = await credencialMenu.asegurar({
            crear,
            email: opciones.syncEmail || undefined,
            password: opciones.syncPassword || undefined,
        });
    } catch (e) {
        // Nunca puede tumbar al llamador: publicar el menú sigue siendo
        // posible (o al menos intentarlo) aunque esto falle.
        r = { ok: false, motivo: 'error', mensaje: formatearError(e) };
    }

    if (!silencioso || !r.ok) {
        if (r.ok) {
            console.log(r.creada
                ? `  ✓ Cuenta de escritura del menú creada y guardada (${r.email})`
                : `  ✓ Credencial del menú: ${credencialMenu.explicar(r)}`);
        } else if (opciones.detallado || !silencioso) {
            console.log(`  ⚠️  Credencial del menú: ${credencialMenu.explicar(r)}`);
        }
    }
    return { ...r, antes };
}

// ─── Conectar el servidor con el menú público ─────────────────
// Modo suelto (--sync-credencial / --conectar-menu): consigue la cuenta y
// comprueba con una escritura real que Firestore la acepta. Es el arreglo
// de un toque para un servidor que quedó publicando anónimamente.
async function modoSyncCredencial(opciones, rutas) {
    process.env.IBIZI_DATA_DIR = rutas.dirDatos;

    console.log('\n▶ Conectando este servidor con el menú público (Cloud Firestore)…');

    const firestoreSync = require('../src/services/firestoreSync');
    const estado = firestoreSync.estadoSync();
    const credencialMenu = require('../src/services/credencialMenu');
    console.log(`  proyecto: ${estado.proyecto || '(sin configurar)'} · cuenta: ${credencialMenu.estadoCredencial().email || 'ninguna'}`);

    if (!firestoreSync.habilitado()) {
        console.error('✗ La publicación en Firestore está desactivada.');
        console.error('  Revisa FIRESTORE_SYNC, FIRESTORE_PROJECT_ID y FIREBASE_API_KEY en el .env.');
        return 1;
    }

    const r = await asegurarCredencialSync(opciones, rutas, { crear: true });
    if (!r.ok) {
        console.error(`✗ ${credencialMenu.explicar(r)}`);
        console.error(`  Archivo de configuración: ${rutas.archivoEnv}`);
        return 1;
    }

    // La prueba de verdad: escribir un documento de diagnóstico y borrarlo.
    const prueba = await firestoreSync.probarSync();
    if (!prueba.ok) {
        console.error(`✗ Firestore sigue rechazando la escritura: ${prueba.motivo}`);
        console.error('  Revisa las reglas del proyecto (web-qr-client/firestore.rules):');
        console.error('  deben permitir escribir a `request.auth != null`.');
        return 1;
    }

    console.log('✓ Firestore acepta la escritura del servidor.');
    console.log('  Los cambios de la tablet ya se publican solos; el menú del cliente');
    console.log('  se pondrá al día solo al reiniciar el servicio (o ahora con');
    console.log('  «Publicar precios ahora» en la tablet).');
    return 0;
}

// ─── Publicar el catálogo local en Cloud Firestore ───────────────────
// El backend publica cada cambio al vuelo (services/firestoreSync.js);
// este modo es para la PRIMERA vez (Firestore vacío) y para recuperarse de
// unos días sin internet, subiendo el catálogo completo de una vez y
// borrando del menú público lo que ya no existe en la base local.
async function modoPublicarMenu(opciones, rutas) {
    // Igual que el servidor: el backend resuelve TODAS sus carpetas con
    // IBIZI_DATA_DIR, así que hay que fijarlo ANTES de cargarlo (si no,
    // publicaría la base de datos equivocada).
    process.env.IBIZI_DATA_DIR = rutas.dirDatos;

    const firestoreSync = require('../src/services/firestoreSync');
    const estado = firestoreSync.estadoSync();

    if (opciones.detallado) {
        console.log('\n▶ Publicando el menú del cliente en Cloud Firestore…');
        console.log(`  proyecto: ${estado.proyecto || '(sin configurar)'} · credencial: ${estado.credencial}`);
    }

    if (!firestoreSync.habilitado()) {
        console.error('✗ La publicación en Firestore está desactivada.');
        console.error('  Revisa FIRESTORE_PROJECT_ID, FIREBASE_API_KEY y FIRESTORE_SYNC en el .env.');
        return 1;
    }

    // Sin credencial, la publicación falla entera (403): se consigue aquí
    // mismo, que es lo que convierte «Publicar precios ahora» en el botón de
    // rescate y no en un mensaje de error más.
    await asegurarCredencialSync(opciones, rutas, { crear: !opciones.sinSync });

    // Antes de subir todo el catálogo, comprobar que las reglas de Firestore
    // dejen escribir: si no, el error aparecería a mitad de la publicación.
    const prueba = await firestoreSync.probarSync();
    if (!prueba.ok) {
        console.error(`✗ Firestore rechazó la escritura: ${prueba.motivo}`);
        console.error('  Si las reglas exigen autenticación, define FIRESTORE_SYNC_EMAIL y');
        console.error('  FIRESTORE_SYNC_PASSWORD, o ejecuta  ibizi-runner.exe --sync-credencial');
        console.error('  (ver web-qr-client/firestore.rules).');
        return 1;
    }

    try {
        const r = await firestoreSync.publicarMenuLocal();
        console.log(`✓ Menú publicado en Firestore: ${r.productos} productos, ${r.categorias} categorías (${r.operaciones} operaciones).`);
        return 0;
    } catch (e) {
        console.error(`✗ No se pudo publicar el menú: ${e.message}`);
        return 1;
    }
}

// ─── Publicar las fotos locales en Cloud Storage ────────────────────
// El backend sube cada foto al momento de cargarla desde la tablet
// (services/imagenesCloud.js); este modo es para las que YA estaban en el
// servidor antes de configurar la nube, y para recuperarse de unos días sin
// internet. Deja en cada producto la URL pública que ve el menú del cliente.
async function modoPublicarImagenes(opciones, rutas) {
    process.env.IBIZI_DATA_DIR = rutas.dirDatos;

    const imagenesCloud = require('../src/services/imagenesCloud');
    const estado = imagenesCloud.estadoFotos();

    if (opciones.detallado) {
        console.log('\n▶ Publicando las fotos del menú en Cloud Storage…');
        console.log(`  bucket: ${estado.bucket || '(sin configurar)'} · credencial: ${estado.credencial}`);
    }

    if (!imagenesCloud.habilitado()) {
        console.error('✗ Cloud Storage está desactivado (FIREBASE_STORAGE=off) y es lo normal:');
        console.error('  Storage exige el plan Blaze de Firebase y el bucket todavía no existe.');
        console.error('  Las fotos del menú viajan DENTRO del sitio publicado; se preparan en la');
        console.error('  computadora de desarrollo con:  npm run publicar:menu');
        console.error('  Para activar Storage: consola → Compilación → Storage → Comenzar,');
        console.error('  reglas (web-qr-client/storage.rules) y FIREBASE_STORAGE=on en el .env.');
        return 1;
    }

    // Antes de recorrer todo el catálogo, comprobar que las reglas de
    // Storage dejen escribir: si no, fallarían las fotos una por una.
    const prueba = await imagenesCloud.probarSubida();
    if (!prueba.ok) {
        console.error(`✗ Storage rechazó la subida: ${prueba.motivo}`);
        console.error('  Revisa FIREBASE_STORAGE_BUCKET y las reglas de Storage');
        console.error('  (web-qr-client/storage.rules). Con reglas que exigen autenticación,');
        console.error('  el servidor necesita FIRESTORE_SYNC_EMAIL/_PASSWORD.');
        return 1;
    }
    if (opciones.detallado) console.log(`  ✓ ${prueba.mensaje}`);

    try {
        const r = await imagenesCloud.publicarPendientes();
        if (!r.total) {
            console.log('✓ Todas las fotos ya estaban publicadas.');
            return 0;
        }
        console.log(`✓ Fotos publicadas: ${r.publicadas}/${r.total}` + (r.fallidas ? ` (${r.fallidas} fallaron)` : ''));
        for (const e of r.errores) console.warn(`   · ${e}`);
        return r.fallidas ? 1 : 0;
    } catch (e) {
        console.error(`✗ No se pudieron publicar las fotos: ${e.message}`);
        return 1;
    }
}

// ─── El servidor en sí: API + tablet + menú QR en un único proceso ────
function modoServidor(opciones, rutas) {
    // El backend (config/env.js) resuelve TODAS sus carpetas escribibles con
    // IBIZI_DATA_DIR: hay que fijarla ANTES de cargarlo para que la base de
    // datos, el .env y los logs apunten siempre al mismo sitio (si no, un
    // --dir-datos se respetaría en los logs pero no en la BD).
    process.env.IBIZI_DATA_DIR = rutas.dirDatos;

    // 1) API del backend, EN ESTE PROCESO (antes era ibizi-backend.exe, con
    //    su propio servicio winsw y su propio modo de fallo).
    const { iniciar } = require('../src/app');
    const backend = iniciar({ puerto: opciones.puerto, host: HOST });

    // 1-bis) Fotos pendientes: las que quedaron sólo en el servidor local
    //        (de antes de configurar la nube) se publican SOLAS al arrancar,
    //        sin que nadie tenga que ejecutar nada. Las nuevas ya se suben al
    //        cargarlas desde la tablet. Sólo hay red si quedaba algo suelto.
    const imagenesCloud = require('../src/services/imagenesCloud');
    if (imagenesCloud.habilitado()) {
        const tarea = setTimeout(async () => {
            try {
                const r = await imagenesCloud.publicarPendientes();
                if (r.total && opciones.detallado) {
                    console.log(`🖼️  Fotos publicadas en el menú del cliente: ${r.publicadas}/${r.total}`
                        + (r.fallidas ? ` (${r.fallidas} fallaron, ver logs)` : ''));
                }
            } catch (e) {
                if (opciones.log) opciones.log.escribir(`✗ publicar fotos: ${e.message}`);
                else console.error(`✗ publicar fotos: ${e.message}`);
            }
        }, 15000);
        tarea.unref?.();
    }

    // 2) Interfaz de la tablet (POS web) y menú QR del cliente: DOS carpetas
    //    estáticas distintas, cada una en su puerto, en este mismo proceso.
    const tablet = iniciarServidorEstatico({
        directorio: rutas.dirTablet,
        puerto: opciones.puertoTablet,
        host: HOST,
        nombre: 'Interfaz de la tablet (POS)',
    });
    const qr = iniciarServidorEstatico({
        directorio: rutas.dirQr,
        puerto: opciones.puertoQr,
        host: HOST,
        nombre: 'Menú QR del cliente',
    });

    // Un puerto ocupado (típicamente una instalación anterior con los dos
    // servicios) daría Error 1067 sin dejar rastro: se registra con nombre y
    // apellidos en logs\error.log.
    const avisar = (quien) => (e) => {
        const detalle =
            `✗ ${quien} no pudo abrir su puerto (${e.code}): ${e.message}\n` +
            '  Suele ser otra instancia del sistema (o los servicios antiguos) ya en marcha.\n' +
            `  Comprueba con:  netstat -ano | findstr "${opciones.puerto} ${opciones.puertoTablet} ${opciones.puertoQr}"`;
        if (opciones.log) opciones.log.escribir(detalle);
        else console.error(detalle);
    };
    backend.on('error', avisar('la API del backend'));
    tablet.on('error', avisar('la interfaz de la tablet'));
    qr.on('error', avisar('el menú QR'));

    // 3) Firewall: sin esto las tablets no ven el servidor. Se asegura en
    //    CADA arranque (también como servicio, que va con --silent): así la
    //    regla vuelve sola si alguien la borra o cambia el rango de puertos.
    if (!opciones.sinFirewall) {
        const fw = asegurarFirewall({ puertos: puertosSistema(opciones), log: opciones.log });
        if (opciones.detallado) {
            console.log(`🔥 Firewall: ${fw.ok ? fw.mensaje : 'no se pudo abrir (ver logs\\error.log)'}`);
        }
    }

    // 4) La interfaz local en la laptop, en el navegador predeterminado.
    //    Es la MISMA interfaz que ve la tablet (POS web en 8090), así que
    //    el dueño trabaja desde la laptop igual que desde el tablet.
    //    Sólo cuando lo lanza una persona: el servicio va con --silent.
    const url = `http://localhost:${opciones.puertoTablet}/`;
    if (!opciones.sinNavegador && opciones.detallado) {
        tablet.once('listening', () => {
            console.log(`\n🌐 Abriendo la interfaz local: ${url}`);
            abrirNavegador(url);
        });
    }

    if (opciones.detallado) {
        console.log('\n✅ Servidor IBIZA en marcha (un solo proceso).');
        console.log(`   Datos:          ${rutas.dirDatos}`);
        console.log(`   Interfaz local: ${url}`);
        console.log(`   Menú QR:        http://localhost:${opciones.puertoQr}/`);
        console.log(`   API:            http://localhost:${opciones.puerto}/health`);
        console.log(`   En la red:      http://<IP-de-la-laptop>:${opciones.puertoTablet}/  (tablet)`);
        console.log(`                   http://<IP-de-la-laptop>:${opciones.puertoQr}/  (menú QR)`);
        // Si hay menú público (Firebase) o túnel, se dice aquí: es lo primero
        // que se quiere saber al diagnosticar «el QR no abre en la calle».
        const envCliente = (() => {
            try {
                return parseEnv(fs.readFileSync(rutas.archivoEnv, 'utf8'));
            } catch {
                return {};
            }
        })();
        if (envCliente.PUBLIC_MENU_URL) {
            console.log(`   Menú público:   ${envCliente.PUBLIC_MENU_URL}  (QR de las mesas)`);
        }
        if (envCliente.CLOUDFLARE_TOKEN) {
            const t = tunel.servicioEstado();
            console.log(`   Túnel Cloudflare: ${t.detalle}${envCliente.CLOUDFLARE_HOSTNAME ? ` · https://${envCliente.CLOUDFLARE_HOSTNAME}` : ''}`);
        }
        console.log('   Cierra esta ventana (o Ctrl+C) para detenerlo.');
    }
    return 0;
}

// Sólo el menú QR: diagnóstico (no lo usa ningún servicio).
function modoQr(opciones, rutas) {
    iniciarServidorQr({
        directorio: rutas.dirQr,
        puerto: opciones.puertoQr,
        host: HOST,
    });
    return 0;
}

// ─── Entrada ─────────────────────────────────────────────────
function principal(opciones) {
    if (opciones.modo === 'server' || opciones.modo === 'qr') {
        // Windows siempre: estos modos no tocan el SCM de Windows.
    } else if (process.platform !== 'win32') {
        throw new Error('La instalación del servidor IBIZA solo aplica a Windows.');
    }

    const rutas = calcularRutas(opciones);

    switch (opciones.modo) {
        case 'server': return modoServidor(opciones, rutas);
        case 'qr': return modoQr(opciones, rutas);
        case 'stop': return modoDetener(opciones, rutas);
        case 'uninstall': return modoDesinstalar(opciones, rutas);
        case 'tunel': return modoTunel(opciones, rutas);
        case 'tunel-estado': return modoTunelEstado(opciones, rutas);
        case 'tunel-quitar': return modoTunelQuitar(opciones, rutas);
        case 'tunel-rapido': return modoTunelRapido(opciones, rutas);
        case 'publicar-menu': return modoPublicarMenu(opciones, rutas);
        case 'publicar-imagenes': return modoPublicarImagenes(opciones, rutas);
        case 'sync-credencial': return modoSyncCredencial(opciones, rutas);
        default: return modoSetup(opciones, rutas);
    }
}

if (require.main === module) {
    let opciones;
    try {
        opciones = parsearArgs(process.argv.slice(2));
    } catch (e) {
        console.error(`✗ ${e.message}`);
        process.exit(1);
    }

    if (opciones.ayuda) {
        ayuda();
        process.exit(0);
    }

    // Log de errores + manejadores globales ANTES de arrancar nada: así una
    // caída durante el arranque (BD, addon nativo, puerto ocupado) deja
    // traza en %PROGRAMDATA%\IbiziServer\logs\error.log.
    const { dirDatos } = calcularRutas(opciones);
    opciones.log = configurarManejadoresGlobales(dirDatos);

    try {
        const fallos = principal(opciones);

        // El modo servidor NO se cierra: los listeners mantienen vivo el
        // proceso. Tampoco el túnel rápido, que vive mientras dure el
        // proceso de cloudflared. El resto son tareas puntuales.
        const modosVivos = ['server', 'tunel-rapido'];

        // Los modos que hablan por red (--publicar-menu) devuelven una
        // promesa: hay que esperarla antes de cerrar el proceso, o la
        // publicación se cortaría a medias.
        if (fallos && typeof fallos.then === 'function') {
            fallos.then(
                (codigo) => process.exit(codigo ? 2 : 0),
                (e) => {
                    opciones.log.escribir(`✗ ${opciones.modo}: ${formatearError(e)}`);
                    console.error(`✗ ${e.message}`);
                    process.exit(1);
                }
            );
        } else if (!modosVivos.includes(opciones.modo)) {
            process.exit(fallos ? 2 : 0);
        }
    } catch (e) {
        opciones.log.escribir(`✗ arranque (${opciones.modo}): ${formatearError(e)}`);
        console.error(`✗ ${e.message}`);
        process.exit(1);
    }
}

module.exports = {
    SERVICIOS_HEREDADOS,
    NOMBRE_SERVICIO,
    parsearArgs,
    calcularRutas,
    escribirConfiguracion,
    definicionServicio,
    modoSyncCredencial,
    asegurarCredencialSync,
};
