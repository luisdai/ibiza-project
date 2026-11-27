// ============================================================
//  services/impresoraUsbService.js — impresión ESC/POS por USB
//
//  Imprime en una impresora térmica **conectada por USB a la
//  computadora** donde corre el servidor (Windows). Es el camino
//  paralelo al de la tablet por Bluetooth: los mismos bytes ESC/POS
//  que la tablet armaría para su impresora se mandan aquí en base64 y
//  esta computadora los escribe en el puerto de la impresora, sin
//  pasar por el driver (datatype RAW), así que no importa qué driver
//  tenga instalado Windows.
//
//  Piezas:
//    · listarImpresoras()  → colas de impresión de Windows (PowerShell
//                            Get-Printer, con respaldo por wmic)
//    · imprimirRaw()       → escribe los bytes en la impresora
//    · dispositivosSinCola()→ dispositivo USB de impresión conectado
//                            pero SIN cola instalada (lo más común:
//                            se enchufó y Windows no lo reconoció)
//
//  Los bytes viajan en un archivo temporal (un ticket con logo pasa
//  fácilmente de los límites de una línea de comandos) y el trabajo se
//  manda con winspool.drv desde un script de PowerShell, porque en
//  Windows lo que habla con el spooler es eso. Nada de dependencias
//  nativas: `node-thermal-printer` sólo sabe de red/serial.
//
//  ⚠️ Si el servicio «Cola de impresión» (Print Spooler) está detenido,
//  Windows no acepta ningún trabajo. El mensaje de error lo dice con
//  esas palabras en vez de un fallo críptico.
// ============================================================
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const env = require('../config/env');

// Esta pieza sólo existe en Windows: en Linux/macOS el servidor lo dice
// y la tablet sigue con Bluetooth o con la Impresora Virtual.
const SOPORTADO = process.platform === 'win32';
const TIMEOUT_MS = 25000;

// ─── PowerShell ──────────────────────────────────────────────
// Se ejecuta powershell.exe (5.1, presente en todo Windows) con el
// script en un archivo temporal: `-Command` con scripts largos se rompe
// con las comillas.
function ejecutarPowerShell(archivoScript, args, timeout = TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', archivoScript, ...args],
            { timeout, windowsHide: true, maxBuffer: 1024 * 1024 },
            (error, stdout, stderr) => {
                if (error) {
                    const detalle = String(stderr || error.message || '').trim();
                    return reject(new Error(detalle || error.message));
                }
                return resolve({ stdout, stderr });
            }
        );
    });
}

function archivoTemporal(extension) {
    return path.join(os.tmpdir(), `ibizi-usb-${crypto.randomBytes(6).toString('hex')}${extension}`);
}

function borrarQuieto(archivo) {
    try { fs.unlinkSync(archivo); } catch { /* ya no está */ }
}

// ─── Script: listar las impresoras de esta computadora ───────
// Nombres con los que se presentan las térmicas en el Administrador de
// dispositivos. El filtro tiene que ser ESTRECHO: «Dispositivo compuesto
// USB» contiene «pos» y un hub cualquiera no es una impresora, así que no
// sirve buscar «pos» suelto. Vive aquí (y no dentro del script) para
// poder probarlo en Node, que no puede evaluar un `-match` de PowerShell.
const PATRON_DISPOSITIVO_IMPRESORA =
    /thermal|receipt|ticket|printer|impresora|printing|pos-\d|xp-?\d|\d{2,3}\s?mm|rongta|xprinter|goojprt/i;

