package com.openchamber.app;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "LocalLinuxRuntime")
public class LocalLinuxRuntimePlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "openchamber-local-linux-runtime");
        thread.setDaemon(true);
        return thread;
    });

    /** Reads only whether a su executable is present. This method never starts su or requests Root. */
    @PluginMethod
    public void inspectRoot(PluginCall call) {
        JSObject result = new JSObject();
        boolean suAvailable = RootRuntimeProbe.suExecutableAvailable();
        result.put("suAvailable", suAvailable);
        result.put("status", suAvailable ? "not_requested" : "su_unavailable");
        call.resolve(result);
    }

    /**
     * This is the only method that invokes su. The web UI must call it only from an explicit
     * user action (for example, tapping "Enable Root runtime").
     */
    @PluginMethod
    public void requestRootCapabilities(PluginCall call) {
        worker.execute(() -> {
            RootRuntimeProbe.Result probe = RootRuntimeProbe.requestCapabilities(
                RootRuntimeProbe.DEFAULT_TIMEOUT_MS
            );
            JSObject result = new JSObject();
            result.put("status", statusName(probe.status));
            result.put("rootGranted", probe.rootGranted);
            result.put("busyboxPath", probe.busyboxPath);
            result.put("mountNamespaceSupported", probe.mountNamespaceSupported);
            result.put("exitCode", probe.exitCode);

            JSArray applets = new JSArray();
            for (String applet : probe.applets) applets.put(applet);
            result.put("applets", applets);

            JSArray missingApplets = new JSArray();
            for (String applet : probe.missingApplets) missingApplets.put(applet);
            result.put("missingApplets", missingApplets);

            call.resolve(result);
        });
    }


    /** Installs the fixed Ubuntu Base image after Root was granted and BusyBox was probed. */
    @PluginMethod
    public void installUbuntuRootfs(PluginCall call) {
        String busyboxPath = call.getString("busyboxPath");
        if (busyboxPath == null || busyboxPath.isEmpty()) {
            call.reject("A verified BusyBox path is required");
            return;
        }
        worker.execute(() -> {
            UbuntuRootfsInstaller.Result install = UbuntuRootfsInstaller.install(
                getActivity().getApplicationContext(),
                busyboxPath
            );
            JSObject result = new JSObject();
            result.put("status", installStatusName(install.status));
            result.put("version", UbuntuRootfsInstaller.VERSION);
            result.put("rootfsPath", install.rootfsPath);
            result.put("downloadedBytes", install.downloadedBytes);
            call.resolve(result);
        });
    }

    private static String installStatusName(UbuntuRootfsInstaller.Status status) {
        switch (status) {
            case READY: return "installed";
            case ALREADY_READY: return "already_ready";
            case UNSUPPORTED_ABI: return "unsupported_abi";
            case INSUFFICIENT_STORAGE: return "insufficient_storage";
            case SU_UNAVAILABLE: return "su_unavailable";
            case ROOT_DENIED: return "root_denied";
            case BUSYBOX_MISSING: return "busybox_missing";
            case DOWNLOAD_FAILED: return "download_failed";
            case CHECKSUM_FAILED: return "checksum_failed";
            case TIMEOUT: return "timeout";
            default: return "install_failed";
        }
    }

    private static String statusName(RootRuntimeProbe.Status status) {
        switch (status) {
            case READY: return "ready";
            case SU_UNAVAILABLE: return "su_unavailable";
            case ROOT_DENIED: return "root_denied";
            case TIMEOUT: return "timeout";
            case BUSYBOX_MISSING: return "busybox_missing";
            case BUSYBOX_INCOMPLETE: return "busybox_incomplete";
            case MOUNT_NAMESPACE_UNAVAILABLE: return "mount_namespace_unavailable";
            case MOUNT_UNAVAILABLE: return "mount_unavailable";
            default: return "error";
        }
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
    }
}
