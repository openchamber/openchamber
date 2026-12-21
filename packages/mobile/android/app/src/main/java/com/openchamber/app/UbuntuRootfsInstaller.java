package com.openchamber.app;

import android.content.Context;
import android.os.Build;
import android.os.StatFs;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.NoSuchAlgorithmException;


/** Downloads and installs the pinned Ubuntu Base ARM64 rootfs for the Root Chroot backend. */
final class UbuntuRootfsInstaller {
    static final String VERSION = "24.04.5";
    static final String ABI = "arm64-v8a";
    static final String ARCHIVE_NAME = "ubuntu-base-24.04.5-base-arm64.tar.gz";
    static final String ARCHIVE_URL =
        "https://cdimages.ubuntu.com/ubuntu-base/releases/24.04/release/" + ARCHIVE_NAME;
    static final String SHA256 = "a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2";
    static final String READY_MARKER = ".openchamber-rootfs-ready";
    static final long MAX_ARCHIVE_BYTES = 64L * 1024L * 1024L;
    static final long MINIMUM_FREE_BYTES = 256L * 1024L * 1024L;
    private static final long INSTALL_TIMEOUT_MS = 15L * 60L * 1000L;

    enum Status {
        READY,
        ALREADY_READY,
        UNSUPPORTED_ABI,
        INSUFFICIENT_STORAGE,
        WORKSPACE_UNAVAILABLE,
        SU_UNAVAILABLE,
        ROOT_DENIED,
        BUSYBOX_MISSING,
        DOWNLOAD_FAILED,
        CHECKSUM_FAILED,
        TIMEOUT,
        INSTALL_FAILED
    }

    static final class Result {
        final Status status;
        final String rootfsPath;
        final long downloadedBytes;
        final String error;

        Result(Status status, String rootfsPath, long downloadedBytes) {
            this(status, rootfsPath, downloadedBytes, null);
        }

        Result(Status status, String rootfsPath, long downloadedBytes, String error) {
            this.status = status;
            this.rootfsPath = rootfsPath;
            this.downloadedBytes = downloadedBytes;
            this.error = error;
        }
    }

    private UbuntuRootfsInstaller() {}

    static Result install(Context context, String busyboxPath) {
        return install(context, busyboxPath, null);
    }

