package com.openchamber.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.os.Build;
import android.os.StatFs;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;


/**
 * Verifies the Node, Bun and OpenChamber runtime preinstalled in the APK-embedded Ubuntu image.
 * Production first-use setup never runs apt, npm, or network artifact downloads on the phone.
 */
final class UbuntuRuntimeProvisioner {
    static final String NODE_VERSION = "26.15.1";
    static final String BUN_VERSION = "1.4.5";
    static final String OPENCHAMBER_VERSION = "2.11.0";

    static final String NODE_URL =
        "https://nodejs.org/dist/v" + NODE_VERSION + "/node-v" + NODE_VERSION + "-linux-arm64.tar.xz";
    static final String NODE_SHA256 = "47740c479c839dec174bfffccda8207540211c4d33031759fa168472f2fa6420";

    static final String BUN_URL =
        "https://github.com/oven-sh/bun/releases/download/bun-v" + BUN_VERSION + "/bun-linux-aarch64.zip";
    static final String BUN_SHA256 = "18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84";

    static final String READY_MARKER = ".openchamber-runtime-ready";
    static final long MAX_NODE_BYTES = 96L * 1024L * 1024L;
    static final long MAX_BUN_BYTES = 80L * 1024L * 1024L;
    static final long MINIMUM_FREE_BYTES = 1_500L * 1024L * 1024L;
    private static final long INSTALL_TIMEOUT_MS = 20L * 60L * 1000L;
    private static final String NODE_ARCHIVE = "node-v" + NODE_VERSION + "-linux-arm64.tar.xz";
    private static final String BUN_ARCHIVE = "bun-linux-aarch64.zip";
    private static final String NODE_GUEST_ARCHIVE = "node.tar.xz";
    private static final String BUN_GUEST_ARCHIVE = "bun.zip";
    private static final String GUEST_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
    private static final String ROOT_GUEST_ENV =
        "/usr/bin/env -i HOME=/root USER=root LOGNAME=root SHELL=/bin/sh TERM=dumb "
        + "LANG=C.UTF-8 LC_ALL=C.UTF-8 TMPDIR=/tmp TMP=/tmp TEMP=/tmp PATH=" + GUEST_PATH;
    private static final String APP_GUEST_ENV =
        "/usr/bin/env -i HOME=/home/openchamber USER=openchamber LOGNAME=openchamber SHELL=/bin/bash "
        + "TERM=dumb LANG=C.UTF-8 LC_ALL=C.UTF-8 TMPDIR=/tmp TMP=/tmp TEMP=/tmp "
        + "NPM_CONFIG_CACHE=/home/openchamber/.npm-cache NPM_CONFIG_PREFER_OFFLINE=true PATH=" + GUEST_PATH;

    enum Status {
        READY,
        ALREADY_READY,
        UNSUPPORTED_ABI,
        ROOTFS_NOT_READY,
        DNS_UNAVAILABLE,
        SHARED_STORAGE_PERMISSION_REQUIRED,
        INSUFFICIENT_STORAGE,
        SU_UNAVAILABLE,
        ROOT_DENIED,
        BUSYBOX_MISSING,
        DOWNLOAD_FAILED,
        CHECKSUM_FAILED,
        APT_FAILED,
        NPM_FAILED,
        TIMEOUT,
        INSTALL_FAILED,
        OFFLINE_BUNDLE_REQUIRED
    }

    static final class Result {
        final Status status;
        final String installDirectory;
        final long downloadedBytes;
        final int exitCode;
        final boolean timedOut;
        final String output;

        Result(Status status, String installDirectory, long downloadedBytes) {
            this(status, installDirectory, downloadedBytes, Integer.MIN_VALUE, false, "");
        }

        Result(Status status, String installDirectory, long downloadedBytes, String output) {
            this(status, installDirectory, downloadedBytes, -1, false, output);
        }

        Result(Status status, String installDirectory, long downloadedBytes, int exitCode, boolean timedOut, String output) {
            this.status = status;
            this.installDirectory = installDirectory;
            this.downloadedBytes = downloadedBytes;
            this.exitCode = exitCode;
            this.timedOut = timedOut;
            this.output = output == null ? "" : output;
        }
    }

    private UbuntuRuntimeProvisioner() {}

    static Result install(
        Context context,
        String busyboxPath,
        int appUid,
        int appGid,
        List<Integer> supplementaryGroups
    ) {
        return install(context, busyboxPath, appUid, appGid, supplementaryGroups, null);
    }

