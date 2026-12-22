package com.openchamber.app;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import android.content.Context;
import android.content.SharedPreferences;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "LocalLinuxRuntime")
public class LocalLinuxRuntimePlugin extends Plugin {
    private static final String PREFS = "openchamber_local_linux_runtime";
    private static final String KEY_VERIFIED_BUSYBOX = "verified_busybox_path";
    private static final String KEY_ROOTFS_PATH = "ubuntu_rootfs_path";
    private static final int STORAGE_PERMISSION_REQUEST = 0x4f43;

    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "openchamber-local-linux-runtime");
        thread.setDaemon(true);
        return thread;
    });
    private static final ExecutorService SERVER_WORKER = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "openchamber-local-server-start");
        thread.setDaemon(true);
        return thread;
    });

    private void publishRuntimeProgress(
        String phase,
        String artifact,
        long downloadedBytes,
        long totalBytes,
        long bytesPerSecond
    ) {
        JSObject event = new JSObject();
        event.put("phase", phase);
        event.put("artifact", artifact == null ? "" : artifact);
        event.put("downloadedBytes", downloadedBytes);
        event.put("totalBytes", totalBytes);
        event.put("bytesPerSecond", bytesPerSecond);
        notifyListeners("runtimeProgress", event);
    }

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
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        WORKER.execute(() -> {
            RootRuntimeProbe.Result probe = RootRuntimeProbe.requestCapabilities(
                RootRuntimeProbe.DEFAULT_TIMEOUT_MS
            );
            if (appContext != null) {
                SharedPreferences preferences = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                if (probe.status == RootRuntimeProbe.Status.READY && probe.busyboxPath != null) {
                    preferences.edit().putString(KEY_VERIFIED_BUSYBOX, probe.busyboxPath).apply();
                } else {
                    preferences.edit().remove(KEY_VERIFIED_BUSYBOX).apply();
                }
            }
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



    /** Exports a sanitized diagnostic bundle for a failed local-runtime setup stage. */
    @PluginMethod
    public void exportFailureDiagnostics(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        String component = call.getString("component");
        String status = call.getString("status");
        String output = call.getString("output");
        Integer exitCode = call.getInt("exitCode");
        Boolean timedOut = call.getBoolean("timedOut");

        WORKER.execute(() -> {
            RuntimeDiagnostics.ExportResult diagnostics = RuntimeDiagnostics.exportFailure(
                appContext,
                component == null ? "local_runtime" : component,
                status == null ? "unknown" : status,
                exitCode == null ? Integer.MIN_VALUE : exitCode,
                timedOut != null && timedOut,
                output
            );
            JSObject result = new JSObject();
            result.put("location", diagnostics.location);
            result.put("exported", diagnostics.exported);
            result.put("error", diagnostics.exportError);
            call.resolve(result);
        });
    }

    /** Reports whether the app UID can access the primary shared-storage tree. */
    @PluginMethod
    public void inspectPhoneStorageAccess(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        boolean granted = UbuntuRuntimeProvisioner.hasPhoneStorageAccess(appContext);
        String status;
        if (granted) {
            status = "granted";
        } else if (android.os.Build.VERSION.SDK_INT >= 30) {
            status = "all_files_access_required";
        } else if (android.os.Build.VERSION.SDK_INT <= 28) {
            status = "legacy_storage_permission_required";
        } else {
            status = "scoped_storage_limited";
        }
        JSObject result = new JSObject();
        result.put("status", status);
        result.put("granted", granted);
        result.put("storagePath", "/storage/emulated/0");
        call.resolve(result);
    }

    /** Opens the Android settings or legacy runtime permission prompt only after explicit user action. */
    @PluginMethod
    public void requestPhoneStorageAccess(PluginCall call) {
        android.app.Activity activity = getActivity();
        if (activity == null) {
            call.reject("Android activity is unavailable");
            return;
        }
        int sdk = android.os.Build.VERSION.SDK_INT;
        if (sdk >= 30) {
            android.content.Intent intent = new android.content.Intent(
                android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                android.net.Uri.parse("package:" + activity.getPackageName())
            );
            try {
                activity.startActivity(intent);
                JSObject result = new JSObject();
                result.put("status", "settings_opened");
                call.resolve(result);
            } catch (android.content.ActivityNotFoundException missingAppSettings) {
                try {
                    activity.startActivity(new android.content.Intent(
                        android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION
                    ));
                    JSObject result = new JSObject();
                    result.put("status", "settings_opened");
                    call.resolve(result);
                } catch (android.content.ActivityNotFoundException missingSettings) {
                    JSObject result = new JSObject();
                    result.put("status", "settings_unavailable");
                    call.resolve(result);
                }
            }
            return;
        }
        if (sdk <= 28) {
            if (UbuntuRuntimeProvisioner.hasPhoneStorageAccess(activity)) {
                JSObject result = new JSObject();
                result.put("status", "granted");
                call.resolve(result);
                return;
            }
            activity.requestPermissions(
                new String[] {
                    android.Manifest.permission.READ_EXTERNAL_STORAGE,
                    android.Manifest.permission.WRITE_EXTERNAL_STORAGE
                },
                STORAGE_PERMISSION_REQUEST
            );
            JSObject result = new JSObject();
            result.put("status", "permission_prompted");
            call.resolve(result);
            return;
        }
        JSObject result = new JSObject();
        result.put("status", "scoped_storage_limited");
        call.resolve(result);
    }

    /** Installs the fixed Ubuntu Base image after Root was granted and BusyBox was probed. */
    @PluginMethod
    public void installUbuntuRootfs(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        String busyboxPath = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_VERIFIED_BUSYBOX, null);
        if (busyboxPath == null || busyboxPath.isEmpty()) {
            call.reject("Run the Root capability check successfully before installing Ubuntu");
            return;
        }
        WORKER.execute(() -> {
            UbuntuRootfsInstaller.Result install = UbuntuRootfsInstaller.install(
                appContext,
                busyboxPath,
                this::publishRuntimeProgress
            );
            JSObject result = new JSObject();
            result.put("status", installStatusName(install.status));
            result.put("version", UbuntuRootfsInstaller.VERSION);
            result.put("rootfsPath", install.rootfsPath);
            result.put("downloadedBytes", install.downloadedBytes);
            result.put("error", install.error);
            if ((install.status == UbuntuRootfsInstaller.Status.READY
                || install.status == UbuntuRootfsInstaller.Status.ALREADY_READY)
                && install.rootfsPath != null) {
                appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putString(KEY_ROOTFS_PATH, install.rootfsPath).apply();
            }
            call.resolve(result);
        });
    }



    /** Verifies the preinstalled offline Linux runtime; never provisions packages on the phone. */
    @PluginMethod
    public void provisionUbuntuRuntime(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        String busyboxPath = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_VERIFIED_BUSYBOX, null);
        if (busyboxPath == null || busyboxPath.isEmpty()) {
            call.reject("Run the Root capability check successfully before provisioning the runtime");
            return;
        }
        WORKER.execute(() -> {
            int appUid = AndroidAppIdentity.uid();
            int appGid = AndroidAppIdentity.gid();
            java.util.List<Integer> supplementaryGroups;
            try {
                supplementaryGroups = AndroidAppIdentity.supplementaryGroups();
            } catch (java.io.IOException identityUnavailable) {
                JSObject unavailable = new JSObject();
                unavailable.put("status", "app_identity_unavailable");
                unavailable.put("nodeVersion", UbuntuRuntimeProvisioner.NODE_VERSION);
                unavailable.put("bunVersion", UbuntuRuntimeProvisioner.BUN_VERSION);
                unavailable.put("openchamberVersion", UbuntuRuntimeProvisioner.OPENCHAMBER_VERSION);
                unavailable.put("installDirectory", (String) null);
                unavailable.put("downloadedBytes", 0);
                call.resolve(unavailable);
                return;
            }
            UbuntuRuntimeProvisioner.Result provision = UbuntuRuntimeProvisioner.install(
                appContext, busyboxPath, appUid, appGid, supplementaryGroups,
                this::publishRuntimeProgress
            );
            String status = provisionStatusName(provision.status);
            RuntimeDiagnostics.ExportResult diagnostics = null;
            if (provision.status != UbuntuRuntimeProvisioner.Status.READY
                && provision.status != UbuntuRuntimeProvisioner.Status.ALREADY_READY) {
                diagnostics = RuntimeDiagnostics.exportFailure(
                    appContext, "runtime_provision", status,
                    provision.exitCode, provision.timedOut, provision.output
                );
            }
            JSObject result = new JSObject();
            result.put("status", status);
            result.put("nodeVersion", UbuntuRuntimeProvisioner.NODE_VERSION);
            result.put("bunVersion", UbuntuRuntimeProvisioner.BUN_VERSION);
            result.put("openchamberVersion", UbuntuRuntimeProvisioner.OPENCHAMBER_VERSION);
            result.put("installDirectory", provision.installDirectory);
            result.put("downloadedBytes", provision.downloadedBytes);
            result.put("diagnosticLocation", diagnostics == null ? null : diagnostics.location);
            result.put("diagnosticExportError", diagnostics == null ? "diagnostic_export_unavailable" : diagnostics.exportError);
            call.resolve(result);
        });
    }

    private static String provisionStatusName(UbuntuRuntimeProvisioner.Status status) {
        switch (status) {
            case READY: return "installed";
            case ALREADY_READY: return "already_ready";
            case UNSUPPORTED_ABI: return "unsupported_abi";
            case ROOTFS_NOT_READY: return "rootfs_not_ready";
            case DNS_UNAVAILABLE: return "dns_unavailable";
            case SHARED_STORAGE_PERMISSION_REQUIRED: return "shared_storage_permission_required";
            case INSUFFICIENT_STORAGE: return "insufficient_storage";
            case SU_UNAVAILABLE: return "su_unavailable";
            case ROOT_DENIED: return "root_denied";
            case BUSYBOX_MISSING: return "busybox_missing";
            case DOWNLOAD_FAILED: return "download_failed";
            case CHECKSUM_FAILED: return "checksum_failed";
            case APT_FAILED: return "apt_failed";
            case NPM_FAILED: return "npm_failed";
            case OFFLINE_BUNDLE_REQUIRED: return "offline_bundle_required";
            case TIMEOUT: return "timeout";
            default: return "install_failed";
        }
    }


    /** Starts the loopback-only Ubuntu server and returns its one-time UI login secret. */

    /** Starts the foreground keep-alive while the embedded runtime is copied and extracted. */
    @PluginMethod
    public void beginLocalSetup(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        try {
            LocalLinuxRuntimeService.requestSetup(appContext);
            JSObject result = new JSObject();
            result.put("status", "preparing");
            call.resolve(result);
        } catch (RuntimeException failure) {
            call.reject("Could not start the local setup foreground service");
        }
    }

    /** Releases the setup foreground service after an incomplete or cancelled setup. */
    @PluginMethod
    public void stopLocalSetup(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        try {
            LocalLinuxRuntimeService.requestStop(appContext);
            JSObject result = new JSObject();
            result.put("status", "stopping");
            call.resolve(result);
        } catch (RuntimeException failure) {
            call.reject("Could not stop the local setup foreground service");
        }
    }

    @PluginMethod
    public void startLocalServer(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        SharedPreferences preferences = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String busyboxPath = preferences.getString(KEY_VERIFIED_BUSYBOX, null);
        String rootfsPath = preferences.getString(
            KEY_ROOTFS_PATH,
            UbuntuRootfsInstaller.rootfsDirectory(appContext).getAbsolutePath()
        );
        java.io.File rootfs = new java.io.File(rootfsPath);
        if (busyboxPath == null || busyboxPath.isEmpty()) {
            resolveLocalServer(call, "root_capability_not_verified", null);
            return;
        }
        if (!UbuntuRuntimeProvisioner.isReady(rootfs)) {
            resolveLocalServer(call, "runtime_not_ready", null);
            return;
        }
        if (!UbuntuRuntimeProvisioner.hasPhoneStorageAccess(appContext)) {
            resolveLocalServer(call, "phone_storage_permission_required", null);
            return;
        }
        if (!LocalServerCredentialStore.passwordFile(appContext).isFile()) {
            try {
                LocalServerCredentialStore.getOrCreate(appContext);
            } catch (java.io.IOException failure) {
                resolveLocalServer(call, "local_password_unavailable", null);
                return;
            }
        }

        SERVER_WORKER.execute(() -> {
            String password;
            try {
                password = LocalServerCredentialStore.getOrCreate(appContext);
                LocalLinuxRuntimeService.requestStart(appContext);
            } catch (RuntimeException | java.io.IOException failure) {
                resolveLocalServer(call, "service_start_failed", null);
                return;
            }

            long deadline = System.currentTimeMillis() + 70_000L;
            while (System.currentTimeMillis() < deadline) {
                String state = LocalLinuxRuntimeService.readState(appContext);
                if (LocalServerLifecyclePolicy.shouldReportRunning(
                    state, LocalLinuxRuntimeService.isHealthReady()
                )) {
                    JSObject result = new JSObject();
                    result.put("status", "running");
                    result.put("url", "http://127.0.0.1:" + LocalLinuxRuntimeService.PORT);
                    result.put("password", password);
                    result.put("port", LocalLinuxRuntimeService.PORT);
                    call.resolve(result);
                    return;
                }
                if ("failed".equals(state)) {
                    resolveLocalServer(call, "failed", LocalLinuxRuntimeService.readError(appContext));
                    return;
                }
                try {
                    Thread.sleep(250L);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    resolveLocalServer(call, "cancelled", null);
                    return;
                }
            }
            resolveLocalServer(call, "start_timeout", LocalLinuxRuntimeService.readError(appContext));
        });
    }

    @PluginMethod
    public void getLocalServerStatus(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        WORKER.execute(() -> {
            String persistedState = LocalLinuxRuntimeService.readState(appContext);
            String state = LocalServerLifecyclePolicy.statusForHealthCheck(
                persistedState, LocalLinuxRuntimeService.isHealthReady()
            );
            JSObject result = new JSObject();
            result.put("status", state);
            result.put("error", LocalLinuxRuntimeService.readError(appContext));
            result.put("url", "http://127.0.0.1:" + LocalLinuxRuntimeService.PORT);
            result.put("port", LocalLinuxRuntimeService.PORT);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void stopLocalServer(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        try {
            LocalLinuxRuntimeService.requestStop(appContext);
            JSObject result = new JSObject();
            result.put("status", "stopping");
            call.resolve(result);
        } catch (RuntimeException failure) {
            call.reject("Could not stop the local server");
        }
    }

    private static void resolveLocalServer(
        PluginCall call,
        String status,
        String error
    ) {
        JSObject result = new JSObject();
        result.put("status", status);
        result.put("error", error);
        result.put("url", "http://127.0.0.1:" + LocalLinuxRuntimeService.PORT);
        result.put("port", LocalLinuxRuntimeService.PORT);
        call.resolve(result);
    }

    /** Verifies a real chroot launch and all three expected workspace/storage paths. */
    @PluginMethod
    public void verifyUbuntuRootfs(PluginCall call) {
        Context appContext = applicationContextOrNull();
        if (appContext == null) {
            call.reject("Android application context is unavailable");
            return;
        }
        SharedPreferences preferences = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String busyboxPath = preferences.getString(KEY_VERIFIED_BUSYBOX, null);
        String rootfsPath = preferences.getString(
            KEY_ROOTFS_PATH,
            UbuntuRootfsInstaller.rootfsDirectory(appContext).getAbsolutePath()
        );
        if (busyboxPath == null || busyboxPath.isEmpty()) {
            call.reject("Run the Root capability check successfully before verifying Ubuntu");
            return;
        }

        java.io.File rootfs = new java.io.File(rootfsPath);
        if (!UbuntuRootfsInstaller.isReady(rootfs)) {
            resolveVerification(call, RootChrootCommandRunner.Status.ROOTFS_NOT_READY, -1, "");
            return;
        }

        java.io.File workspace = UbuntuRootfsInstaller.workspaceDirectory(appContext);
        if (!workspace.isDirectory() && !workspace.mkdirs()) {
            resolveVerification(call, RootChrootCommandRunner.Status.WORKSPACE_UNAVAILABLE, -1, "");
            return;
        }

        WORKER.execute(() -> {
            String suPath = RootRuntimeProbe.findSuExecutable();
            if (suPath == null) {
                resolveVerification(call, RootChrootCommandRunner.Status.ROOT_DENIED, -1, "");
                return;
            }
            String smokeCommand = "set -eu; "
                + "[ -d /storage/emulated/0 ]; "
                + "[ -d /sdcard ]; "
                + "[ -d /workspace ]; "
                + "printf 'OPENCHAMBER_CHROOT_OK\\n'; "
                + "uname -m; id -u; pwd";
            String launch = LinuxChrootCommandBuilder.buildSuCommand(
                busyboxPath,
                rootfsPath,
                workspace.getAbsolutePath(),
                smokeCommand
            );
            RootChrootCommandRunner.Result result = RootChrootCommandRunner.run(
                suPath, launch, 30_000L
            );
            resolveVerification(call, result.status, result.exitCode, result.output);
        });
    }

    private static void resolveVerification(
        PluginCall call,
        RootChrootCommandRunner.Status status,
        int exitCode,
        String output
    ) {
        JSObject result = new JSObject();
        result.put("status", verificationStatusName(status));
        result.put("exitCode", exitCode);
        result.put("output", output == null ? "" : output);
        call.resolve(result);
    }

    private static String verificationStatusName(RootChrootCommandRunner.Status status) {
        switch (status) {
            case READY: return "ready";
            case ROOT_DENIED: return "root_denied";
            case BUSYBOX_MISSING: return "busybox_missing";
            case ROOTFS_NOT_READY: return "rootfs_not_ready";
            case SHARED_STORAGE_UNAVAILABLE: return "shared_storage_unavailable";
            case WORKSPACE_UNAVAILABLE: return "workspace_unavailable";
            case PROC_MOUNT_FAILED: return "proc_mount_failed";
            case DEV_MOUNT_FAILED: return "dev_mount_failed";
            case STORAGE_MOUNT_FAILED: return "storage_mount_failed";
            case SDCARD_MOUNT_FAILED: return "sdcard_mount_failed";
            case WORKSPACE_MOUNT_FAILED: return "workspace_mount_failed";
            case TIMEOUT: return "timeout";
            default: return "failed";
        }
    }

    private static String installStatusName(UbuntuRootfsInstaller.Status status) {
        switch (status) {
            case READY: return "installed";
            case ALREADY_READY: return "already_ready";
            case UNSUPPORTED_ABI: return "unsupported_abi";
            case INSUFFICIENT_STORAGE: return "insufficient_storage";
            case WORKSPACE_UNAVAILABLE: return "workspace_unavailable";
            case SU_UNAVAILABLE: return "su_unavailable";
            case ROOT_DENIED: return "root_denied";
            case BUSYBOX_MISSING: return "busybox_missing";
            case DOWNLOAD_FAILED: return "download_failed";
            case CHECKSUM_FAILED: return "checksum_failed";
            case BUNDLED_ASSET_MISSING: return "bundled_asset_missing";
            case BUNDLED_ASSET_INVALID: return "bundled_asset_invalid";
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

    private Context applicationContextOrNull() {
        android.app.Activity activity = getActivity();
        return activity == null ? null : activity.getApplicationContext();
    }

    @Override
    protected void handleOnDestroy() {
        // Runtime provisioning and Root installation may outlive an Activity recreation.
        // The process-scoped worker intentionally remains available for the next bridge instance.
    }
}