// Escribe el resultado en `$Salida` como JSON UTF-8 SIN BOM (JSON.parse
// se atraganta con el BOM que pone PowerShell por defecto).
const SCRIPT_LISTAR = `
param([Parameter(Mandatory = $true)][string]$Salida)
$ErrorActionPreference = 'SilentlyContinue'
$impresoras = @()
$dispositivos = @()

# Con la cola de impresión detenida Windows no lista NADA y parece que no
# hubiera impresoras: se pregunta aparte para poder explicarlo.
$spooler = 'desconocido'
try { $spooler = "$((Get-Service -Name Spooler).Status)" } catch { $spooler = 'desconocido' }

try {
    $impresoras = @(Get-Printer | Select-Object Name, DriverName, PortName, PrinterStatus)
} catch {
    $impresoras = @()
}

if ($impresoras.Count -eq 0) {
    # Respaldo para equipos viejos donde Get-Printer no está disponible.
    $filas = @(Get-WmiObject -Class Win32_Printer | Select-Object Name, DriverName, PortName, PrinterStatus)
    $impresoras = @($filas | ForEach-Object { $_ })
}

# Dispositivos USB de impresión conectados aunque Windows no les haya
# creado cola (el caso típico: se enchufó la impresora y nada más). El
# patrón viene de PATRON_DISPOSITIVO_IMPRESORA (probado en Node).
try {
    $dispositivos = @(
        Get-PnpDevice -Class USB,USBPRINT -Status OK |
            Where-Object { $_.FriendlyName -match '(?i)${PATRON_DISPOSITIVO_IMPRESORA.source}' } |
            Select-Object -ExpandProperty FriendlyName
    )
} catch {
    $dispositivos = @()
}

$datos = @{
    spooler      = $spooler
    impresoras   = @($impresoras | ForEach-Object {
        @{
            nombre = $_.Name
            driver = $_.DriverName
            puerto = $_.PortName
            estado = "$($_.PrinterStatus)"
        }
    })
    dispositivos = @($dispositivos)
}

[System.IO.File]::WriteAllText($Salida, (ConvertTo-Json -InputObject $datos -Depth 4 -Compress), (New-Object System.Text.UTF8Encoding($false)))
`;

// ─── Script: mandar bytes CRUDOS a una impresora ─────────────
// winspool.drv con datatype RAW: los bytes llegan al puerto tal cual
// salen (comandos ESC/POS), sin que el driver los reinterprete.
const SCRIPT_IMPRIMIR = `
param(
    [Parameter(Mandatory = $true)][string]$Impresora,
    [Parameter(Mandatory = $true)][string]$Archivo,
    [Parameter(Mandatory = $true)][string]$Salida
)
$ErrorActionPreference = 'Stop'

$definicion = @'
using System;
using System.Runtime.InteropServices;

public class IbiziRawPrinter
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DOCINFOW
    {
        [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
    }

    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
    public static extern bool OpenPrinter(string nombre, out IntPtr manejador, IntPtr predeterminado);

    [DllImport("winspool.drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool ClosePrinter(IntPtr manejador);

    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
    public static extern bool StartDocPrinter(IntPtr manejador, int nivel, ref DOCINFOW info);

    [DllImport("winspool.drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool EndDocPrinter(IntPtr manejador);

    [DllImport("winspool.drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool StartPagePrinter(IntPtr manejador);

    [DllImport("winspool.drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool EndPagePrinter(IntPtr manejador);

    [DllImport("winspool.drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool WritePrinter(IntPtr manejador, IntPtr datos, int cantidad, out int escritos);

    private static string UltimoError()
    {
        return new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()).Message;
    }

    public static string Enviar(string nombre, byte[] bytes)
    {
        IntPtr manejador;
        if (!OpenPrinter(nombre, out manejador, IntPtr.Zero))
            // El motivo real va dentro: con la cola de impresión detenida
            // Windows dice «no encuentra la impresora», que manda a buscar
            // el problema al lado equivocado. motivoLegible() traduce este
            // texto al aviso accionable.
            return "Windows no encuentra la impresora '" + nombre + "' en esta computadora: " + UltimoError();

        DOCINFOW info = new DOCINFOW();
        info.pDocName = "Ibizi";
        info.pDataType = "RAW";
        if (!StartDocPrinter(manejador, 1, ref info))
        {
            string error = UltimoError();
            ClosePrinter(manejador);
            return "Windows no aceptó el trabajo de impresión: " + error;
        }

        StartPagePrinter(manejador);
        IntPtr copia = Marshal.AllocCoTaskMem(bytes.Length);
        Marshal.Copy(bytes, 0, copia, bytes.Length);
        int escritos;
        bool ok = WritePrinter(manejador, copia, bytes.Length, out escritos);
        Marshal.FreeCoTaskMem(copia);
        EndPagePrinter(manejador);
        EndDocPrinter(manejador);
        ClosePrinter(manejador);

        if (!ok) return "La impresora no recibió los datos: " + UltimoError();
        if (escritos != bytes.Length) return "Se enviaron " + escritos + " de " + bytes.Length + " bytes.";
        return "";
    }
}
'@

try {
    Add-Type -TypeDefinition $definicion -Language CSharp
    $bytes = [System.IO.File]::ReadAllBytes($Archivo)
    $resultado = [IbiziRawPrinter]::Enviar($Impresora, $bytes)
} catch {
    $resultado = $_.Exception.Message
}

[System.IO.File]::WriteAllText($Salida, "$resultado", (New-Object System.Text.UTF8Encoding($false)))
`;

