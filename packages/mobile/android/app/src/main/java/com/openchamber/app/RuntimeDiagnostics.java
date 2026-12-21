package com.openchamber.app;

import android.Manifest;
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
        final File privateArchive;
        final String exportError;

        ExportResult(
            String fileName,
            String location,
            boolean exported,
            File privateArchive,
            String exportError
        ) {
            this.fileName = fileName;
            this.location = location;
            this.exported = exported;
            this.privateArchive = privateArchive;
            this.exportError = exportError;
        }
    }

    private static final class DownloadsResult {
        final boolean exported;
        final String error;

        DownloadsResult(boolean exported, String error) {
            this.exported = exported;
            this.error = error;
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
        if (context == null) {
            return new ExportResult(null, null, false, null, "application_context_unavailable");
        }
        synchronized (LOCK) {
            String timestamp = new SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US)
                .format(new Date());
            String fileName = "openchamber-runtime-diagnostics-" + timestamp + ".zip";
            File archive = null;
            boolean archiveComplete = false;
            try {
                Context app = context.getApplicationContext();
                if (app == null) app = context;

                // Root creates files/local-linux while installing Ubuntu. Keep diagnostics in a
                // separate app-owned directory so that a root-owned parent cannot block writes.
                File directory = diagnosticsDirectory(app);
                if (!directory.isDirectory() && !directory.mkdirs() && !directory.isDirectory()) {
                    throw new IOException("Cannot create app-private diagnostics directory: " + directory);
                }

                String safeOutput = sanitizeText(limit(processOutput, MAX_OUTPUT_CHARS));
                String event = buildEvent(component, status, exitCode, timedOut, safeOutput);
                File history = new File(directory, "runtime-errors.log");
                String historyError = null;
                try {
                    appendHistory(history, event);
                } catch (Exception failure) {
                    historyError = describeFailure(failure);
                }

                archive = new File(directory, fileName);
                try (FileOutputStream file = new FileOutputStream(archive);
                     ZipOutputStream zip = new ZipOutputStream(new BufferedOutputStream(file))) {
                    putText(zip, "README.txt",
                        "OpenChamber Android local runtime diagnostics.\n"
                        + "This archive contains app-generated runtime diagnostics only; it does not contain logcat, "
                        + "user documents, browser data, or account tokens.\n");
                    putText(zip, "diagnostics.txt", event);
                    putText(zip, "device.txt", deviceInfo(app));
                    if (!safeOutput.isEmpty()) putText(zip, "process-output.txt", safeOutput);
                    if (history.isFile()) putFile(zip, "runtime-errors-history.log", history);
                    if (historyError != null) putText(zip, "history-error.txt", historyError);
                    zip.finish();
                    zip.flush();
                    file.getFD().sync();
                }
                archiveComplete = true;

                DownloadsResult downloads = copyToDownloads(app, archive, fileName);
                String privateLocation = "app-private/runtime-diagnostics/" + fileName;
                String location = downloads.exported
                    ? "Download/OpenChamber/" + fileName
                    : privateLocation;
                String error = downloads.error;
                if (historyError != null) {
                    error = appendError(error, "history: " + historyError);
                }
                return new ExportResult(fileName, location, downloads.exported, archive, error);
            } catch (Exception failure) {
                String reason = describeFailure(failure);
                File usableArchive = archiveComplete && archive != null && archive.isFile() && archive.length() > 0
                    ? archive : null;
                if (!archiveComplete && archive != null) archive.delete();
                String location = usableArchive == null
                    ? null
                    : "app-private/runtime-diagnostics/" + usableArchive.getName();
                return new ExportResult(
                    fileName,
                    location,
                    false,
                    usableArchive,
                    "private_archive_failed: " + reason
                );
            }
        }
    }

    static File diagnosticsDirectory(Context context) {
        return new File(context.getFilesDir(), "runtime-diagnostics");
    }

    static String sanitizeText(String value) {
        if (value == null || value.isEmpty()) return "";
        return value
            .replaceAll("(?im)(authorization\\s*:\\s*bearer\\s+)[^\\s]+", "$1[REDACTED]")
            .replaceAll("(?i)(https?://)[^/\\s:@]+:[^/\\s@]+@", "$1[REDACTED]@")
            .replaceAll("(?i)((?:password|passwd|token|secret|api[_-]?key|access[_-]?key)\\s*[=:]\\s*)[^\\s,;]+", "$1[REDACTED]")
            .replaceAll("(?i)([?&](?:password|token|secret|api_key|access_token)=)[^&\\s]+", "$1[REDACTED]")
            .replaceAll("(?i)(bearer\\s+)[A-Za-z0-9._~+/=-]+", "$1[REDACTED]");
    }

    private static String buildEvent(
        String component,
        String status,
        int exitCode,
        boolean timedOut,
        String processOutput
    ) {
        StringBuilder event = new StringBuilder();
        event.append("timestamp=").append(
            new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.US).format(new Date())
        ).append('\n');
        event.append("component=").append(sanitizeText(component)).append('\n');
        event.append("status=").append(sanitizeText(status)).append('\n');
        event.append("exitCode=").append(exitCode == Integer.MIN_VALUE ? "unknown" : exitCode).append('\n');
        event.append("timedOut=").append(timedOut).append('\n');
        if (processOutput != null && !processOutput.isEmpty()) {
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
        StringBuilder abiList = new StringBuilder();
        for (String abi : Build.SUPPORTED_ABIS) {
            if (abiList.length() > 0) abiList.append(',');
            abiList.append(abi);
        }
        return "appVersion=" + appVersion + "\n"
            + "androidSdk=" + Build.VERSION.SDK_INT + "\n"
            + "manufacturer=" + sanitizeText(Build.MANUFACTURER) + "\n"
            + "model=" + sanitizeText(Build.MODEL) + "\n"
            + "abis=" + abiList + "\n";
    }

    private static DownloadsResult copyToDownloads(Context context, File archive, String fileName) {
        String mediaStoreError = null;
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                copyViaMediaStore(context, archive, fileName);
                return new DownloadsResult(true, null);
            } catch (Exception failure) {
                mediaStoreError = "MediaStore: " + describeFailure(failure);
            }
        }

        try {
            copyDirectlyToDownloads(context, archive, fileName);
            return new DownloadsResult(true, mediaStoreError);
        } catch (Exception failure) {
            return new DownloadsResult(
                false,
                appendError(mediaStoreError, "Downloads filesystem: " + describeFailure(failure))
            );
        }
    }

    private static void copyViaMediaStore(Context context, File archive, String fileName) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, "application/zip");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH,
            Environment.DIRECTORY_DOWNLOADS + "/OpenChamber");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("Downloads provider returned no URI");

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
            int updated = resolver.update(uri, published, null, null);
            if (updated <= 0) throw new IOException("Downloads provider could not publish the archive");
            complete = true;
        } finally {
            if (!complete) resolver.delete(uri, null, null);
        }
    }

    private static void copyDirectlyToDownloads(Context context, File archive, String fileName) throws IOException {
        if (Build.VERSION.SDK_INT >= 30) {
            if (!Environment.isExternalStorageManager()) {
                throw new IOException("All files access permission is not currently granted");
            }
        } else if (context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            throw new IOException("WRITE_EXTERNAL_STORAGE permission is not granted");
        }

        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File outputDirectory = new File(downloads, "OpenChamber");
        if (!outputDirectory.isDirectory() && !outputDirectory.mkdirs() && !outputDirectory.isDirectory()) {
            throw new IOException("Cannot create Downloads/OpenChamber directory");
        }

        File destination = new File(outputDirectory, fileName);
        try (InputStream input = new BufferedInputStream(new FileInputStream(archive));
             OutputStream output = new BufferedOutputStream(new FileOutputStream(destination))) {
            copy(input, output);
            output.flush();
        }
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
        zip.putNextEntry(new ZipEntry(name));
        try (InputStream input = new BufferedInputStream(new FileInputStream(source))) {
            copy(input, zip);
        }
        zip.closeEntry();
    }

    private static String limit(String value, int maxChars) {
        if (value == null) return "";
        return value.length() <= maxChars
            ? value
            : value.substring(0, maxChars) + "\n[output truncated]\n";
    }

    private static String describeFailure(Throwable failure) {
        if (failure == null) return "unknown";
        String message = failure.getMessage();
        String result = failure.getClass().getSimpleName()
            + (message == null || message.isEmpty() ? "" : ": " + message);
        return sanitizeText(result);
    }

    private static String appendError(String first, String next) {
        if (first == null || first.isEmpty()) return next;
        if (next == null || next.isEmpty()) return first;
        return first + "; " + next;
    }
}