    static Result install(
        Context context,
        String busyboxPath,
        int appUid,
        int appGid,
        List<Integer> supplementaryGroups,
        RuntimeProgressListener progress
    ) {
        if (!supportsArm64()) return new Result(Status.UNSUPPORTED_ABI, null, 0L);
        if (!isSafeId(appUid) || !isSafeId(appGid)) {
            return new Result(Status.INSTALL_FAILED, null, 0L);
        }

        String suPath = RootRuntimeProbe.findSuExecutable();
        if (suPath == null) return new Result(Status.SU_UNAVAILABLE, null, 0L);
        if (!isAbsoluteSafePath(busyboxPath)) return new Result(Status.BUSYBOX_MISSING, null, 0L);

        File rootfs = UbuntuRootfsInstaller.rootfsDirectory(context);
        if (!UbuntuRootfsInstaller.isReady(rootfs)) {
            return new Result(Status.ROOTFS_NOT_READY, null, 0L);
        }
        File workspace = UbuntuRootfsInstaller.workspaceDirectory(context);
        if (!workspace.isDirectory() || !workspace.canWrite()) {
            return new Result(Status.INSTALL_FAILED, null, 0L);
        }
        if (isReady(rootfs)) {
            return new Result(Status.ALREADY_READY, "/opt/openchamber", 0L);
        }
        boolean allowOnlineBootstrap = context.getSharedPreferences(
            "openchamber_local_linux_runtime", Context.MODE_PRIVATE
        ).getBoolean("allow_online_runtime_bootstrap", false);
        if (!allowOnlineBootstrap) {
            return new Result(Status.OFFLINE_BUNDLE_REQUIRED, null, 0L,
                "This installation requires the complete runtime bundled in the APK");
        }
        if (!hasPhoneStorageAccess(context)) {
            return new Result(Status.SHARED_STORAGE_PERMISSION_REQUIRED, null, 0L);
        }

        List<String> dnsServers = getDnsServers(context);
        if (!hasValidDnsServers(dnsServers)) return new Result(Status.DNS_UNAVAILABLE, null, 0L);

        long availableBytes;
        try {
            availableBytes = new StatFs(context.getFilesDir().getAbsolutePath()).getAvailableBytes();
        } catch (RuntimeException error) {
            return new Result(Status.INSUFFICIENT_STORAGE, null, 0L);
        }
        if (availableBytes < MINIMUM_FREE_BYTES) {
            return new Result(Status.INSUFFICIENT_STORAGE, null, 0L);
        }

        File artifactDirectory;
        try {
            artifactDirectory = RuntimeArtifactDownloader.cacheDirectory(context);
        } catch (IOException error) {
            return new Result(Status.DOWNLOAD_FAILED, null, 0L, -1, false,
                error.getClass().getSimpleName() + ": " + error.getMessage());
        }
        File nodeArchive = new File(artifactDirectory, NODE_ARCHIVE);
        File bunArchive = new File(artifactDirectory, BUN_ARCHIVE);
        long downloadedBytes = 0L;
        try {
            RuntimeArtifactDownloads artifacts = downloadRuntimeArtifacts(
                (nodeArtifact, artifactProgress) -> downloadRuntimeArtifact(
                    nodeArtifact, nodeArchive, bunArchive, artifactProgress
                ),
                progress
            );
            RuntimeArtifactDownloader.Result node = artifacts.node;
            RuntimeArtifactDownloader.Result bun = artifacts.bun;
            downloadedBytes += node.downloadedBytes + bun.downloadedBytes;

            if (!node.success || !bun.success) {
                RuntimeArtifactDownloader.Result failed = !node.success ? node : bun;
                String artifactName = !node.success ? "Node.js" : "Bun";
                Status failureStatus = failed.checksumFailure
                    ? Status.CHECKSUM_FAILED
                    : Status.DOWNLOAD_FAILED;
                String otherFailure = !node.success && !bun.success
                    ? "; Bun download: " + bun.error
                    : "";
                return new Result(
                    failureStatus,
                    null,
                    downloadedBytes,
                    -1,
                    false,
                    artifactName + " download: " + failed.error + otherFailure
                );
            }

            String script = buildProvisionScript(
                busyboxPath,
                rootfs.getAbsolutePath(),
                workspace.getAbsolutePath(),
                "/storage/emulated/0",
                nodeArchive.getAbsolutePath(),
                bunArchive.getAbsolutePath(),
                appUid,
                appGid,
                supplementaryGroups,
                dnsServers
            );
            reportProgress(progress, "starting_provision", "Preparing Ubuntu packages", 0L, -1L, 0L);
            File processGroupFile = RootCommandProcessGroup.markerFile(context, "ubuntu-runtime-provision.pgid");
            CommandResult command = runAsRoot(
                suPath, busyboxPath, processGroupFile, script, INSTALL_TIMEOUT_MS, progress
            );
            if (!command.cleanupVerified) {
                Status cleanupStatus = command.timedOut ? Status.TIMEOUT : Status.INSTALL_FAILED;
                return new Result(
                    cleanupStatus,
                    null,
                    downloadedBytes,
                    command.exitCode,
                    command.timedOut,
                    command.output + "\nOPENCHAMBER_PROCESS_GROUP_CLEANUP_FAILED: retained "
                        + processGroupFile.getName()
                );
            }
            if (command.timedOut) return new Result(Status.TIMEOUT, null, downloadedBytes, command.exitCode, true, command.output);
            if (command.exitCode == 77) return new Result(Status.ROOT_DENIED, null, downloadedBytes, command.exitCode, false, command.output);
            if (command.exitCode == 78) return new Result(Status.BUSYBOX_MISSING, null, downloadedBytes, command.exitCode, false, command.output);
            if (command.exitCode == 91) return new Result(Status.APT_FAILED, null, downloadedBytes, command.exitCode, false, command.output);
            if (command.exitCode == 94) return new Result(Status.NPM_FAILED, null, downloadedBytes, command.exitCode, false, command.output);
            if (command.exitCode != 0 || !isReady(rootfs)) {
                return new Result(Status.INSTALL_FAILED, null, downloadedBytes, command.exitCode, false, command.output);
            }
            nodeArchive.delete();
            new File(nodeArchive.getParentFile(), nodeArchive.getName() + ".part").delete();
            bunArchive.delete();
            new File(bunArchive.getParentFile(), bunArchive.getName() + ".part").delete();
            reportProgress(progress, "runtime_ready", "OpenChamber runtime", 1L, 1L, 0L);
            return new Result(Status.READY, "/opt/openchamber", downloadedBytes);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return new Result(Status.TIMEOUT, null, downloadedBytes, -1, true,
                "Runtime artifact download was interrupted");
        } catch (ExecutionException failure) {
            Throwable cause = failure.getCause() == null ? failure : failure.getCause();
            return new Result(Status.DOWNLOAD_FAILED, null, downloadedBytes, -1, false,
                "Runtime artifact download failed: " + cause.getClass().getSimpleName() + ": " + cause.getMessage());
        } catch (RuntimeException error) {
            return new Result(Status.DOWNLOAD_FAILED, null, downloadedBytes, -1, false,
                error.getClass().getSimpleName() + ": " + error.getMessage());
        }
    }

