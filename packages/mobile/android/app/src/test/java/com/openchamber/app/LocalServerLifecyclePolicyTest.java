package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LocalServerLifecyclePolicyTest {
    @Test
    public void doesNotStartASecondServerWhenTheExistingServerIsRunning() {
        assertFalse(LocalServerLifecyclePolicy.shouldStartServer("running"));
    }

    @Test
    public void allowsRetryAfterStoppedOrFailedServer() {
        assertTrue(LocalServerLifecyclePolicy.shouldStartServer("stopped"));
        assertTrue(LocalServerLifecyclePolicy.shouldStartServer("failed"));
        assertTrue(LocalServerLifecyclePolicy.shouldStartServer("preparing"));
        assertTrue(LocalServerLifecyclePolicy.shouldStartServer("starting"));
    }

    @Test
    public void trustsRunningStateOnlyWhileTheTrackedServerProcessIsAlive() {
        assertTrue(LocalServerLifecyclePolicy.isServerProcessActive("running", true));
        assertFalse(LocalServerLifecyclePolicy.isServerProcessActive("running", false));
        assertFalse(LocalServerLifecyclePolicy.isServerProcessActive("stopped", true));
    }

    @Test
    public void waitsForPreviousProcessGroupCleanupBeforeStartingAgain() {
        assertTrue(LocalServerLifecyclePolicy.shouldWaitForProcessCleanup(true, false));
        assertFalse(LocalServerLifecyclePolicy.shouldWaitForProcessCleanup(false, false));
        assertFalse(LocalServerLifecyclePolicy.shouldWaitForProcessCleanup(true, true));
    }

    @Test
    public void reportsRunningOnlyWhenTheHealthEndpointResponds() {
        assertTrue(LocalServerLifecyclePolicy.shouldReportRunning("running", true));
        assertFalse(LocalServerLifecyclePolicy.shouldReportRunning("running", false));
        assertFalse(LocalServerLifecyclePolicy.shouldReportRunning("starting", true));
    }

    @Test
    public void reportsUnhealthyWithoutChangingThePersistedRunningState() {
        assertEquals("unhealthy", LocalServerLifecyclePolicy.statusForHealthCheck("running", false));
        assertEquals("running", LocalServerLifecyclePolicy.statusForHealthCheck("running", true));
        assertEquals("starting", LocalServerLifecyclePolicy.statusForHealthCheck("starting", false));
        assertEquals("stopped", LocalServerLifecyclePolicy.statusForHealthCheck("stopped", false));
    }

    @Test
    public void preservesProcessGroupMarkerWhenPersistedStateSaysServerWasRunning() {
        assertTrue(LocalServerLifecyclePolicy.shouldPreserveProcessGroupMarker("running"));
        assertFalse(LocalServerLifecyclePolicy.shouldPreserveProcessGroupMarker("starting"));
        assertFalse(LocalServerLifecyclePolicy.shouldPreserveProcessGroupMarker("stopped"));
    }

    @Test
    public void refusesToLaunchWhenStopWasRequestedBeforeProcessCreation() {
        assertFalse(LocalServerLifecyclePolicy.shouldLaunchProcess(true));
        assertTrue(LocalServerLifecyclePolicy.shouldLaunchProcess(false));
    }

    @Test
    public void onlyAllowsProcessGroupMarkerDeletionAfterVerifiedTermination() {
        assertTrue(LocalServerLifecyclePolicy.shouldDeleteProcessGroupMarker(true));
        assertFalse(LocalServerLifecyclePolicy.shouldDeleteProcessGroupMarker(false));
    }

    @Test
    public void restartsOnlyWhenANewerStartWasQueuedDuringVerifiedCleanup() {
        assertTrue(LocalServerLifecyclePolicy.shouldRestartAfterCleanup(true, 12, 11, "starting"));
        assertFalse(LocalServerLifecyclePolicy.shouldRestartAfterCleanup(false, 12, 11, "starting"));
        assertFalse(LocalServerLifecyclePolicy.shouldRestartAfterCleanup(true, 11, 11, "starting"));
        assertFalse(LocalServerLifecyclePolicy.shouldRestartAfterCleanup(true, 12, 11, "stopping"));
        assertFalse(LocalServerLifecyclePolicy.shouldRestartAfterCleanup(true, 12, 11, "running"));
    }

    @Test
    public void reportsStoppedOnlyAfterVerifiedProcessGroupTermination() {
        assertEquals("stopped", LocalServerLifecyclePolicy.cleanupResultState(true));
        assertEquals("failed", LocalServerLifecyclePolicy.cleanupResultState(false));
    }
}
