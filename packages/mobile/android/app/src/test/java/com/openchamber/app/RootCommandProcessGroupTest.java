package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileWriter;
import org.junit.Test;

public class RootCommandProcessGroupTest {
    @Test
    public void replacesAStaleMarkerOnlyAfterCleanupHasRemovedIt() throws Exception {
        File marker = File.createTempFile("openchamber-pgid", ".tmp");
        try {
            write(marker, "43821 1234 7c3c7f2a-1111-2222-3333-444455556666\n");
            assertTrue(RootCommandProcessGroup.prepareMarker(
                "/system/bin/su", "/bin/busybox", marker,
                (su, busybox, file, launcher) -> file.delete()
            ));
            assertEquals(0L, marker.length());
        } finally {
            marker.delete();
        }
    }

    @Test
    public void retainsAnUnrecognizedNonEmptyMarkerWhenCleanupCannotVerifyIt() throws Exception {
        File marker = File.createTempFile("openchamber-pgid", ".tmp");
        try {
            write(marker, "not-a-valid-process-identity\n");
            assertFalse(RootCommandProcessGroup.prepareMarker(
                "/system/bin/su", "/bin/busybox", marker,
                (su, busybox, file, launcher) -> false
            ));
            assertEquals("not-a-valid-process-identity", readFirstLine(marker));
        } finally {
            marker.delete();
        }
    }

    @Test
    public void wrapsCommandsInASetsidGroupAndWritesProcessIdentityBeforeExecution() {
        String command = RootCommandProcessGroup.wrapCommand(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/no_backup/local-linux/runtime-install.pgid",
            "/data/adb/ksu/bin/busybox unshare -m --propagation private /data/adb/ksu/bin/busybox ash -c 'echo work'"
        );

        assertTrue(command.contains("setsid"));
        assertTrue(command.contains("PID_FILE="));
        assertTrue(command.contains("/proc/$$/stat"));
        assertTrue(command.contains("boot_id"));
        String escapedPrintf = "printf '%s %s %s\\n'".replace("'", "'\\''");
        assertTrue(command.contains(escapedPrintf));
        assertTrue(command.indexOf(escapedPrintf) < command.indexOf("exec /data/adb"));
        assertTrue(command.contains("chmod 0644"));
        assertTrue(command.indexOf("chmod 0644") < command.indexOf("exec /data/adb"));
    }

    @Test
    public void readsOnlyACompletePidStartTimeAndBootIdRecord() throws Exception {
        File marker = File.createTempFile("openchamber-pgid", ".tmp");
        try {
            write(marker, "43821 1234 7c3c7f2a-1111-2222-3333-444455556666\n");
            RootCommandProcessGroup.Marker identity = RootCommandProcessGroup.readMarker(marker);
            assertEquals("43821", identity.processGroup);
            assertEquals("1234", identity.startTicks);
            assertEquals("7c3c7f2a-1111-2222-3333-444455556666", identity.bootId);

            write(marker, "43821 1234 7c3c7f2a-1111-2222-3333-444455556666");
            assertEquals(null, RootCommandProcessGroup.readMarker(marker));

            write(marker, "43821 1234 invalid-boot-id\n");
            assertEquals(null, RootCommandProcessGroup.readMarker(marker));

            write(marker, "43821 1234 7c3c7f2a-1111-2222-3333-444455556666\nextra\n");
            assertEquals(null, RootCommandProcessGroup.readMarker(marker));
        } finally {
            marker.delete();
        }
    }

    @Test
    public void rejectsUnsafeMarkerPathsAndEmptyCommands() {
        try {
            RootCommandProcessGroup.wrapCommand("busybox", "/tmp/pgid", "true");
            throw new AssertionError("Expected invalid BusyBox path to be rejected");
        } catch (IllegalArgumentException expected) {
            assertFalse(expected.getMessage().isEmpty());
        }

        try {
            RootCommandProcessGroup.wrapCommand("/bin/busybox", "/tmp/pgid\nx", "true");
            throw new AssertionError("Expected invalid marker path to be rejected");
        } catch (IllegalArgumentException expected) {
            assertFalse(expected.getMessage().isEmpty());
        }

        try {
            RootCommandProcessGroup.wrapCommand("/bin/busybox", "/tmp/pgid", " ");
            throw new AssertionError("Expected empty command to be rejected");
        } catch (IllegalArgumentException expected) {
            assertFalse(expected.getMessage().isEmpty());
        }
    }

    private static String readFirstLine(File file) throws Exception {
        try (java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.FileReader(file))) {
            return reader.readLine();
        }
    }

    private static void write(File file, String value) throws Exception {
        try (FileWriter writer = new FileWriter(file, false)) {
            writer.write(value);
        }
    }
}