    interface RuntimeArtifactDownloadOperation {
        RuntimeArtifactDownloader.Result download(boolean nodeArtifact, RuntimeProgressListener progress);
    }

    static final class RuntimeArtifactDownloads {
        final RuntimeArtifactDownloader.Result node;
        final RuntimeArtifactDownloader.Result bun;

        RuntimeArtifactDownloads(
            RuntimeArtifactDownloader.Result node,
            RuntimeArtifactDownloader.Result bun
        ) {
            this.node = node;
            this.bun = bun;
        }
    }

    private static final class CompletedArtifactDownload {
        final boolean nodeArtifact;
        final RuntimeArtifactDownloader.Result result;

        CompletedArtifactDownload(boolean nodeArtifact, RuntimeArtifactDownloader.Result result) {
            this.nodeArtifact = nodeArtifact;
            this.result = result;
        }
    }

    static RuntimeArtifactDownloads downloadRuntimeArtifacts(
        RuntimeArtifactDownloadOperation operation,
        RuntimeProgressListener progress
    ) throws InterruptedException, ExecutionException {
        CombinedRuntimeDownloadProgress combinedProgress = new CombinedRuntimeDownloadProgress(progress);
        ExecutorService executor = Executors.newFixedThreadPool(2, runnable -> {
            Thread thread = new Thread(runnable, "openchamber-runtime-artifact-download");
            thread.setDaemon(true);
            return thread;
        });
        ExecutorCompletionService<CompletedArtifactDownload> completion =
            new ExecutorCompletionService<>(executor);
        completion.submit(() -> new CompletedArtifactDownload(
            true, operation.download(true, combinedProgress.nodeListener())
        ));
        completion.submit(() -> new CompletedArtifactDownload(
            false, operation.download(false, combinedProgress.bunListener())
        ));

        RuntimeArtifactDownloader.Result node = null;
        RuntimeArtifactDownloader.Result bun = null;
        try {
            for (int completed = 0; completed < 2; completed++) {
                CompletedArtifactDownload result = completion.take().get();
                if (result.nodeArtifact) node = result.result;
                else bun = result.result;
            }
            if (node == null || bun == null) {
                throw new ExecutionException(new IllegalStateException("A runtime artifact download returned no result"));
            }
            return new RuntimeArtifactDownloads(node, bun);
        } finally {
            executor.shutdownNow();
        }
    }

    private static RuntimeArtifactDownloader.Result downloadRuntimeArtifact(
        boolean nodeArtifact,
        File nodeArchive,
        File bunArchive,
        RuntimeProgressListener progress
    ) {
        try {
            return nodeArtifact
                ? RuntimeArtifactDownloader.download(
                    NODE_URL, NODE_SHA256, nodeArchive, MAX_NODE_BYTES,
                    "download_node", "Node.js " + NODE_VERSION, progress
                )
                : RuntimeArtifactDownloader.download(
                    BUN_URL, BUN_SHA256, bunArchive, MAX_BUN_BYTES,
                    "download_bun", "Bun " + BUN_VERSION, progress
                );
        } catch (IOException | NoSuchAlgorithmException | RuntimeException failure) {
            return new RuntimeArtifactDownloader.Result(
                false,
                false,
                0L,
                -1L,
                false,
                failure.getClass().getSimpleName() + ": " + failure.getMessage()
            );
        }
    }

    static final class CombinedRuntimeDownloadProgress {
        private final RuntimeProgressListener listener;
        private long nodeDownloadedBytes;
        private long nodeTotalBytes = -1L;
        private long nodeBytesPerSecond;
        private long bunDownloadedBytes;
        private long bunTotalBytes = -1L;
        private long bunBytesPerSecond;

        CombinedRuntimeDownloadProgress(RuntimeProgressListener listener) {
            this.listener = listener;
        }

        RuntimeProgressListener nodeListener() {
            return (phase, artifact, downloadedBytes, totalBytes, bytesPerSecond) ->
                report(true, downloadedBytes, totalBytes, bytesPerSecond);
        }

        RuntimeProgressListener bunListener() {
            return (phase, artifact, downloadedBytes, totalBytes, bytesPerSecond) ->
                report(false, downloadedBytes, totalBytes, bytesPerSecond);
        }

        private synchronized void report(
            boolean nodeArtifact,
            long downloadedBytes,
            long totalBytes,
            long bytesPerSecond
        ) {
            if (nodeArtifact) {
                nodeDownloadedBytes = downloadedBytes;
                nodeTotalBytes = totalBytes;
                nodeBytesPerSecond = bytesPerSecond;
            } else {
                bunDownloadedBytes = downloadedBytes;
                bunTotalBytes = totalBytes;
                bunBytesPerSecond = bytesPerSecond;
            }
            if (listener == null) return;
            long combinedTotal = nodeTotalBytes > 0L && bunTotalBytes > 0L
                ? nodeTotalBytes + bunTotalBytes
                : -1L;
            listener.onProgress(
                "download_runtime_assets",
                "Node.js and Bun",
                nodeDownloadedBytes + bunDownloadedBytes,
                combinedTotal,
                nodeBytesPerSecond + bunBytesPerSecond
            );
        }
    }

