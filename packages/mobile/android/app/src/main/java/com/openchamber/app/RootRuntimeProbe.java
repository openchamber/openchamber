package com.openchamber.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Performs an explicit Root capability request and verifies the BusyBox operations
 * required by the local Linux Chroot backend. Merely locating a su binary is not proof
 * that Root is granted or that mount namespaces work on this device.
 */
final class RootRuntimeProbe {
    static final long DEFAULT_TIMEOUT_MS = 60_000L;
    private static final int MAX_OUTPUT_BYTES = 16 * 1024;
    private static final List<String> REQUIRED_APPLETS = Collections.unmodifiableList(
        Arrays.asList("unshare", "setsid", "mount", "umount", "chroot", "mkdir", "rm", "mv", "chmod", "cat", "tar", "gzip", "sha256sum", "sleep", "ash")
    );

    enum Status {
        READY,
        SU_UNAVAILABLE,
        ROOT_DENIED,
        TIMEOUT,
        BUSYBOX_MISSING,
        BUSYBOX_INCOMPLETE,
        MOUNT_NAMESPACE_UNAVAILABLE,
        MOUNT_UNAVAILABLE,
        ERROR
    }

    static final class Result {
        final Status status;
        final boolean rootGranted;
        final String busyboxPath;
        final Set<String> applets;
        final List<String> missingApplets;
        final boolean mountNamespaceSupported;
        final int exitCode;

        Result(
            Status status,
            boolean rootGranted,
            String busyboxPath,
            Set<String> applets,
            List<String> missingApplets,
            boolean mountNamespaceSupported,
            int exitCode
        ) {
            this.status = status;
            this.rootGranted = rootGranted;
            this.busyboxPath = busyboxPath;
            this.applets = Collections.unmodifiableSet(new LinkedHashSet<>(applets));
            this.missingApplets = Collections.unmodifiableList(new ArrayList<>(missingApplets));
            this.mountNamespaceSupported = mountNamespaceSupported;
            this.exitCode = exitCode;
        }

        boolean hasApplet(String name) {
            return applets.contains(name);
        }
    }

    private RootRuntimeProbe() {}

    static boolean suExecutableAvailable() {
        for (String candidate : suCandidates()) {
            File file = new File(candidate);
            if (file.isFile() && file.canExecute()) return true;
        }
        return false;
    }

    static Result requestCapabilities(long timeoutMs) {
        String su = findSuExecutable();
        if (su == null) {
            return parse(false, false, -1, "");
        }

        Process process = null;
        BoundedOutput output = new BoundedOutput();
        Thread reader = null;
        try {
            process = new ProcessBuilder(su, "-c", probeScript()).redirectErrorStream(true).start();
            final Process running = process;
            reader = new Thread(() -> output.read(running.getInputStream()), "openchamber-root-probe-output");
            reader.setDaemon(true);
            reader.start();

            long deadline = System.nanoTime() + Math.max(1L, timeoutMs) * 1_000_000L;
            int exitCode;
            while (true) {
                try {
                    exitCode = process.exitValue();
                    break;
                } catch (IllegalThreadStateException runningProcess) {
                    if (System.nanoTime() >= deadline) {
                        destroyProbeProcess(process);
                        try {
                            waitForExit(process, 1_000L);
                        } catch (InterruptedException interrupted) {
                            destroyProbeProcess(process);
                            Thread.currentThread().interrupt();
                        }
                        joinReader(reader, 500L);
                        return parse(true, true, -1, output.text());
                    }
                    Thread.sleep(50L);
                }
            }
            joinReader(reader, 1_000L);
            return parse(true, false, exitCode, output.text());
        } catch (IOException error) {
            if (process != null) destroyProbeProcess(process);
            return parse(true, false, -1, "");
        } catch (InterruptedException interrupted) {
            if (process != null) destroyProbeProcess(process);
            Thread.currentThread().interrupt();
            return parse(true, true, -1, output.text());
        } catch (RuntimeException failure) {
            if (process != null) destroyProbeProcess(process);
            return parse(true, false, -1, output.text());
        } finally {
            if (process != null && isRunning(process)) destroyProbeProcess(process);
            if (reader != null && reader.isAlive()) reader.interrupt();
        }
    }

