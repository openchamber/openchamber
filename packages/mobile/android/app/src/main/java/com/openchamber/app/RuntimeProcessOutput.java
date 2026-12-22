package com.openchamber.app;

import java.io.IOException;
import java.io.InputStream;

/** Captures bounded stderr from the local server process for redacted failure diagnostics. */
final class RuntimeProcessOutput {
    private final UbuntuRuntimeProvisioner.BoundedLogBuffer buffer =
        new UbuntuRuntimeProvisioner.BoundedLogBuffer();

    void read(InputStream input) {
        if (input == null) return;
        byte[] chunk = new byte[1024];
        try (InputStream stream = input) {
            int count;
            while ((count = stream.read(chunk)) >= 0) {
                if (count > 0) buffer.append(chunk, 0, count);
            }
        } catch (IOException ignored) {
            // Process termination closes stderr; preserve the output captured before EOF.
        }
    }

    String text() {
        return buffer.text();
    }
}
