package com.openchamber.app;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DictationHold")
public final class DictationHoldPlugin extends Plugin {
    private RecordingPageGuard guard;

    @Override public void load() { guard = new RecordingPageGuard(bridge.getWebView()); }

    private Intent service() { return new Intent(getContext(), DictationHoldService.class); }

    private void drop() {
        guard.stop();
        getContext().stopService(service());
    }

    @PluginMethod public void hold(PluginCall call) {
        try {
            getContext().startService(service());
            guard.start();
            call.resolve();
        } catch (IllegalStateException e) {
            call.reject("foreground-required");
        }
    }

    @PluginMethod public void release(PluginCall call) {
        drop();
        call.resolve();
    }

    // Bridge.reset() calls the no-argument overload when the WebView starts a new document.
    @Override public void removeAllListeners() {
        super.removeAllListeners();
        drop();
    }

    @Override protected void handleOnDestroy() {
        drop();
    }
}