    static boolean isReady(File rootfs) {
        File marker = new File(rootfs, "opt/openchamber/" + READY_MARKER);
        if (!marker.isFile()) return false;
        try (InputStream input = new FileInputStream(marker)) {
            byte[] bytes = new byte[512];
            int count = input.read(bytes);
            if (count <= 0) return false;
            String value = new String(bytes, 0, count, java.nio.charset.StandardCharsets.UTF_8);
            return value.contains("node=" + NODE_VERSION)
                && value.contains("bun=" + BUN_VERSION)
                && value.contains("openchamber=" + OPENCHAMBER_VERSION)
                && value.contains("runtime_revision=4")
                && value.contains("offline_bundle=1");
        } catch (IOException error) {
            return false;
        }
    }

    private static void reportProgress(
        RuntimeProgressListener progress,
        String phase,
        String artifact,
        long downloadedBytes,
        long totalBytes,
        long bytesPerSecond
    ) {
        if (progress != null) progress.onProgress(phase, artifact, downloadedBytes, totalBytes, bytesPerSecond);
    }

    static String buildProvisionScript(
        String busyboxPath,
        String rootfsPath,
        String workspacePath,
        String androidStoragePath,
        String nodeArchivePath,
        String bunArchivePath,
        int appUid,
        int appGid,
        List<Integer> supplementaryGroups,
        List<String> dnsServers
    ) {
        requireAbsoluteSafePath("busyboxPath", busyboxPath);
        requireAbsoluteSafePath("rootfsPath", rootfsPath);
        requireAbsoluteSafePath("workspacePath", workspacePath);
        requireAbsoluteSafePath("androidStoragePath", androidStoragePath);
        requireAbsoluteSafePath("nodeArchivePath", nodeArchivePath);
        requireAbsoluteSafePath("bunArchivePath", bunArchivePath);
        if (!isSafeId(appUid) || !isSafeId(appGid)) {
            throw new IllegalArgumentException("Agent identity must be an unprivileged Android app UID/GID");
        }
        AndroidAppIdentity.setprivGroupArguments(supplementaryGroups);
        if (!hasValidDnsServers(dnsServers)) throw new IllegalArgumentException("At least one literal DNS server is required");

        String bb = shellQuote(busyboxPath);
        String rootfs = shellQuote(rootfsPath);
        String workspace = shellQuote(workspacePath);
        String storage = shellQuote(androidStoragePath);
        String nodeArchive = shellQuote(nodeArchivePath);
        String bunArchive = shellQuote(bunArchivePath);

        StringBuilder resolv = new StringBuilder();
        for (String dns : dnsServers) {
            resolv.append("nameserver ").append(dns).append("\n");
        }

        String guestSetup = ShellStrings.joinLines(
            "set -eu",
            "export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "export DEBIAN_FRONTEND=noninteractive",
            "cat > /tmp/openchamber-bootstrap.sources <<'OPENCHAMBER_SOURCES'",
            "Types: deb",
            "URIs: http://ports.ubuntu.com/ubuntu-ports/",
            "Suites: noble noble-updates noble-backports",
            "Components: main",
            "Architectures: arm64",
            "Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg",
            "",
            "Types: deb",
            "URIs: http://ports.ubuntu.com/ubuntu-ports/",
            "Suites: noble-security",
            "Components: main",
            "Architectures: arm64",
            "Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg",
            "OPENCHAMBER_SOURCES",
            "echo OPENCHAMBER_STAGE:apt_update",
            "if apt-get -o Dir::Etc::sourcelist=/tmp/openchamber-bootstrap.sources -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=1 -o Acquire::Languages=none -o Acquire::Retries=2 -o APT::Status-Fd=1 update; then :; else APT_EXIT_CODE=$?; rm -f /tmp/openchamber-bootstrap.sources; echo OPENCHAMBER_APT_UPDATE_FAILED >&2; echo OPENCHAMBER_APT_EXIT_CODE=$APT_EXIT_CODE >&2; exit 91; fi",
            "echo OPENCHAMBER_STAGE:apt_install",
            "if apt-get -o Dir::Etc::sourcelist=/tmp/openchamber-bootstrap.sources -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=1 -o Acquire::Languages=none -o Acquire::Retries=2 -o APT::Status-Fd=1 -o Dpkg::Progress-Fancy=0 -o Dpkg::Use-Pty=0 install -y --no-install-recommends --no-install-suggests bash ca-certificates curl git less libatomic1 libstdc++6 libgcc-s1 openssh-client xz-utils unzip util-linux; then rm -f /tmp/openchamber-bootstrap.sources; else APT_EXIT_CODE=$?; rm -f /tmp/openchamber-bootstrap.sources; echo OPENCHAMBER_APT_INSTALL_FAILED >&2; echo OPENCHAMBER_APT_EXIT_CODE=$APT_EXIT_CODE >&2; exit 91; fi",
            "apt-get clean",
            "echo OPENCHAMBER_STAGE:extract_node",
            "rm -rf /opt/node /opt/node-v" + NODE_VERSION + "-linux-arm64 /opt/bun",
            "mkdir -p /opt /usr/local/bin /opt/openchamber /home/openchamber /home/openchamber/.npm-cache /home/openchamber/.openchamber",
            "tar -xJf /tmp/" + NODE_GUEST_ARCHIVE + " -C /opt || { echo OPENCHAMBER_NODE_EXTRACT_FAILED >&2; exit 92; }",
            "mv /opt/node-v" + NODE_VERSION + "-linux-arm64 /opt/node",
            "ln -sf /opt/node/bin/node /usr/local/bin/node",
            "ln -sf /opt/node/bin/npm /usr/local/bin/npm",
            "ln -sf /opt/node/bin/npx /usr/local/bin/npx",
            "echo OPENCHAMBER_STAGE:extract_bun",
            "rm -rf /opt/bun-unpack /opt/bun && mkdir -p /opt/bun-unpack /opt/bun",
            "unzip -oq /tmp/" + BUN_GUEST_ARCHIVE + " -d /opt/bun-unpack || { echo OPENCHAMBER_BUN_EXTRACT_FAILED >&2; exit 93; }",
            "if [ -f /opt/bun-unpack/bun ]; then mv /opt/bun-unpack/bun /opt/bun/bun; elif [ -f /opt/bun-unpack/bun-linux-aarch64/bun ]; then mv /opt/bun-unpack/bun-linux-aarch64/bun /opt/bun/bun; else echo OPENCHAMBER_BUN_BINARY_MISSING >&2; exit 93; fi",
            "rm -rf /opt/bun-unpack",
            "chmod 0755 /opt/bun/bun",
            "ln -sf /opt/bun/bun /usr/local/bin/bun",
            "echo OPENCHAMBER_STAGE:verify_node_bun",
            "[ \"$(node --version)\" = \"v" + NODE_VERSION + "\" ] || { echo OPENCHAMBER_NODE_VERIFY_FAILED >&2; exit 93; }",
            "[ \"$(bun --version)\" = \"" + BUN_VERSION + "\" ] || { echo OPENCHAMBER_BUN_VERIFY_FAILED >&2; exit 93; }",
            "APP_UID=" + appUid,
            "APP_GID=" + appGid,
            "grep -q '^openchamber:' /etc/passwd || printf 'openchamber:x:%s:%s:OpenChamber:/home/openchamber:/bin/bash\\n' \"$APP_UID\" \"$APP_GID\" >> /etc/passwd",
            "grep -q '^openchamber:' /etc/group || printf 'openchamber:x:%s:\\n' \"$APP_GID\" >> /etc/group",
            "chown -R \"$APP_UID:$APP_GID\" /opt/openchamber /home/openchamber",
            "printf '%s\\n' '{\"private\":true,\"type\":\"module\",\"allowScripts\":{\"node-pty@1.2.0-beta.19\":true,\"@parcel/watcher@2.5.1\":true}}' > /opt/openchamber/package.json",
            "chown \"$APP_UID:$APP_GID\" /opt/openchamber/package.json",
            "printf '%s\\n' 'strict-allow-scripts=true' > /opt/openchamber/.npmrc"
        );

        String guestNpm = ShellStrings.joinWithSpaces(
            "setpriv",
            "--reuid", String.valueOf(appUid),
            "--regid", String.valueOf(appGid),
            AndroidAppIdentity.setprivGroupArguments(supplementaryGroups),
            "--no-new-privs",
            APP_GUEST_ENV,
            "/bin/sh -c " + shellQuote("echo OPENCHAMBER_STAGE:npm_install; cd /opt/openchamber && npm install --omit=dev --no-audit --no-fund --prefer-offline --foreground-scripts @openchamber/web@" + OPENCHAMBER_VERSION)
        );

        String mobileServerScript = shellQuote(LocalServerCommandBuilder.serverEntryScript());
        String guestVerify = ShellStrings.joinLines(
            "set -eu",
            "echo OPENCHAMBER_STAGE:verify_runtime",
            "export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "[ -f /opt/openchamber/node_modules/@openchamber/web/build/server/index.js ]",
            "[ -f /opt/openchamber/node_modules/@openchamber/web/build/bin/cli.js ]",
            "[ -f /opt/openchamber/node_modules/@openchamber/web/build/opencode-server/serve.mjs ]",
            "[ -f /opt/openchamber/node_modules/@openchamber/web/build/opencode-server/assets/manifest.json ]",
            "[ -x /usr/local/bin/node ]",
            "[ -x /usr/local/bin/bun ]",
            "echo OPENCHAMBER_STAGE:verify_server_resolution",
            "cd /opt/openchamber && node --input-type=module -e 'import { existsSync } from \"node:fs\"; const specifiers = [\"@openchamber/web/server/index.js\", \"@openchamber/web/server/lib/opencode/bundled-opencode-server.js\"]; for (const specifier of specifiers) { const resolved = import.meta.resolve(specifier); if (!resolved.startsWith(\"file://\") || !existsSync(new URL(resolved))) throw new Error(\"Unresolvable module: \" + specifier); }' || { echo OPENCHAMBER_SERVER_RESOLVE_FAILED >&2; exit 95; }",
            "echo OPENCHAMBER_STAGE:verify_engine_package",
            "[ -s /opt/openchamber/node_modules/@openchamber/web/build/opencode-server/serve.mjs ] || { echo OPENCHAMBER_ENGINE_ENTRY_MISSING >&2; exit 97; }",
            "[ -s /opt/openchamber/node_modules/@openchamber/web/build/opencode-server/assets/manifest.json ] || { echo OPENCHAMBER_ENGINE_ASSETS_MISSING >&2; exit 97; }",
            "echo OPENCHAMBER_STAGE:verify_pty",
            "cd /opt/openchamber && node -e 'const pty = require(\"node-pty\"); const child = pty.spawn(\"/bin/sh\", [\"-lc\", \"printf OPENCHAMBER_PTY_OK\"], { name: \"xterm-256color\", cols: 80, rows: 24, cwd: \"/workspace\", env: process.env }); let output = \"\"; let done = false; const timer = setTimeout(() => { if (!done) { child.kill(); process.exit(1); } }, 10000); timer.unref(); child.onData((value) => { output += value; }); child.onExit(({ exitCode }) => { done = true; clearTimeout(timer); if (exitCode !== 0 || !output.includes(\"OPENCHAMBER_PTY_OK\")) process.exit(1); });' || { echo OPENCHAMBER_PTY_VERIFY_FAILED >&2; exit 96; }",
            "printf '%s' " + mobileServerScript + " > /opt/openchamber/mobile-server.mjs",
            "chown " + appUid + ":" + appGid + " /opt/openchamber/mobile-server.mjs",
            "chmod 0644 /opt/openchamber/mobile-server.mjs",
            "[ -s /opt/openchamber/mobile-server.mjs ] || { echo OPENCHAMBER_SERVER_ENTRY_MISSING >&2; exit 95; }",
            "printf '%s\\n' 'node=" + NODE_VERSION + "' 'bun=" + BUN_VERSION + "' 'openchamber=" + OPENCHAMBER_VERSION + "' 'runtime_revision=2' > /opt/openchamber/" + READY_MARKER,
            "chmod 0644 /opt/openchamber/" + READY_MARKER
        );

        String inner = ShellStrings.joinLines(
            "set -eu",
            "BB=" + bb,
            "ROOTFS=" + rootfs,
            "WORKSPACE=" + workspace,
            "ANDROID_STORAGE=" + storage,
            "NODE_ARCHIVE=" + nodeArchive,
            "BUN_ARCHIVE=" + bunArchive,
            "APP_UID=" + appUid,
            "APP_GID=" + appGid,
            "[ \"$(id -u)\" = 0 ] || { echo OPENCHAMBER_ROOT_REQUIRED >&2; exit 77; }",
            "[ -x \"$BB\" ] || { echo OPENCHAMBER_BUSYBOX_MISSING >&2; exit 78; }",
            "[ -f \"$ROOTFS/" + UbuntuRootfsInstaller.READY_MARKER + "\" ] || { echo OPENCHAMBER_ROOTFS_NOT_READY >&2; exit 79; }",
            "[ -d \"$ANDROID_STORAGE\" ] || { echo OPENCHAMBER_SHARED_STORAGE_UNAVAILABLE >&2; exit 80; }",
            "[ -d \"$WORKSPACE\" ] || { echo OPENCHAMBER_WORKSPACE_UNAVAILABLE >&2; exit 81; }",
            "[ -f \"$NODE_ARCHIVE\" ] && [ -f \"$BUN_ARCHIVE\" ] || { echo OPENCHAMBER_RUNTIME_ARCHIVE_MISSING >&2; exit 82; }",
            "\"$BB\" mkdir -p \"$ROOTFS/proc\" \"$ROOTFS/dev\" \"$ROOTFS/sys\" \"$ROOTFS/tmp\" \"$ROOTFS/storage/emulated/0\" \"$ROOTFS/sdcard\" \"$ROOTFS/workspace\"",
            ": > \"$ROOTFS/tmp/" + NODE_GUEST_ARCHIVE + "\"",
            ": > \"$ROOTFS/tmp/" + BUN_GUEST_ARCHIVE + "\"",
            "\"$BB\" mount -t proc proc \"$ROOTFS/proc\" || { echo OPENCHAMBER_MOUNT_PROC_FAILED >&2; exit 83; }",
            "\"$BB\" mount -o rbind /dev \"$ROOTFS/dev\" || { echo OPENCHAMBER_MOUNT_DEV_FAILED >&2; exit 84; }",
            "\"$BB\" mount -o rbind /sys \"$ROOTFS/sys\" 2>/dev/null || true",
            "\"$BB\" mount -o bind \"$ANDROID_STORAGE\" \"$ROOTFS/storage/emulated/0\" || { echo OPENCHAMBER_MOUNT_STORAGE_FAILED >&2; exit 85; }",
            "\"$BB\" mount -o bind \"$ANDROID_STORAGE\" \"$ROOTFS/sdcard\" || { echo OPENCHAMBER_MOUNT_SDCARD_FAILED >&2; exit 86; }",
            "\"$BB\" mount -o bind \"$WORKSPACE\" \"$ROOTFS/workspace\" || { echo OPENCHAMBER_MOUNT_WORKSPACE_FAILED >&2; exit 87; }",
            "\"$BB\" mount -o bind \"$NODE_ARCHIVE\" \"$ROOTFS/tmp/" + NODE_GUEST_ARCHIVE + "\" || { echo OPENCHAMBER_NODE_ARCHIVE_MOUNT_FAILED >&2; exit 88; }",
            "\"$BB\" mount -o bind \"$BUN_ARCHIVE\" \"$ROOTFS/tmp/" + BUN_GUEST_ARCHIVE + "\" || { echo OPENCHAMBER_BUN_ARCHIVE_MOUNT_FAILED >&2; exit 89; }",
            "\"$BB\" rm -f \"$ROOTFS/etc/resolv.conf\"",
            "printf '%s' " + shellQuote(resolv.toString()) + " > \"$ROOTFS/etc/resolv.conf\"",
            "\"$BB\" chroot \"$ROOTFS\" " + ROOT_GUEST_ENV + " /bin/sh -c " + shellQuote(guestSetup),
            "\"$BB\" chroot \"$ROOTFS\" " + ROOT_GUEST_ENV + " /bin/sh -c " + shellQuote(guestNpm) + " || { echo OPENCHAMBER_NPM_INSTALL_FAILED >&2; exit 94; }",
            "\"$BB\" chroot \"$ROOTFS\" " + ROOT_GUEST_ENV + " /bin/sh -c " + shellQuote(guestVerify),
            "\"$BB\" umount \"$ROOTFS/tmp/" + NODE_GUEST_ARCHIVE + "\" 2>/dev/null || true",
            "\"$BB\" umount \"$ROOTFS/tmp/" + BUN_GUEST_ARCHIVE + "\" 2>/dev/null || true"
        );

        return bb + " unshare -m --propagation private " + bb + " ash -c " + shellQuote(inner);
    }


