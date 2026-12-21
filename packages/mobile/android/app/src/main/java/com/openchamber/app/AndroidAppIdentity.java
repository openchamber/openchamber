package com.openchamber.app;

import android.os.Process;

import java.io.BufferedReader;
import java.io.FileReader;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.TreeSet;

/** The Android app's unprivileged identity, including only its existing supplemental groups. */
final class AndroidAppIdentity {
    private AndroidAppIdentity() {}

    static int uid() {
        return Process.myUid();
    }

    static int gid() {
        try (BufferedReader reader = new BufferedReader(new FileReader("/proc/self/status"))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.startsWith("Gid:")) return parseEffectiveGidLine(line);
            }
        } catch (IOException error) {
            throw new IllegalStateException("Could not read the Android app group ID", error);
        }
        throw new IllegalStateException("Could not find the Android app group ID in /proc/self/status");
    }

    static int parseEffectiveGidLine(String procStatusLine) {
        if (procStatusLine == null || !procStatusLine.startsWith("Gid:")) {
            throw new IllegalArgumentException("Expected a Gid field from /proc/self/status");
        }
        String raw = procStatusLine.substring("Gid:".length()).trim();
        String[] values = raw.isEmpty() ? new String[0] : raw.split("\\s+");
        if (values.length < 2) {
            throw new IllegalArgumentException("The Gid field does not contain an effective group ID");
        }
        try {
            long parsed = Long.parseLong(values[1]);
            if (parsed < 0 || parsed > Integer.MAX_VALUE) {
                throw new NumberFormatException("GID is outside the supported integer range");
            }
            return (int) parsed;
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException("The effective GID is not a valid integer", error);
        }
    }

    static List<Integer> supplementaryGroups() throws IOException {
        StringBuilder status = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new FileReader("/proc/self/status"))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.startsWith("Groups:")) {
                    status.append(line).append('\n');
                    break;
                }
            }
        }
        if (status.length() == 0) throw new IOException("Could not read the Android app supplementary groups");
        return parseSupplementaryGroups(status.toString());
    }

    static List<Integer> parseSupplementaryGroups(String procStatus) {
        if (procStatus == null) return Collections.emptyList();
        TreeSet<Integer> groups = new TreeSet<>();
        for (String line : procStatus.split("\\r?\\n")) {
            if (!line.startsWith("Groups:")) continue;
            String raw = line.substring("Groups:".length()).trim();
            if (raw.isEmpty()) return Collections.emptyList();
            for (String item : raw.split("\\s+")) {
                try {
                    long parsed = Long.parseLong(item);
                    if (parsed >= 0 && parsed <= Integer.MAX_VALUE) groups.add((int) parsed);
                } catch (NumberFormatException ignored) {
                    // Ignore malformed values from a test fixture or a truncated proc record.
                }
            }
            break;
        }
        return Collections.unmodifiableList(new ArrayList<>(groups));
    }

    static String setprivGroupArguments(List<Integer> groups) {
        if (groups == null || groups.isEmpty()) return "--clear-groups";
        TreeSet<Integer> validated = new TreeSet<>();
        for (Integer group : groups) {
            if (group == null || group <= 0) {
                throw new IllegalArgumentException("Supplementary group IDs must be non-negative integers");
            }
            validated.add(group);
        }
        StringBuilder value = new StringBuilder("--groups ");
        boolean first = true;
        for (Integer group : validated) {
            if (!first) value.append(',');
            value.append(group);
            first = false;
        }
        return value.toString();
    }
}
