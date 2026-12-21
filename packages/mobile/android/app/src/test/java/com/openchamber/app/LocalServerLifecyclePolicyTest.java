package com.openchamber.app;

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
    public void refusesToLaunchWhenStopWasRequestedBeforeProcessCreation() {
        assertFalse(LocalServerLifecyclePolicy.shouldLaunchProcess(true));
        assertTrue(LocalServerLifecyclePolicy.shouldLaunchProcess(false));
    }
}