    static boolean hasPhoneStorageAccess(Context context) {
        if (Build.VERSION.SDK_INT >= 30) {
            return android.os.Environment.isExternalStorageManager();
        }
        if (Build.VERSION.SDK_INT <= 28) {
            return context.checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED
                && context.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        // Android 10 scoped storage does not provide the whole shared-storage tree to this app.
        return false;
    }

    static boolean hasValidDnsServers(List<String> dnsServers) {
        if (dnsServers == null || dnsServers.isEmpty()) return false;
        for (String value : dnsServers) {
            if (value == null || value.isEmpty() || value.contains("%")) return false;
            boolean ipv4 = value.matches("\\d{1,3}(?:\\.\\d{1,3}){3}");
            boolean ipv6 = value.matches("[0-9a-fA-F:]+") && value.contains(":");
            if (!ipv4 && !ipv6) return false;
            try {
                InetAddress.getByName(value);
            } catch (Exception error) {
                return false;
            }
        }
        return true;
    }

    static List<String> getDnsServers(Context context) {
        try {
            ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
            if (manager == null) return Collections.emptyList();
            Network active = manager.getActiveNetwork();
            if (active == null) return Collections.emptyList();
            LinkProperties properties = manager.getLinkProperties(active);
            if (properties == null) return Collections.emptyList();
            List<String> result = new ArrayList<>();
            for (InetAddress server : properties.getDnsServers()) {
                String address = server.getHostAddress();
                if (address != null && !address.contains("%")) result.add(address);
            }
            return result;
        } catch (RuntimeException error) {
            return Collections.emptyList();
        }
    }

    private static CommandResult runAsRoot(
        String suPath,
        String busyboxPath,
        File processGroupFile,
        String command,
        long timeoutMs,
        RuntimeProgressListener progress
    ) {
        if (!RootCommandProcessGroup.prepareMarker(suPath, busyboxPath, processGroupFile)) {
            return new CommandResult(-1, false, false, "OPENCHAMBER_PROCESS_GROUP_MARKER_UNAVAILABLE");
        }

        Process process = null;
        BoundedOutput output = new BoundedOutput();
        Thread reader = null;
        int exitCode = -1;
        boolean timedOut = false;
        boolean interrupted = false;
        boolean cleanupVerified = false;
        try {
            String groupedCommand = RootCommandProcessGroup.wrapCommand(
                busyboxPath,
                processGroupFile.getAbsolutePath(),
                command
            );
            process = new ProcessBuilder(suPath, "-c", groupedCommand).redirectErrorStream(true).start();
            Process running = process;
            reader = new Thread(() -> output.read(running.getInputStream(), progress), "openchamber-runtime-provision-output");
            reader.setDaemon(true);
            reader.start();
            long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
            while (true) {
                try {
                    exitCode = process.exitValue();
                    reader.join(2_000L);
                    break;
                } catch (IllegalThreadStateException stillRunning) {
                    if (System.nanoTime() >= deadline) {
                        timedOut = true;
                        break;
                    }
                    Thread.sleep(100L);
                }
            }
        } catch (IOException error) {
            exitCode = -1;
        } catch (InterruptedException interruption) {
            interrupted = true;
            timedOut = true;
            exitCode = -1;
        } finally {
            cleanupVerified = RootCommandProcessGroup.cleanup(
                suPath, busyboxPath, processGroupFile, process
            );
            if (process != null && isRunning(process)) {
                process.destroy();
                cleanupVerified = waitForExit(process, 1_500L) && cleanupVerified;
            }
            if (reader != null && reader.isAlive()) reader.interrupt();
            if (interrupted) Thread.currentThread().interrupt();
        }
        String outputText = output.text();
        if (!cleanupVerified) {
            outputText += "\nOPENCHAMBER_PROCESS_GROUP_CLEANUP_FAILED";
        }
        return new CommandResult(exitCode, timedOut, cleanupVerified, outputText);
    }

    private static boolean supportsArm64() {
        for (String abi : Build.SUPPORTED_ABIS) if (UbuntuRootfsInstaller.ABI.equals(abi)) return true;
        return false;
    }

    private static boolean isSafeId(int value) {
        return value >= 10_000 && value <= 2_147_483_647;
    }

    private static boolean isAbsoluteSafePath(String value) {
        return value != null && !value.isEmpty() && new File(value).isAbsolute()
            && value.indexOf('\0') < 0 && value.indexOf('\n') < 0 && value.indexOf('\r') < 0;
    }

    private static void requireAbsoluteSafePath(String name, String value) {
        if (!isAbsoluteSafePath(value)) throw new IllegalArgumentException(name + " must be an absolute safe path");
    }

    private static String shellQuote(String value) {
        return "'" + value.replace("'", "'\\''") + "'";
    }

    private static boolean isRunning(Process process) {
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException stillRunning) {
            return true;
        }
    }

