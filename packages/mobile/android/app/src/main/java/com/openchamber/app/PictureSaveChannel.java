package com.openchamber.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.JsonReader;
import android.util.JsonToken;
import android.webkit.WebView;
import androidx.annotation.RequiresApi;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.StringReader;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Saves a picture the page holds to the Gallery, in Pictures/OpenChamber.
 *
 * A web message listener, not a Capacitor plugin: it hears only the main frame of the app's own
 * origin, has no fallback any other frame could call, and the message is never logged. The page
 * posts {"id", "name", "data"} (data in standard base64) to window.ocPictureSave and gets
 * {"id", "status"} back. The bytes are checked (PictureBytes) before any permission prompt.
 */
final class PictureSaveChannel implements WebViewCompat.WebMessageListener {

    static final String OBJECT_NAME = "ocPictureSave";
    static final int PERMISSION_REQUEST = 4207;

    /**
     * Android 7 to 9 mount shared storage writable for a process only when both are granted, and
     * from Android 8 a prompt grants only what it asked for, so asking for write access alone
     * leaves the folder read-only.
     */
    private static final String[] STORAGE_PERMISSIONS = {
        Manifest.permission.READ_EXTERNAL_STORAGE,
        Manifest.permission.WRITE_EXTERNAL_STORAGE,
    };

    private static final String FOLDER = "OpenChamber";
    private static final String TEMP_PREFIX = ".openchamber-save-";
    private static final long ABANDONED_TEMP_AGE_MS = 10 * 60 * 1000L;
    /** Room for the id and the name around the base64 in one message. */
    private static final int MESSAGE_OVERHEAD = 64 * 1024;

