package com.openchamber.app;

import android.os.Handler;
import android.os.Looper;
import android.view.View;

/** Stops Chromium from freezing the hidden page while it receives a recording. */
final class RecordingPageGuard {
    // Chromium freezes a page that has been hidden for five minutes.
    private static final long INTERVAL_MS = 4 * 60_000;
    private static final long SHOWN_MS = 100;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final View page;
    private final Runnable show = this::show;

    RecordingPageGuard(View page) { this.page = page; }

    void start() {
        main.post(() -> {
            main.removeCallbacks(show);
            main.postDelayed(show, INTERVAL_MS);
        });
    }

    void stop() { main.post(() -> main.removeCallbacks(show)); }

    private void show() {
        if (page.getWindowVisibility() != View.VISIBLE) {
            page.dispatchWindowVisibilityChanged(View.VISIBLE);
            main.postDelayed(() -> page.dispatchWindowVisibilityChanged(page.getWindowVisibility()), SHOWN_MS);
        }
        main.postDelayed(show, INTERVAL_MS);
    }
}
