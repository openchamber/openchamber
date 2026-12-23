package com.openchamber.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;

import java.io.IOException;
import java.io.InputStream;
import java.security.SecureRandom;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** Owns the foreground lifetime of the local OpenChamber server process. */
public final class LocalLinuxRuntimeService extends Service {
    public static final String ACTION_SETUP = "com.openchamber.app.action.SETUP_LOCAL_LINUX";
    public static final String ACTION_START = "com.openchamber.app.action.START_LOCAL_LINUX";
    public static final String ACTION_STOP = "com.openchamber.app.action.STOP_LOCAL_LINUX";
    public static final int PORT = LocalServerCommandBuilder.PORT;

    private static final String PREFS = "openchamber_local_linux_service";
    private static final String KEY_STATE = "state";
    private static final String KEY_ERROR = "error";
    private static final String CHANNEL_ID = "local_linux_runtime";
    private static final int NOTIFICATION_ID = 43821;
    private static final long STARTUP_TIMEOUT_MS = 60_000L;

    private static volatile java.lang.Process activeProcess;
    private static volatile String activeHealthChallenge;
    private static final SecureRandom HEALTH_RANDOM = new SecureRandom();
    private static final AtomicBoolean STARTING = new AtomicBoolean(false);
    private static final AtomicInteger HEALTH_PROBE_ATTEMPTS = new AtomicInteger(0);
    private static volatile String latestHealthProbeDiagnostic = "not_attempted";
    private static final Object PROCESS_START_LOCK = new Object();
    private static final AtomicBoolean GROUP_CLEANUP_SCHEDULED = new AtomicBoolean(false);

