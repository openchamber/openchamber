package com.openchamber.app;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.annotation.RequiresApi;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/**
 * Saves a file the web layer already holds, or opens the Android share sheet for it.
 *
 * Android WebView implements neither the Web Share API nor blob downloads, so
 * "download" buttons in the app are silent without this. Most files share
 * through the cache directory, which the manifest's FileProvider exposes; an
 * APK instead streams in small chunks into Downloads/OpenChamber through
 * MediaStore and opens the system installer, where the share sheet would
 * only offer install/share targets, never a plain save. The chunked methods
 * exist because a whole APK shipped as one base64 string OOMs the heap.
 */
@CapacitorPlugin(name = "FileShare")
public class FileSharePlugin extends Plugin {

    private static final String SHARE_DIR = "shared-files";
    private static final String DOWNLOAD_FOLDER =
        Environment.DIRECTORY_DOWNLOADS + "/OpenChamber/";

    // One streamed download at a time; the web layer awaits each call.
    private Uri pendingDownload;
    private OutputStream pendingOutput;
    private String pendingSafeName;

    // The file is already in Downloads, so this only offers the install;
    // without the unknown-sources permission Android shows its grant screen.
    private void openInstaller(Uri item, String mimeType) {
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(item, mimeType);
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            getActivity().startActivity(install);
        } catch (RuntimeException ignored) {
            // No installer resolves the APK; the file stays in Downloads.
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String data = call.getString("data");
        if (fileName == null || data == null) {
            call.reject("fileName and data are required");
            return;
        }

        File directory = new File(getContext().getCacheDir(), SHARE_DIR);
        clearDirectory(directory);
        if (!directory.isDirectory() && !directory.mkdirs()) {
            call.reject("Failed to prepare the share directory");
            return;
        }

        String safeName = safeName(fileName);
        File file = new File(directory, safeName);
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(Base64.decode(data, Base64.DEFAULT));
        } catch (IOException | IllegalArgumentException error) {
            call.reject("Failed to write the shared file", error);
            return;
        }

        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(mimeType);
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, safeName);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(chooser);
        call.resolve();
    }

    // Keep only the last path segment so a crafted name cannot escape the directory.
    private static String safeName(String fileName) {
        String safeName = new File(fileName).getName();
        return safeName.isEmpty() ? "file" : safeName;
    }

    // Android 10 and later: a pending Downloads row, published by finishDownload.
    @PluginMethod
    @RequiresApi(Build.VERSION_CODES.Q)
    public void beginDownload(PluginCall call) {
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (fileName == null) {
            call.reject("fileName is required");
            return;
        }

        abortPendingDownload();
        String safeName = safeName(fileName);
        Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, DOWNLOAD_FOLDER);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri item = getContext().getContentResolver().insert(collection, values);
        if (item == null) {
            call.reject("Failed to create the Downloads entry");
            return;
        }
        try {
            OutputStream output = getContext().getContentResolver().openOutputStream(item);
            if (output == null) {
                throw new IOException("No output stream");
            }
            pendingDownload = item;
            pendingOutput = output;
            pendingSafeName = safeName;
        } catch (IOException | RuntimeException error) {
            getContext().getContentResolver().delete(item, null, null);
            call.reject("Failed to open the Downloads entry", error);
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void writeDownloadChunk(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("data is required");
            return;
        }
        if (pendingOutput == null) {
            call.reject("No download in progress");
            return;
        }
        try {
            pendingOutput.write(Base64.decode(data, Base64.DEFAULT));
        } catch (IOException | IllegalArgumentException error) {
            call.reject("Failed to write the download chunk", error);
            return;
        }
        call.resolve();
    }

    @PluginMethod
    @RequiresApi(Build.VERSION_CODES.Q)
    public void finishDownload(PluginCall call) {
        if (pendingDownload == null || pendingOutput == null) {
            call.reject("No download in progress");
            return;
        }
        Uri item = pendingDownload;
        String safeName = pendingSafeName;
        try {
            pendingOutput.flush();
            pendingOutput.close();
            ContentValues published = new ContentValues();
            published.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (getContext().getContentResolver().update(item, published, null, null) != 1) {
                throw new IOException("Not published");
            }
        } catch (IOException | RuntimeException error) {
            abortPendingDownload();
            call.reject("Failed to finish the download", error);
            return;
        }
        pendingDownload = null;
        pendingOutput = null;
        pendingSafeName = null;
        if (safeName != null && safeName.toLowerCase(java.util.Locale.ROOT).endsWith(".apk")) {
            // The server serves octet-stream, which the installer ignores;
            // only the package-archive type opens it.
            openInstaller(item, "application/vnd.android.package-archive");
        }
        call.resolve();
    }

    @PluginMethod
    public void abortDownload(PluginCall call) {
        abortPendingDownload();
        call.resolve();
    }

    private void abortPendingDownload() {
        if (pendingOutput != null) {
            try {
                pendingOutput.close();
            } catch (IOException ignored) {
                // Nothing to do: the row is deleted below either way.
            }
            pendingOutput = null;
        }
        if (pendingDownload != null) {
            getContext().getContentResolver().delete(pendingDownload, null, null);
            pendingDownload = null;
        }
        pendingSafeName = null;
    }

    // One shared file at a time is enough; drop the previous one so the cache does not grow.
    private void clearDirectory(File directory) {
        File[] previous = directory.listFiles();
        if (previous == null) {
            return;
        }
        for (File entry : previous) {
            //noinspection ResultOfMethodCallIgnored
            entry.delete();
        }
    }
}
