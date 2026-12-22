package com.openchamber.app;

/** Pure state policy for local server starts; kept separate from Android service APIs. */
final class LocalServerLifecyclePolicy {
    private LocalServerLifecyclePolicy() {}

    static boolean shouldStartServer(String currentState) {
        return !"running".equals(currentState);
    }

    static boolean shouldLaunchProcess(boolean stopping) {
        return !stopping;
    }

    static boolean isServerProcessActive(String currentState, boolean processAlive) {
        return "running".equals(currentState) && processAlive;
    }

    static boolean shouldPreserveProcessGroupMarker(String currentState) {
        return "running".equals(currentState);
    }

    static boolean shouldReportRunning(String currentState, boolean healthReady) {
        return "running".equals(currentState) && healthReady;
    }

    /** A one-shot health miss changes the reported status, not persisted process state. */
    static String statusForHealthCheck(String currentState, boolean healthReady) {
        return "running".equals(currentState) && !healthReady ? "unhealthy" : currentState;
    }

    static boolean shouldWaitForProcessCleanup(boolean cleanupScheduled, boolean stopping) {
        return cleanupScheduled && !stopping;
    }

    static boolean shouldRestartAfterCleanup(
        boolean cleanupVerified,
        int latestStartId,
        int cleanupStartId,
        String currentState
    ) {
        return cleanupVerified && latestStartId > cleanupStartId && "starting".equals(currentState);
    }

    static boolean shouldDeleteProcessGroupMarker(boolean cleanupVerified) {
        return cleanupVerified;
    }

    static String cleanupResultState(boolean cleanupVerified) {
        return cleanupVerified ? "stopped" : "failed";
    }
}