    static Result parse(boolean suPresent, boolean timedOut, int exitCode, String output) {
        if (!suPresent) return result(Status.SU_UNAVAILABLE, false, null, emptySet(), emptyList(), false, exitCode);
        if (timedOut) return result(Status.TIMEOUT, false, null, emptySet(), emptyList(), false, exitCode);

        String uid = marker(output, "__OC_ROOT_UID__=");
        boolean rootGranted = "0".equals(uid);
        if (!rootGranted) {
            if (uid == null && exitCode != 77) {
                return result(exitCode >= 0 ? Status.ROOT_DENIED : Status.ERROR,
                    false, null, emptySet(), emptyList(), false, exitCode);
            }
            return result(Status.ROOT_DENIED, false, null, emptySet(), emptyList(), false, exitCode);
        }

        String busyboxPath = marker(output, "__OC_BUSYBOX_PATH__=");
        if (busyboxPath == null || busyboxPath.isEmpty() || exitCode == 78) {
            return result(Status.BUSYBOX_MISSING, true, null, emptySet(), emptyList(), false, exitCode);
        }

        Set<String> applets = readApplets(output);
        List<String> missing = new ArrayList<>();
        for (String required : REQUIRED_APPLETS) {
            if (!applets.contains(required)) missing.add(required);
        }
        if (!missing.isEmpty()) {
            return result(Status.BUSYBOX_INCOMPLETE, true, busyboxPath, applets, missing, false, exitCode);
        }

        boolean namespaceSupported = "1".equals(marker(output, "__OC_UNSHARE_OK__="));
        if (!namespaceSupported) {
            return result(Status.MOUNT_NAMESPACE_UNAVAILABLE, true, busyboxPath, applets, emptyList(), false, exitCode);
        }
        boolean bindMountSupported = "1".equals(marker(output, "__OC_BIND_MOUNT_OK__="));
        if (!bindMountSupported) {
            return result(Status.MOUNT_UNAVAILABLE, true, busyboxPath, applets, emptyList(), true, exitCode);
        }
        if (exitCode != 0) {
            return result(Status.ERROR, true, busyboxPath, applets, emptyList(), true, exitCode);
        }
        return result(Status.READY, true, busyboxPath, applets, emptyList(), true, exitCode);
    }

    static String probeScript() {
        return ShellStrings.joinLines(
            "uid=\"$(id -u 2>/dev/null)\"",
            "printf '__OC_ROOT_UID__=%s\\n' \"$uid\"",
            "[ \"$uid\" = 0 ] || exit 77",
            "path_busybox=\"$(command -v busybox 2>/dev/null)\"",
            "best_candidate=''",
            "best_applets=''",
            "best_unshare=0",
            "best_bind_mount=0",
            "best_score=-1",
            "for candidate in /data/adb/magisk/busybox /data/adb/ksu/bin/busybox /data/adb/ap/bin/busybox /sbin/.magisk/busybox /system/xbin/busybox /system/bin/busybox \"$path_busybox\"; do",
            "  [ -n \"$candidate\" ] && [ -x \"$candidate\" ] || continue",
            "  applets=\"$(\"$candidate\" --list 2>/dev/null)\" || continue",
            "  [ -n \"$applets\" ] || continue",
            "  missing=''",
            "  for required in unshare setsid mount umount chroot mkdir rm mv chmod cat tar gzip sha256sum sleep ash; do",
            "    found=0",
            "    for applet in $applets; do",
            "      if [ \"$applet\" = \"$required\" ]; then found=1; break; fi",
            "    done",
            "    [ \"$found\" = 1 ] || missing=\"$missing $required\"",
            "  done",
            "  score=0",
            "  unshare_ok=0",
            "  bind_mount_ok=0",
            "  if [ -z \"$missing\" ]; then",
            "    score=1",
            "    probe_dir=\"/data/local/tmp/.openchamber-root-probe-$$\"",
            "    if \"$candidate\" mkdir -p \"$probe_dir/source\" \"$probe_dir/target\" 2>/dev/null; then",
            "      mount_test='\"$1\" mount -o bind \"$2/source\" \"$2/target\" && \"$1\" umount \"$2/target\"'",
            "      if \"$candidate\" unshare -m --propagation private \"$candidate\" ash -c ':' >/dev/null 2>&1; then",
            "        unshare_ok=1",
            "        score=2",
            "        if \"$candidate\" unshare -m --propagation private \"$candidate\" ash -c \"$mount_test\" probe \"$candidate\" \"$probe_dir\" >/dev/null 2>&1; then",
            "          bind_mount_ok=1",
            "          score=3",
            "        fi",
            "      fi",
            "      \"$candidate\" rm -rf \"$probe_dir\" 2>/dev/null || true",
            "    fi",
            "  fi",
            "  if [ \"$score\" -gt \"$best_score\" ]; then",
            "    best_score=\"$score\"",
            "    best_candidate=\"$candidate\"",
            "    best_applets=\"$applets\"",
            "    best_unshare=\"$unshare_ok\"",
            "    best_bind_mount=\"$bind_mount_ok\"",
            "  fi",
            "  [ \"$score\" = 3 ] && break",
            "done",
            "[ -n \"$best_candidate\" ] || exit 78",
            "printf '__OC_BUSYBOX_PATH__=%s\\n' \"$best_candidate\"",
            "printf '__OC_APPLETS_BEGIN__\\n%s\\n__OC_APPLETS_END__\\n' \"$best_applets\"",
            "printf '__OC_UNSHARE_OK__=%s\\n' \"$best_unshare\"",
            "printf '__OC_BIND_MOUNT_OK__=%s\\n' \"$best_bind_mount\"",
            "exit 0"
        );
    }

