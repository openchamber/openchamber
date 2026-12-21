package com.openchamber.app;

import java.io.File;
import android.content.Context;

import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Checksum-pinned, resumable downloads for large Android runtime artifacts. */
final class RuntimeArtifactDownloader {
    private static final long CONNECT_TIMEOUT_SECONDS = 30L;
    private static final long READ_TIMEOUT_SECONDS = 120L;
    private static final long CALL_TIMEOUT_MINUTES = 30L;
    private static final int MAX_DOWNLOAD_ATTEMPTS = 3;
    private static final long PROGRESS_INTERVAL_NANOS = 500_000_000L;
    private static final long PROGRESS_BYTE_INTERVAL = 512L * 1024L;

    static final class Result {
        final boolean success;
        final boolean checksumFailure;
        final long downloadedBytes;
        final long totalBytes;
        final boolean cacheHit;
        final String error;

        Result(
            boolean success,
            boolean checksumFailure,
            long downloadedBytes,
            long totalBytes,
            boolean cacheHit,
            String error
        ) {
            this.success = success;
            this.checksumFailure = checksumFailure;
            this.downloadedBytes = downloadedBytes;
            this.totalBytes = totalBytes;
            this.cacheHit = cacheHit;
            this.error = error;
        }
    }

    private RuntimeArtifactDownloader() {}

    static File cacheDirectory(Context context) throws IOException {
        File directory = new File(context.getFilesDir(), "runtime-artifacts");
        if (!directory.isDirectory() && !directory.mkdirs() && !directory.isDirectory()) {
            throw new IOException("Cannot create app-private runtime artifact cache");
        }
        return directory;
    }

