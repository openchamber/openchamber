package com.openchamber.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class RootChrootCommandRunnerTest {
    @Test
    public void classifiesSuccessfulUbuntuSmokeCheck() {
        assertEquals(
            RootChrootCommandRunner.Status.READY,
            RootChrootCommandRunner.classify(0, false, "OPENCHAMBER_CHROOT_OK\naarch64\n0\n/workspace\n")
        );
    }

    @Test
    public void distinguishesMissingRootAndRootfs() {
        assertEquals(
            RootChrootCommandRunner.Status.ROOT_DENIED,
            RootChrootCommandRunner.classify(77, false, "OPENCHAMBER_ROOT_REQUIRED")
        );
        assertEquals(
            RootChrootCommandRunner.Status.ROOTFS_NOT_READY,
            RootChrootCommandRunner.classify(79, false, "OPENCHAMBER_ROOTFS_NOT_READY")
        );
    }

    @Test
    public void distinguishesPhoneStorageAndWorkspaceMountFailures() {
        assertEquals(
            RootChrootCommandRunner.Status.SHARED_STORAGE_UNAVAILABLE,
            RootChrootCommandRunner.classify(80, false, "OPENCHAMBER_SHARED_STORAGE_UNAVAILABLE")
        );
        assertEquals(
            RootChrootCommandRunner.Status.STORAGE_MOUNT_FAILED,
            RootChrootCommandRunner.classify(84, false, "OPENCHAMBER_MOUNT_STORAGE_FAILED")
        );
        assertEquals(
            RootChrootCommandRunner.Status.WORKSPACE_MOUNT_FAILED,
            RootChrootCommandRunner.classify(86, false, "OPENCHAMBER_MOUNT_WORKSPACE_FAILED")
        );
    }

    @Test
    public void classifiesTimeoutSeparatelyFromCommandFailure() {
        assertEquals(
            RootChrootCommandRunner.Status.TIMEOUT,
            RootChrootCommandRunner.classify(-1, true, "")
        );
        assertEquals(
            RootChrootCommandRunner.Status.FAILED,
            RootChrootCommandRunner.classify(127, false, "")
        );
    }
}
