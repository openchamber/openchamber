package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.InputStream;
import java.util.Properties;

@RunWith(AndroidJUnit4.class)
public class OfflineRuntimeAssetTest {
    @Test
    public void apkContainsCompatibleOfflineRuntimeManifestAndArchiveAsset() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Properties manifest = new Properties();
        try (InputStream input = context.getAssets().open(UbuntuRootfsInstaller.BUNDLED_MANIFEST_ASSET)) {
            manifest.load(input);
        }

        assertTrue("Offline runtime manifest must match the app's pinned runtime contract",
            UbuntuRootfsInstaller.isCompatibleBundleManifest(manifest));

        try (InputStream input = context.getAssets().open(UbuntuRootfsInstaller.BUNDLED_ARCHIVE_ASSET)) {
            assertEquals("gzip magic byte 1", 0x1f, input.read());
            assertEquals("gzip magic byte 2", 0x8b, input.read());
        }
    }
}
