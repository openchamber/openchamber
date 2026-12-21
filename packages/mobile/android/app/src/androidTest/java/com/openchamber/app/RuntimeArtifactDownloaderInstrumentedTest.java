package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;

import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import java.io.File;
import java.io.FileOutputStream;

import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class RuntimeArtifactDownloaderInstrumentedTest {
    @Test
    public void createsPersistentWritableAppPrivateArtifactDirectory() throws Exception {
        Context context = ApplicationProvider.getApplicationContext();
        File directory = RuntimeArtifactDownloader.cacheDirectory(context);

        assertEquals(new File(context.getFilesDir(), "runtime-artifacts").getCanonicalPath(),
            directory.getCanonicalPath());
        assertTrue(directory.isDirectory());

        File marker = new File(directory, "cache-write-test.tmp");
        try (FileOutputStream output = new FileOutputStream(marker)) {
            output.write(1);
            output.getFD().sync();
        }
        assertTrue(marker.isFile());
        assertEquals(1L, marker.length());
        assertTrue(marker.delete());
    }
}
