package com.openchamber.app;

/** Small Java 7-compatible string joining helpers for Android API 24 devices. */
final class ShellStrings {
    private ShellStrings() {}

    static String joinLines(String... values) {
        return join('\n', values);
    }

    static String joinWithSpaces(String... values) {
        return join(' ', values);
    }

    private static String join(char separator, String... values) {
        StringBuilder result = new StringBuilder();
        for (int index = 0; index < values.length; index++) {
            if (index > 0) result.append(separator);
            if (values[index] != null) result.append(values[index]);
        }
        return result.toString();
    }
}
