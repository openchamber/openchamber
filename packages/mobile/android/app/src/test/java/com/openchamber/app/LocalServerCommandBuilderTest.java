package com.openchamber.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import org.junit.Test;

public class LocalServerCommandBuilderTest {
    private static final String BUSYBOX = "/data/adb/ksu/bin/busybox";
    private static final String ROOTFS = "/data/user/0/com.openchamber.app/files/local-linux/ubuntu-24.04.5/chroot/rootfs";
    private static final String WORKSPACE = "/data/user/0/com.openchamber.app/files/openchamber-workspace";
    private static final String PASSWORD_FILE = "/data/user/0/com.openchamber.app/no_backup/local-linux/ui-password";
    private static final String PROCESS_GROUP_FILE = "/data/user/0/com.openchamber.app/no_backup/local-linux/server.pgid";
    private static final int APP_UID = 10234;
    private static final int APP_GID = 10234;

    @Test
    public void launchesTheServerInsidePrivateRootChrootAsTheAppUid() {
        String command = LocalServerCommandBuilder.build(
            BUSYBOX, ROOTFS, WORKSPACE, PASSWORD_FILE, PROCESS_GROUP_FILE,
            APP_UID, APP_GID, Arrays.asList(1015, 1028), LocalServerCommandBuilder.PORT
        );

        assertTrue(command.contains("unshare -m --propagation private"));
        assertTrue(command.contains("chroot \"$ROOTFS\""));
        assertTrue(command.contains("APP_UID=10234"));
        assertTrue(command.contains("APP_GID=10234"));
        // The complete inner script is shell-quoted before execution, so its single quotes
        // are escaped in the final command. Assert the grep operation and anchored account
        // pattern independently instead of matching the pre-escaped fragment.
        assertTrue(command.contains("/system/bin/grep -q"));
        assertTrue(command.contains("^openchamber:"));
        assertTrue(command.contains("ROOTFS/home/openchamber/.openchamber"));
        assertTrue(command.contains("chmod 0777"));
        assertTrue(command.contains("setpriv --reuid \"$APP_UID\" --regid \"$APP_GID\" --groups 1015,1028 --no-new-privs"));
        assertTrue(command.contains("OPENCHAMBER_HOST=127.0.0.1"));
        assertTrue(command.contains("OPENCHAMBER_OPENCODE_CWD=/workspace"));
        assertTrue(command.contains("OPENCHAMBER_HEALTH_CHALLENGE=\"$HEALTH_CHALLENGE\""));
        assertTrue(command.contains("HEALTH_CHALLENGE=0000000000000000000000000000000000000000000000000000000000000000"));
        assertTrue(command.contains("OPENCHAMBER_DATA_DIR=/home/openchamber/.openchamber"));
        assertTrue(command.contains("OPENCHAMBER_RELAY_HOST=off"));
        assertTrue(command.contains("PORT=43821"));
        assertTrue(command.contains("OPENCHAMBER_PORT=\"$PORT\""));
        assertTrue(command.contains("/opt/node/bin/node /opt/openchamber/mobile-server.mjs"));
        assertTrue(command.contains("/storage/emulated/0"));
        assertTrue(command.contains("/sdcard"));
        assertTrue(command.contains("/workspace"));
        assertTrue(command.contains("mount -o bind"));
        assertTrue(command.contains("setsid"));
        assertTrue(command.contains("server.pgid"));
        assertTrue(command.contains("PID_FILE"));
        assertTrue(command.contains("$$"));
        assertTrue(command.contains("/proc/$$/stat"));
        assertTrue(command.contains("/proc/sys/kernel/random/boot_id"));
        assertTrue(command.contains("START_TICKS"));
    }

    @Test
    public void checksRuntimeReadyMarkerInsideInstalledOpenChamberDirectory() {
        String command = LocalServerCommandBuilder.build(
            BUSYBOX, ROOTFS, WORKSPACE, PASSWORD_FILE, PROCESS_GROUP_FILE,
            APP_UID, APP_GID, Arrays.asList(1015, 1028), LocalServerCommandBuilder.PORT
        );

        String installedMarker = "[ -f \"$ROOTFS/opt/openchamber/"
            + UbuntuRuntimeProvisioner.READY_MARKER + "\" ]";
        String incorrectRootMarker = "[ -f \"$ROOTFS/"
            + UbuntuRuntimeProvisioner.READY_MARKER + "\" ]";
        assertTrue(command.contains(installedMarker));
        assertFalse(command.contains(incorrectRootMarker));
    }

    @Test
    public void keepsPasswordContentsOutOfTheRootCommandLine() {
        String command = LocalServerCommandBuilder.build(
            BUSYBOX, ROOTFS, WORKSPACE, PASSWORD_FILE, PROCESS_GROUP_FILE,
            APP_UID, APP_GID, Arrays.asList(1015, 1028), LocalServerCommandBuilder.PORT
        );

        assertTrue(command.contains("PASSWORD_FILE="));
        assertTrue(command.contains("PASSWORD=\"$(\"$BB\" cat \"$PASSWORD_FILE\")\""));
        assertFalse(command.contains("super-secret"));
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsRootIdentityForAgentServerProcess() {
        LocalServerCommandBuilder.build(
            BUSYBOX, ROOTFS, WORKSPACE, PASSWORD_FILE, PROCESS_GROUP_FILE,
            0, 0, Arrays.asList(1015, 1028), LocalServerCommandBuilder.PORT
        );
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsBrowserUnsafeOrOutOfRangePorts() {
        LocalServerCommandBuilder.build(
            BUSYBOX, ROOTFS, WORKSPACE, PASSWORD_FILE, PROCESS_GROUP_FILE,
            APP_UID, APP_GID, Arrays.asList(1015, 1028), 22
        );
    }

    @Test
    public void writesOnlyValidatedActiveAndroidDnsServersToTheChrootResolver() {
        assertTrue(LocalServerCommandBuilder.resolverFileContent(
            Arrays.asList("192.0.2.53", "2001:db8::53")
        ).equals("nameserver 192.0.2.53\nnameserver 2001:db8::53\n"));
        assertTrue(LocalServerCommandBuilder.resolverFileContent(
            Arrays.asList("invalid-address")
        ).isEmpty());
        assertTrue(LocalServerCommandBuilder.resolverFileContent(null).isEmpty());

        String command = LocalServerCommandBuilder.build(
            BUSYBOX, ROOTFS, WORKSPACE, PASSWORD_FILE, PROCESS_GROUP_FILE,
            APP_UID, APP_GID, Arrays.asList(1015, 1028), LocalServerCommandBuilder.PORT,
            "0".repeat(64), Arrays.asList("192.0.2.53")
        );
        assertTrue(command.contains("DNS_CONTENT="));
        assertTrue(command.contains("/etc/resolv.conf"));
        assertTrue(command.contains("nameserver 192.0.2.53"));
    }

    @Test
    public void startsOnlyOnLoopbackAndUsesTheSharedServerEntry() {
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("host: '127.0.0.1'"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("uiPassword: password"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("delete process.env.OPENCHAMBER_UI_PASSWORD"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("startWebUiServer"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("handle.stop({ exitProcess: false })"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("OPENCHAMBER_SERVER_STAGE:node_entry"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("OPENCHAMBER_SERVER_STAGE:module_loaded"));
        assertTrue(LocalServerCommandBuilder.serverEntryScript().contains("OPENCHAMBER_SERVER_STAGE:server_started"));
        assertFalse(LocalServerCommandBuilder.serverEntryScript().contains("0.0.0.0"));
    }
}
