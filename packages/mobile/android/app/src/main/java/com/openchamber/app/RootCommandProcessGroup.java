package com.openchamber.app;

import android.content.Context;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.IOException;

/** Owns an app-private PGID marker for long-running privileged installation commands. */
final class RootCommandProcessGroup {
    private static final long MARKER_START_TIMEOUT_MS = 2_000L;
    private static final long TERMINATION_TIMEOUT_MS = 5_000L;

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
            "printf '%s\\n' \"$$\" > \"$PID_FILE\"",
            "exec " + command
        );
        return busybox + " setsid " + busybox + " ash -c "
            + LinuxChrootCommandBuilder.shellQuote(launcher);
    }

    static boolean prepareMarker(String suPath, String busyboxPath, File markerFile) {
        if (suPath == null || suPath.isEmpty() || markerFile == null) return false;
        File parent = markerFile.getParentFile();
        if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) return false;

        if (markerFile.exists()) {
            String previousGroup = readProcessGroup(markerFile);
            if (previousGroup == null) {
                if (markerFile.length() != 0) return false;
            } else if (!terminateProcessGroup(suPath, busyboxPath, previousGroup)) {
                return false;
            }
            if (!markerFile.delete()) return false;
        }

        try {
            return markerFile.createNewFile();
        } catch (IOException failure) {
            return false;
        }
    }

    /**
     * Waits for setsid to publish its PGID, terminates the full group, and only then
     * removes the app-owned marker. An unreadable or malformed non-empty marker is retained.
     */
    static boolean cleanup(
        String suPath,
        String busyboxPath,
        File markerFile,
        Process launcherProcess
    ) {
        if (markerFile == null) return false;
        String processGroup = readProcessGroup(markerFile);
        long deadline = System.nanoTime() + MARKER_START_TIMEOUT_MS * 1_000_000L;
        while (processGroup == null && markerFile.exists()
            && markerFile.length() == 0
            && launcherProcess != null
            && isRunning(launcherProcess)
            && System.nanoTime() < deadline) {
            try {
                Thread.sleep(25L);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return false;
            }
            processGroup = readProcessGroup(markerFile);
        }

        if (processGroup == null) {
            if (markerFile.exists() && markerFile.length() != 0) return false;
            if (launcherProcess != null && isRunning(launcherProcess)) return false;
            return !markerFile.exists() || markerFile.delete();
        }

        if (!terminateProcessGroup(suPath, busyboxPath, processGroup)) return false;
        return !markerFile.exists() || markerFile.delete();
    }

    static String readProcessGroup(File markerFile) {
        if (markerFile == null || !markerFile.isFile()) return null;
        try (BufferedReader reader = new BufferedReader(new FileReader(markerFile))) {
            String value = reader.readLine();
            if (value == null || !value.matches("[1-9][0-9]{0,8}")) return null;
            // Do not accept a partially written PID prefix while the launcher is publishing it.
            if (markerFile.length() != value.length() + 1L) return null;
            if (reader.readLine() != null) return null;
            return value;
        } catch (IOException unavailable) {
            return null;
        }
    }

    private static boolean terminateProcessGroup(String suPath, String busyboxPath, String processGroup) {
        if (suPath == null || suPath.isEmpty()) return false;
        Process killer = null;
        boolean interrupted = Thread.interrupted();
        try {
            String command = LocalServerProcessGroupCommandBuilder.buildTerminationCommand(
                busyboxPath,
                processGroup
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