    private volatile Thread processOutputReader;
    private volatile Thread processStdoutReader;
    private volatile RuntimeProcessOutput processErrorOutput;
    private volatile Thread launcherThread;
    private volatile boolean stopping;
    private volatile int latestStartId;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        synchronized (PROCESS_START_LOCK) {
            latestStartId = startId;
        }
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopServer(startId);
            return START_NOT_STICKY;
        }

        if (ACTION_SETUP.equals(action)) {
            if (!"running".equals(readState(this))) {
                startInForeground("Preparing Ubuntu and OpenChamber…", false);
                setState(this, "preparing", null);
            }
            return START_NOT_STICKY;
        }

        // A start received while an older process group is being terminated is queued
        // by the cleanup worker. Do not mistake the old, still-alive Process handle for
        // a server that can satisfy this new start request.
        if (GROUP_CLEANUP_SCHEDULED.get()) {
            setState(this, "starting", null);
            updateNotification("Restarting the local OpenChamber server…", true);
            return START_NOT_STICKY;
        }

        String currentState = readState(this);
        java.lang.Process trackedProcess = activeProcess;
        boolean trackedProcessAlive = trackedProcess != null && isRunning(trackedProcess);
        if (LocalServerLifecyclePolicy.isServerProcessActive(currentState, trackedProcessAlive)) {
            updateNotification("OpenChamber local server is running on this device", true);
            return START_NOT_STICKY;
        }
        // SharedPreferences survives process death, but the static Process handle does not.
        // Never treat a persisted "running" value as proof that the server still exists.
        if (trackedProcessAlive) {
            if (isHealthReady()) {
                setState(this, "running", null);
                updateNotification("OpenChamber local server is running on this device", true);
            } else {
                if (!"starting".equals(currentState)) setState(this, "starting", null);
                updateNotification("Starting the local OpenChamber server…", true);
            }
            return START_NOT_STICKY;
        }
        if ("running".equals(currentState)) setState(this, "stopped", null);

        startInForeground("Starting the local OpenChamber server…", false);
        if (!STARTING.compareAndSet(false, true)) {
            return START_NOT_STICKY;
        }
        stopping = false;
        setState(this, "starting", null);
        Thread launcher = new Thread(() -> launchAndMonitor(startId), "openchamber-local-server");
        launcher.setDaemon(true);
        launcherThread = launcher;
        launcher.start();
        return START_NOT_STICKY;
    }

    private void startInForeground(String text, boolean canStop) {
        Notification notification = buildNotification(text, true, canStop);
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void launchAndMonitor(int startId) {
        boolean serverProcessStarted = false;
        String healthChallenge = null;
        try {
            Context app = getApplicationContext();
            SharedPreferences preferences = app.getSharedPreferences(
                "openchamber_local_linux_runtime",
                Context.MODE_PRIVATE
            );
            String busyboxPath = preferences.getString("verified_busybox_path", null);
            String rootfsPath = preferences.getString(
                "ubuntu_rootfs_path",
                UbuntuRootfsInstaller.rootfsDirectory(app).getAbsolutePath()
            );
            if (busyboxPath == null || busyboxPath.isEmpty()) {
                fail("root_capability_not_verified");
                return;
            }
            java.io.File rootfs = new java.io.File(rootfsPath);
            if (!UbuntuRuntimeProvisioner.isReady(rootfs)) {
                fail("ubuntu_runtime_not_ready");
                return;
            }
            if (!UbuntuRuntimeProvisioner.hasPhoneStorageAccess(app)) {
                fail("phone_storage_permission_required");
                return;
            }
            java.io.File workspace = UbuntuRootfsInstaller.workspaceDirectory(app);
            if (!workspace.isDirectory() && !workspace.mkdirs()) {
                fail("workspace_unavailable");
                return;
            }
            String suPath = RootRuntimeProbe.findSuExecutable();
            if (suPath == null) {
                fail("su_unavailable");
                return;
            }
            java.io.File passwordFile = LocalServerCredentialStore.passwordFile(app);
            String password = LocalServerCredentialStore.getOrCreate(app);
            if (password.isEmpty() || !passwordFile.isFile()) {
                fail("local_password_unavailable");
                return;
            }

            java.util.List<Integer> supplementaryGroups;
            try {
                supplementaryGroups = AndroidAppIdentity.supplementaryGroups();
            } catch (IOException identityUnavailable) {
                fail("app_identity_unavailable");
                return;
            }
            java.util.List<String> dnsServers = UbuntuRuntimeProvisioner.getDnsServers(app);
            healthChallenge = createHealthChallenge();
            HEALTH_PROBE_ATTEMPTS.set(0);
            latestHealthProbeDiagnostic = "not_attempted";
            String command = LocalServerCommandBuilder.build(
                busyboxPath,
                rootfsPath,
                workspace.getAbsolutePath(),
                passwordFile.getAbsolutePath(),
                LocalServerCredentialStore.processGroupFile(app).getAbsolutePath(),
                AndroidAppIdentity.uid(),
                AndroidAppIdentity.gid(),
                supplementaryGroups,
                PORT,
                healthChallenge,
                dnsServers
            );
            java.io.File processGroupFile = LocalServerCredentialStore.processGroupFile(app);
            java.lang.Process process;
            synchronized (PROCESS_START_LOCK) {
                while (LocalServerLifecyclePolicy.shouldWaitForProcessCleanup(
                    GROUP_CLEANUP_SCHEDULED.get(), stopping
                )) {
                    PROCESS_START_LOCK.wait(50L);
                }
                if (!LocalServerLifecyclePolicy.shouldLaunchProcess(stopping)) return;
                // Never discard a process-group marker until Root confirms the old group is gone.
                if (processGroupFile.exists()) {
                    RootCommandProcessGroup.Marker previousIdentity =
                        RootCommandProcessGroup.readMarker(processGroupFile);
                    String legacyProcessGroup = previousIdentity == null
                        ? readLegacyProcessGroup(processGroupFile)
                        : null;
                    if (previousIdentity == null && legacyProcessGroup == null) {
                        fail("process_group_marker_invalid");
                        return;
                    }
                    boolean cleanupVerified = previousIdentity != null
                        ? terminateServerProcessGroup(previousIdentity)
                        : terminateLegacyServerProcessGroup(legacyProcessGroup);
                    if (!cleanupVerified) {
                        fail("previous_process_group_cleanup_failed");
                        return;
                    }
                    if (!processGroupFile.delete()) {
                        fail("process_group_marker_unavailable");
                        return;
                    }
                }
                activeHealthChallenge = healthChallenge;
                process = new ProcessBuilder(suPath, "-c", command)
                    .start();
                activeProcess = process;
            }
            serverProcessStarted = true;
            RuntimeProcessOutput errorOutput = new RuntimeProcessOutput();
            processErrorOutput = errorOutput;
            processOutputReader = new Thread(
                () -> errorOutput.read(process.getErrorStream()),
                "openchamber-local-server-stderr"
            );
            processOutputReader.setDaemon(true);
            processOutputReader.start();
            processStdoutReader = new Thread(
                () -> drainOutput(process.getInputStream()),
                "openchamber-local-server-stdout"
            );
            processStdoutReader.setDaemon(true);
            processStdoutReader.start();

            long deadline = System.currentTimeMillis() + STARTUP_TIMEOUT_MS;
            boolean ready = false;
            while (!stopping && System.currentTimeMillis() < deadline && isRunning(process)) {
                if (isHealthReady()) {
                    ready = true;
                    break;
                }
                Thread.sleep(350L);
            }
            if (!ready) {
                if (!stopping && isRunning(process)) process.destroy();
                int exitCode = exitCodeOrRunning(process);
                if (!stopping) fail(
                    exitCode == Integer.MIN_VALUE ? "server_start_timeout" : "server_process_exited_" + exitCode,
                    exitCode
                );
                return;
            }

            setState(this, "running", null);
            updateNotification("OpenChamber local server is running on this device", true);
            while (!stopping && isRunning(process)) {
                Thread.sleep(750L);
            }
            int exitCode = exitCodeOrRunning(process);
            activeProcess = null;
            if (!stopping) {
                fail("server_process_exited_" + exitCode, exitCode);
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            if (!stopping) fail("server_start_interrupted");
        } catch (IOException failure) {
            if (!stopping) fail("server_launch_failed");
        } catch (RuntimeException failure) {
            if (!stopping) fail("server_runtime_failed");
        } finally {
            if (serverProcessStarted) {
                scheduleServerProcessGroupTermination(startId);
            } else if (healthChallenge != null && healthChallenge.equals(activeHealthChallenge)) {
                activeHealthChallenge = null;
            }
            launcherThread = null;
            synchronized (PROCESS_START_LOCK) {
                STARTING.set(false);
                PROCESS_START_LOCK.notifyAll();
            }
            // A started process is stopped only by the cleanup worker after its PGID exits.
            // Early setup failures can stop only the request that launched this worker.
            if (!serverProcessStarted && (stopping || !"running".equals(readState(this)))) {
                if (stopSelfResult(startId)) stopForeground(true);
            }
        }
    }

    static boolean isHealthReady() {
        String expectedChallenge = activeHealthChallenge;
        if (expectedChallenge == null) {
            latestHealthProbeDiagnostic = "challenge_not_initialized";
            return false;
        }
        LocalServerHealthProbe.Result result = LocalServerHealthProbe.check(PORT, expectedChallenge);
        HEALTH_PROBE_ATTEMPTS.incrementAndGet();
        latestHealthProbeDiagnostic = result.diagnostic;
        return result.ready;
    }

    private static String createHealthChallenge() {
        byte[] value = new byte[32];
        HEALTH_RANDOM.nextBytes(value);
        StringBuilder hex = new StringBuilder(value.length * 2);
        for (byte item : value) hex.append(String.format(java.util.Locale.ROOT, "%02x", item & 0xff));
        return hex.toString();
    }

    private void stopServer(int startId) {
        synchronized (PROCESS_START_LOCK) {
            stopping = true;
        }
        setState(this, "stopping", null);
        scheduleServerProcessGroupTermination(startId);
        Thread launcher = launcherThread;
        if (launcher != null && launcher != Thread.currentThread()) {
            launcher.interrupt();
        }
        // Keep the foreground service alive until the complete Chroot process group exits.
    }

    /**
     * Captures the Chroot session leader before the launcher unwinds, then terminates its
     * entire process group on a background thread so the Android main thread never waits.
     */
    private void scheduleServerProcessGroupTermination(int cleanupStartId) {
        if (!GROUP_CLEANUP_SCHEDULED.compareAndSet(false, true)) return;
        Context app = getApplicationContext();
        java.io.File groupFile = LocalServerCredentialStore.processGroupFile(app);
        final java.lang.Process process = activeProcess;
        final String cleanupHealthChallenge = activeHealthChallenge;
        Thread cleanup = new Thread(() -> {
            RootCommandProcessGroup.Marker processGroup = RootCommandProcessGroup.readMarker(groupFile);
            String legacyProcessGroup = processGroup == null ? readLegacyProcessGroup(groupFile) : null;
            // The identity marker is written before exec. Wait briefly if stop races with marker creation.
            long markerDeadline = System.nanoTime() + 2_000_000_000L;
            while (processGroup == null && legacyProcessGroup == null
                && process != null && isRunning(process) && System.nanoTime() < markerDeadline) {
                try {
                    Thread.sleep(50L);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    break;
                }
                processGroup = RootCommandProcessGroup.readMarker(groupFile);
                legacyProcessGroup = processGroup == null ? readLegacyProcessGroup(groupFile) : null;
            }

            boolean markerPresentButInvalid = groupFile.exists()
                && processGroup == null && legacyProcessGroup == null;
            boolean cleanupVerified = !markerPresentButInvalid && (processGroup != null
                ? terminateServerProcessGroup(processGroup)
                : legacyProcessGroup != null
                    ? terminateLegacyServerProcessGroup(legacyProcessGroup)
                    : process == null || !isRunning(process));
            try {
                if (process != null && isRunning(process)) {
                    process.destroy();
                    cleanupVerified = waitForProcessExit(process, 1_500L) && cleanupVerified;
                }
                if (LocalServerLifecyclePolicy.shouldDeleteProcessGroupMarker(cleanupVerified)
                    && groupFile.exists() && !groupFile.delete()) {
                    cleanupVerified = false;
                }
            } finally {
                boolean stopThisService = false;
                boolean restartAfterCleanup = false;
                synchronized (PROCESS_START_LOCK) {
                    if (activeProcess == process) activeProcess = null;
                    String currentState = readState(app);
                    if (cleanupVerified) {
                        if (cleanupHealthChallenge != null
                            && cleanupHealthChallenge.equals(activeHealthChallenge)) {
                            activeHealthChallenge = null;
                        }
                        restartAfterCleanup = LocalServerLifecyclePolicy.shouldRestartAfterCleanup(
                            true, latestStartId, cleanupStartId, currentState
                        );
                        if (!restartAfterCleanup) {
                            if ("stopping".equals(currentState)) {
                                setState(app, LocalServerLifecyclePolicy.cleanupResultState(true), null);
                            }
                            // Stop against the newest delivered start ID, not the ID of the
                            // worker that happened to perform cleanup. A newer START is handled
                            // separately above and is relaunched after cleanup.
                            stopThisService = stopSelfResult(latestStartId);
                        }
                    } else {
                        setState(
                            app,
                            LocalServerLifecyclePolicy.cleanupResultState(false),
                            "process_group_cleanup_failed"
                        );
                        updateNotification("Local runtime cleanup failed. Tap Stop to retry.", true);
                    }
                    GROUP_CLEANUP_SCHEDULED.set(false);
                    PROCESS_START_LOCK.notifyAll();
                }
                if (restartAfterCleanup) {
                    // launchAndMonitor's finally block clears STARTING after scheduling this
                    // worker. Wait for that transition so the queued start cannot be dropped.
                    synchronized (PROCESS_START_LOCK) {
                        while (STARTING.get()) {
                            try {
                                PROCESS_START_LOCK.wait(50L);
                            } catch (InterruptedException interrupted) {
                                Thread.currentThread().interrupt();
                                setState(app, "failed", "service_restart_interrupted");
                                restartAfterCleanup = false;
                                break;
                            }
                        }
                    }
                    if (restartAfterCleanup) {
                        try {
                            requestStart(app);
                        } catch (RuntimeException failure) {
                            setState(app, "failed", "service_restart_after_cleanup_failed");
                        }
                    }
                }
                if (stopThisService) stopForeground(true);
            }
        }, "openchamber-server-process-cleanup");
        cleanup.setDaemon(true);
        cleanup.start();
    }

    private static String readLegacyProcessGroup(java.io.File groupFile) {
        try (java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.FileReader(groupFile))) {
            String value = reader.readLine();
            if (value == null || groupFile.length() != value.length() + 1L || reader.readLine() != null) {
                return null;
            }
            return value.matches("[1-9][0-9]{0,8}") ? value : null;
        } catch (IOException unavailable) {
            return null;
        }
    }

    private boolean terminateServerProcessGroup(RootCommandProcessGroup.Marker marker) {
        String busybox = findBusyboxPath();
        if (busybox == null || busybox.isEmpty()) return false;
        return runServerProcessGroupTermination(
            LocalServerProcessGroupCommandBuilder.buildVerifiedTerminationCommand(
                busybox, marker.processGroup, marker.startTicks, marker.bootId
            )
        );
    }

    private boolean terminateLegacyServerProcessGroup(String processGroup) {
        String busybox = findBusyboxPath();
        if (busybox == null || busybox.isEmpty()) return false;
        return runServerProcessGroupTermination(
            LocalServerProcessGroupCommandBuilder.buildLegacyVerifiedTerminationCommand(busybox, processGroup)
        );
    }

    private String findBusyboxPath() {
        return getApplicationContext().getSharedPreferences(
            "openchamber_local_linux_runtime", Context.MODE_PRIVATE
        ).getString("verified_busybox_path", null);
    }

    private boolean runServerProcessGroupTermination(String command) {
        String su = RootRuntimeProbe.findSuExecutable();
        if (su == null) return false;

        java.lang.Process killer = null;
        try {
            killer = new ProcessBuilder(su, "-c", command).redirectErrorStream(true).start();
            long deadline = System.nanoTime() + 5_000_000_000L;
            while (System.nanoTime() < deadline) {
                try {
                    return killer.exitValue() == 0;
                } catch (IllegalThreadStateException stillRunning) {
                    Thread.sleep(25L);
                }
            }
            killer.destroy();
        } catch (IOException failure) {
            if (killer != null && isRunning(killer)) killer.destroy();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            if (killer != null && isRunning(killer)) killer.destroy();
        } catch (RuntimeException failure) {
            if (killer != null && isRunning(killer)) killer.destroy();
        }
        return false;
    }

    private static boolean waitForProcessExit(java.lang.Process process, long timeoutMs) {
        long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
        while (isRunning(process) && System.nanoTime() < deadline) {
            try {
                Thread.sleep(25L);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return !isRunning(process);
    }

    private void fail(String errorCode) {
        fail(errorCode, Integer.MIN_VALUE);
    }

    private void fail(String errorCode, int exitCode) {
        String processOutput = readProcessErrorOutput();
        int healthProbeAttempts = HEALTH_PROBE_ATTEMPTS.get();
        if (healthProbeAttempts > 0) {
            String healthProbeSummary = "OPENCHAMBER_ANDROID_HEALTH_PROBE attempts="
                + healthProbeAttempts + " last=" + latestHealthProbeDiagnostic;
            processOutput = processOutput.isEmpty()
                ? healthProbeSummary
                : processOutput + "\n" + healthProbeSummary;
        }
        RuntimeDiagnostics.ExportResult diagnostics = RuntimeDiagnostics.exportFailure(
            this, "local_server", errorCode, exitCode, false, processOutput
        );
        String reportedError = diagnostics == null || diagnostics.location == null
            ? errorCode + " (diagnostic export failed)"
            : errorCode + " (logs: " + diagnostics.location + ")";
        setState(this, "failed", reportedError);
        updateNotification("Local runtime stopped: " + errorCode, false);
    }

    private void updateNotification(String text, boolean canStop) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification(text, true, canStop));
    }

    private Notification buildNotification(String text, boolean ongoing, boolean canStop) {
        Intent stopIntent = new Intent(this, LocalLinuxRuntimeService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPendingIntent = PendingIntent.getService(
            this,
            43822,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setContentTitle("OpenChamber local runtime")
            .setContentText(text)
            .setOngoing(ongoing)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE);
        if (canStop) {
            builder.addAction(android.R.drawable.ic_media_pause, "Stop", stopPendingIntent);
        }
        return builder.build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Local Linux runtime",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Keeps the on-device OpenChamber server running while in use.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private String readProcessErrorOutput() {
        Thread reader = processOutputReader;
        if (reader != null && reader != Thread.currentThread()) {
            try {
                reader.join(750L);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        }
        RuntimeProcessOutput output = processErrorOutput;
        return output == null ? "" : output.text();
    }

    private static void drainOutput(InputStream input) {
        byte[] buffer = new byte[1024];
        try (InputStream stream = input) {
            while (stream.read(buffer) >= 0) {
                // stdout is drained separately; only stderr is retained in diagnostics.
            }
        } catch (IOException ignored) {
            // Process termination closes stdout.
        }
    }

    private static boolean isRunning(java.lang.Process process) {
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException stillRunning) {
            return true;
        }
    }

    private static int exitCodeOrRunning(java.lang.Process process) {
        try {
            return process.exitValue();
        } catch (IllegalThreadStateException stillRunning) {
            return Integer.MIN_VALUE;
        }
    }

    static void setState(Context context, String state, String error) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_STATE, state)
            .putString(KEY_ERROR, error)
            .apply();
    }

    static String readState(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_STATE, "stopped");
    }

    static String readError(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_ERROR, null);
    }

    static void requestSetup(Context context) {
        Intent intent = new Intent(context, LocalLinuxRuntimeService.class).setAction(ACTION_SETUP);
        if (Build.VERSION.SDK_INT >= 26) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }

    static void requestStart(Context context) {
        synchronized (PROCESS_START_LOCK) {
            java.lang.Process tracked = activeProcess;
            boolean trackedAlive = tracked != null && isRunning(tracked);
            String state = readState(context);
            if (!LocalServerLifecyclePolicy.isServerProcessActive(state, trackedAlive)) {
                if ("running".equals(state)) setState(context, "stopped", null);
                setState(context, "starting", null);
            }
        }
        Intent intent = new Intent(context, LocalLinuxRuntimeService.class).setAction(ACTION_START);
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (RuntimeException failure) {
            setState(context, "failed", "service_start_failed");
            throw failure;
        }
    }

    static void requestStop(Context context) {
        Intent intent = new Intent(context, LocalLinuxRuntimeService.class).setAction(ACTION_STOP);
        context.startService(intent);
    }

    @Override
    public void onDestroy() {
        boolean wasStopping;
        synchronized (PROCESS_START_LOCK) {
            wasStopping = stopping;
            stopping = true;
        }
        scheduleServerProcessGroupTermination(latestStartId);
        activeProcess = null;
        Thread launcher = launcherThread;
        if (launcher != null && launcher != Thread.currentThread()) launcher.interrupt();
        // Keep the PGID marker until the background cleanup worker verifies the entire group is gone.
        String state = readState(this);
        if (wasStopping || "preparing".equals(state) || "stopped".equals(state)) {
            setState(this, "stopping", null);
        } else if (!"failed".equals(state)) {
            setState(this, "failed", "service_destroyed_unexpectedly");
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
