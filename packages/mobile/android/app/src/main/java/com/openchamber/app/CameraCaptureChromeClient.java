package com.openchamber.app;

import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import java.io.File;
import java.util.Arrays;
import java.util.Set;

/**
 * Capacitor's chrome client, with an owner for the photo files its camera chooser creates
 * (see {@link CameraCaptures}). Every other chooser and callback is Capacitor's own.
 */
final class CameraCaptureChromeClient extends BridgeWebChromeClient {

    private final Context context;

    CameraCaptureChromeClient(Bridge bridge) {
        super(bridge);
        this.context = bridge.getContext();
    }

    static File capturesDir(Context context) {
        return context.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
    }

    @Override
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
        boolean capturesPhoto = params.isCaptureEnabled() && Arrays.asList(params.getAcceptTypes()).contains("image/*");
        if (!capturesPhoto) {
            return super.onShowFileChooser(webView, callback, params);
        }
        File dir = capturesDir(context);
        Set<String> before = CameraCaptures.list(dir);
        return super.onShowFileChooser(
            webView,
            (result) -> {
                CameraCaptures.settle(dir, before, result != null && result.length > 0);
                callback.onReceiveValue(result);
            },
            params
        );
    }
}