    static Result install(Context context, String busyboxPath, RuntimeProgressListener progress) {
        if (!supportsArm64()) return new Result(Status.UNSUPPORTED_ABI, null, 0L);
        String suPath = RootRuntimeProbe.findSuExecutable();
        if (suPath == null) return new Result(Status.SU_UNAVAILABLE, null, 0L);
        if (!isAbsoluteSafePath(busyboxPath)) return new Result(Status.INSTALL_FAILED, null, 0L);

        if (!prepareWorkspaceDirectory(context)) {
            return new Result(Status.WORKSPACE_UNAVAILABLE, null, 0L);
        }
        File rootfs = rootfsDirectory(context);
        if (isReady(rootfs)) return new Result(Status.ALREADY_READY, rootfs.getAbsolutePath(), 0L);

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
            return new Result(Status.DOWNLOAD_FAILED, null, 0L, error.getMessage());
        }
        File archive = new File(artifactDirectory, ARCHIVE_NAME);
        File partial = new File(artifactDirectory, ARCHIVE_NAME + ".part");
        long downloadedBytes = 0L;
        try {
            RuntimeArtifactDownloader.Result download = RuntimeArtifactDownloader.download(
                ARCHIVE_URL, SHA256, archive, MAX_ARCHIVE_BYTES,
                "download_ubuntu", "Ubuntu 24.04.5", progress
            );
            downloadedBytes = download.downloadedBytes;
            if (!download.success) {
                Status failureStatus = download.checksumFailure ? Status.CHECKSUM_FAILED : Status.DOWNLOAD_FAILED;
                return new Result(failureStatus, null, downloadedBytes, download.error);
            }

            reportProgress(progress, "extracting_ubuntu", "Ubuntu 24.04.5", 0L, -1L, 0L);
            CommandResult command = runAsRoot(
                suPath,
                buildInstallScript(busyboxPath, archive.getAbsolutePath(), rootfs.getAbsolutePath()),
                INSTALL_TIMEOUT_MS
            );
            if (command.timedOut) {
                return new Result(Status.TIMEOUT, null, downloadedBytes, "Ubuntu rootfs extraction timed out");
            }
            if (command.exitCode == 77) {
                return new Result(Status.ROOT_DENIED, null, downloadedBytes, "Root permission was denied");
            }
            if (command.exitCode == 78) {
                return new Result(Status.BUSYBOX_MISSING, null, downloadedBytes, "Verified BusyBox executable is unavailable");
            }
            if (command.exitCode != 0 || !isReady(rootfs)) {
                return new Result(Status.INSTALL_FAILED, null, downloadedBytes,
                    "Ubuntu rootfs extraction failed (exit " + command.exitCode + ")");
            }
            partial.delete();
            archive.delete();
            reportProgress(progress, "ubuntu_ready", "Ubuntu 24.04.5", 1L, 1L, 0L);
            return new Result(Status.READY, rootfs.getAbsolutePath(), downloadedBytes);
        } catch (IOException | NoSuchAlgorithmException | RuntimeException error) {
            return new Result(Status.DOWNLOAD_FAILED, null, downloadedBytes,
                error.getClass().getSimpleName() + ": " + error.getMessage());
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

    static File rootfsDirectory(Context context) {
        return new File(
            new File(new File(context.getFilesDir(), "local-linux"), "ubuntu-" + VERSION + "/chroot"),
            "rootfs"
        );
    }

    /** The host workspace stays app-owned; Root must not create this directory for the app. */
    static File workspaceDirectory(Context context) {
        return new File(context.getFilesDir(), "openchamber-workspace");
    }

    private static boolean prepareWorkspaceDirectory(Context context) {
        File workspace = workspaceDirectory(context);
        if (!workspace.isDirectory() && !workspace.mkdirs()) return false;
        return workspace.isDirectory() && workspace.canWrite();
    }

    static boolean isReady(File rootfs) {
        File marker = new File(rootfs, READY_MARKER);
        if (!marker.isFile()) return false;
        try (InputStream input = new FileInputStream(marker)) {
            byte[] bytes = new byte[256];
            int count = input.read(bytes);
            if (count <= 0) return false;
            String value = new String(bytes, 0, count, java.nio.charset.StandardCharsets.UTF_8);
            return value.contains("version=" + VERSION) && value.contains("sha256=" + SHA256);
        } catch (IOException error) {
            return false;
        }
    }

    static String buildInstallScript(String busyboxPath, String archivePath, String rootfsPath) {
        requireAbsoluteSafePath("busyboxPath", busyboxPath);
        requireAbsoluteSafePath("archivePath", archivePath);
        requireAbsoluteSafePath("rootfsPath", rootfsPath);

        File rootfs = new File(rootfsPath);
        File parent = rootfs.getParentFile();
        if (parent == null) throw new IllegalArgumentException("rootfsPath has no parent");

        String bb = shellQuote(busyboxPath);
        String archive = shellQuote(archivePath);
        String target = shellQuote(rootfsPath);
        String parentPath = shellQuote(parent.getAbsolutePath());
        String temporary = shellQuote(new File(parent, "rootfs.installing").getAbsolutePath());
        String backup = shellQuote(new File(parent, "rootfs.previous").getAbsolutePath());

        String inner = ShellStrings.joinLines(
            "set -eu",
            "BB=" + bb,
            "ARCHIVE=" + archive,
            "ROOTFS=" + target,
            "PARENT=" + parentPath,
            "TEMP_ROOTFS=" + temporary,
            "BACKUP_ROOTFS=" + backup,
            "[ \"$(id -u)\" = 0 ] || { echo OPENCHAMBER_ROOT_REQUIRED >&2; exit 77; }",
            "if [ ! -e \"$ROOTFS\" ] && [ -e \"$BACKUP_ROOTFS\" ]; then \"$BB\" mv \"$BACKUP_ROOTFS\" \"$ROOTFS\"; fi",
            "[ -x \"$BB\" ] || { echo OPENCHAMBER_BUSYBOX_MISSING >&2; exit 78; }",
            "[ -f \"$ARCHIVE\" ] || { echo OPENCHAMBER_ARCHIVE_MISSING >&2; exit 79; }",
            "\"$BB\" mkdir -p \"$PARENT\"",
            "\"$BB\" rm -rf \"$TEMP_ROOTFS\" \"$BACKUP_ROOTFS\"",
            "\"$BB\" mkdir -p \"$TEMP_ROOTFS\"",
            "\"$BB\" tar -xzpf \"$ARCHIVE\" -C \"$TEMP_ROOTFS\" || { echo OPENCHAMBER_ROOTFS_EXTRACT_FAILED >&2; exit 80; }",
            "[ -x \"$TEMP_ROOTFS/bin/sh\" ] || { echo OPENCHAMBER_ROOTFS_INVALID >&2; exit 81; }",
            "\"$BB\" mkdir -p \"$TEMP_ROOTFS/proc\" \"$TEMP_ROOTFS/dev\" \"$TEMP_ROOTFS/sys\" \"$TEMP_ROOTFS/workspace\" \"$TEMP_ROOTFS/storage/emulated/0\" \"$TEMP_ROOTFS/sdcard\" \"$TEMP_ROOTFS/tmp\"",
            "\"$BB\" chmod 1777 \"$TEMP_ROOTFS/tmp\"",
            "printf '%s\\n' 'version=" + VERSION + "' 'distribution=ubuntu' 'sha256=" + SHA256 + "' > \"$TEMP_ROOTFS/" + READY_MARKER + "\"",
            "\"$BB\" chmod 0644 \"$TEMP_ROOTFS/" + READY_MARKER + "\"",
            "if [ -e \"$ROOTFS\" ]; then \"$BB\" mv \"$ROOTFS\" \"$BACKUP_ROOTFS\"; fi",
            "if \"$BB\" mv \"$TEMP_ROOTFS\" \"$ROOTFS\"; then",
            "  \"$BB\" rm -rf \"$BACKUP_ROOTFS\"",
            "else",
            "  \"$BB\" rm -rf \"$ROOTFS\"",
            "  if [ -e \"$BACKUP_ROOTFS\" ]; then \"$BB\" mv \"$BACKUP_ROOTFS\" \"$ROOTFS\"; fi",
            "  exit 82",
            "fi"
        );
        return bb + " unshare -m --propagation private " + bb + " ash -c " + shellQuote(inner);
    }

    private static CommandResult runAsRoot(String suPath, String command, long timeoutMs) {
        Process process = null;
        Thread reader = null;
        try {
            process = new ProcessBuilder(suPath, "-c", command).redirectErrorStream(true).start();
            Process running = process;
            reader = new Thread(() -> drainOutput(running.getInputStream()), "openchamber-rootfs-install-output");
            reader.setDaemon(true);
            reader.start();

            long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
            while (true) {
                try {
                    int exitCode = process.exitValue();
                    reader.join(1_000L);
                    return new CommandResult(exitCode, false);
                } catch (IllegalThreadStateException stillRunning) {
                    if (System.nanoTime() >= deadline) {
                        process.destroy();
                        return new CommandResult(-1, true);
                    }
                    Thread.sleep(100L);
                }
            }
        } catch (IOException error) {
            return new CommandResult(-1, false);
        } catch (InterruptedException interrupted) {
            if (process != null) process.destroy();
            Thread.currentThread().interrupt();
            return new CommandResult(-1, true);
        } finally {
            if (process != null && isRunning(process)) process.destroy();
            if (reader != null && reader.isAlive()) reader.interrupt();
        }
    }

    private static void drainOutput(InputStream input) {
        byte[] buffer = new byte[1024];
        try (InputStream stream = input) {
            while (stream.read(buffer) >= 0) {
                // Drain output to prevent the su pipe from blocking; command output is not surfaced.
            }
        } catch (IOException ignored) {
            // Process termination closes the stream.
        }
    }

    private static boolean isRunning(Process process) {
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException stillRunning) {
            return true;
        }
    }

    private static boolean supportsArm64() {
        for (String abi : Build.SUPPORTED_ABIS) {
            if (ABI.equals(abi)) return true;
        }
        return false;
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

    private static final class CommandResult {
        final int exitCode;
        final boolean timedOut;
        CommandResult(int exitCode, boolean timedOut) {
            this.exitCode = exitCode;
            this.timedOut = timedOut;
        }
    }
}
