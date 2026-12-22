package com.openchamber.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.junit.Test;

public class RuntimeProcessOutputTest {
    @Test
    public void capturesServerErrorsAndRetainsTheTailOfLongOutput() {
        RuntimeProcessOutput output = new RuntimeProcessOutput();
        byte[] prefix = "OPENCHAMBER_SERVER_STAGE:node_entry\\n".getBytes(StandardCharsets.UTF_8);
        byte[] middle = new byte[40 * 1024];
        Arrays.fill(middle, (byte) 'x');
        byte[] tail = "Error: listen EADDRINUSE 127.0.0.1:43821\\n".getBytes(StandardCharsets.UTF_8);
        byte[] all = new byte[prefix.length + middle.length + tail.length];
        System.arraycopy(prefix, 0, all, 0, prefix.length);
        System.arraycopy(middle, 0, all, prefix.length, middle.length);
        System.arraycopy(tail, 0, all, prefix.length + middle.length, tail.length);

        output.read(new ByteArrayInputStream(all));

        String captured = output.text();
        assertTrue(captured.startsWith("OPENCHAMBER_SERVER_STAGE:node_entry"));
        assertTrue(captured.contains("middle output truncated"));
        assertTrue(captured.endsWith("Error: listen EADDRINUSE 127.0.0.1:43821\\n"));
        assertTrue(captured.length() < 25 * 1024);
    }

    @Test
    public void capturedServerErrorsAreRedactedBeforeTheyEnterDiagnostics() {
        RuntimeProcessOutput output = new RuntimeProcessOutput();
        output.read(new ByteArrayInputStream(
            "Error: password=local-secret token=api-secret\\n".getBytes(StandardCharsets.UTF_8)
        ));

        String safe = RuntimeDiagnostics.sanitizeText(output.text());
        assertTrue(safe.contains("password=[REDACTED]"));
        assertTrue(safe.contains("token=[REDACTED]"));
        assertFalse(safe.contains("local-secret"));
        assertFalse(safe.contains("api-secret"));
    }
}
