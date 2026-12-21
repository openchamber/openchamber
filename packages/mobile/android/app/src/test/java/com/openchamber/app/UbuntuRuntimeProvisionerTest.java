package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import org.junit.Test;

public class UbuntuRuntimeProvisionerTest {
    @Test
    public void pinsNodeBunAndPublishedOpenChamberPackageVersions() {
        assertEquals("26.15.1", UbuntuRuntimeProvisioner.NODE_VERSION);
        assertEquals("1.4.5", UbuntuRuntimeProvisioner.BUN_VERSION);
        assertEquals("2.11.0", UbuntuRuntimeProvisioner.OPENCHAMBER_VERSION);
        assertTrue(UbuntuRuntimeProvisioner.NODE_SHA256.length() == 64);
        assertTrue(UbuntuRuntimeProvisioner.BUN_SHA256.length() == 64);
        assertTrue(UbuntuRuntimeProvisioner.NODE_URL.endsWith("node-v26.15.1-linux-arm64.tar.xz"));
        assertTrue(UbuntuRuntimeProvisioner.BUN_URL.endsWith("bun-linux-aarch64.zip"));
    }

    @Test
    public void provisionsSystemToolsThenNodeBunThenDropsToAppUidForNpmInstall() {
        String script = UbuntuRuntimeProvisioner.buildProvisionScript(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/files/local-linux/ubuntu-24.04.5/chroot/rootfs",
            "/data/user/0/com.openchamber.app/files/openchamber-workspace",
            "/storage/emulated/0",
            "/data/user/0/com.openchamber.app/cache/node.tar.xz",
            "/data/user/0/com.openchamber.app/cache/bun.zip",
            10234,
            10234,
            Arrays.asList(1015, 1028),
            Arrays.asList("192.0.2.53", "2001:db8::53")
        );

        assertTrue(script.contains("unshare -m --propagation private"));
        assertTrue(script.contains("apt-get update"));
        assertTrue(script.contains("build-essential"));
        assertTrue(script.contains("tar -xJf"));
        assertTrue(script.contains("unzip -oq"));
        assertTrue(script.contains("bun-linux-aarch64/bun"));
        assertTrue(script.contains("OPENCHAMBER_BUN_BINARY_MISSING"));
        assertTrue(script.contains("setpriv --reuid 10234 --regid 10234 --groups 1015,1028 --no-new-privs"));
        assertTrue(script.contains("npm install --omit=dev"));
        assertTrue(script.contains("opencode-server/assets/manifest.json"));
        assertTrue(script.contains("resolvePackageBundledOpenCodeServerDir"));
        assertTrue(script.contains("canRunBundledOpenCodeServer"));
        assertTrue(script.contains("mobile-server.mjs"));
        assertTrue(script.contains("startWebUiServer"));
        assertTrue(script.contains("OPENCHAMBER_LOCAL_SERVER_READY"));
        assertTrue(script.contains("cd /opt/openchamber"));
        assertTrue(script.contains("cd /opt/openchamber && node -e"));
        assertTrue(script.contains("node-pty"));
        assertTrue(script.contains("OPENCHAMBER_PTY_OK"));
        assertTrue(script.contains("OPENCHAMBER_PTY_VERIFY_FAILED"));
        assertTrue(script.contains("runtime_revision=2"));
        assertTrue(script.contains("@openchamber/web@2.11.0"));
        assertTrue(script.contains(UbuntuRuntimeProvisioner.READY_MARKER));
        assertTrue(script.contains("mount -o bind"));
        assertTrue(script.contains("/storage/emulated/0"));
        assertTrue(script.contains("/sdcard"));
        assertTrue(script.contains("/workspace"));
    }

    @Test
    public void aptFailureMarkersPreserveTheOriginalPackageManagerExitCode() {
        String script = UbuntuRuntimeProvisioner.buildProvisionScript(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/files/local-linux/rootfs",
            "/data/user/0/com.openchamber.app/files/openchamber-workspace",
            "/storage/emulated/0",
            "/data/user/0/com.openchamber.app/cache/node.tar.xz",
            "/data/user/0/com.openchamber.app/cache/bun.zip",
            10234,
            10234,
            Arrays.asList(1015, 1028),
            Arrays.asList("192.0.2.53")
        );

        assertTrue(script.contains("OPENCHAMBER_APT_UPDATE_FAILED"));
        assertTrue(script.contains("OPENCHAMBER_APT_INSTALL_FAILED"));
        assertTrue(script.contains("OPENCHAMBER_APT_EXIT_CODE=$APT_EXIT_CODE"));
    }


    @Test
    public void parsesAptDownloadStatusAsPercentageAndKeepsDescriptionColons() {
        UbuntuRuntimeProvisioner.AptDownloadProgress progress =
            UbuntuRuntimeProvisioner.parseAptDownloadProgress(
                "dlstatus:1:42.5:Downloading file 1 of 3 (https://archive.ubuntu.com/path:443)"
            );

        assertTrue(progress != null);
        assertEquals(42.5, progress.percent, 0.001);
        assertEquals("Downloading file 1 of 3 (https://archive.ubuntu.com/path:443)", progress.description);
    }