    static Result download(
        String url,
        String expectedSha256,
        File archive,
        long maxBytes,
        String phase,
        String artifact,
        RuntimeProgressListener listener
    ) throws IOException, NoSuchAlgorithmException {
        if (isVerifiedArchive(archive, expectedSha256, maxBytes)) {
            report(listener, phase, artifact, archive.length(), archive.length(), 0L);
            return new Result(true, false, 0L, archive.length(), true, null);
        }
        if (archive.exists() && !archive.delete()) {
            return failed(0L, -1L, "cannot replace invalid cached archive");
        }

        File parent = archive.getParentFile();
        if (parent == null || (!parent.isDirectory() && !parent.mkdirs() && !parent.isDirectory())) {
            return failed(0L, -1L, "cannot create artifact cache directory");
        }
        File partial = new File(parent, archive.getName() + ".part");
        if (isVerifiedArchive(partial, expectedSha256, maxBytes)) {
            if (archive.exists() && !archive.delete()) {
                return failed(0L, partial.length(), "cannot replace cached archive");
            }
            if (!partial.renameTo(archive)) {
                return failed(0L, partial.length(), "cannot publish completed partial archive");
            }
            report(listener, phase, artifact, archive.length(), archive.length(), 0L);
            return new Result(true, false, 0L, archive.length(), true, null);
        }

        long offset = resumableOffset(partial, maxBytes);
        OkHttpClient client = new OkHttpClient.Builder()
            .followRedirects(true)
            .followSslRedirects(false)
            .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .callTimeout(CALL_TIMEOUT_MINUTES, TimeUnit.MINUTES)
            .build();

        long deadlineNanos = System.nanoTime() + TimeUnit.MINUTES.toNanos(CALL_TIMEOUT_MINUTES);
        for (int attempt = 0; attempt < MAX_DOWNLOAD_ATTEMPTS; attempt++) {
            long remainingNanos = deadlineNanos - System.nanoTime();
            if (remainingNanos <= 0L) {
                return failed(0L, -1L, "download exceeded the 30 minute total deadline");
            }
            OkHttpClient attemptClient = client.newBuilder()
                .callTimeout(remainingNanos, TimeUnit.NANOSECONDS)
                .build();
            Request.Builder request = new Request.Builder()
                .url(url)
                .header("User-Agent", "OpenChamber-Android/LocalLinuxRuntime");
            if (offset > 0L) request.header("Range", "bytes=" + offset + "-");

            try (Response response = attemptClient.newCall(request.build()).execute()) {
                String contentRange = response.header("Content-Range");
                if (response.code() == 416 && offset > 0L) {
                    if (isVerifiedArchive(partial, expectedSha256, maxBytes)) {
                        if (archive.exists() && !archive.delete()) {
                            return failed(0L, partial.length(), "cannot replace cached archive");
                        }
                        if (!partial.renameTo(archive)) {
                            return failed(0L, partial.length(), "cannot publish completed partial archive");
                        }
                        report(listener, phase, artifact, archive.length(), archive.length(), 0L);
                        return new Result(true, false, 0L, archive.length(), true, null);
                    }
                    partial.delete();
                    offset = 0L;
                    continue;
                }

                boolean append = offset > 0L
                    && shouldAppendRangeResponse(response.code(), contentRange, offset);
                boolean fullResponse = response.code() == 200;
                boolean zeroBasedPartial = offset == 0L
                    && response.code() == 206
                    && contentRange != null
                    && contentRange.trim().startsWith("bytes 0-");

                if (!response.isSuccessful() || !(append || fullResponse || zeroBasedPartial)) {
                    if (isRetryableHttpStatus(response.code()) && shouldRetryAttempt(attempt)
                        && pauseBeforeRetry(attempt, deadlineNanos)) {
                        offset = resumableOffset(partial, maxBytes);
                        continue;
                    }
                    if (offset > 0L && response.code() == 206 && attempt == 0) {
                        partial.delete();
                        offset = 0L;
                        continue;
                    }
                    return failed(0L, -1L, "HTTP " + response.code());
                }

                if (!append) {
                    offset = 0L;
                    if (partial.exists() && !partial.delete()) {
                        return failed(0L, -1L, "cannot restart partial download");
                    }
                }

                ResponseBody body = response.body();
                if (body == null) {
                    if (shouldRetryAttempt(attempt) && pauseBeforeRetry(attempt, deadlineNanos)) {
                        offset = resumableOffset(partial, maxBytes);
                        continue;
                    }
                    return failed(0L, -1L, "response body is empty");
                }
                long responseLength = body.contentLength();
                long totalBytes = totalLength(offset, responseLength, contentRange);
                if (totalBytes > maxBytes) {
                    partial.delete();
                    return failed(0L, totalBytes, "artifact exceeds configured size limit");
                }

                long currentBytes = offset;
                long downloadedThisAttempt = 0L;
                long lastReportedBytes = currentBytes;
                long lastReportedNanos = System.nanoTime();
                long transferStartedNanos = lastReportedNanos;
                byte[] buffer = new byte[64 * 1024];

                try (InputStream input = body.byteStream();
                     FileOutputStream output = new FileOutputStream(partial, append)) {
                    report(listener, phase, artifact, currentBytes, totalBytes, 0L);
                    int count;
                    while ((count = input.read(buffer)) >= 0) {
                        if (count == 0) continue;
                        currentBytes += count;
                        downloadedThisAttempt += count;
                        if (currentBytes > maxBytes) {
                            output.close();
                            partial.delete();
                            return failed(downloadedThisAttempt, totalBytes, "artifact exceeds configured size limit");
                        }
                        output.write(buffer, 0, count);

                        long now = System.nanoTime();
                        long elapsed = now - lastReportedNanos;
                        if (elapsed >= PROGRESS_INTERVAL_NANOS
                            || currentBytes - lastReportedBytes >= PROGRESS_BYTE_INTERVAL) {
                            long speed = elapsed > 0
                                ? (currentBytes - lastReportedBytes) * 1_000_000_000L / elapsed
                                : 0L;
                            report(listener, phase, artifact, currentBytes, totalBytes, speed);
                            lastReportedBytes = currentBytes;
                            lastReportedNanos = now;
                        }
                    }
                    output.getFD().sync();
                } catch (IOException interrupted) {
                    long elapsed = System.nanoTime() - transferStartedNanos;
                    long averageSpeed = elapsed > 0
                        ? downloadedThisAttempt * 1_000_000_000L / elapsed
                        : 0L;
                    report(listener, phase, artifact, currentBytes, totalBytes, averageSpeed);
                    if (shouldRetryAttempt(attempt) && pauseBeforeRetry(attempt, deadlineNanos)) {
                        offset = resumableOffset(partial, maxBytes);
                        continue;
                    }
                    return failed(downloadedThisAttempt, totalBytes,
                        interrupted.getClass().getSimpleName() + ": " + interrupted.getMessage());
                }

                if (totalBytes >= 0L && currentBytes != totalBytes) {
                    if (shouldRetryAttempt(attempt) && pauseBeforeRetry(attempt, deadlineNanos)) {
                        offset = resumableOffset(partial, maxBytes);
                        continue;
                    }
                    return failed(downloadedThisAttempt, totalBytes,
                        "incomplete response: received " + currentBytes + " of " + totalBytes + " bytes");
                }

                String actualSha256 = sha256(partial);
                if (!expectedSha256.equalsIgnoreCase(actualSha256)) {
                    partial.delete();
                    return new Result(false, true, downloadedThisAttempt, totalBytes, false,
                        "SHA-256 checksum mismatch");
                }

                if (archive.exists() && !archive.delete()) {
                    return failed(downloadedThisAttempt, totalBytes, "cannot replace archive file");
                }
                if (!partial.renameTo(archive)) {
                    return failed(downloadedThisAttempt, totalBytes, "cannot publish downloaded archive");
                }
                report(listener, phase, artifact, archive.length(), archive.length(), 0L);
                return new Result(true, false, downloadedThisAttempt, archive.length(), false, null);
            } catch (IOException transportFailure) {
                if (shouldRetryAttempt(attempt) && pauseBeforeRetry(attempt, deadlineNanos)) {
                    offset = resumableOffset(partial, maxBytes);
                    continue;
                }
                return failed(0L, -1L,
                    transportFailure.getClass().getSimpleName() + ": " + transportFailure.getMessage());
            }
        }

        return failed(0L, -1L, "download attempts exhausted; last partial file was preserved for resume");
    }


