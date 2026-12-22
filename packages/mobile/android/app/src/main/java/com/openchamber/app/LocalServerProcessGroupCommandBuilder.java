package com.openchamber.app;

/** Builds a bounded TERM/KILL command for a tracked local-server process group. */
final class LocalServerProcessGroupCommandBuilder {
    private LocalServerProcessGroupCommandBuilder() {}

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
            "if kill -0 -- -\"$PGID\" 2>/dev/null; then",
            "  kill -TERM -- -\"$PGID\" 2>/dev/null || true",
            "  \"$BB\" sleep 1",
            "  kill -KILL -- -\"$PGID\" 2>/dev/null || true",
            "fi",
            "if kill -0 -- -\"$PGID\" 2>/dev/null; then exit 1; fi"
        );
        return busybox + " ash -c " + LinuxChrootCommandBuilder.shellQuote(script);
    }
}
