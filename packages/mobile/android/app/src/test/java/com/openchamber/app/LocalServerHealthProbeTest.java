package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

public class LocalServerHealthProbeTest {
    private static final String CHALLENGE =
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    @Test
    public void bypassesTheSystemHttpProxyForLoopbackHealthChecks() throws Exception {
        ProxySelector original = ProxySelector.getDefault();
        AtomicBoolean proxySelectorConsulted = new AtomicBoolean(false);
        ProxySelector.setDefault(new ProxySelector() {
            @Override
            public List<Proxy> select(URI uri) {
                proxySelectorConsulted.set(true);
                return Collections.singletonList(
                    new Proxy(Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", 1))
                );
            }

            @Override
            public void connectFailed(URI uri, SocketAddress address, java.io.IOException failure) {
            }
        });
        try {
            LocalServerHealthProbe.Result result = serve(200, CHALLENGE);
            assertTrue(result.diagnostic, result.ready);
            assertEquals("ready", result.diagnostic);
            assertFalse("Loopback health checks must not consult the global proxy selector",
                proxySelectorConsulted.get());
        } finally {
            ProxySelector.setDefault(original);
        }
    }

    @Test
    public void reportsAReachableServerThatOmitsTheChallengeHeader() throws Exception {
        LocalServerHealthProbe.Result result = serve(200, null);
        assertFalse(result.ready);
        assertEquals("challenge_header_missing", result.diagnostic);
    }

    @Test
    public void reportsAChallengeMismatchSeparatelyFromAConnectionFailure() throws Exception {
        LocalServerHealthProbe.Result result = serve(200,
            "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
        assertFalse(result.ready);
        assertEquals("challenge_mismatch", result.diagnostic);
    }

    @Test
    public void reportsNonSuccessHttpStatusWithoutCallingItAConnectionTimeout() throws Exception {
        LocalServerHealthProbe.Result result = serve(503, CHALLENGE);
        assertFalse(result.ready);
        assertEquals("http_status_503", result.diagnostic);
    }

    private static LocalServerHealthProbe.Result serve(int status, String challenge) throws Exception {
        try (ServerSocket listener = new ServerSocket(
            0, 1, InetAddress.getByName("127.0.0.1"))) {
            AtomicReference<Throwable> serverFailure = new AtomicReference<>();
            Thread responder = new Thread(() -> {
                try (Socket socket = listener.accept()) {
                    BufferedReader reader = new BufferedReader(new InputStreamReader(
                        socket.getInputStream(), StandardCharsets.US_ASCII));
                    String line;
                    String requestLine = reader.readLine();
                    while ((line = reader.readLine()) != null && !line.isEmpty()) {
                    }
                    String reason = status >= 200 && status < 300 ? "OK" : "Unavailable";
                    String challengeHeader = challenge == null
                        ? ""
                        : LocalServerHealthProbe.CHALLENGE_HEADER + ": " + challenge + "\r\n";
                    byte[] body = "{}".getBytes(StandardCharsets.UTF_8);
                    String headers = "HTTP/1.1 " + status + " " + reason + "\r\n"
                        + challengeHeader
                        + "Content-Length: " + body.length + "\r\n"
                        + "Connection: close\r\n\r\n";
                    OutputStream output = socket.getOutputStream();
                    output.write(headers.getBytes(StandardCharsets.US_ASCII));
                    output.write(body);
                    output.flush();
                    if (requestLine == null || !requestLine.startsWith("GET /health ")) {
                        throw new AssertionError("Unexpected health request: " + requestLine);
                    }
                } catch (Throwable failure) {
                    serverFailure.set(failure);
                }
            }, "local-health-probe-test-server");
            responder.setDaemon(true);
            responder.start();

            LocalServerHealthProbe.Result result = LocalServerHealthProbe.check(
                listener.getLocalPort(), CHALLENGE);
            responder.join(2_000L);
            if (responder.isAlive()) throw new AssertionError("Health probe server did not finish");
            if (serverFailure.get() != null) throw new AssertionError(serverFailure.get());
            return result;
        }
    }
}
