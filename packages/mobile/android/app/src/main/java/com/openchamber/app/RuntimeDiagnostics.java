package com.openchamber.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Persists a small, redacted diagnostic bundle whenever the Android Linux runtime fails. */
final class RuntimeDiagnostics {
    private static final Object LOCK = new Object();
    private static final int MAX_OUTPUT_CHARS = 24 * 1024;
    private static final long MAX_HISTORY_BYTES = 512L * 1024L;

    static final class ExportResult {
        final String fileName;
        final String location;
        final boolean exported;

        ExportResult(String fileName, String location, boolean exported) {
            this.fileName = fileName;
            this.location = location;
            this.exported = exported;
        }
    }

    private RuntimeDiagnostics() {}

    static ExportResult exportFailure(
        Context context,
        String component,
        String status,
        int exitCode,
        boolean timedOut,
        String processOutput
    ) {
        if (context == null) return null;
        synchronized (LOCK) {
            try {
                Context app = context.getApplicationContext();
                File directory = new File(new File(app.getFilesDir(), "local-linux"), "diagnostics");
                if (!directory.isDirectory() && !directory.mkdirs()) return null;

                String timestamp = new SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US)
                    .format(new Date());
                String fileName = "openchamber-runtime-diagnostics-" + timestamp + ".zip";
                String safeOutput = sanitizeText(limit(processOutput, MAX_OUTPUT_CHARS));
                String event = buildEvent(component, status, exitCode, timedOut, safeOutput);
                File history = new File(directory, "runtime-errors.log");
                appendHistory(history, event);

                File archive = new File(directory, fileName);
                try (FileOutputStream file = new FileOutputStream(archive);
                     ZipOutputStream zip = new ZipOutputStream(new BufferedOutputStream(file))) {
                    putText(zip, "README.txt",
                        "OpenChamber Android local runtime diagnostics.\n"
                        + "This archive contains app-generated runtime diagnostics only; it does not contain logcat, "
                        + "user documents, browser data, or account tokens.\n");
                    putText(zip, "diagnostics.txt", event);
                    putText(zip, "device.txt", deviceInfo(app));
                    if (!safeOutput.isEmpty()) putText(zip, "process-output.txt", safeOutput);
                    putFile(zip, "runtime-errors-history.log", history);
                }

                boolean exported = false;
                try {
                    exported = copyToDownloads(app, archive, fileName);
                } catch (Exception ignored) {
                    // Keep the private copy even when the public Downloads provider is unavailable.
                }
                String location = exported
                    ? "Download/OpenChamber/" + fileName
                    : "app-private/local-linux/diagnostics/" + fileName;
                return new ExportResult(fileName, location, exported);
            } catch (Exception failure) {
                return null;
            }
        }
    }

    static String sanitizeText(String value) {
        if (value == null || value.isEmpty()) return "";
        String safe = value
            .replaceAll("(?im)(authorization\\s*:\\s*bearer\\s+)[^\\s]+", "$1[REDACTED]")
            .replaceAll("(?i)(https?://)[^/\\s:@]+:[^/\\s@]+@", "$1[REDACTED]@")
            .replaceAll("(?i)((?:password|passwd|token|secret|api[_-]?key|access[_-]?key)\\s*[=:]\\s*)[^\\s,;]+", "$1[REDACTED]")
            .replaceAll("(?i)([?&](?:password|token|secret|api_key|access_token)=)[^&\\s]+", "$1[REDACTED]")
            .replaceAll("(?i)(bearer\\s+)[A-Za-z0-9._~+/=-]+", "$1[REDACTED]");
        return safe;
    }

    private static String buildEvent(
        String component,
        String status,
        int exitCode,
        boolean timedOut,
        String processOutput
    ) {
        StringBuilder event = new StringBuilder();
        event.append("timestamp=").append(new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.US).format(new Date())).append('\n');
        event.append("component=").append(sanitizeText(component)).append('\n');
        event.append("status=").append(sanitizeText(status)).append('\n');
        event.append("exitCode=").append(exitCode == Integer.MIN_VALUE ? "unknown" : exitCode).append('\n');
        event.append("timedOut=").append(timedOut).append('\n');
        if (!processOutput.isEmpty()) {
            event.append("\n--- process output ---\n").append(processOutput).append('\n');
        }
        return event.toString();
    }

    private static void appendHistory(File history, String event) throws IOException {
        if (history.exists() && history.length() > MAX_HISTORY_BYTES) {
            try (FileOutputStream ignored = new FileOutputStream(history, false)) {
                // Start a fresh bounded history before appending this event.
            }
        }
        try (FileOutputStream output = new FileOutputStream(history, true)) {
            output.write(event.getBytes(StandardCharsets.UTF_8));
            output.write('\n');
            output.getFD().sync();
        }
    }

    private static String deviceInfo(Context context) {
        String appVersion = "unknown";
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            appVersion = info.versionName == null ? "unknown" : info.versionName;
        } catch (Exception ignored) {
            // Device diagnostics remain useful without package metadata.
        }
        String[] abis = Build.SUPPORTED_ABIS;
        StringBuilder abiList = new StringBuilder();
        for (String abi : abis) {
            if (abiList.length() > 0) abiList.append(',');
            abiList.append(abi);
        }
        return "appVersion=" + appVersion + "\n"
            + "androidSdk=" + Build.VERSION.SDK_INT + "\n"
            + "manufacturer=" + sanitizeText(Build.MANUFACTURER) + "\n"
            + "model=" + sanitizeText(Build.MODEL) + "\n"
            + "abis=" + abiList + "\n";
    }

    private static boolean copyToDownloads(Context context, File archive, String fileName) throws IOException {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver resolver = context.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "application/zip");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH,
                Environment.DIRECTORY_DOWNLOADS + "/OpenChamber");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return false;
            boolean complete = false;
            try {
                try (InputStream input = new BufferedInputStream(new FileInputStream(archive));
                     OutputStream output = resolver.openOutputStream(uri, "w")) {
                    if (output == null) throw new IOException("Downloads provider returned no output stream");
                    copy(input, output);
                    output.flush();
                }
                ContentValues published = new ContentValues();
                published.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(uri, published, null, null);
                complete = true;
                return true;
            } finally {
                if (!complete) resolver.delete(uri, null, null);
            }
        }

        if (context.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
            != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File outputDirectory = new File(downloads, "OpenChamber");
        if (!outputDirectory.isDirectory() && !outputDirectory.mkdirs()) return false;
        File destination = new File(outputDirectory, fileName);
        try (InputStream input = new BufferedInputStream(new FileInputStream(archive));
             OutputStream output = new BufferedOutputStream(new FileOutputStream(destination))) {
            copy(input, output);
        }
        return true;
    }

    private static void copy(InputStream input, OutputStream output) throws IOException {
        byte[] buffer = new byte[16 * 1024];
        int count;
        while ((count = input.read(buffer)) >= 0) {
            if (count > 0) output.write(buffer, 0, count);
        }
    }

    private static void putText(ZipOutputStream zip, String name, String value) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(value.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }

    private static void putFile(ZipOutputStream zip, String name, File source) throws IOException {
        if (!source.isFile()) return;
        zip.putNextEntry(new ZipEntry(name));
        try (InputStream input = new BufferedInputStream(new FileInputStream(source))) {
            copy(input, zip);
        }
        zip.closeEntry();
    }

    private static String limit(String value, int maxChars) {
        if (value == null) return "";
        return value.length() <= maxChars ? value : value.substring(0, maxChars) + "\n[output truncated]\n";
    }
}