    static String findSuExecutable() {
        for (String candidate : suCandidates()) {
            File file = new File(candidate);
            if (file.isFile() && file.canExecute()) return candidate;
        }
        return null;
    }

    private static List<String> suCandidates() {
        LinkedHashSet<String> paths = new LinkedHashSet<>();
        String environmentPath = System.getenv("PATH");
        if (environmentPath != null) {
            for (String directory : environmentPath.split(File.pathSeparator)) {
                if (!directory.isEmpty()) paths.add(new File(directory, "su").getAbsolutePath());
            }
        }
        paths.add("/system/bin/su");
        paths.add("/system/xbin/su");
        paths.add("/sbin/su");
        paths.add("/vendor/bin/su");
        return new ArrayList<>(paths);
    }

    private static String marker(String output, String prefix) {
        if (output == null) return null;
        for (String line : output.split("\\r?\\n")) {
            if (line.startsWith(prefix)) return line.substring(prefix.length()).trim();
        }
        return null;
    }

    private static Set<String> readApplets(String output) {
        Set<String> applets = new LinkedHashSet<>();
        if (output == null) return applets;
        boolean inside = false;
        for (String rawLine : output.split("\\r?\\n")) {
            String line = rawLine.trim();
            if ("__OC_APPLETS_BEGIN__".equals(line)) {
                inside = true;
            } else if ("__OC_APPLETS_END__".equals(line)) {
                inside = false;
                break;
            } else if (inside && !line.isEmpty()) {
                applets.add(line);
            }
        }
        return applets;
    }

    private static Result result(
        Status status,
        boolean rootGranted,
        String busyboxPath,
        Set<String> applets,
        List<String> missing,
        boolean namespaceSupported,
        int exitCode
    ) {
        return new Result(status, rootGranted, busyboxPath, applets, missing, namespaceSupported, exitCode);
    }

    private static Set<String> emptySet() { return Collections.emptySet(); }
    private static List<String> emptyList() { return Collections.emptyList(); }

    /**
     * Stop the root probe promptly. destroyForcibly is accessed reflectively because it was
     * added after the app's minimum Android API; older releases retain the graceful fallback.
     */
    static void destroyProbeProcess(Process process) {
        if (process == null || !isRunning(process)) return;
        boolean interrupted = Thread.interrupted();
        try {
            process.destroy();
            long softDeadline = System.nanoTime() + 300_000_000L;
            while (isRunning(process) && System.nanoTime() < softDeadline) {
                try {
                    Thread.sleep(25L);
                } catch (InterruptedException interruption) {
                    interrupted = true;
                    break;
                }
            }
            if (isRunning(process)) {
                try {
                    java.lang.reflect.Method destroyForcibly = Process.class.getMethod("destroyForcibly");
                    destroyForcibly.invoke(process);
                } catch (ReflectiveOperationException | RuntimeException unavailable) {
                    // API 24–25 do not expose destroyForcibly; keep the graceful destroy fallback.
                }
            }
            long forceDeadline = System.nanoTime() + 1_000_000_000L;
            while (isRunning(process) && System.nanoTime() < forceDeadline) {
                try {
                    Thread.sleep(25L);
                } catch (InterruptedException interruption) {
                    interrupted = true;
                    break;
                }
            }
        } finally {
            if (interrupted) Thread.currentThread().interrupt();
        }
    }

    private static boolean waitForExit(Process process, long timeoutMs) throws InterruptedException {
        long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
        while (System.nanoTime() < deadline) {
            try {
                process.exitValue();
                return true;
            } catch (IllegalThreadStateException stillRunning) {
                Thread.sleep(25L);
            }
        }
        return !isRunning(process);
    }

    private static boolean isRunning(Process process) {
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException stillRunning) {
            return true;
        }
    }

    private static void joinReader(Thread reader, long timeoutMs) throws InterruptedException {
        reader.join(timeoutMs);
    }

    private static final class BoundedOutput {
        private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();

        void read(InputStream input) {
            byte[] buffer = new byte[1024];
            try (InputStream stream = input) {
                int length;
                while ((length = stream.read(buffer)) >= 0) {
                    if (length == 0) continue;
                    synchronized (bytes) {
                        int remaining = MAX_OUTPUT_BYTES - bytes.size();
                        if (remaining > 0) bytes.write(buffer, 0, Math.min(remaining, length));
                    }
                }
            } catch (IOException ignored) {
                // The process may be destroyed after timeout.
            }
        }

        String text() {
            synchronized (bytes) {
                return new String(bytes.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
            }
        }
    }
}