// ─── Interpretación de lo que devuelve Windows ───────────────
// Un puerto USB de verdad: USB001, DOT4_001 (impresoras HP/Microsoft),
// LPT1 (adaptador) o COM3 (térmicas que se instalan como puerto serie).
function esPuertoUsb(puerto) {
    return /^(USB|DOT4|LPT|COM)/i.test(String(puerto ?? '').trim());
}

// `ConvertTo-Json` devuelve un OBJETO cuando hay una sola impresora y un
// ARRAY cuando hay varias: las dos formas se leen igual.
function normalizarLista(valor) {
    if (!valor) return [];
    return Array.isArray(valor) ? valor : [valor];
}

function normalizarImpresora(bruta) {
    return {
        nombre: String(bruta?.nombre ?? '').trim(),
        driver: String(bruta?.driver ?? '').trim() || null,
        puerto: String(bruta?.puerto ?? '').trim() || null,
        estado: String(bruta?.estado ?? '').trim() || null,
        usb: esPuertoUsb(bruta?.puerto),
    };
}

// Quita duplicados (respaldo y principal pueden coincidir) y deja las USB
// arriba: son las que este camino puede imprimir. El nombre se compara sin
// espacios: Windows devuelve el mismo nombre con sangría según la consulta.
function ordenarImpresoras(lista) {
    const vistas = new Set();
    const salida = [];
    for (const bruta of lista) {
        const impresora = { ...bruta, nombre: String(bruta?.nombre ?? '').trim() };
        if (!impresora.nombre) continue;
        const clave = impresora.nombre.toLowerCase();
        if (vistas.has(clave)) continue;
        vistas.add(clave);
        salida.push(impresora);
    }
    return salida.sort((a, b) => Number(b.usb) - Number(a.usb) || a.nombre.localeCompare(b.nombre));
}

// ─── Listar ─────────────────────────────────────────────────
// Nunca lanza: si Windows no responde, devuelve la lista vacía con el
// motivo escrito, porque esto lo llama la tablet cada vez que se abre
// Configuración.
async function listarImpresoras({ esperaMs = TIMEOUT_MS } = {}) {
    if (!SOPORTADO) {
        return {
            soportado: false,
            impresoras: [],
            dispositivosSinCola: [],
            motivo: 'La impresión por USB necesita que el servidor corra en Windows (esta computadora usa otro sistema).',
        };
    }

    const script = archivoTemporal('.ps1');
    const salida = archivoTemporal('.json');
    try {
        fs.writeFileSync(script, SCRIPT_LISTAR, 'utf8');
        await ejecutarPowerShell(script, ['-Salida', salida], esperaMs);
        const crudo = fs.readFileSync(salida, 'utf8').replace(/^\uFEFF/, '');
        const datos = JSON.parse(crudo || '{}');
        const impresoras = ordenarImpresoras(normalizarLista(datos.impresoras).map(normalizarImpresora));
        const dispositivosSinCola = normalizarLista(datos.dispositivos).map((d) => String(d).trim()).filter(Boolean);
        return {
            soportado: true,
            impresoras,
            dispositivosSinCola,
            motivo: motivoSinImpresoras({ impresoras, dispositivosSinCola, spooler: datos.spooler }),
        };
    } catch (error) {
        return {
            soportado: true,
            impresoras: [],
            dispositivosSinCola: [],
            motivo: motivoLegible(error),
        };
    } finally {
        borrarQuieto(script);
        borrarQuieto(salida);
    }
}

// El error de Windows más habitual y el único que de verdad confunde. Va
// en un solo sitio porque se dice en dos caminos (el fallo del spooler y la
// lista vacía) y los dos tienen que dar la misma instrucción.
const MENSAJE_SPOOLER =
    'El servicio «Cola de impresión» de Windows está detenido, así que Windows no acepta impresiones. ' +
    'Enciéndelo en Administración de servicios (services.msc) o con «Start-Service Spooler» en PowerShell como administrador.';
function motivoLegible(error) {
    const texto = String(error?.message ?? error ?? '');
    if (/cola de impresi|spooler|servicio de impresi/i.test(texto)) {
        return MENSAJE_SPOOLER;
    }
    if (/no se puede cargar el archivo|not recognized|cannot find|ENOENT/i.test(texto)) {
        return 'No se pudo ejecutar PowerShell en la computadora del servidor.';
    }
    return texto.trim() || 'Windows no devolvió la lista de impresoras.';
}

