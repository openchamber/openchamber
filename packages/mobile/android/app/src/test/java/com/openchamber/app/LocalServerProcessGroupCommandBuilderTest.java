package com.openchamber.app;

import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LocalServerProcessGroupCommandBuilderTest {
    @Test
    public void verifiesBootIdAndProcessStartTicksBeforeKillingAnInstallGroup() {
        String command = LocalServerProcessGroupCommandBuilder.buildVerifiedTerminationCommand(
            "/data/adb/ksu/bin/busybox",
            "43821",
            "123456",
            "7c3c7f2a-1111-2222-3333-444455556666"
        );

        assertTrue(command.contains("/proc/$PGID/stat"));
        assertTrue(command.contains("EXPECTED_START_TICKS=123456"));
        assertTrue(command.contains("EXPECTED_BOOT_ID"));
        assertTrue(command.indexOf("CURRENT_BOOT_ID") < command.indexOf("kill -TERM"));
        assertTrue(command.indexOf("START_TICKS") < command.indexOf("kill -TERM"));
    }

    @Test
    public void legacyNumericMarkersRequireTheOpenChamberServerCommandBeforeSignalling() {
        String command = LocalServerProcessGroupCommandBuilder.buildLegacyVerifiedTerminationCommand(
            "/data/adb/ksu/bin/busybox",
            "43821"
        );

        assertTrue(command.contains("/proc/$PGID/cmdline"));
        assertTrue(command.contains("/opt/openchamber/mobile-server.mjs"));
        assertTrue(command.contains("EXPECTED_START_TICKS"));
        assertTrue(command.indexOf("mobile-server.mjs") < command.indexOf("kill -TERM"));
    }

    @Test
    public void sendsTermThenKillAndVerifiesTheEntireProcessGroupIsGone() {
        String command = LocalServerProcessGroupCommandBuilder.buildTerminationCommand(
            "/data/adb/ksu/bin/busybox",
            "43821"
        );

        int term = command.indexOf("kill -TERM");
        int grace = command.indexOf("sleep 1");
        int kill = command.indexOf("kill -KILL");
        int verify = command.lastIndexOf("kill -0");
        assertTrue(term >= 0);
        assertTrue(grace > term);
        assertTrue(kill > grace);
        assertTrue(verify > kill);
        assertTrue(command.contains("PGID=43821"));
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsShellContentInTheProcessGroupMarker() {
        LocalServerProcessGroupCommandBuilder.buildTerminationCommand(
            "/data/adb/ksu/bin/busybox",
            "123; rm -rf /"
        );
    }

    @Test(expected = IllegalArgumentException.class)
    public void legacyCleanupRejectsControlCharactersInBusyboxPath() {
        LocalServerProcessGroupCommandBuilder.buildLegacyVerifiedTerminationCommand(
            "/data/adb/ksu/bin/busybox\\ninvalid",
            "123"
        );
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsRelativeBusyboxPaths() {
        LocalServerProcessGroupCommandBuilder.buildTerminationCommand("busybox", "123");
    }
}
