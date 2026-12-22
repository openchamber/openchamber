package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import org.junit.Test;

public class UbuntuRuntimeProvisionerTest {
    @Test
    public void offlineBundleRequiredResultRetainsAnActionableMessageWithoutDownload() {
        UbuntuRuntimeProvisioner.Result result = new UbuntuRuntimeProvisioner.Result(
            UbuntuRuntimeProvisioner.Status.OFFLINE_BUNDLE_REQUIRED,
            null,
            0L,
            "This installation requires the complete runtime bundled in the APK"
        );

        assertEquals(UbuntuRuntimeProvisioner.Status.OFFLINE_BUNDLE_REQUIRED, result.status);
        assertEquals(0L, result.downloadedBytes);
        assertEquals(-1, result.exitCode);
        assertFalse(result.timedOut);
        assertEquals("This installation requires the complete runtime bundled in the APK", result.output);
    }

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
        assertTrue(RootCommandProcessGroup.wrapCommand(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/no_backup/local-linux/ubuntu-runtime-provision.pgid",
            script
        ).contains("setsid"));
        assertTrue(script.contains("openchamber-bootstrap.sources"));
        assertTrue(script.contains("Acquire::Languages=none"));
        assertTrue(script.contains("Components: main"));
        assertTrue(script.contains("Architectures: arm64"));
        assertTrue(script.contains("Suites: noble-security"));
        assertTrue(script.contains("OPENCHAMBER_SOURCES\necho OPENCHAMBER_STAGE:apt_update"));
        assertTrue(script.contains("Dir::Etc::sourceparts=-"));
        assertTrue(script.contains("APT::Get::List-Cleanup=1"));
        assertTrue(script.contains("apt-get clean"));
        assertTrue(script.contains("git"));
        assertTrue(script.contains("openssh-client"));
        assertFalse(script.contains("build-essential"));
        assertFalse(script.contains("python3"));
        assertFalse(script.contains("ripgrep"));
        assertTrue(script.contains(": > \"$ROOTFS/tmp/node.tar.xz\""));
        assertTrue(script.contains(": > \"$ROOTFS/tmp/bun.zip\""));
        assertTrue(script.contains("mount -o bind \"$NODE_ARCHIVE\" \"$ROOTFS/tmp/node.tar.xz\""));
        assertTrue(script.contains("mount -o bind \"$BUN_ARCHIVE\" \"$ROOTFS/tmp/bun.zip\""));
        assertTrue(script.contains("tar -xJf /tmp/node.tar.xz"));
        assertTrue(script.contains("unzip -oq /tmp/bun.zip"));
        assertFalse(script.contains("$ROOTFS/tmp/'/data/"));
        assertFalse(script.contains("/tmp/'/data/"));
        assertTrue(script.contains("bun-linux-aarch64/bun"));
        assertTrue(script.contains("OPENCHAMBER_BUN_BINARY_MISSING"));
        assertTrue(script.contains("setpriv --reuid 10234 --regid 10234 --groups 1015,1028 --no-new-privs"));
        assertTrue(script.contains("npm install --omit=dev"));
        assertTrue(script.contains("--prefer-offline"));
        assertFalse(script.contains("/opt/openchamber/node_modules /opt/openchamber/package-lock.json"));
        assertTrue(script.contains("opencode-server/assets/manifest.json"));
        assertTrue(script.contains("\"allowScripts\":{\"node-pty@1.2.0-beta.19\":true,\"@parcel/watcher@2.5.1\":true}"));
        assertTrue(script.contains("strict-allow-scripts=true"));
        assertTrue(script.contains("--foreground-scripts"));
        assertTrue(script.contains("OPENCHAMBER_STAGE:verify_server_resolution"));
        assertTrue(script.contains("OPENCHAMBER_STAGE:verify_engine_package"));
        assertTrue(script.contains("OPENCHAMBER_STAGE:verify_pty"));
        assertTrue(script.contains("import.meta.resolve"));
        assertTrue(script.contains("existsSync(new URL(resolved))"));
        assertTrue(script.contains("OPENCHAMBER_SERVER_RESOLVE_FAILED"));
        assertTrue(script.contains("OPENCHAMBER_ENGINE_ENTRY_MISSING"));
        assertTrue(script.contains("OPENCHAMBER_ENGINE_ASSETS_MISSING"));
        assertFalse(script.contains("import(\"@openchamber/web/server/index.js\")"));
        assertFalse(script.contains("import(\"@openchamber/web/server/lib/opencode/bundled-opencode-server.js\")"));
        assertTrue(script.contains("mobile-server.mjs"));
        assertTrue(script.contains("startWebUiServer"));
        assertTrue(script.contains("OPENCHAMBER_LOCAL_SERVER_READY"));
        assertTrue(script.contains("cd /opt/openchamber"));
        assertTrue(script.contains("cd /opt/openchamber && node --input-type=module -e"));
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
        assertTrue(script.contains("APT::Get::List-Cleanup=1"));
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
    public void downloadsNodeAndBunAtTheSameTimeAndAggregatesTheirProgress() throws Exception {
        java.util.concurrent.CountDownLatch bothStarted = new java.util.concurrent.CountDownLatch(2);
        java.util.concurrent.atomic.AtomicInteger activeDownloads = new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.atomic.AtomicInteger maximumConcurrentDownloads = new java.util.concurrent.atomic.AtomicInteger();
        java.util.List<String> progressPhases = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        java.util.List<Long> progressBytes = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        java.util.List<Long> progressTotals = java.util.Collections.synchronizedList(new java.util.ArrayList<>());

        UbuntuRuntimeProvisioner.RuntimeArtifactDownloads results =
            UbuntuRuntimeProvisioner.downloadRuntimeArtifacts((nodeArtifact, progress) -> {
                int active = activeDownloads.incrementAndGet();
                maximumConcurrentDownloads.updateAndGet(previous -> Math.max(previous, active));
                bothStarted.countDown();
                try {
                    assertTrue("Node.js and Bun downloads should overlap",
                        bothStarted.await(5, java.util.concurrent.TimeUnit.SECONDS));
                    progress.onProgress(
                        nodeArtifact ? "download_node" : "download_bun",
                        nodeArtifact ? "Node.js" : "Bun",
                        nodeArtifact ? 100L : 200L,
                        nodeArtifact ? 1_000L : 2_000L,
                        nodeArtifact ? 10L : 20L
                    );
                    return new RuntimeArtifactDownloader.Result(true, false, 0L, 1L, false, null);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new AssertionError(interrupted);
                } finally {
                    activeDownloads.decrementAndGet();
                }
            }, (phase, artifact, downloadedBytes, totalBytes, bytesPerSecond) -> {
                progressPhases.add(phase);
                progressBytes.add(downloadedBytes);
                progressTotals.add(totalBytes);
            });

        assertTrue(results.node.success);
        assertTrue(results.bun.success);
        assertEquals(2, maximumConcurrentDownloads.get());
        assertTrue(progressPhases.contains("download_runtime_assets"));
        assertEquals(Long.valueOf(300L), progressBytes.get(progressBytes.size() - 1));
        assertEquals(Long.valueOf(3_000L), progressTotals.get(progressTotals.size() - 1));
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
        int aptPosition = script.indexOf("apt-get -o Dir::Etc::sourcelist=/tmp/openchamber-bootstrap.sources");
        int setupPathPosition = script.indexOf(guestPath);
        int verifyPathPosition = script.lastIndexOf(guestPath);
        int nodeVerifyPosition = script.indexOf("OPENCHAMBER_STAGE:verify_server_resolution");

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

    @Test
    public void forwardsAptStageMarkersToTheRuntimeProgressListener() {
        java.util.List<String> phases = new java.util.ArrayList<>();
        String output = "OPENCHAMBER_STAGE:apt_update\n"
            + "OPENCHAMBER_STAGE:apt_install\n";
        UbuntuRuntimeProvisioner.BoundedOutput reader =
            new UbuntuRuntimeProvisioner.BoundedOutput();

        reader.read(
            new java.io.ByteArrayInputStream(output.getBytes(java.nio.charset.StandardCharsets.UTF_8)),
            (phase, artifact, downloadedBytes, totalBytes, bytesPerSecond) -> phases.add(phase)
        );

        assertEquals(Arrays.asList("apt_update", "apt_install"), phases);
    }

    @Test
    public void keepsTheBeginningAndEndOfLongProcessOutputForDiagnostics() {
        UbuntuRuntimeProvisioner.BoundedLogBuffer buffer =
            new UbuntuRuntimeProvisioner.BoundedLogBuffer();
        byte[] start = "OPENCHAMBER_STAGE:apt_install\n".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        byte[] middle = new byte[40 * 1024];
        java.util.Arrays.fill(middle, (byte) 'x');
        byte[] end = "OPENCHAMBER_APT_EXIT_CODE=124\n".getBytes(java.nio.charset.StandardCharsets.UTF_8);

        buffer.append(start, 0, start.length);
        buffer.append(middle, 0, middle.length);
        buffer.append(end, 0, end.length);

        String output = buffer.text();
        assertTrue(output.startsWith("OPENCHAMBER_STAGE:apt_install"));
        assertTrue(output.contains("middle output truncated"));
        assertTrue(output.endsWith("OPENCHAMBER_APT_EXIT_CODE=124\n"));
        assertTrue(output.length() < 25 * 1024);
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
