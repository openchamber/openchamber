package com.openchamber.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class RuntimeDiagnosticsTest {
    @Test
    public void redactsBearerTokensPasswordsAndCredentialBearingUrls() {
        String source = "Authorization: Bearer bearer-secret\n"
            + "password=hunter2 token=api-secret\n"
            + "https://apt-user:apt-password@packages.example.test/repository\n"
            + "https://example.test/path?access_token=query-secret";
        String safe = RuntimeDiagnostics.sanitizeText(source);

        assertTrue(safe.contains("Authorization: Bearer [REDACTED]"));
        assertTrue(safe.contains("password=[REDACTED]"));
        assertTrue(safe.contains("token=[REDACTED]"));
        assertTrue(safe.contains("https://[REDACTED]@packages.example.test/repository"));
        assertTrue(safe.contains("access_token=[REDACTED]"));
        assertFalse(safe.contains("bearer-secret"));
        assertFalse(safe.contains("hunter2"));
        assertFalse(safe.contains("api-secret"));
        assertFalse(safe.contains("apt-password"));
        assertFalse(safe.contains("query-secret"));
    }

    @Test
    public void nullOutputProducesAnEmptyDiagnosticString() {
        assertTrue(RuntimeDiagnostics.sanitizeText(null).isEmpty());
    }
}
