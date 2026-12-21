package com.openchamber.app;

/** Receives bounded progress updates from downloads and long-running provisioning stages. */
interface RuntimeProgressListener {
    void onProgress(
        String phase,
        String artifact,
        long downloadedBytes,
        long totalBytes,
        long bytesPerSecond
    );
}
