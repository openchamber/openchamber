package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileOutputStream;
import java.security.MessageDigest;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class RuntimeArtifactDownloaderTest {
    @Rule
    public TemporaryFolder temporaryFolder = new TemporaryFolder();

    @Test
    public void reusesOnlyArchivesThatMatchThePinnedShaAndMaximumSize() throws Exception {
        File cached = temporaryFolder.newFile("node.tar.xz");
        byte[] bytes = "verified archive payload".getBytes("UTF-8");
        write(cached, bytes);
        String expectedSha = sha256(bytes);

        assertTrue(RuntimeArtifactDownloader.isVerifiedArchive(cached, expectedSha, 1024));
        assertFalse(RuntimeArtifactDownloader.isVerifiedArchive(cached, "0".repeat(64), 1024));
        assertFalse(RuntimeArtifactDownloader.isVerifiedArchive(cached, expectedSha, 4));
    }

    @Test
    public void resumesFromTheExistingPartialFileAndRejectsOversizedPartials() throws Exception {
        File partial = temporaryFolder.newFile("bun.zip.part");
        write(partial, new byte[4096]);

        assertEquals(4096L, RuntimeArtifactDownloader.resumableOffset(partial, 8192));
        assertEquals(0L, RuntimeArtifactDownloader.resumableOffset(partial, 2048));
        assertFalse(partial.exists());
    }

    @Test
    public void appendsOnlyWhenTheServerHonoursTheExactRangeOffset() {
        assertTrue(RuntimeArtifactDownloader.shouldAppendRangeResponse(
            206, "bytes 4096-8191/16384", 4096
        ));
        assertFalse(RuntimeArtifactDownloader.shouldAppendRangeResponse(
            206, "bytes 2048-8191/16384", 4096
        ));
        assertFalse(RuntimeArtifactDownloader.shouldAppendRangeResponse(
            200, null, 4096
        ));
        assertFalse(RuntimeArtifactDownloader.shouldAppendRangeResponse(
            416, "bytes */4096", 4096
        ));
    }

    @Test
    public void usesTheTotalObjectLengthFromContentRangeWhenResuming() {
        assertEquals(
            16384L,
            RuntimeArtifactDownloader.totalLength(
                4096, 4096, "bytes 4096-8191/16384"
            )
        );
        assertEquals(
            8192L,
            RuntimeArtifactDownloader.totalLength(4096, 4096, null)
        );
    }

    @Test
    public void retriesOnlyTransientHttpFailures() {
        assertTrue(RuntimeArtifactDownloader.isRetryableHttpStatus(408));
        assertTrue(RuntimeArtifactDownloader.isRetryableHttpStatus(429));
        assertTrue(RuntimeArtifactDownloader.isRetryableHttpStatus(500));
        assertTrue(RuntimeArtifactDownloader.isRetryableHttpStatus(502));
        assertTrue(RuntimeArtifactDownloader.isRetryableHttpStatus(503));
        assertTrue(RuntimeArtifactDownloader.isRetryableHttpStatus(504));
        assertFalse(RuntimeArtifactDownloader.isRetryableHttpStatus(404));
        assertFalse(RuntimeArtifactDownloader.isRetryableHttpStatus(401));
    }

    @Test
    public void boundsRetriesToTwoResumesWithinOneDownloadDeadline() {
        assertTrue(RuntimeArtifactDownloader.shouldRetryAttempt(0));
        assertTrue(RuntimeArtifactDownloader.shouldRetryAttempt(1));
        assertFalse(RuntimeArtifactDownloader.shouldRetryAttempt(2));
        assertFalse(RuntimeArtifactDownloader.shouldRetryAttempt(-1));
    }

    private static void write(File file, byte[] bytes) throws Exception {
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(bytes);
        }
    }

    private static String sha256(byte[] bytes) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder value = new StringBuilder();
        for (byte item : digest) value.append(String.format("%02x", item & 0xff));
        return value.toString();
    }
}
