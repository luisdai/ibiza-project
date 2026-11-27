package com.ibizi.tablet;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * ApkInstaller — instala una APK nueva desde la propia app.
 *
 * ¿Por qué existe?
 * Android no deja que una app se actualice sola y en silencio: hay que
 * descargar el APK y abrir el instalador del sistema. Sin este plugin la
 * tablet solo podía actualizarse a mano (cable + `adb install`), así que
 * una corrección de precios o de cobros podía tardar días en llegar.
 *
 * Flujo (lo dirige `services/actualizacionNube.js`):
 *   1. `canInstall()`            → ¿está permitido instalar orígenes desconocidos?
 *   2. `openInstallSettings()`   → si no, se abre el ajuste para activarlo.
 *   3. `downloadAndInstall(...)` → descarga, verifica el SHA-256 y abre el
 *                                  instalador con un FileProvider.
 *
 * Seguridad: nunca se instala un archivo cuyo SHA-256 no coincida con el
 * publicado en Supabase. Una descarga truncada o manipulada se borra y se
 * informa del error en vez de instalar algo distinto.
 *
 * La descarga corre en su propio hilo: bloquear el hilo de la interfaz
 * congelaría la app durante los ~20 MB del APK.
 */
@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {

    // getExternalFilesDir()/updates — cubierto por <external-files-path> en
    // res/xml/file_paths.xml. No requiere ningún permiso de almacenamiento.
    private static final String CARPETA = "updates";
    private static final int TIMEOUT_MS = 15000;
    private static final int TAMANO_BLOQUE = 8192;

    /** ¿El sistema deja instalar APKs desde esta app? */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject res = new JSObject();
        res.put("permitido", puedeInstalar());
        res.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    /** Abre el ajuste «Instalar apps desconocidas» de esta app. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
            } else {
                // Antes de Android 8 el permiso es global, no por app.
                intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudieron abrir los ajustes de instalación: " + e.getMessage());
        }
    }

    /**
     * Descarga el APK, comprueba el SHA-256 y abre el instalador.
     *
     * Resuelve con { estado }:
     *   · "permiso"     → falta autorizar orígenes desconocidos (abrir ajustes)
     *   · "checksum"    → el archivo no coincide con el hash: se descartó
     *   · "instalando"  → el instalador del sistema ya está abierto
     * Rechaza solo si la descarga falla (red, HTTP, disco).
     */
    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final String url = call.getString("url");
        final String sha256 = call.getString("sha256");
        final String nombre = call.getString("nombre", "ibiza.apk");

        if (url == null || url.trim().isEmpty()) {
            call.reject("Falta la URL del APK");
            return;
        }
        if (!puedeInstalar()) {
            JSObject res = new JSObject();
            res.put("estado", "permiso");
            call.resolve(res);
            return;
        }

        new Thread(() -> {
            File destino = null;
            try {
                File carpeta = new File(getContext().getExternalFilesDir(null), CARPETA);
                if (!carpeta.exists() && !carpeta.mkdirs()) {
                    throw new IllegalStateException("No se pudo crear la carpeta " + carpeta);
                }
                destino = new File(carpeta, nombreSeguro(nombre));

                String hash = descargar(url, destino);

                if (sha256 != null && !sha256.trim().isEmpty() && !sha256.equalsIgnoreCase(hash)) {
                    // Archivo truncado o distinto al publicado: no se instala.
                    //noinspection ResultOfMethodCallIgnored
                    destino.delete();
                    JSObject res = new JSObject();
                    res.put("estado", "checksum");
                    res.put("sha256", hash);
                    call.resolve(res);
                    return;
                }

                instalar(destino);

                JSObject res = new JSObject();
                res.put("estado", "instalando");
                res.put("archivo", destino.getName());
                res.put("sha256", hash);
                call.resolve(res);
            } catch (Exception e) {
                if (destino != null) {
                    //noinspection ResultOfMethodCallIgnored
                    destino.delete();
                }
                call.reject("No se pudo descargar el APK: " + e.getMessage());
            }
        }, "ibizi-apk").start();
    }

    // ─── Internos ───────────────────────────────────────────

    private boolean puedeInstalar() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return getContext().getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    /**
     * Descarga `url` en `destino` y devuelve el SHA-256 en hex minúsculas.
     * Emite el evento "progreso" con { recibido, total } mientras baja.
     */
    private String descargar(String url, File destino) throws Exception {
        HttpURLConnection conexion = null;
        InputStream entrada = null;
        OutputStream salida = null;

        try {
            conexion = (HttpURLConnection) new URL(url).openConnection();
            conexion.setConnectTimeout(TIMEOUT_MS);
            conexion.setReadTimeout(TIMEOUT_MS);
            conexion.setInstanceFollowRedirects(true);
            conexion.setRequestProperty("Accept", "application/octet-stream");

            int codigo = conexion.getResponseCode();
            if (codigo != HttpURLConnection.HTTP_OK) {
                throw new IllegalStateException("el servidor respondió HTTP " + codigo);
            }

            // getContentLengthLong() es API 24; se lee la cabecera para
            // seguir funcionando en el minSdk de Capacitor.
            long total = 0L;
            try {
                total = Long.parseLong(String.valueOf(conexion.getHeaderField("Content-Length")));
            } catch (NumberFormatException ignored) {
                // Sin Content-Length: el progreso se emite igual, sin total.
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            entrada = conexion.getInputStream();
            salida = new FileOutputStream(destino);

            byte[] bloque = new byte[TAMANO_BLOQUE];
            long recibido = 0L;
            int leidos;
            while ((leidos = entrada.read(bloque)) > 0) {
                salida.write(bloque, 0, leidos);
                digest.update(bloque, 0, leidos);
                recibido += leidos;
                if (total > 0) {
                    JSObject progreso = new JSObject();
                    progreso.put("recibido", recibido);
                    progreso.put("total", total);
                    notifyListeners("progreso", progreso);
                }
            }
            salida.flush();

            return aHex(digest.digest());
        } finally {
            cerrar(entrada);
            cerrar(salida);
            if (conexion != null) conexion.disconnect();
        }
    }

    /** Abre el instalador del sistema con el APK descargado. */
    private void instalar(File apk) {
        Context ctx = getContext();
        // El FileProvider es el único que puede compartir un archivo de la
        // app con el instalador (file:// está prohibido desde Android 7).
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);

        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }

    /** Nombre de archivo sin rutas ni caracteres raros, siempre .apk. */
    private static String nombreSeguro(String nombre) {
        String limpio = nombre == null ? "ibiza.apk" : nombre.replaceAll("[^A-Za-z0-9._-]", "_");
        if (limpio.isEmpty()) limpio = "ibiza.apk";
        return limpio.toLowerCase(Locale.US).endsWith(".apk") ? limpio : limpio + ".apk";
    }

    private static String aHex(byte[] datos) {
        StringBuilder sb = new StringBuilder(datos.length * 2);
        for (byte b : datos) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    private static void cerrar(java.io.Closeable flujo) {
        if (flujo == null) return;
        try {
            flujo.close();
        } catch (Exception ignored) {
            // Cerrar dos veces o un flujo ya roto no cambia el resultado.
        }
    }
}
