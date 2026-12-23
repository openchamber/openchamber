package com.openchamber.app;

import java.io.IOException;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.SocketTimeoutException;
import java.net.URL;

/** Performs a direct, challenge-attested health check against the local server. */
final class LocalServerHealthProbe {
    static final String CHALLENGE_HEADER = "X-OpenChamber-Runtime-Challenge";

    static final class Result {
        final boolean ready;
        final String diagnostic;

        Result(boolean ready, String diagnostic) {
            this.ready = ready;
            this.diagnostic = diagnostic;
        }
    }

    private LocalServerHealthProbe() {}

    static Result check(int port, String expectedChallenge) {
        if (expectedChallenge == null || expectedChallenge.isEmpty()) {
            return new Result(false, "challenge_not_initialized");
        }

        HttpURLConnection connection = null;
        try {
            URL url = new URL("http://127.0.0.1:" + port + "/health");
            // A loopback probe must never be sent through the device's configured HTTP proxy.
            connection = (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(500);
            connection.setReadTimeout(500);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);

            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                return new Result(false, "http_status_" + status);
            }

            String actualChallenge = connection.getHeaderField(CHALLENGE_HEADER);
            if (actualChallenge == null || actualChallenge.isEmpty()) {
                return new Result(false, "challenge_header_missing");
            }
            if (!expectedChallenge.equals(actualChallenge)) {
                return new Result(false, "challenge_mismatch");
            }
            return new Result(true, "ready");
        } catch (SocketTimeoutException timeout) {
            return new Result(false, "socket_timeout");
        } catch (ConnectException refused) {
            return new Result(false, "connection_refused");
        } catch (IOException failure) {
            return new Result(false, "io_error_" + failure.getClass().getSimpleName());
        } catch (RuntimeException failure) {
            return new Result(false, "runtime_error_" + failure.getClass().getSimpleName());
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
