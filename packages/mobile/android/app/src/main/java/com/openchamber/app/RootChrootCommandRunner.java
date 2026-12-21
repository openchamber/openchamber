package com.openchamber.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.TimeUnit;

/** Runs a bounded non-interactive command inside the already installed Ubuntu Chroot. */
final class RootChrootCommandRunner {
    private static final int MAX_OUTPUT_BYTES = 8 * 1024;
    private static final long DEFAULT_TIMEOUT_MS = 30_000L;

    enum Status {
        READY,
        ROOT_DENIED,
        BUSYBOX_MISSING,
        ROOTFS_NOT_READY,
        SHARED_STORAGE_UNAVAILABLE,
        WORKSPACE_UNAVAILABLE,
        PROC_MOUNT_FAILED,
        DEV_MOUNT_FAILED,
        STORAGE_MOUNT_FAILED,
        SDCARD_MOUNT_FAILED,
        WORKSPACE_MOUNT_FAILED,
        TIMEOUT,
        FAILED
    }

    static final class Result {
        final Status status;
        final int exitCode;
        final String output;

        Result(Status status, int exitCode, String output) {
            this.status = status;
            this.exitCode = exitCode;
            this.output = output;
        }
    }

    private RootChrootCommandRunner() {}

    static Result run(String suPath, String command, long timeoutMs) {
        if (suPath == null || suPath.isEmpty() || command == null) {
            return new Result(Status.FAILED, -1, "");
        }

        Process process = null;
        BoundedOutput output = new BoundedOutput();
        Thread reader = null;
        try {
            process = new ProcessBuilder(suPath, "-c", command).redirectErrorStream(true).start();
            Process running = process;
            reader = new Thread(
                () -> output.read(running.getInputStream()),
                "openchamber-chroot-smoke-output"
            );
            reader.setDaemon(true);
            reader.start();

            long deadline = System.nanoTime() + Math.max(1L, timeoutMs) * 1_000_000L;
            while (true) {
                try {
                    int exitCode = process.exitValue();
                    reader.join(1_000L);
                    return new Result(classify(exitCode, false, output.text()), exitCode, output.text());
                } catch (IllegalThreadStateException stillRunning) {
                    if (System.nanoTime() >= deadline) {
                        process.destroy();
                        waitForExit(process, 1_000L);
                        reader.join(500L);
                        return new Result(Status.TIMEOUT, -1, output.text());
                    }
                    Thread.sleep(50L);
                }
            }
        } catch (IOException error) {
            return new Result(Status.FAILED, -1, output.text());
        } catch (InterruptedException interrupted) {
            if (process != null) process.destroy();
            Thread.currentThread().interrupt();
            return new Result(Status.TIMEOUT, -1, output.text());
        } catch (RuntimeException error) {
            if (process != null) process.destroy();
            return new Result(Status.FAILED, -1, output.text());
        } finally {
            if (process != null && isRunning(process)) process.destroy();
            if (reader != null && reader.isAlive()) reader.interrupt();
        }
    }

    static Status classify(int exitCode, boolean timedOut, String output) {
        if (timedOut) return Status.TIMEOUT;
        switch (exitCode) {
            case 0:
                return output != null && output.contains("OPENCHAMBER_CHROOT_OK")
                    ? Status.READY : Status.FAILED;
            case 77: return Status.ROOT_DENIED;
            case 78: return Status.BUSYBOX_MISSING;
            case 79: return Status.ROOTFS_NOT_READY;
            case 80: return Status.SHARED_STORAGE_UNAVAILABLE;
            case 81: return Status.WORKSPACE_UNAVAILABLE;
            case 82: return Status.PROC_MOUNT_FAILED;
            case 83: return Status.DEV_MOUNT_FAILED;
            case 84: return Status.STORAGE_MOUNT_FAILED;
            case 85: return Status.SDCARD_MOUNT_FAILED;
            case 86: return Status.WORKSPACE_MOUNT_FAILED;
            default: return Status.FAILED;
        }
    }

    private static boolean isRunning(Process process) {
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException running) {
            return true;
        }
    }

    private static boolean waitForExit(Process process, long timeoutMs) throws InterruptedException {
        long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
        while (System.nanoTime() < deadline) {
            if (!isRunning(process)) return true;
            Thread.sleep(25L);
        }
        return !isRunning(process);
    }

    private static final class BoundedOutput {
        private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();

        void read(InputStream input) {
            byte[] buffer = new byte[1024];
            try (InputStream stream = input) {
                int count;
                while ((count = stream.read(buffer)) >= 0) {
                    if (count == 0) continue;
                    synchronized (bytes) {
                        int remaining = MAX_OUTPUT_BYTES - bytes.size();
                        if (remaining > 0) bytes.write(buffer, 0, Math.min(remaining, count));
                    }
                }
            } catch (IOException ignored) {
                // Process termination closes the pipe.
            }
        }

        String text() {
            synchronized (bytes) {
                return new String(bytes.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
            }
        }
    }
}
