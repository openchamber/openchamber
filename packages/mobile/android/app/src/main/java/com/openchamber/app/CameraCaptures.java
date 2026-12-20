package com.openchamber.app;

import java.io.File;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The photo files the WebView's camera chooser leaves behind. Capacitor's BridgeWebChromeClient
 * creates an empty {@code JPEG_<date>_<time>_<n>.jpg} in the app's external Pictures folder before
 * the camera opens, hands it to the page when the photo is taken, and never deletes it, taken or
 * cancelled. This class owns those files: a cancelled or failed capture deletes what it created,
 * a taken photo stays until the page has read its bytes ({@link #release}), and the first sweep
 * of a process deletes every capture an earlier process left. Other files in the folder, and
 * names the camera chooser does not create, are never touched.
 */
final class CameraCaptures {

    private static final Pattern CAPTURE_NAME = Pattern.compile("JPEG_\\d{8}_\\d{6}_\\d+\\.jpg");

    /** Photos handed to the page that it has not released yet. */
    private static final Set<String> handedOver = new HashSet<>();
    private static boolean swept;

    private CameraCaptures() {}

    static boolean isCapture(String name) {
        return name != null && CAPTURE_NAME.matcher(name).matches();
    }

    /** The capture files in {@code dir} now. */
    static Set<String> list(File dir) {
        Set<String> names = new HashSet<>();
        String[] entries = dir == null ? null : dir.list();
        if (entries == null) return names;
        for (String name : entries) {
            if (isCapture(name) && new File(dir, name).isFile()) names.add(name);
        }
        return names;
    }

    /**
     * A capture ended. {@code before} is what {@link #list} returned when it started; any capture
     * file not in it was created for this capture. A taken photo is handed to the page and stays;
     * otherwise the new files go.
     */
    static synchronized void settle(File dir, Set<String> before, boolean taken) {
        for (String name : list(dir)) {
            if (before.contains(name)) continue;
            if (taken) {
                handedOver.add(name);
            } else {
                delete(dir, name);
            }
        }
    }

    /** The page has read the photos it was handed, or dropped them: delete their files. */
    static synchronized void release(File dir) {
        for (String name : handedOver) delete(dir, name);
        handedOver.clear();
    }

    /**
     * Deletes every capture an earlier process left, once per process: a photo from a process
     * that is gone can no longer be read by any page.
     */
    static synchronized void sweepOnce(File dir) {
        if (swept) return;
        swept = true;
        for (String name : list(dir)) delete(dir, name);
    }

    private static void delete(File dir, String name) {
        // A file that is already gone or cannot be deleted is left to the next process's sweep.
        //noinspection ResultOfMethodCallIgnored
        new File(dir, name).delete();
    }

    /** Test-only reset of the per-process state. */
    static synchronized void resetForTest() {
        handedOver.clear();
        swept = false;
    }
}
