package com.openchamber.app;

import static org.junit.Assert.assertFalse;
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
        assertTrue(command.contains("[ \"${3:-}\" = \"$PGID\" ] && [ \"${4:-}\" = \"$PGID\" ]"));
        assertTrue(command.indexOf("mobile-server.mjs") < command.indexOf("kill -TERM"));
    }

    @Test
    public void fallsBackToSessionMembershipWhenTheGroupLeaderHasExited() {
        String command = LocalServerProcessGroupCommandBuilder.buildVerifiedTerminationCommand(
            "/data/adb/ksu/bin/busybox",
            "43821",
            "123456",
            "7c3c7f2a-1111-2222-3333-444455556666"
        );

        assertTrue(command.contains("EXPECTED_BOOT_ID"));
        assertTrue(command.contains("for STAT_FILE in /proc/[0-9]*/stat"));
        assertTrue(command.contains("[ \"${3:-}\" = \"$PGID\" ] && [ \"${4:-}\" = \"$PGID\" ]"));
        assertTrue(command.contains("[ \"${20:-}\" = \"$EXPECTED_START_TICKS\" ]"));
        assertTrue(command.indexOf("GROUP_MEMBER_FOUND") < command.indexOf("kill -TERM"));
    }

    @Test
    public void treatsAReusedProcessGroupIdentityAsAlreadyCleaned() {
        String command = LocalServerProcessGroupCommandBuilder.buildVerifiedTerminationCommand(
            "/data/adb/ksu/bin/busybox",
            "43821",
            "123456",
            "7c3c7f2a-1111-2222-3333-444455556666"
        );

        assertTrue(command.contains("else\n    exit 0\n  fi"));
        assertFalse(command.contains("|| exit 1"));
        assertTrue(command.indexOf("exit 0") < command.indexOf("kill -TERM"));
    }

    @Test
    public void legacyCleanupTreatsAReusedOrExitedLeaderAsAlreadyGone() {
        String command = LocalServerProcessGroupCommandBuilder.buildLegacyVerifiedTerminationCommand(
            "/data/adb/ksu/bin/busybox",
            "43821"
        );

        assertFalse(command.contains("|| exit 1"));
        assertTrue(command.contains("*) exit 0 ;;"));
        assertTrue(command.contains("for STAT_FILE in /proc/[0-9]*/stat"));
        assertTrue(command.indexOf("GROUP_MEMBER_FOUND") < command.indexOf("kill -TERM"));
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

    @Test
    public void usesBusyBoxAshCompatibleSignalsForEveryProcessGroupCleanupPath() {
        String[] commands = {
            LocalServerProcessGroupCommandBuilder.buildVerifiedTerminationCommand(
                "/data/adb/ksu/bin/busybox",
                "43821",
                "123456",
                "7c3c7f2a-1111-2222-3333-444455556666"
            ),
            LocalServerProcessGroupCommandBuilder.buildLegacyVerifiedTerminationCommand(
                "/data/adb/ksu/bin/busybox",
                "43821"
            ),
            LocalServerProcessGroupCommandBuilder.buildTerminationCommand(
                "/data/adb/ksu/bin/busybox",
                "43821"
            )
        };

        for (String command : commands) {
            assertTrue(command.contains("kill -0 -\"$PGID\""));
            assertTrue(command.contains("kill -TERM -\"$PGID\""));
            assertTrue(command.contains("kill -KILL -\"$PGID\""));
            assertFalse(command.contains("kill -0 --"));
            assertFalse(command.contains("kill -TERM --"));
            assertFalse(command.contains("kill -KILL --"));
        }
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
            "/data/adb/ksu/bin/busybox\ninvalid",
            "123"
        );
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsRelativeBusyboxPaths() {
        LocalServerProcessGroupCommandBuilder.buildTerminationCommand("busybox", "123");
    }
}
