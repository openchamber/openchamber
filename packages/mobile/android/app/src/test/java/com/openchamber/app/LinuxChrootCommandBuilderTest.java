package com.openchamber.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertThrows;

import org.junit.Test;

public class LinuxChrootCommandBuilderTest {
    @Test
    public void createsPrivateMountNamespaceBeforeEnteringRootfs() {
        String command = LinuxChrootCommandBuilder.buildSuCommand(
            "/data/adb/busybox", "/data/user/0/com.openchamber.app/files/ubuntu/rootfs",
            "/data/local/tmp/openchamber/workspace", "id"
        );

        assertTrue(command.contains("unshare -m --propagation private"));
        assertTrue(command.contains("chroot \"$ROOTFS\""));
        assertTrue(command.contains("mount -t proc proc"));
        assertTrue(command.contains("mount -o rbind /dev"));
    }

    @Test
    public void mountsPhoneSharedStorageAtCanonicalPathAndSdcardAlias() {
        String command = LinuxChrootCommandBuilder.buildSuCommand(
            "/data/adb/busybox", "/data/user/0/com.openchamber.app/files/ubuntu/rootfs",
            "/data/local/tmp/openchamber/workspace", "ls /sdcard"
        );

        assertTrue(command.contains(LinuxChrootCommandBuilder.ANDROID_SHARED_STORAGE));
        assertTrue(command.contains("mount -o bind \"$ANDROID_STORAGE\" \"$ROOTFS/storage/emulated/0\""));
        assertTrue(command.contains("mount -o bind \"$ANDROID_STORAGE\" \"$ROOTFS/sdcard\""));
        assertTrue(command.contains("OPENCHAMBER_SHARED_STORAGE_UNAVAILABLE"));
        assertTrue(command.contains("OPENCHAMBER_MOUNT_STORAGE_FAILED"));
    }

    @Test
    public void mountsProjectWorkspaceSeparatelyFromWholePhoneStorage() {
        String command = LinuxChrootCommandBuilder.buildSuCommand(
            "/data/adb/busybox", "/data/user/0/com.openchamber.app/files/ubuntu/rootfs",
            "/data/local/tmp/openchamber/workspace", "pwd"
        );

        assertTrue(command.contains("mount -o bind \"$WORKSPACE\" \"$ROOTFS/workspace\""));
        assertFalse(command.contains("mount -o bind \"$WORKSPACE\" \"$ROOTFS/storage/emulated/0\""));
    }

    @Test
    public void rejectsRelativeRuntimePaths() {
        assertThrows(IllegalArgumentException.class, () -> LinuxChrootCommandBuilder.buildSuCommand(
            "busybox", "/rootfs", "/workspace", "true"
        ));
    }

    @Test
    public void quotesShellPayloadAcrossNestedSuAndBusyboxShells() {
        String payload = "echo ok'; touch /tmp/should-not-run; echo 'still-argument";
        String command = LinuxChrootCommandBuilder.buildSuCommand(
            "/data/adb/busybox", "/rootfs", "/workspace", payload
        );

        assertTrue(command.contains("touch /tmp/should-not-run"));
        assertTrue(command.contains("'\\''"));
    }
}
