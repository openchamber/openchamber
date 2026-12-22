package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileWriter;
import org.junit.Test;

public class RootCommandProcessGroupTest {
    @Test
    public void wrapsCommandsInASetsidGroupAndWritesThePidBeforeExecution() {
        String command = RootCommandProcessGroup.wrapCommand(
            "/data/adb/ksu/bin/busybox",
            "/data/user/0/com.openchamber.app/no_backup/local-linux/runtime-install.pgid",
            "/data/adb/ksu/bin/busybox unshare -m --propagation private /data/adb/ksu/bin/busybox ash -c 'echo work'"
        );

        assertTrue(command.contains("setsid"));
        assertTrue(command.contains("PID_FILE="));
        assertTrue(command.contains("printf '%s\\n' \"$$\""));
        assertTrue(command.indexOf("printf '%s\\n' \"$$\"") < command.indexOf("exec /data/adb"));
    }

    @Test
    public void readsOnlyASinglePositiveNumericProcessGroupId() throws Exception {
        File marker = File.createTempFile("openchamber-pgid", ".tmp");
        try {
            write(marker, "43821\n");
            assertEquals("43821", RootCommandProcessGroup.readProcessGroup(marker));

            write(marker, "43821");
            assertEquals(null, RootCommandProcessGroup.readProcessGroup(marker));

            write(marker, "0\n");
            assertEquals(null, RootCommandProcessGroup.readProcessGroup(marker));

            write(marker, "43821\nmalicious\n");
            assertEquals(null, RootCommandProcessGroup.readProcessGroup(marker));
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

    private static void write(File file, String value) throws Exception {
        try (FileWriter writer = new FileWriter(file, false)) {
            writer.write(value);
        }
    }
}