    @Test
    public void clampsAptDownloadPercentAndRejectsMalformedStatusLines() {
        UbuntuRuntimeProvisioner.AptDownloadProgress progress =
            UbuntuRuntimeProvisioner.parseAptDownloadProgress("dlstatus:3:125:Fetching packages");
        assertTrue(progress != null);
        assertEquals(100.0, progress.percent, 0.001);
        assertTrue(UbuntuRuntimeProvisioner.parseAptDownloadProgress("dlstatus:one:unknown:") == null);
        assertTrue(UbuntuRuntimeProvisioner.parseAptDownloadProgress("pmstatus:pkg:30:Unpacking") == null);
    }

    @Test
    public void rejectsMissingDnsAndInvalidIds() {
        assertFalse(UbuntuRuntimeProvisioner.hasValidDnsServers(null));
        assertFalse(UbuntuRuntimeProvisioner.hasValidDnsServers(Arrays.asList("not-an-ip")));
        assertFalse(UbuntuRuntimeProvisioner.hasValidDnsServers(Arrays.asList("fe80::1%wlan0")));
        assertTrue(UbuntuRuntimeProvisioner.hasValidDnsServers(Arrays.asList("1.1.1.1", "2001:4860:4860::8888")));
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsUnsafeRuntimePaths() {
        UbuntuRuntimeProvisioner.buildProvisionScript(
            "busybox", "/rootfs", "/workspace", "/storage/emulated/0",
            "/cache/node.tar.xz", "/cache/bun.zip", 10234, 10234, Arrays.asList(1015, 1028), Arrays.asList("1.1.1.1")
        );
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsRootOrSystemUidForAgentInstaller() {
        UbuntuRuntimeProvisioner.buildProvisionScript(
            "/data/adb/busybox", "/rootfs", "/workspace", "/storage/emulated/0",
            "/cache/node.tar.xz", "/cache/bun.zip", 0, 0, Arrays.asList(1015, 1028), Arrays.asList("1.1.1.1")
        );
    }

    @Test
    public void setsUbuntuGuestPathBeforeRunningAptAndNodeVerification() {
        String script = UbuntuRuntimeProvisioner.buildProvisionScript(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/files/local-linux/rootfs",
            "/data/user/0/com.openchamber.app/files/openchamber-workspace",
            "/storage/emulated/0",
            "/data/user/0/com.openchamber.app/cache/node.tar.xz",
            "/data/user/0/com.openchamber.app/cache/bun.zip",
            10234,
            10234,
            Arrays.asList(1015, 1028),
            Arrays.asList("192.0.2.53")
        );
        String guestPath = "export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
        int aptPosition = script.indexOf("apt-get update");
        int setupPathPosition = script.indexOf(guestPath);
        int verifyPathPosition = script.lastIndexOf(guestPath);
        int nodeVerifyPosition = script.indexOf("resolvePackageBundledOpenCodeServerDir");

        assertTrue(setupPathPosition >= 0 && setupPathPosition < aptPosition);
        assertTrue(verifyPathPosition > aptPosition && verifyPathPosition < nodeVerifyPosition);
    }


    @Test
    public void clearsAndroidHostEnvironmentBeforeEveryUbuntuChrootStage() {
        String script = UbuntuRuntimeProvisioner.buildProvisionScript(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/files/local-linux/rootfs",
            "/data/user/0/com.openchamber.app/files/openchamber-workspace",
            "/storage/emulated/0",
            "/data/user/0/com.openchamber.app/cache/node.tar.xz",
            "/data/user/0/com.openchamber.app/cache/bun.zip",
            10234,
            10234,
            Arrays.asList(1015, 1028),
            Arrays.asList("192.0.2.53")
        );

        String cleanRootEnvironment =
            "\"$BB\" chroot \"$ROOTFS\" /usr/bin/env -i "
            + "HOME=/root USER=root LOGNAME=root SHELL=/bin/sh TERM=dumb "
            + "LANG=C.UTF-8 LC_ALL=C.UTF-8 TMPDIR=/tmp TMP=/tmp TEMP=/tmp PATH=";
        assertEquals(3, countOccurrences(script, cleanRootEnvironment));
        assertTrue(script.contains("setpriv --reuid 10234 --regid 10234"));
        assertTrue(script.contains("USER=openchamber LOGNAME=openchamber"));
        assertTrue(script.contains("TMPDIR=/tmp TMP=/tmp TEMP=/tmp"));
    }

    private static int countOccurrences(String value, String needle) {
        int count = 0;
        int offset = 0;
        while ((offset = value.indexOf(needle, offset)) >= 0) {
            count++;
            offset += needle.length();
        }
        return count;
    }

}
