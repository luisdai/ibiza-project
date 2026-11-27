; ============================================================
;  scripts/installer.iss — instalador de IBIZA Server (Inno Setup 6)
;
;  Genera `dist-installer\Instalador_IbiziServer.exe`: un único ejecutable
;  que instala TODO el servidor en la laptop del cliente. El cliente no
;  necesita Node, ni npm, ni instalar nada más: sólo doble clic.
;
;  Qué se instala en C:\Program Files\IbiziServer:
;    · ibizi-runner.exe    TODO el servidor compilado con pkg (SIN código JS
;                          visible): API en 4000 + POS tablet en 8090 + menú
;                          QR en 8092 en un ÚNICO proceso y un ÚNICO servicio
;    · native\*.node       addon nativo de SQLite (better-sqlite3)
;    · bin\winsw.exe       wrapper para registrar el servicio de Windows
;    · bin\cloudflared.exe (opcional) publica la API en internet para el menú
;                          de Firebase; se registra con:
;                          ibizi-runner.exe --tunel <TOKEN> --menu-publico <URL>
;    · web-tablet\         interfaz del POS (meseros/admin) ya compilada; la
;                          sirve el runner en 8090 (laptop y tablets)
;    · web-qr\             menú del cliente ya compilado (HTML/CSS/JS), 8092
;    · uploads\            fotos del catálogo (semilla del primer arranque)
;    · updates\            bundle OTA vigente (semilla del primer arranque)
;
;  Y al terminar de copiar los archivos ejecuta, con permisos de
;  Administrador y de forma invisible:
;    ibizi-runner.exe --setup --silent
;  que detecta la IP local, escribe la configuración del cliente en
;  %PROGRAMDATA%\IbiziServer\.env, retira los dos servicios de la
;  arquitectura anterior si existieran y registra IbiziService (API 4000 +
;  POS tablet 8090 + menú QR 8092, todos en 0.0.0.0). El firewall lo abre
;  el propio runner.
;
;  Compilar:
;    npm run build:installer            (desde la raíz, recomienda todo)
;    ISCC.exe scripts\installer.iss /DAppVersion=1.0.4
;
;  Para que el instalador lleve cloudflared.exe (menú público), deja el
;  binario en `dist-exe\cloudflared.exe` antes de compilar: build-installer
;  lo copia a payload\bin\.
;
;  Inno Setup 6.1+ es necesario en la laptop de DESARROLLO (el {autopf});
;  en la del cliente no hace falta nada.
; ============================================================

; ─── Parámetros que inyecta scripts/build-installer.js ───────
; (todos tienen valor por defecto para poder compilar a mano)
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef SalidaDir
  #define SalidaDir "..\dist-installer"
#endif
#ifndef PayloadDir
  #define PayloadDir "..\dist-installer\payload"
#endif

