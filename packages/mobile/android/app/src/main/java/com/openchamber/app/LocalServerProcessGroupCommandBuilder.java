package com.openchamber.app;

/**
 * Builds a bounded TERM/KILL command for a tracked local-server process group.
 * BusyBox ash requires a negative PGID directly; its kill builtin rejects GNU-style --.
 */
final class LocalServerProcessGroupCommandBuilder {
    private LocalServerProcessGroupCommandBuilder() {}

    static String buildVerifiedTerminationCommand(
        String busyboxPath,
        String processGroup,
        String startTicks,
        String bootId
    ) {
        if (busyboxPath == null || busyboxPath.isEmpty() || !busyboxPath.startsWith("/")
            || busyboxPath.indexOf('\0') >= 0 || busyboxPath.indexOf('\n') >= 0
            || busyboxPath.indexOf('\r') >= 0) {
            throw new IllegalArgumentException("busyboxPath must be an absolute safe path");
        }
        if (processGroup == null || !processGroup.matches("[1-9][0-9]{0,8}")) {
            throw new IllegalArgumentException("processGroup must be a positive numeric PGID");
        }
        if (startTicks == null || !startTicks.matches("[0-9]{1,20}")) {
            throw new IllegalArgumentException("startTicks must be a numeric process start time");
        }
        if (bootId == null || !bootId.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) {
            throw new IllegalArgumentException("bootId must be a Linux boot UUID");
        }

        String busybox = LinuxChrootCommandBuilder.shellQuote(busyboxPath);
        String expectedBootId = LinuxChrootCommandBuilder.shellQuote(bootId);
        String script = ShellStrings.joinLines(
            "set -eu",
            "BB=" + busybox,
            "PGID=" + processGroup,
            "EXPECTED_START_TICKS=" + startTicks,
            "EXPECTED_BOOT_ID=" + expectedBootId,
            "CURRENT_BOOT_ID=\"$(\"$BB\" cat /proc/sys/kernel/random/boot_id)\"",
            "if [ \"$CURRENT_BOOT_ID\" != \"$EXPECTED_BOOT_ID\" ]; then",
            "  if ! kill -0 -\"$PGID\" 2>/dev/null; then exit 0; fi",
            "  exit 1",
            "fi",
            "if [ -r \"/proc/$PGID/stat\" ]; then",
            "  LEADER_STAT_REST=\"$(\"$BB\" sed 's/^.*) //' \"/proc/$PGID/stat\")\"",
            "  set -- $LEADER_STAT_REST",
            "  [ \"$3\" = \"$PGID\" ] && [ \"$4\" = \"$PGID\" ] && [ \"${20}\" = \"$EXPECTED_START_TICKS\" ] || exit 1",
            "else",
            "  GROUP_MEMBER_FOUND=0",
            "  for STAT_FILE in /proc/[0-9]*/stat; do",
            "    [ -r \"$STAT_FILE\" ] || continue",
            "    MEMBER_STAT_REST=\"$(\"$BB\" sed 's/^.*) //' \"$STAT_FILE\")\" || continue",
            "    set -- $MEMBER_STAT_REST",
            "    if [ \"$3\" = \"$PGID\" ] && [ \"$4\" = \"$PGID\" ]; then GROUP_MEMBER_FOUND=1; break; fi",
            "  done",
            "  [ \"$GROUP_MEMBER_FOUND\" = 1 ] || exit 0",
            "fi",
            "if kill -0 -\"$PGID\" 2>/dev/null; then",
            "  kill -TERM -\"$PGID\" 2>/dev/null || true",
            "  \"$BB\" sleep 1",
            "  kill -KILL -\"$PGID\" 2>/dev/null || true",
            "fi",
            "if kill -0 -\"$PGID\" 2>/dev/null; then exit 1; fi"
        );
        return busybox + " ash -c " + LinuxChrootCommandBuilder.shellQuote(script);
    }

