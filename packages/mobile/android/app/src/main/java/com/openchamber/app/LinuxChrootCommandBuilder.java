package com.openchamber.app;

import java.io.File;
import java.util.Objects;

/** Builds the Root + private mount namespace command used for a local Linux session. */
public final class LinuxChrootCommandBuilder {
    public static final String ANDROID_SHARED_STORAGE = "/storage/emulated/0";
    public static final String LINUX_SHARED_STORAGE = "/storage/emulated/0";
    public static final String LINUX_SHARED_STORAGE_ALIAS = "/sdcard";
    public static final String LINUX_WORKSPACE = "/workspace";

    private LinuxChrootCommandBuilder() {}

    /**
     * Builds the command passed to {@code su -c}. All paths and the payload are shell-quoted.
     * The caller must ensure the rootfs is verified and the workspace has been created.
     */
    public static String buildSuCommand(
        String busyboxPath,
        String rootfsPath,
        String workspacePath,
        String command
    ) {
        requireAbsolutePath("busyboxPath", busyboxPath);
        requireAbsolutePath("rootfsPath", rootfsPath);
        requireAbsolutePath("workspacePath", workspacePath);
        Objects.requireNonNull(command, "command");

        String busybox = shellQuote(busyboxPath);
        String rootfs = shellQuote(rootfsPath);
        String workspace = shellQuote(workspacePath);
        String androidStorage = shellQuote(ANDROID_SHARED_STORAGE);
        String payload = shellQuote(command);

        String innerScript = ShellStrings.joinLines(
            "set -eu",
            "BB=" + busybox,
            "ROOTFS=" + rootfs,
            "WORKSPACE=" + workspace,
            "ANDROID_STORAGE=" + androidStorage,
            "[ \"$(id -u)\" = 0 ] || { echo OPENCHAMBER_ROOT_REQUIRED >&2; exit 77; }",
            "[ -x \"$BB\" ] || { echo OPENCHAMBER_BUSYBOX_MISSING >&2; exit 78; }",
            "[ -f \"$ROOTFS/.openchamber-rootfs-ready\" ] || { echo OPENCHAMBER_ROOTFS_NOT_READY >&2; exit 79; }",
            "[ -d \"$ANDROID_STORAGE\" ] || { echo OPENCHAMBER_SHARED_STORAGE_UNAVAILABLE >&2; exit 80; }",
            "[ -d \"$WORKSPACE\" ] || { echo OPENCHAMBER_WORKSPACE_UNAVAILABLE >&2; exit 81; }",
            "\"$BB\" mkdir -p \"$ROOTFS/proc\" \"$ROOTFS/dev\" \"$ROOTFS/sys\" \"$ROOTFS/storage/emulated/0\" \"$ROOTFS/workspace\"",
            "[ ! -L \"$ROOTFS/sdcard\" ] || \"$BB\" rm -f \"$ROOTFS/sdcard\"",
            "\"$BB\" mkdir -p \"$ROOTFS/sdcard\"",
            "\"$BB\" mount -t proc proc \"$ROOTFS/proc\" || { echo OPENCHAMBER_MOUNT_PROC_FAILED >&2; exit 82; }",
            "\"$BB\" mount -o rbind /dev \"$ROOTFS/dev\" || { echo OPENCHAMBER_MOUNT_DEV_FAILED >&2; exit 83; }",
            "\"$BB\" mount -o rbind /sys \"$ROOTFS/sys\" 2>/dev/null || true",
            "\"$BB\" mount -o bind \"$ANDROID_STORAGE\" \"$ROOTFS/storage/emulated/0\" || { echo OPENCHAMBER_MOUNT_STORAGE_FAILED >&2; exit 84; }",
            "\"$BB\" mount -o bind \"$ANDROID_STORAGE\" \"$ROOTFS/sdcard\" || { echo OPENCHAMBER_MOUNT_SDCARD_FAILED >&2; exit 85; }",
            "\"$BB\" mount -o bind \"$WORKSPACE\" \"$ROOTFS/workspace\" || { echo OPENCHAMBER_MOUNT_WORKSPACE_FAILED >&2; exit 86; }",
            "exec \"$BB\" chroot \"$ROOTFS\" /usr/bin/env -i HOME=/root USER=root LOGNAME=root SHELL=/bin/sh TERM=dumb LANG=C.UTF-8 LC_ALL=C.UTF-8 PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin /bin/sh -lc " + payload
        );

        // Keep all bind mounts private to this execution tree; they are not propagated to Android.
        return busybox + " unshare -m --propagation private " + busybox + " ash -c " + shellQuote(innerScript);
    }

    static String shellQuote(String value) {
        Objects.requireNonNull(value, "value");
        return "'" + value.replace("'", "'\\''") + "'";
    }

    private static void requireAbsolutePath(String name, String value) {
        if (value == null || value.isEmpty() || !new File(value).isAbsolute()) {
            throw new IllegalArgumentException(name + " must be an absolute path");
        }
        if (value.indexOf('\0') >= 0 || value.indexOf('\n') >= 0 || value.indexOf('\r') >= 0) {
            throw new IllegalArgumentException(name + " contains an invalid character");
        }
    }
}