#define AppNombre    "IBIZA Server"
#define AppEditor    "IBIZA Restaurante"
#define AppExe       "ibizi-runner.exe"
; GUID fijo: es lo que permite que una versión nueva ACTUALICE la anterior
; en vez de instalarse en paralelo. No cambiarlo nunca.
; OJO: las llaves van DOBLADAS. En Inno Setup una «{» suelta abre una
; constante; escribiendo «{{» se imprime una llave literal, así que el
; AppId final (que es el que ve Windows) queda como {7F9B21C4-...}.
#define AppId        "{{7F9B21C4-5E3A-4D8B-9C1F-2A6E0B4D77A1}"

[Setup]
AppId={#AppId}
AppName={#AppNombre}
AppVersion={#AppVersion}
AppVerName={#AppNombre} {#AppVersion}
AppPublisher={#AppEditor}
DefaultDirName={autopf}\IbiziServer
DefaultGroupName={#AppNombre}
UninstallDisplayName={#AppNombre}
UninstallDisplayIcon={app}\{#AppExe}
; Los servicios y las reglas de firewall necesitan Administrador.
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
AllowNoIcons=yes
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
OutputDir={#SalidaDir}
OutputBaseFilename=Instalador_IbiziServer
; Nombre y descripción que se ven en "Aplicaciones instaladas".
VersionInfoVersion={#AppVersion}
VersionInfoCompany={#AppEditor}
VersionInfoDescription=Servidor local IBIZA (backend + menú QR)

[Languages]
; Si Spanish.isl no está instalado, comenta esta línea.
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
; No hay tarea de firewall: el runner abre la regla «Ibizi System»
; (TCP 4000,8090,8092) al configurarse y en cada arranque. Una sola
; fuente de verdad, y también funciona si se ejecuta el .exe a mano.
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"; GroupDescription: "Accesos directos:"; Flags: unchecked

[Files]
; ─── El servidor completo (un solo ejecutable) ───────────────
Source: "{#PayloadDir}\ibizi-runner.exe"; DestDir: "{app}"; Flags: ignoreversion

; ─── Addon nativo de SQLite (no puede ir dentro del .exe) ────
Source: "{#PayloadDir}\native\*"; DestDir: "{app}\native"; Flags: ignoreversion

; ─── winsw.exe: registra los servicios de Windows ────────────
Source: "{#PayloadDir}\bin\*"; DestDir: "{app}\bin"; Flags: ignoreversion

; ─── POS de la tablet ya compilado (se sirve en el puerto 8090) ─
; Es la MISMA interfaz que usa la APK de la tablet; en la laptop se abre
; en el navegador al arrancar el runner.
Source: "{#PayloadDir}\web-tablet\*"; DestDir: "{app}\web-tablet"; Flags: ignoreversion recursesubdirs createallsubdirs

; ─── Menú QR ya compilado (se sirve en el puerto 8092) ───────
Source: "{#PayloadDir}\web-qr\*"; DestDir: "{app}\web-qr"; Flags: ignoreversion recursesubdirs createallsubdirs

; ─── Semillas: se copian a %PROGRAMDATA% en el primer arranque ──
Source: "{#PayloadDir}\uploads\*"; DestDir: "{app}\uploads"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#PayloadDir}\updates\*"; DestDir: "{app}\updates"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{cm:UninstallProgram,{#AppNombre}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppNombre}"; Filename: "{app}\{#AppExe}"; Parameters: "--help"; Tasks: desktopicon

[Run]
; ─── Configuración + registro del servicio único ────────────
; Se ejecuta al final, como Administrador, oculto y esperando a que
; termine. El propio runner abre el firewall (regla «Ibizi System»).
Filename: "{app}\{#AppExe}"; Parameters: "--setup --silent"; \
  StatusMsg: "Configurando el servidor IBIZA (red, firewall y servicio de Windows)..."; \
  Flags: runhidden waituntilterminated

[UninstallRun]
; Antes de borrar los archivos hay que dar de baja el servicio (el runner
; también retira los dos servicios de la arquitectura anterior y la regla
; de firewall «Ibizi System»).
Filename: "{app}\{#AppExe}"; Parameters: "--uninstall --silent"; \
  Flags: runhidden waituntilterminated; RunOnceId: "QuitarServicios"

[Code]
// ------------------------------------------------------------
//  PrepareToInstall — se ejecuta ANTES de copiar los archivos.
//  Al actualizar sobre una instalación existente los .exe estarían en
//  uso y Windows no dejaría sobrescribirlos: primero se detienen los
//  servicios. `--stop` no borra nada, sólo los para.
// ------------------------------------------------------------
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Codigo: Integer;
begin
  if FileExists(ExpandConstant('{app}\ibizi-runner.exe')) then begin
    WizardForm.StatusLabel.Caption := 'Deteniendo los servicios anteriores...';
    Exec(ExpandConstant('{app}\ibizi-runner.exe'), '--stop --silent', '',
         SW_HIDE, ewWaitUntilTerminated, Codigo);
  end;
  Result := '';
end;

// ------------------------------------------------------------
//  CurStepChanged — justo después de copiar los archivos.
//  Comprueba en el registro que el servicio único quedó registrado.
//  Si no (antivirus, política del equipo, fallo de permisos), avisa en vez
//  de dar la instalación por buena sin serlo.
// ------------------------------------------------------------
procedure CurStepChanged(CurStep: TSetupStep);
var
  RutaRunner: String;
begin
  if CurStep <> ssPostInstall then Exit;

  if not RegKeyExists(HKLM, 'SYSTEM\CurrentControlSet\Services\IbiziService') then begin
    RutaRunner := ExpandConstant('{app}\ibizi-runner.exe');
    MsgBox('Los archivos se instalaron, pero no se pudo registrar el servicio de Windows.' + #13#10 +
           'El servidor no arrancará solo hasta resolverlo.' + #13#10 + #13#10 +
           'Abre una consola COMO ADMINISTRADOR y ejecuta:' + #13#10 +
           '"' + RutaRunner + '" --setup', mbError, MB_OK);
  end;
end;
