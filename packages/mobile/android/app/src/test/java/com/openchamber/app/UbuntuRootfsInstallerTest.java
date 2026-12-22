package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertFalse;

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
        assertTrue(script.indexOf("tar -xzpf") < script.indexOf("version=24.04.5"));
        assertTrue(script.contains("storage/emulated/0"));
        assertTrue(script.contains("/workspace"));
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

    @Test(expected = IllegalArgumentException.class)
    public void rejectsRelativeBusyboxPath() {
        UbuntuRootfsInstaller.buildInstallScript("busybox", "/cache/rootfs.tar.gz", "/data/rootfs");
    }
}