    static String buildLegacyVerifiedTerminationCommand(String busyboxPath, String processGroup) {
        if (busyboxPath == null || busyboxPath.isEmpty() || !busyboxPath.startsWith("/")
            || busyboxPath.indexOf('\0') >= 0 || busyboxPath.indexOf('\n') >= 0
            || busyboxPath.indexOf('\r') >= 0) {
            throw new IllegalArgumentException("busyboxPath must be an absolute safe path");
        }
        if (processGroup == null || !processGroup.matches("[1-9][0-9]{0,8}")) {
            throw new IllegalArgumentException("processGroup must be a positive numeric PGID");
        }

        String busybox = LinuxChrootCommandBuilder.shellQuote(busyboxPath);
        String script = ShellStrings.joinLines(
            "set -eu",
            "BB=BUSYBOX_PLACEHOLDER",
            "PGID=PGID_PLACEHOLDER",
            "if ! kill -0 -\"$PGID\" 2>/dev/null; then exit 0; fi",
            "[ -r \"/proc/$PGID/stat\" ] || exit 1",
            "CMDLINE=\"$(\"$BB\" tr '\\000' ' ' < \"/proc/$PGID/cmdline\")\"",
            "case \"$CMDLINE\" in *\"/opt/openchamber/mobile-server.mjs\"*) ;; *) exit 1 ;; esac",
            "STAT_REST=\"$(\"$BB\" sed 's/^.*) //' \"/proc/$PGID/stat\")\"",
            "set -- $STAT_REST",
            "shift 19",
            "EXPECTED_START_TICKS=$1",
            "[ -n \"$EXPECTED_START_TICKS\" ] || exit 1",
            "EXPECTED_BOOT_ID=\"$(\"$BB\" cat /proc/sys/kernel/random/boot_id)\"",
            "CURRENT_BOOT_ID=\"$(\"$BB\" cat /proc/sys/kernel/random/boot_id)\"",
            "[ \"$CURRENT_BOOT_ID\" = \"$EXPECTED_BOOT_ID\" ] || exit 1",
            "CURRENT_CMDLINE=\"$(\"$BB\" tr '\\000' ' ' < \"/proc/$PGID/cmdline\")\"",
            "case \"$CURRENT_CMDLINE\" in *\"/opt/openchamber/mobile-server.mjs\"*) ;; *) exit 1 ;; esac",
            "CURRENT_STAT_REST=\"$(\"$BB\" sed 's/^.*) //' \"/proc/$PGID/stat\")\"",
            "set -- $CURRENT_STAT_REST",
            "shift 19",
            "[ \"$1\" = \"$EXPECTED_START_TICKS\" ] || exit 1",
            "if kill -0 -\"$PGID\" 2>/dev/null; then",
            "  kill -TERM -\"$PGID\" 2>/dev/null || true",
            "  \"$BB\" sleep 1",
            "  kill -KILL -\"$PGID\" 2>/dev/null || true",
            "fi",
            "if kill -0 -\"$PGID\" 2>/dev/null; then exit 1; fi"
        );
        script = script.replace("BUSYBOX_PLACEHOLDER", busybox).replace("PGID_PLACEHOLDER", processGroup);
        return busybox + " ash -c " + LinuxChrootCommandBuilder.shellQuote(script);
    }
    static String buildTerminationCommand(String busyboxPath, String processGroup) {
        if (busyboxPath == null || busyboxPath.isEmpty()
            || !busyboxPath.startsWith("/")
            || busyboxPath.indexOf('\0') >= 0
            || busyboxPath.indexOf('\n') >= 0
            || busyboxPath.indexOf('\r') >= 0) {
            throw new IllegalArgumentException("busyboxPath must be an absolute safe path");
        }
        if (processGroup == null || !processGroup.matches("[1-9][0-9]{0,8}")) {
            throw new IllegalArgumentException("processGroup must be a positive numeric PGID");
        }

        String busybox = LinuxChrootCommandBuilder.shellQuote(busyboxPath);
        String script = ShellStrings.joinLines(
            "set -eu",
            "BB=" + busybox,
            "PGID=" + processGroup,
            "if kill -0 -\"$PGID\" 2>/dev/null; then",
            "  kill -TERM -\"$PGID\" 2>/dev/null || true",
            "  \"$BB\" sleep 1",
            "  kill -KILL -\"$PGID\" 2>/dev/null || true",
            "fi",
            "if kill -0 -\"$PGID\" 2>/dev/null; then exit 1; fi"
        );
        return busybox + " ash -c " + LinuxChrootCommandBuilder.shellQuote(script);
    }
}
