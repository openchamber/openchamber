package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertFalse;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Properties;
import org.junit.Test;

public class UbuntuRootfsInstallerTest {
    @Test
    public void pinsTheOfficialUbuntuBaseArm64ArtifactAndDigest() {
        assertEquals("24.04.5", UbuntuRootfsInstaller.VERSION);
        assertEquals("arm64-v8a", UbuntuRootfsInstaller.ABI);
        assertTrue(UbuntuRootfsInstaller.ARCHIVE_URL.startsWith("https://cdimages.ubuntu.com/"));
        assertEquals(64, UbuntuRootfsInstaller.SHA256.length());
        assertTrue(UbuntuRootfsInstaller.ARCHIVE_URL.endsWith("ubuntu-base-24.04.5-base-arm64.tar.gz"));
    }

    @Test
    public void installScriptUsesTemporaryDirectoryAndWritesReadyMarkerAfterExtraction() {
        String script = UbuntuRootfsInstaller.buildInstallScript(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/cache/ubuntu-base.tar.gz",
            "/data/user/0/com.openchamber.app/files/local-linux/ubuntu-24.04.5/chroot/rootfs"
        );

        assertTrue(script.contains("unshare -m --propagation private"));
        assertTrue(RootCommandProcessGroup.wrapCommand(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/no_backup/local-linux/ubuntu-rootfs-install.pgid",
            script
        ).contains("setsid"));
        assertTrue(script.contains("tar -xzpf"));
        assertTrue(script.contains("rootfs.installing"));
        assertTrue(script.contains("if [ ! -e \"$ROOTFS\" ] && [ -e \"$BACKUP_ROOTFS\" ]"));
        assertTrue(script.contains(UbuntuRootfsInstaller.READY_MARKER));
        assertTrue(script.contains("offline_bundle=1"));
        assertTrue(script.contains("runtime_revision=4"));
        assertTrue(script.indexOf("tar -xzpf") < script.indexOf("version=24.04.5"));
        assertTrue(script.contains("storage/emulated/0"));
        assertTrue(script.contains("/workspace"));
    }

    @Test
    public void installScriptPreservesPersistentOpenChamberDataWhenReplacingAnOlderRootfs() {
        String script = UbuntuRootfsInstaller.buildInstallScript(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/cache/ubuntu-base.tar.gz",
            "/data/user/0/com.openchamber.app/files/local-linux/ubuntu-24.04.5/chroot/rootfs"
        );

        assertTrue(script.contains("BACKUP_ROOTFS/home/openchamber/.openchamber"));
        assertTrue(script.contains("TEMP_ROOTFS/home/openchamber/.openchamber"));
        assertTrue(script.contains("exit 83"));
        assertTrue(script.contains("exit 84"));
    }

    @Test
    public void quotesArchivePathsAndDoesNotInterpolateTheirShellContents() {
        String script = UbuntuRootfsInstaller.buildInstallScript(
            "/data/adb/busybox",
            "/data/user/0/app/cache/archive'$(touch /tmp/pwned).tar.gz",
            "/data/user/0/app/files/rootfs"
        );

        assertTrue(script.contains("'\\''"));
        assertFalse(script.contains("ARCHIVE=/data/user/0/app/cache/archive'$(touch"));
    }


    @Test
    public void acceptsOnlyThePinnedCompleteOfflineRuntimeManifest() {
        Properties manifest = new Properties();
        manifest.setProperty("schema_version", "1");
        manifest.setProperty("ubuntu_version", "24.04.5");
        manifest.setProperty("node_version", "26.15.1");
        manifest.setProperty("bun_version", "1.4.5");
        manifest.setProperty("openchamber_version", "2.11.0");
        manifest.setProperty("runtime_revision", "4");
        manifest.setProperty("health_route_overlay", "1");
        manifest.setProperty("archive_sha256", "a".repeat(64));
        manifest.setProperty("archive_size_bytes", "100");
        manifest.setProperty("expanded_size_bytes", "1000");

        assertTrue(UbuntuRootfsInstaller.isCompatibleBundleManifest(manifest));
        manifest.setProperty("runtime_revision", "3");
        assertFalse(UbuntuRootfsInstaller.isCompatibleBundleManifest(manifest));
        manifest.setProperty("runtime_revision", "4");
        manifest.remove("health_route_overlay");
        assertFalse(UbuntuRootfsInstaller.isCompatibleBundleManifest(manifest));
        manifest.setProperty("health_route_overlay", "1");
        manifest.setProperty("archive_sha256", "not-a-digest");
        assertFalse(UbuntuRootfsInstaller.isCompatibleBundleManifest(manifest));
    }

