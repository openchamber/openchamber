package com.openchamber.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The composer reports that it holds a taken photo's bytes, so its file can go (see CameraCaptures). */
@CapacitorPlugin(name = "CameraCaptures")
public class CameraCapturesPlugin extends Plugin {

    @PluginMethod
    public void release(PluginCall call) {
        CameraCaptures.release(CameraCaptureChromeClient.capturesDir(getContext()));
        call.resolve();
    }
}
