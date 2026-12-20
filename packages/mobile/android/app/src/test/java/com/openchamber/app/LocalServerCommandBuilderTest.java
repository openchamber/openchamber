package com.openchamber.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import org.junit.Test;

public class LocalServerCommandBuilderTest {
    @Test
    public void launchesTheServerInsidePrivateRootChrootAsTheAppUid() {
        String command = LocalServerCommandBuilder.build(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/files/local-linux/ubuntu-24.04.5/chroot/rootfs",
            "/data/user/0/com.openchamber.app/files/openchamber-workspace",
            "/data/user/0/com.openchamber.app/no_backup/local-linux/ui-password",
            "/data/user/0/com.openchamber.app/no_backup/local-linux/server.pgid",
            10234,
            10234,
            Arrays.asList(1015, 1028),
            LocalServerCommandBuilder.PORT
        );

        assertTrue(command.contains("unshare -m --propagation private"));
        assertTrue(command.contains("chroot \"$ROOTFS\""));
        assertTrue(command.contains("setpriv --reuid 10234 --regid 10234 --groups 1015,1028 --no-new-privs"));
        assertTrue(command.contains("OPENCHAMBER_HOST=127.0.0.1"));
        assertTrue(command.contains("OPENCHAMBER_RELAY_HOST=off"));
        assertTrue(command.contains("setsid"));
        assertTrue(command.contains("server.pgid"));
        assertTrue(command.contains("printf '%s\\n' \"$\" > \"$PID_FILE\""));
        assertTrue(command.contains("OPENCHAMBER_PORT=43821"));
        assertTrue(command.contains("/opt/node/bin/node /opt/openchamber/mobile-server.mjs"));
        assertTrue(command.contains("/storage/emulated/0"));
        assertTrue(command.contains("/sdcard"));
        assertTrue(command.contains("/workspace"));
        assertTrue(command.contains("mount -o bind"));
    }

    @Test
    public void keepsPasswordContentsOutOfTheRootCommandLine() {
        String command = LocalServerCommandBuilder.build(
            "/data/adb/busybox", "/rootfs", "/workspace",
            "/data/user/0/app/no_backup/ui-password", "/data/user/0/app/no_backup/server.pgid", 10234, 10234, Arrays.asList(1015, 1028), 43821
        );

        assertTrue(command.contains("PASSWORD_FILE="));
        assertTrue(command.contains("PASSWORD=\"$(cat \"$PASSWORD_FILE\")\""));
        assertFalse(command.contains("super-secret"));
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsRootIdentityForAgentServerProcess() {
        LocalServerCommandBuilder.build(
            "/data/adb/busybox", "/rootfs", "/workspace",
            "/data/user/0/app/no_backup/ui-password", 0, 0, Arrays.asList(1015, 1028), 43821
        );
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsBrowserUnsafeOrOutOfRangePorts() {
        LocalServerCommandBuilder.build(
            "/data/adb/busybox", "/rootfs", "/workspace",
            "/data/user/0/app/no_backup/ui-password", "/data/user/0/app/no_backup/server.pgid", 10234, 10234, Arrays.asList(1015, 1028), 22
        );
    }

    @Test
    public void startsOnlyOnLoopbackAndUsesTheSharedServerEntry() {
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("host: '127.0.0.1'"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("uiPassword: password"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("delete process.env.OPENCHAMBER_UI_PASSWORD"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("await import('@openchamber/web/server/index.js')"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("startWebUiServer"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("handle.stop({ exitProcess: false })"));
        assertFalse(LocalServerCommandBuilder.serverEntryScript().contains("0.0.0.0"));
    }
}