    @Test
    public void refusesToReuseAnExistingRootfsBuiltWithoutTheCurrentRuntimeRevision() throws Exception {
        File rootfs = Files.createTempDirectory("openchamber-rootfs-revision").toFile();
        File marker = new File(rootfs, UbuntuRootfsInstaller.READY_MARKER);
        String base = "version=24.04.5\n"
            + "distribution=ubuntu\n"
            + "sha256=" + UbuntuRootfsInstaller.SHA256 + "\n"
            + "offline_bundle=1\n";
        try {
            Files.write(marker.toPath(), (base + "runtime_revision=3\n").getBytes(StandardCharsets.UTF_8));
            assertFalse(UbuntuRootfsInstaller.isReady(rootfs));
            Files.write(marker.toPath(), (base + "runtime_revision=4\n").getBytes(StandardCharsets.UTF_8));
            assertTrue(UbuntuRootfsInstaller.isReady(rootfs));
        } finally {
            marker.delete();
            rootfs.delete();
        }
    }

    @Test
    public void copiesBundledArchiveOnlyAfterSizeAndSha256Validation() throws Exception {
        byte[] payload = "offline-rootfs-fixture".getBytes(StandardCharsets.UTF_8);
        File directory = Files.createTempDirectory("openchamber-offline-runtime").toFile();
        File archive = new File(directory, "runtime.tar.gz");
        long copied = UbuntuRootfsInstaller.copyBundledArchive(
            new ByteArrayInputStream(payload), archive,
            UbuntuRootfsInstaller.sha256Hex(payload), 1024L
        );

        assertEquals(payload.length, copied);
        assertTrue(archive.isFile());
        assertEquals(payload.length, archive.length());
        assertFalse(new File(directory, "runtime.tar.gz.part").exists());
        archive.delete();
        directory.delete();
    }

    @Test
    public void rejectsCorruptedBundledArchiveAndRemovesPartialFile() throws Exception {
        byte[] payload = "tampered-rootfs-fixture".getBytes(StandardCharsets.UTF_8);
        File directory = Files.createTempDirectory("openchamber-offline-runtime-bad").toFile();
        File archive = new File(directory, "runtime.tar.gz");
        boolean rejected = false;
        try {
            UbuntuRootfsInstaller.copyBundledArchive(
                new ByteArrayInputStream(payload), archive, "0".repeat(64), 1024L
            );
        } catch (java.io.IOException expected) {
            rejected = true;
        }

        assertTrue(rejected);
        assertFalse(archive.exists());
        assertFalse(new File(directory, "runtime.tar.gz.part").exists());
        directory.delete();
    }

    @Test
    public void rejectsBundledArchiveLargerThanConfiguredLimit() throws Exception {
        byte[] payload = "too-large".getBytes(StandardCharsets.UTF_8);
        File directory = Files.createTempDirectory("openchamber-offline-runtime-size").toFile();
        File archive = new File(directory, "runtime.tar.gz");
        boolean rejected = false;
        try {
            UbuntuRootfsInstaller.copyBundledArchive(
                new ByteArrayInputStream(payload), archive,
                UbuntuRootfsInstaller.sha256Hex(payload), 2L
            );
        } catch (java.io.IOException expected) {
            rejected = true;
        }

        assertTrue(rejected);
        assertFalse(archive.exists());
        assertFalse(new File(directory, "runtime.tar.gz.part").exists());
        directory.delete();
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsRelativeBusyboxPath() {
        UbuntuRootfsInstaller.buildInstallScript("busybox", "/cache/rootfs.tar.gz", "/data/rootfs");
    }
}
