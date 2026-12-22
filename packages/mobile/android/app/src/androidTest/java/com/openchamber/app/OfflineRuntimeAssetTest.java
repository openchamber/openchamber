package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Properties;

@RunWith(AndroidJUnit4.class)
public class OfflineRuntimeAssetTest {
    @Test
    public void apkContainsTheCompletePinnedOfflineRuntimeArchive() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Properties manifest = new Properties();
        try (InputStream input = context.getAssets().open(UbuntuRootfsInstaller.BUNDLED_MANIFEST_ASSET)) {
            manifest.load(input);
        }

        assertTrue("Offline runtime manifest must match the app's pinned runtime contract",
            UbuntuRootfsInstaller.isCompatibleBundleManifest(manifest));

        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        long totalBytes = 0L;
        byte[] buffer = new byte[64 * 1024];
        try (InputStream input = context.getAssets().open(UbuntuRootfsInstaller.BUNDLED_ARCHIVE_ASSET)) {
            int read;
            while ((read = input.read(buffer)) != -1) {
                if (read == 0) continue;
                totalBytes += read;
                digest.update(buffer, 0, read);
            }
        }

        assertEquals(Long.parseLong(manifest.getProperty("archive_size_bytes")), totalBytes);
        assertEquals(manifest.getProperty("archive_sha256"), toHex(digest.digest()));
    }

    private static String toHex(byte[] bytes) {
        StringBuilder value = new StringBuilder(bytes.length * 2);
        for (byte item : bytes) value.append(String.format(java.util.Locale.ROOT, "%02x", item & 0xff));
        return value.toString();
    }
}
