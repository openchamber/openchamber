package com.openchamber.app;

import android.Manifest;
import android.app.KeyguardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Build;
import android.os.IBinder;
import androidx.lifecycle.Lifecycle;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "VoiceConversation", permissions = {
    @Permission(alias = "mic", strings = {Manifest.permission.RECORD_AUDIO}),
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public final class VoiceConversationPlugin extends Plugin {
    // Permission results, service connections, interruptions and public calls serialize on main.
    private Connection current;
    private RecordingPageGuard guard;

    @Override public void load() { guard = new RecordingPageGuard(bridge.getWebView()); }

    // Bridge.reset() calls the no-argument overload when the WebView starts a new document.
    @Override public void removeAllListeners() {
        super.removeAllListeners();
        if (current != null) current.close();
    }

    @Override protected void handleOnDestroy() {
        if (current != null) current.close();
    }

    private boolean foreground() {
        return getActivity().getLifecycle().getCurrentState() == Lifecycle.State.RESUMED
            && !getContext().getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    @PluginMethod public void start(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String id = call.getString("id", "");
            if (id.trim().isEmpty() || current != null || !foreground()
                || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                || bridge.getConfig().isUsingLegacyBridge()) {
                call.reject("voice-unavailable");
                return;
            }
            current = new Connection(id, call);
            if (hasPermissions()) {
                authorized(call);
            } else if (Build.VERSION.SDK_INT >= 33) {
                requestPermissionForAliases(new String[]{"mic", "notifications"}, call, "authorized");
            } else {
                requestPermissionForAlias("mic", call, "authorized");
            }
        });
    }

    private boolean hasPermissions() {
        return getPermissionState("mic") == PermissionState.GRANTED
            && (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED);
    }

    @PermissionCallback private void authorized(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (current == null || current.pending != call) return;
            if (!hasPermissions()) {
                current.fail("permission-denied");
                return;
            }
            try {
                Intent intent = new Intent(getContext(), VoiceConversationService.class);
                current.bound = getContext().bindService(intent, current, Context.BIND_AUTO_CREATE);
                if (!current.bound) current.fail("service-unavailable");
            } catch (RuntimeException e) {
                current.fail("service-unavailable");
            }
        });
    }

    @PluginMethod public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (current != null && current.id.equals(call.getString("id"))) current.close();
            call.resolve();
        });
    }

    @PluginMethod public void play(PluginCall call) {
        String playbackId = call.getString("playbackId", "");
        String encoded = call.getString("audio", "");
        float volume = Math.max(0f, Math.min(1f, call.getFloat("volume", 1f)));
        if (encoded.isEmpty() || encoded.length() > 16 * 1024 * 1024 || playbackId.isEmpty()) {
            call.reject("invalid-audio");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (current == null || current.service == null || !current.id.equals(call.getString("id"))) {
                call.reject("inactive");
                return;
            }
            current.service.play(playbackId, encoded, volume);
            call.resolve();
        });
    }

    @PluginMethod public void stopPlayback(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (current != null && current.id.equals(call.getString("id")) && current.service != null) {
                current.service.stopPlayback();
            }
            call.resolve();
        });
    }

    final class Connection implements ServiceConnection {
        final String id;
        PluginCall pending;
        boolean bound;
        VoiceConversationService service;

        Connection(String id, PluginCall call) {
            this.id = id;
            pending = call;
        }

        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            if (current != this) return;
            service = ((VoiceConversationService.LocalBinder) binder).service();
            try {
                if (!foreground()) {
                    fail("foreground-required");
                    return;
                }
                service.begin(this);
                guard.start();
                pending.resolve();
                pending = null;
            } catch (RuntimeException e) {
                fail("voice-unavailable");
            }
        }

        @Override public void onServiceDisconnected(ComponentName name) {
            finish("ended", "service-disconnected");
        }

        void fail(String reason) {
            pending.reject(reason);
            pending = null;
            close();
        }

        void close() {
            current = null;
            guard.stop();
            if (pending != null) pending.reject("cancelled");
            if (service != null) service.end(this);
            if (bound) getContext().unbindService(this);
        }

        void finish(String state, String reason) {
            if (current != this) return;
            close();
            notifyListeners("state", new JSObject().put("id", id).put("state", state).put("reason", reason));
        }

        void pcm(String data) {
            if (current != this) return;
            if (!hasListeners("pcm")) {
                finish("ended", "bridge-disconnected");
                return;
            }
            notifyListeners("pcm", new JSObject().put("id", id).put("pcm", data));
        }

        void playback(String playbackId, String status) {
            if (current == this) notifyListeners("playback", new JSObject().put("id", id)
                .put("playbackId", playbackId).put("status", status));
        }
    }
}
