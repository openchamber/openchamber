package com.openchamber.app;

import android.content.Context;
import android.os.Build;
import android.os.StatFs;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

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
    private static final long INSTALL_TIMEOUT_MS = 5L * 60L * 1000L;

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

        Result(Status status, String rootfsPath, long downloadedBytes) {
            this.status = status;
            this.rootfsPath = rootfsPath;
            this.downloadedBytes = downloadedBytes;
        }
    }

    private UbuntuRootfsInstaller() {}

    static Result install(Context context, String busyboxPath) {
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

        File partial = new File(context.getCacheDir(), ARCHIVE_NAME + ".part");
        File archive = new File(context.getCacheDir(), ARCHIVE_NAME);
        long downloadedBytes = 0L;
        try {
            DownloadResult download = download(archive, partial);
            if (!download.success) return new Result(Status.DOWNLOAD_FAILED, null, download.bytes);
            downloadedBytes = download.bytes;
            if (!SHA256.equals(sha256(archive))) {
                archive.delete();
                return new Result(Status.CHECKSUM_FAILED, null, downloadedBytes);
            }

            CommandResult command = runAsRoot(
                suPath,
                buildInstallScript(busyboxPath, archive.getAbsolutePath(), rootfs.getAbsolutePath()),
                INSTALL_TIMEOUT_MS
            );
            if (command.timedOut) {
                return new Result(Status.TIMEOUT, null, downloadedBytes);
            }
            if (command.exitCode == 77) {
                return new Result(Status.ROOT_DENIED, null, downloadedBytes);
            }
            if (command.exitCode == 78) {
                return new Result(Status.BUSYBOX_MISSING, null, downloadedBytes);
            }
            if (command.exitCode != 0 || !isReady(rootfs)) {
                return new Result(Status.INSTALL_FAILED, null, downloadedBytes);
            }
            return new Result(Status.READY, rootfs.getAbsolutePath(), downloadedBytes);
        } catch (IOException | NoSuchAlgorithmException | RuntimeException error) {
            return new Result(Status.DOWNLOAD_FAILED, null, downloadedBytes);
        } finally {
            partial.delete();
            archive.delete();
        }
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

    private static DownloadResult download(File archive, File partial) throws IOException {
        partial.delete();
        OkHttpClient client = new OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(20, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
            .callTimeout(5, java.util.concurrent.TimeUnit.MINUTES)
            .build();
        Request request = new Request.Builder()
            .url(ARCHIVE_URL)
            .header("User-Agent", "OpenChamber-Android/LocalLinuxRuntime")
            .build();
        try (Response response = client.newCall(request).execute()) {
            if (!response.isSuccessful()) return new DownloadResult(false, 0L);
            ResponseBody body = response.body();
            if (body == null) return new DownloadResult(false, 0L);
            long declaredLength = body.contentLength();
            if (declaredLength > MAX_ARCHIVE_BYTES) return new DownloadResult(false, 0L);

            long total = 0L;
            byte[] buffer = new byte[64 * 1024];
            try (InputStream input = body.byteStream(); FileOutputStream output = new FileOutputStream(partial)) {
                int count;
                while ((count = input.read(buffer)) >= 0) {
                    if (count == 0) continue;
                    total += count;
                    if (total > MAX_ARCHIVE_BYTES) {
                        output.close();
                        partial.delete();
                        return new DownloadResult(false, total);
                    }
                    output.write(buffer, 0, count);
                }
                output.getFD().sync();
            }
            if (declaredLength >= 0 && total != declaredLength) {
                partial.delete();
                return new DownloadResult(false, total);
            }
            if (archive.exists() && !archive.delete()) return new DownloadResult(false, total);
            if (!partial.renameTo(archive)) return new DownloadResult(false, total);
            return new DownloadResult(true, total);
        }
    }

    private static String sha256(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[64 * 1024];
        try (InputStream input = new FileInputStream(file)) {
            int count;
            while ((count = input.read(buffer)) >= 0) {
                if (count > 0) digest.update(buffer, 0, count);
            }
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte value : digest.digest()) {
            hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        }
        return hex.toString();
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

    private static final class DownloadResult {
        final boolean success;
        final long bytes;
        DownloadResult(boolean success, long bytes) { this.success = success; this.bytes = bytes; }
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