// Sin impresoras en la lista hay tres causas y se distinguen: la cola de
// impresión caída, una impresora USB conectada pero sin cola instalada, o
// simplemente ninguna impresora instalada. Sin esto la tablet mostraría
// una lista vacía sin explicación.
function motivoSinImpresoras({ impresoras = [], dispositivosSinCola = [], spooler = null } = {}) {
    if (impresoras.length) return null;

    if (spooler && !/^running$/i.test(String(spooler).trim())) {
        return MENSAJE_SPOOLER;
    }
    if (dispositivosSinCola.length) {
        return `Windows tiene conectado «${dispositivosSinCola[0]}», pero sin cola de impresión instalada. Instálala con el disco del fabricante (o como «Generic / Text Only» apuntando al puerto USB que le toque) y vuelve a buscar.`;
    }
    return 'Esta computadora no tiene ninguna impresora instalada. Conecta la impresora por USB e instala su driver (o «Generic / Text Only» en el puerto USB001) y vuelve a buscar.';
}

// ─── Imprimir ───────────────────────────────────────────────
// Recibe los bytes ESC/POS ya armados (los mismos que la tablet usa por
// Bluetooth) y los manda crudos a la impresora de esta computadora.
async function imprimirRaw({ impresora, bytes, esperaMs = TIMEOUT_MS } = {}) {
    const nombre = String(impresora ?? env.PRINTER_USB_NAME ?? '').trim();
    if (!nombre) {
        return { impreso: false, error: 'No se indicó qué impresora USB usar.', impresora: null };
    }
    if (!SOPORTADO) {
        return {
            impreso: false,
            impresora: nombre,
            error: 'La impresión por USB necesita que el servidor corra en Windows.',
        };
    }

    const datos = bytes instanceof Uint8Array ? Buffer.from(bytes) : Buffer.from(bytes ?? []);
    if (!datos.length) {
        return { impreso: false, impresora: nombre, error: 'El ticket llegó vacío: no hay nada que imprimir.' };
    }

    const script = archivoTemporal('.ps1');
    const archivo = archivoTemporal('.bin');
    const salida = archivoTemporal('.txt');
    try {
        fs.writeFileSync(script, SCRIPT_IMPRIMIR, 'utf8');
        fs.writeFileSync(archivo, datos);
        await ejecutarPowerShell(script, ['-Impresora', nombre, '-Archivo', archivo, '-Salida', salida], esperaMs);

        const resultado = fs.readFileSync(salida, 'utf8').replace(/^\uFEFF/, '').trim();
        if (resultado) {
            return { impreso: false, impresora: nombre, bytes: datos.length, error: motivoLegible(new Error(resultado)) };
        }
        return { impreso: true, impresora: nombre, bytes: datos.length, puerto: 'usb' };
    } catch (error) {
        return { impreso: false, impresora: nombre, bytes: datos.length, error: motivoLegible(error) };
    } finally {
        borrarQuieto(script);
        borrarQuieto(archivo);
        borrarQuieto(salida);
    }
}

// Ticket mínimo para probar el puerto sin depender de la tablet:
// inicializar, texto y corte (ESC @ … GS V).
function bytesPrueba(texto = 'IMPRESION USB DE PRUEBA - IBIZA') {
    const lineas = [
        '\x1B\x40',                    // init
        '\x1B\x61\x01',                // centrado
        `${texto}\n`,
        '\x1B\x61\x00',                // izquierda
        `Hora: ${new Date().toLocaleString('es-VE')}\n`,
        'Si lees esto, la impresora USB responde.\n',
        '\n\n\n',
        '\x1D\x56\x42\x00',            // corte
    ];
    return Buffer.from(lineas.join(''), 'latin1');
}

// Datos de la impresora por defecto (la del .env), para mostrarla como
// preseleccionada en la tablet.
function datosImpresora() {
    return { nombre: env.PRINTER_USB_NAME || null, soportado: SOPORTADO };
}

module.exports = {
    listarImpresoras,
    imprimirRaw,
    bytesPrueba,
    datosImpresora,
    soportado: SOPORTADO,
    __internos: {
        PATRON_DISPOSITIVO_IMPRESORA,
        esPuertoUsb,
        normalizarLista,
        normalizarImpresora,
        ordenarImpresoras,
        motivoLegible,
        motivoSinImpresoras,
        SCRIPT_LISTAR,
        SCRIPT_IMPRIMIR,
        setEjecutarPowerShell: (fn) => { ejecutarPowerShell = fn; },
    },
};
