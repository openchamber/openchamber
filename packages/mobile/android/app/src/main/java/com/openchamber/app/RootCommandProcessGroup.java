package com.openchamber.app;

import android.content.Context;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.IOException;

/** Owns an app-private, identity-checked PGID marker for privileged install commands. */
final class RootCommandProcessGroup {
    private static final long MARKER_START_TIMEOUT_MS = 2_000L;
    private static final long TERMINATION_TIMEOUT_MS = 5_000L;
    private static final Object MARKER_LOCK = new Object();

    private RootCommandProcessGroup() {}

    static File markerFile(Context context, String name) {
        if (name == null || !name.matches("[a-z0-9-]+\\.pgid")) {
            throw new IllegalArgumentException("Invalid process-group marker name");
        }
        return new File(new File(context.getNoBackupFilesDir(), "local-linux"), name);
    }

    static String wrapCommand(String busyboxPath, String markerPath, String command) {
        requireSafeAbsolutePath("busyboxPath", busyboxPath);
        requireSafeAbsolutePath("markerPath", markerPath);
        if (command == null || command.trim().isEmpty()) {
            throw new IllegalArgumentException("command must not be empty");
        }

        String busybox = LinuxChrootCommandBuilder.shellQuote(busyboxPath);
        String marker = LinuxChrootCommandBuilder.shellQuote(markerPath);
        String launcher = ShellStrings.joinLines(
            "set -eu",
            "BB=" + busybox,
            "PID_FILE=" + marker,
            "STAT=\"$(\"$BB\" cat \"/proc/$$/stat\")\"",
            "set -- $STAT",
            "shift 21",
            "START_TICKS=$1",
            "BOOT_ID=\"$(\"$BB\" cat /proc/sys/kernel/random/boot_id)\"",
            "[ -n \"$START_TICKS\" ] && [ -n \"$BOOT_ID\" ]",
            "printf '%s %s %s\\n' \"$$\" \"$START_TICKS\" \"$BOOT_ID\" > \"$PID_FILE\"",
            "\"$BB\" chmod 0644 \"$PID_FILE\"",
            "exec " + command
        );
        return busybox + " setsid " + busybox + " ash -c "
            + LinuxChrootCommandBuilder.shellQuote(launcher);
    }

    interface MarkerCleanup {
        boolean cleanup(String suPath, String busyboxPath, File markerFile, Process launcherProcess);
    }

    /**
     * Recover a stale marker only after the old group is proven gone. Malformed non-empty
     * markers remain in place and block launch rather than risking a signal to a reused PID.
     */
    static boolean prepareMarker(String suPath, String busyboxPath, File markerFile) {
        return prepareMarker(suPath, busyboxPath, markerFile, RootCommandProcessGroup::cleanup);
    }

    static boolean prepareMarker(
        String suPath,
        String busyboxPath,
        File markerFile,
        MarkerCleanup cleanup
    ) {
        if (suPath == null || suPath.isEmpty() || busyboxPath == null || busyboxPath.isEmpty()
            || !new File(busyboxPath).isAbsolute()
            || busyboxPath.indexOf('\0') >= 0
            || busyboxPath.indexOf('\n') >= 0
            || busyboxPath.indexOf('\r') >= 0
            || markerFile == null || cleanup == null) return false;
        File parent = markerFile.getParentFile();
        if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) return false;

        synchronized (MARKER_LOCK) {
            if (markerFile.exists()) {
                if (!cleanup.cleanup(suPath, busyboxPath, markerFile, null) || markerFile.exists()) {
                    return false;
                }
            }
            try {
                return markerFile.createNewFile();
            } catch (IOException failure) {
                return false;
            }
        }
    }

    /**
     * Waits for setsid to publish a complete identity record, verifies that the same
     * boot/PID instance still owns the group, then terminates the group. The marker is
     * removed only after the verified cleanup command succeeds.
     */
    static boolean cleanup(
        String suPath,
        String busyboxPath,
        File markerFile,
        Process launcherProcess
    ) {
        if (markerFile == null) return false;
        Marker marker = readMarker(markerFile);
        long deadline = System.nanoTime() + MARKER_START_TIMEOUT_MS * 1_000_000L;
        while (marker == null
            && markerFile.exists()
            && launcherProcess != null
            && isRunning(launcherProcess)
            && System.nanoTime() < deadline) {
            try {
                Thread.sleep(25L);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return false;
            }
            marker = readMarker(markerFile);
        }

        if (marker == null) {
            if (markerFile.exists() && markerFile.length() != 0) return false;
            if (launcherProcess != null && isRunning(launcherProcess)) return false;
            return !markerFile.exists() || markerFile.delete();
        }

        if (!terminateProcessGroup(suPath, busyboxPath, marker)) return false;
        return !markerFile.exists() || markerFile.delete();
    }

    static Marker readMarker(File markerFile) {
        if (markerFile == null || !markerFile.isFile()) return null;
        try (BufferedReader reader = new BufferedReader(new FileReader(markerFile))) {
            String line = reader.readLine();
            if (line == null || markerFile.length() != line.length() + 1L || reader.readLine() != null) {
                return null;
            }
            String[] fields = line.split(" ", -1);
            if (fields.length != 3
                || !fields[0].matches("[1-9][0-9]{0,8}")
                || !fields[1].matches("[0-9]{1,20}")
                || !fields[2].matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) {
                return null;
            }
            return new Marker(fields[0], fields[1], fields[2]);
        } catch (IOException unavailable) {
            return null;
        }
    }

    private static boolean terminateProcessGroup(String suPath, String busyboxPath, Marker marker) {
        if (suPath == null || suPath.isEmpty()) return false;
        Process killer = null;
        boolean interrupted = Thread.interrupted();
        try {
            String command = LocalServerProcessGroupCommandBuilder.buildVerifiedTerminationCommand(
                busyboxPath,
                marker.processGroup,
                marker.startTicks,
                marker.bootId
            );
            killer = new ProcessBuilder(suPath, "-c", command).redirectErrorStream(true).start();
            long deadline = System.nanoTime() + TERMINATION_TIMEOUT_MS * 1_000_000L;
            while (System.nanoTime() < deadline) {
                try {
                    return killer.exitValue() == 0;
                } catch (IllegalThreadStateException stillRunning) {
                    if (Thread.interrupted()) {
                        interrupted = true;
                        break;
                    }
                    Thread.sleep(25L);
                }
            }
            return false;
        } catch (IOException failure) {
            return false;
        } catch (InterruptedException interruption) {
            interrupted = true;
            return false;
        } catch (RuntimeException failure) {
            return false;
        } finally {
            if (killer != null && isRunning(killer)) killer.destroy();
            if (interrupted) Thread.currentThread().interrupt();
        }
    }

    static final class Marker {
        final String processGroup;
        final String startTicks;
        final String bootId;

        Marker(String processGroup, String startTicks, String bootId) {
            this.processGroup = processGroup;
            this.startTicks = startTicks;
            this.bootId = bootId;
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

    private static void requireSafeAbsolutePath(String name, String value) {
        if (value == null || value.isEmpty() || !new File(value).isAbsolute()
            || value.indexOf('\0') >= 0 || value.indexOf('\n') >= 0 || value.indexOf('\r') >= 0) {
            throw new IllegalArgumentException(name + " must be an absolute safe path");
        }
    }
}