    static boolean shouldRetryAttempt(int attempt) {
        return attempt >= 0 && attempt < MAX_DOWNLOAD_ATTEMPTS - 1;
    }

    static boolean isRetryableHttpStatus(int statusCode) {
        return statusCode == 408 || statusCode == 425 || statusCode == 429
            || statusCode == 500 || statusCode == 502 || statusCode == 503 || statusCode == 504;
    }

    private static boolean pauseBeforeRetry(int attempt, long deadlineNanos) {
        long backoffMillis = Math.min(500L << Math.min(Math.max(attempt, 0), 3), 4_000L);
        long remainingNanos = deadlineNanos - System.nanoTime();
        if (remainingNanos <= 0L) return false;
        long remainingMillis = Math.max(1L, TimeUnit.NANOSECONDS.toMillis(remainingNanos));
        try {
            Thread.sleep(Math.min(backoffMillis, remainingMillis));
            return System.nanoTime() < deadlineNanos;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    static boolean isVerifiedArchive(File file, String expectedSha256, long maxBytes)
        throws IOException, NoSuchAlgorithmException {
        if (file == null || expectedSha256 == null || !file.isFile()) return false;
        long length = file.length();
        if (length <= 0L || length > maxBytes) return false;
        return expectedSha256.equalsIgnoreCase(sha256(file));
    }

    static long resumableOffset(File partial, long maxBytes) {
        if (partial == null || !partial.isFile()) return 0L;
        long length = partial.length();
        if (length <= 0L) {
            partial.delete();
            return 0L;
        }
        if (length > maxBytes) {
            partial.delete();
            return 0L;
        }
        return length;
    }

    static boolean shouldAppendRangeResponse(int responseCode, String contentRange, long offset) {
        if (responseCode != 206 || offset <= 0L || contentRange == null) return false;
        return contentRange.trim().toLowerCase(Locale.ROOT).startsWith("bytes " + offset + "-");
    }

    static long totalLength(long offset, long bodyLength, String contentRange) {
        if (contentRange != null) {
            int slash = contentRange.lastIndexOf('/');
            if (slash >= 0 && slash < contentRange.length() - 1) {
                String value = contentRange.substring(slash + 1).trim();
                if (!"*".equals(value)) {
                    try {
                        return Long.parseLong(value);
                    } catch (NumberFormatException ignored) {
                        // Fall through to the response body length.
                    }
                }
            }
        }
        return bodyLength >= 0L ? offset + bodyLength : -1L;
    }

    static String sha256(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[64 * 1024];
        try (InputStream input = new FileInputStream(file)) {
            int count;
            while ((count = input.read(buffer)) >= 0) {
                if (count > 0) digest.update(buffer, 0, count);
            }
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte value : digest.digest()) {
            hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        }
        return hex.toString();
    }

    private static Result failed(long downloadedBytes, long totalBytes, String error) {
        return new Result(false, false, downloadedBytes, totalBytes, false, error);
    }

    private static void report(
        RuntimeProgressListener listener,
        String phase,
        String artifact,
        long downloadedBytes,
        long totalBytes,
        long bytesPerSecond
    ) {
        if (listener != null) {
            listener.onProgress(phase, artifact, downloadedBytes, totalBytes, bytesPerSecond);
        }
    }
}