    private static final ExecutorService WORK = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "openchamber-picture-save");
        thread.setDaemon(true);
        return thread;
    });

    private final Activity activity;
    private final String appOrigin;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** Main thread only, like the two fields below it. */
    private boolean busy;
    private Save waitingForPermission;

    private static final class Request {
        long id = -1;
        String name = "";
        String data;
        boolean tooLarge;
    }

    private static final class Save {
        final long id;
        final JavaScriptReplyProxy reply;
        final byte[] bytes;
        final String base;
        final PictureBytes.Format format;

        Save(long id, JavaScriptReplyProxy reply, byte[] bytes, String base, PictureBytes.Format format) {
            this.id = id;
            this.reply = reply;
            this.bytes = bytes;
            this.base = base;
            this.format = format;
        }
    }

    private PictureSaveChannel(Activity activity, String appOrigin) {
        this.activity = activity;
        this.appOrigin = appOrigin;
    }

    /** Null when this WebView has no web message listener; the page then offers no save. */
    static PictureSaveChannel install(Activity activity, WebView webView, String appOrigin) {
        if (appOrigin == null || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            return null;
        }
        PictureSaveChannel channel = new PictureSaveChannel(activity, appOrigin);
        try {
            WebViewCompat.addWebMessageListener(webView, OBJECT_NAME, Collections.singleton(appOrigin), channel);
        } catch (RuntimeException error) {
            return null;
        }
        return channel;
    }

    @Override
    public void onPostMessage(WebView view, WebMessageCompat message, Uri sourceOrigin, boolean isMainFrame, JavaScriptReplyProxy reply) {
        if (!PictureBytes.accepts(isMainFrame, sourceOrigin == null ? null : sourceOrigin.toString(), appOrigin)) {
            return;
        }
        String json = message.getType() == WebMessageCompat.TYPE_STRING ? message.getData() : null;
        boolean claimed = !busy;
        busy = true;
        WORK.execute(new Incoming(json, reply, claimed));
    }

    /** One message, handled off the main thread. A message that arrives during a save is answered "busy". */
    private final class Incoming implements Runnable {
        private String json;
        private final JavaScriptReplyProxy reply;
        private final boolean claimed;

        Incoming(String json, JavaScriptReplyProxy reply, boolean claimed) {
            this.json = json;
            this.reply = reply;
            this.claimed = claimed;
        }

        @Override
        public void run() {
            Request request = new Request();
            String status;
            try {
                read(takeJson(), request, claimed);
                status = claimed ? prepare(request, reply) : PictureBytes.BUSY;
            } catch (IOException | RuntimeException | OutOfMemoryError error) {
                status = PictureBytes.FAILED;
            }
            if (status != null) {
                answer(reply, request.id, status, claimed);
            }
        }

        /** The message text is dropped once read; the picture can be 50 MB. */
        private String takeJson() {
            String text = json;
            json = null;
            return text;
        }
    }

    /** Main thread, from MainActivity. True when the request was this channel's. */
    boolean onRequestPermissionsResult(int requestCode, int[] grantResults) {
        if (requestCode != PERMISSION_REQUEST) {
            return false;
        }
        Save save = waitingForPermission;
        waitingForPermission = null;
        if (save == null) {
            return true;
        }
        if (grantResults.length > 0 && allGranted(grantResults)) {
            WORK.execute(() -> answer(save.reply, save.id, writeToFolder(save), true));
        } else if (grantResults.length == 0 || mayAskAgain()) {
            answer(save.reply, save.id, PictureBytes.DENIED, true);
        } else {
            answer(save.reply, save.id, PictureBytes.DENIED_PERMANENTLY, true);
        }
        return true;
    }

    private static boolean allGranted(int[] grantResults) {
        for (int result : grantResults) {
            if (result != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    private boolean hasStorageAccess() {
        for (String permission : STORAGE_PERMISSIONS) {
            if (ContextCompat.checkSelfPermission(activity, permission) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    /** False once the user chose "don't ask again"; the prompt would not appear. */
    private boolean mayAskAgain() {
        for (String permission : STORAGE_PERMISSIONS) {
            if (ActivityCompat.shouldShowRequestPermissionRationale(activity, permission)) {
                return true;
            }
        }
        return false;
    }

    /** Reads the id and name, and the data when it will be used. Throws on a malformed message. */
    private static void read(String json, Request request, boolean withData) throws IOException {
        if (json == null) {
            throw new IOException("Not a text message");
        }
        request.tooLarge = json.length() > PictureBytes.MAX_ENCODED_LENGTH + MESSAGE_OVERHEAD;
        boolean readData = withData && !request.tooLarge;
        boolean hasData = false;
        try (JsonReader reader = new JsonReader(new StringReader(json))) {
            reader.beginObject();
            while (reader.hasNext()) {
                String field = reader.nextName();
                if ("id".equals(field)) {
                    request.id = reader.nextLong();
                } else if ("name".equals(field) && reader.peek() == JsonToken.STRING) {
                    request.name = reader.nextString();
                } else if ("data".equals(field) && reader.peek() == JsonToken.STRING) {
                    hasData = true;
                    if (readData) {
                        request.data = reader.nextString();
                    } else {
                        reader.skipValue();
                    }
                } else {
                    reader.skipValue();
                }
            }
            reader.endObject();
        }
        if (request.id < 0 || !hasData) {
            throw new IOException("Missing id or data");
        }
    }

    /** The result, or null while the system asks for storage access. */
    private String prepare(Request request, JavaScriptReplyProxy reply) {
        if (request.tooLarge || request.data.length() > PictureBytes.MAX_ENCODED_LENGTH) {
            return PictureBytes.UNSUPPORTED;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(request.data, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            return PictureBytes.FAILED;
        }
        request.data = null;
        PictureBytes.Format format = PictureBytes.detect(bytes);
        if (bytes.length > PictureBytes.MAX_BYTES || format == null || !decodes(bytes, format)) {
            return PictureBytes.UNSUPPORTED;
        }
        Save save = new Save(request.id, reply, bytes, PictureBytes.baseName(request.name), format);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            return writeToMediaStore(save);
        }
        if (hasStorageAccess()) {
            return writeToFolder(save);
        }
        main.post(() -> {
            waitingForPermission = save;
            ActivityCompat.requestPermissions(activity, STORAGE_PERMISSIONS, PERMISSION_REQUEST);
        });
        return null;
    }

    /** The size from the header, then a decode near 256 px; BitmapFactory reads HEIC from Android 9. */
    private static boolean decodes(byte[] bytes, PictureBytes.Format format) {
        if (format == PictureBytes.Format.HEIC && Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            return false;
        }
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (!PictureBytes.fitsPixelLimit(bounds.outWidth, bounds.outHeight)) {
            return false;
        }
        BitmapFactory.Options small = new BitmapFactory.Options();
        small.inSampleSize = PictureBytes.sampleSize(bounds.outWidth, bounds.outHeight);
        Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, small);
        if (bitmap == null) {
            return false;
        }
        bitmap.recycle();
        return true;
    }

    /** Android 10 and later: a pending MediaStore row, published once the bytes are written. */
    @RequiresApi(Build.VERSION_CODES.Q)
    @SuppressWarnings("deprecation")
    private String writeToMediaStore(Save save) {
        // Only measured here; the primary volume's path is what MediaStore writes to.
        if (!hasRoom(Environment.getExternalStorageDirectory(), save.bytes.length)) {
            return PictureBytes.STORAGE_FULL;
        }
        ContentResolver resolver = activity.getApplicationContext().getContentResolver();
        Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        String folder = Environment.DIRECTORY_PICTURES + "/" + FOLDER + "/";
        Set<String> taken = new HashSet<>();
        try (Cursor cursor = resolver.query(
            collection,
            new String[] {MediaStore.MediaColumns.DISPLAY_NAME},
            MediaStore.MediaColumns.RELATIVE_PATH + "=?",
            new String[] {folder},
            null
        )) {
            while (cursor != null && cursor.moveToNext()) {
                String existing = cursor.getString(0);
                if (existing != null) {
                    taken.add(existing.toLowerCase(Locale.ROOT));
                }
            }
        }
        String name = PictureBytes.uniqueName(save.base, save.format.extension, candidate -> taken.contains(candidate.toLowerCase(Locale.ROOT)));
        if (name == null) {
            return PictureBytes.FAILED;
        }
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, save.format.mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, folder);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri item = resolver.insert(collection, values);
        if (item == null) {
            return PictureBytes.FAILED;
        }
        try {
            try (OutputStream output = resolver.openOutputStream(item)) {
                if (output == null) {
                    throw new IOException("No output stream");
                }
                output.write(save.bytes);
            }
            ContentValues published = new ContentValues();
            published.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (resolver.update(item, published, null, null) != 1) {
                throw new IOException("Not published");
            }
            return PictureBytes.SAVED;
        } catch (IOException | RuntimeException error) {
            resolver.delete(item, null, null);
            return PictureBytes.isNoSpace(error) ? PictureBytes.STORAGE_FULL : PictureBytes.FAILED;
        }
    }

    /** Android 7 to 9: a hidden temporary file in the folder, renamed once it is complete. */
    private String writeToFolder(Save save) {
        try {
            @SuppressWarnings("deprecation")
            File pictures = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
            File folder = new File(pictures, FOLDER);
            if (!folder.isDirectory() && !folder.mkdirs()) {
                return PictureBytes.FAILED;
            }
            removeAbandonedTemporaryFiles(folder);
            if (!hasRoom(folder, save.bytes.length)) {
                return PictureBytes.STORAGE_FULL;
            }
            File temporary = File.createTempFile(TEMP_PREFIX, ".tmp", folder);
            try {
                try (FileOutputStream output = new FileOutputStream(temporary)) {
                    output.write(save.bytes);
                    output.getFD().sync();
                }
                String name = PictureBytes.uniqueName(PictureBytes.fitFileName(save.base, save.format.extension), save.format.extension, candidate -> new File(folder, candidate).exists());
                File target = name == null ? null : new File(folder, name);
                if (target == null || !temporary.renameTo(target)) {
                    throw new IOException("Not renamed");
                }
                Context context = activity.getApplicationContext();
                MediaScannerConnection.scanFile(context, new String[] {target.getPath()}, new String[] {save.format.mimeType}, null);
                return PictureBytes.SAVED;
            } finally {
                //noinspection ResultOfMethodCallIgnored
                temporary.delete();
            }
        } catch (IOException | RuntimeException error) {
            return PictureBytes.isNoSpace(error) ? PictureBytes.STORAGE_FULL : PictureBytes.FAILED;
        }
    }

    /** A temporary file a killed process left behind; a save in progress is younger. */
    private static void removeAbandonedTemporaryFiles(File folder) {
        File[] leftovers = folder.listFiles((directory, name) -> name.startsWith(TEMP_PREFIX));
        if (leftovers == null) {
            return;
        }
        long cutoff = System.currentTimeMillis() - ABANDONED_TEMP_AGE_MS;
        for (File leftover : leftovers) {
            if (leftover.lastModified() < cutoff) {
                //noinspection ResultOfMethodCallIgnored
                leftover.delete();
            }
        }
    }

    private static boolean hasRoom(File directory, long bytes) {
        try {
            return new StatFs(directory.getPath()).getAvailableBytes() > bytes;
        } catch (IllegalArgumentException error) {
            // The volume cannot be measured; the write itself reports a full disk.
            return true;
        }
    }

    /** Releases the save first, so a page that answers at once is not told "busy". */
    private void answer(JavaScriptReplyProxy reply, long id, String status, boolean release) {
        String json = "{\"id\":" + id + ",\"status\":\"" + status + "\"}";
        main.post(() -> {
            if (release) {
                busy = false;
            }
            try {
                reply.postMessage(json);
            } catch (RuntimeException ignored) {
                // The page that asked is gone.
            }
        });
    }
}
