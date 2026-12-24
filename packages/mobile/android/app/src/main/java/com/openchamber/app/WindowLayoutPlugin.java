package com.openchamber.app;

import android.content.res.Configuration;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tells the web layer whether Android forces this window edge to edge, and paints the window
 * in the page's background color.
 *
 * The app targets SDK 35, so Android 15 and newer always draw it under the system bars,
 * while older versions honour StatusBar.setOverlaysWebView({ overlay: false }). The page
 * cannot read the OS version itself: hardened WebViews such as GrapheneOS's Vanadium send
 * the reduced "Android 10; K" user agent on every release.
 */
@CapacitorPlugin(name = "WindowLayout")
public class WindowLayoutPlugin extends Plugin {

    @PluginMethod
    public void get(PluginCall call) {
        JSObject result = new JSObject();
        result.put("edgeToEdge", Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM);
        call.resolve(result);
    }

    @PluginMethod
    public void setBackground(PluginCall call) {
        WindowBackground background = WindowBackground.of(call.getString("mode"), call.getString("light"), call.getString("dark"));
        if (background == null) {
            call.reject("mode must be light, dark or system, and its colors #rrggbb");
            return;
        }
        background.save(getContext());
        getActivity().runOnUiThread(() -> background.apply(getActivity(), getBridge().getWebView()));
        call.resolve();
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        WindowBackground background = WindowBackground.saved(getContext());
        Integer color = background == null ? null : background.color(newConfig.uiMode);
        if (color != null) {
            getBridge().executeOnMainThread(() -> WindowBackground.paintWindow(getActivity(), color));
        }
    }
}