    private static boolean waitForExit(Process process, long timeoutMs) {
        long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
        while (isRunning(process) && System.nanoTime() < deadline) {
            try {
                Thread.sleep(25L);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return !isRunning(process);
    }

    static final class AptDownloadProgress {
        final double percent;
        final String description;

        AptDownloadProgress(double percent, String description) {
            this.percent = percent;
            this.description = description;
        }
    }

    static AptDownloadProgress parseAptDownloadProgress(String line) {
        if (line == null || !line.startsWith("dlstatus:")) return null;
        // APT protocol: dlstatus:AlreadyDownloaded:TotalPercentage:action-description.
        // Split at most four fields so the human-readable description may contain colons.
        String[] fields = line.split(":", 4);
        if (fields.length < 4) return null;
        try {
            double percent = Double.parseDouble(fields[2]);
            if (Double.isNaN(percent) || Double.isInfinite(percent)) return null;
            percent = Math.max(0.0, Math.min(100.0, percent));
            String description = fields[3].trim();
            if (description.isEmpty()) description = "APT";
            return new AptDownloadProgress(percent, description);
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private static final class CommandResult {
        final int exitCode;
        final boolean timedOut;
        final boolean cleanupVerified;
        final String output;
        CommandResult(int exitCode, boolean timedOut, boolean cleanupVerified, String output) {
            this.exitCode = exitCode;
            this.timedOut = timedOut;
            this.cleanupVerified = cleanupVerified;
            this.output = output;
        }
    }

    /**
     * Bounded process log that preserves the beginning and end of output.
     * Keeping only the first bytes hid the final package/error lines on long APT runs.
     */
    static final class BoundedLogBuffer {
        private static final int MAX_BYTES = 24 * 1024;
        private static final int HEAD_BYTES = 8 * 1024;
        private static final int TAIL_BYTES = MAX_BYTES - HEAD_BYTES;
        private static final String TRUNCATION_MARKER =
            "\n[... middle output truncated; showing first 8 KiB and last 16 KiB ...]\n";

        private final ByteArrayOutputStream head = new ByteArrayOutputStream(HEAD_BYTES);
        private final byte[] tail = new byte[TAIL_BYTES];
        private int tailWriteIndex;
        private int tailSize;
        private long totalBytesWritten;

        synchronized void append(byte[] value, int offset, int length) {
            if (value == null || offset < 0 || length < 0 || offset + length > value.length) {
                throw new IndexOutOfBoundsException("Invalid process log byte range");
            }
            int remaining = length;
            int cursor = offset;
            int headRemaining = HEAD_BYTES - head.size();
            if (headRemaining > 0) {
                int headCount = Math.min(headRemaining, remaining);
                head.write(value, cursor, headCount);
                cursor += headCount;
                remaining -= headCount;
            }
            for (int index = 0; index < remaining; index++) {
                tail[tailWriteIndex] = value[cursor + index];
                tailWriteIndex = (tailWriteIndex + 1) % TAIL_BYTES;
                if (tailSize < TAIL_BYTES) tailSize++;
            }
            totalBytesWritten += length;
        }

        synchronized String text() {
            ByteArrayOutputStream output = new ByteArrayOutputStream(MAX_BYTES + TRUNCATION_MARKER.length());
            byte[] first = head.toByteArray();
            output.write(first, 0, first.length);
            if (totalBytesWritten > MAX_BYTES) {
                byte[] marker = TRUNCATION_MARKER.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                output.write(marker, 0, marker.length);
            }
            int tailStart = tailSize == TAIL_BYTES ? tailWriteIndex : 0;
            for (int index = 0; index < tailSize; index++) {
                output.write(tail[(tailStart + index) % TAIL_BYTES]);
            }
            return new String(output.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
        }
    }

    static final class BoundedOutput {
        private final BoundedLogBuffer buffer = new BoundedLogBuffer();

        void read(InputStream input, RuntimeProgressListener progress) {
            byte[] chunk = new byte[1024];
            StringBuilder line = new StringBuilder();
            try (InputStream stream = input) {
                int count;
                while ((count = stream.read(chunk)) >= 0) {
                    if (count == 0) continue;
                    buffer.append(chunk, 0, count);
                    for (int index = 0; index < count; index++) {
                        char character = (char) (chunk[index] & 0xff);
                        if (character == '\n') {
                            publishLine(line.toString(), progress);
                            line.setLength(0);
                        } else if (line.length() < 2048) {
                            line.append(character);
                        }
                    }
                }
                if (line.length() > 0) publishLine(line.toString(), progress);
            } catch (IOException ignored) {
                // Process termination closes the stream.
            }
        }

        private static void publishLine(String line, RuntimeProgressListener progress) {
            if (progress == null || line.isEmpty()) return;
            if (line.startsWith("OPENCHAMBER_STAGE:")) {
                String stage = line.substring("OPENCHAMBER_STAGE:".length()).trim();
                if (!stage.isEmpty()) progress.onProgress(stage, "", 0L, -1L, 0L);
                return;
            }
            AptDownloadProgress aptDownload = parseAptDownloadProgress(line);
            if (aptDownload != null) {
                progress.onProgress(
                    "apt_download",
                    aptDownload.description,
                    Math.round(aptDownload.percent),
                    100L,
                    0L
                );
                return;
            }
            if (line.startsWith("pmstatus:")) {
                String[] fields = line.split(":", 4);
                if (fields.length >= 3) {
                    try {
                        long percent = Math.max(0L, Math.min(100L, Math.round(Double.parseDouble(fields[2]))));
                        String packageName = fields[1].isEmpty() ? "APT" : fields[1];
                        progress.onProgress("apt_install", packageName, percent, 100L, 0L);
                    } catch (NumberFormatException ignored) {
                        // Not every APT status line contains a numeric percentage.
                    }
                }
            }
        }

        String text() {
            return buffer.text();
        }
    }
}
