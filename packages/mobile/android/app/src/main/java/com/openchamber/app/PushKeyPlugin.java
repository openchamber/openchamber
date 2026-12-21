package com.openchamber.app;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

/** Hands the web layer this phone's push seal keys (see PushSealKey and PushSealKeyV2). */
@CapacitorPlugin(name = "PushKey")
public class PushKeyPlugin extends Plugin {

    @PluginMethod
    public void get(PluginCall call) {
        JSObject result = new JSObject();
        result.put("key", PushSealKey.get(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void sealPublicJwk(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("jwk", PushSealKeyV2.publicJwk(getContext()));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Push seal key unavailable");
        }
    }

    @PluginMethod
    public void setSealDeviceIds(PluginCall call) {
        JSArray deviceIds = call.getArray("deviceIds");
        if (deviceIds == null) {
            call.reject("Expected deviceIds");
            return;
        }
        try {
            List<String> ids = deviceIds.toList();
            PushSealKeyV2.setDeviceIds(getContext(), ids);
            call.resolve();
        } catch (Exception error) {
            call.reject("Expected deviceIds as strings");
        }
    }
}
