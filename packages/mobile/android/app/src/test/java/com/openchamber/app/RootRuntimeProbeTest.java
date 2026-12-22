package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class RootRuntimeProbeTest {
    private static final String COMPLETE_APPLETS =
        "ash\nsh\nunshare\nsetsid\nmount\nchroot\nmkdir\nrm\nmv\nchmod\ncat\ntar\ngzip\nsha256sum\nsleep\numount\n";

    @Test
    public void recognizesAWorkingRootAndCompleteBusyBox() {
        RootRuntimeProbe.Result result = RootRuntimeProbe.parse(
            true, false, 0,
            "__OC_ROOT_UID__=0\n" +
            "__OC_BUSYBOX_PATH__=/data/adb/ksu/bin/busybox\n" +
            "__OC_APPLETS_BEGIN__\n" + COMPLETE_APPLETS +
            "__OC_APPLETS_END__\n__OC_UNSHARE_OK__=1\n__OC_BIND_MOUNT_OK__=1\n"
        );

        assertEquals(RootRuntimeProbe.Status.READY, result.status);
        assertTrue(result.rootGranted);
        assertEquals("/data/adb/ksu/bin/busybox", result.busyboxPath);
        assertTrue(result.hasApplet("chroot"));
        assertTrue(result.hasApplet("mount"));
        assertTrue(result.mountNamespaceSupported);
        assertTrue(result.missingApplets.isEmpty());
    }

    @Test
    public void distinguishesRootDeniedFromMissingBusyBox() {
        RootRuntimeProbe.Result denied = RootRuntimeProbe.parse(
            true, false, 77, "__OC_ROOT_UID__=2000\n"
        );
        RootRuntimeProbe.Result missing = RootRuntimeProbe.parse(
            true, false, 78, "__OC_ROOT_UID__=0\n"
        );

        assertEquals(RootRuntimeProbe.Status.ROOT_DENIED, denied.status);
        assertFalse(denied.rootGranted);
        assertEquals(RootRuntimeProbe.Status.BUSYBOX_MISSING, missing.status);
        assertTrue(missing.rootGranted);
    }

    @Test
    public void reportsMissingRequiredAppletsInsteadOfAssumingBusyBoxIsEnough() {
        RootRuntimeProbe.Result result = RootRuntimeProbe.parse(
            true, false, 0,
            "__OC_ROOT_UID__=0\n" +
            "__OC_BUSYBOX_PATH__=/system/xbin/busybox\n" +
            "__OC_APPLETS_BEGIN__\nsh\nmount\nchroot\n" +
            "__OC_APPLETS_END__\n__OC_UNSHARE_OK__=1\n"
        );

        assertEquals(RootRuntimeProbe.Status.BUSYBOX_INCOMPLETE, result.status);
        assertTrue(result.missingApplets.contains("unshare"));
        assertTrue(result.missingApplets.contains("tar"));
        assertTrue(result.missingApplets.contains("sha256sum"));
    }

    @Test
    public void requiresWorkingMountNamespaceNotOnlyAnUnshareApplet() {
        RootRuntimeProbe.Result result = RootRuntimeProbe.parse(
            true, false, 0,
            "__OC_ROOT_UID__=0\n" +
            "__OC_BUSYBOX_PATH__=/data/adb/magisk/busybox\n" +
            "__OC_APPLETS_BEGIN__\n" + COMPLETE_APPLETS +
            "__OC_APPLETS_END__\n__OC_UNSHARE_OK__=0\n"
        );

        assertEquals(RootRuntimeProbe.Status.MOUNT_NAMESPACE_UNAVAILABLE, result.status);
        assertFalse(result.mountNamespaceSupported);
    }

    @Test
    public void distinguishesMountNamespaceFromBindMountFailure() {
        RootRuntimeProbe.Result namespaceUnavailable = RootRuntimeProbe.parse(
            true, false, 0,
            "__OC_ROOT_UID__=0\n" +
            "__OC_BUSYBOX_PATH__=/data/adb/magisk/busybox\n" +
            "__OC_APPLETS_BEGIN__\n" + COMPLETE_APPLETS +
            "__OC_APPLETS_END__\n__OC_UNSHARE_OK__=0\n__OC_BIND_MOUNT_OK__=0\n"
        );
        RootRuntimeProbe.Result bindMountUnavailable = RootRuntimeProbe.parse(
            true, false, 0,
            "__OC_ROOT_UID__=0\n" +
            "__OC_BUSYBOX_PATH__=/data/adb/magisk/busybox\n" +
            "__OC_APPLETS_BEGIN__\n" + COMPLETE_APPLETS +
            "__OC_APPLETS_END__\n__OC_UNSHARE_OK__=1\n__OC_BIND_MOUNT_OK__=0\n"
        );

        assertEquals(RootRuntimeProbe.Status.MOUNT_NAMESPACE_UNAVAILABLE, namespaceUnavailable.status);
        assertEquals(RootRuntimeProbe.Status.MOUNT_UNAVAILABLE, bindMountUnavailable.status);
        assertTrue(bindMountUnavailable.mountNamespaceSupported);
    }

    @Test
    public void forciblyEscalatesWhenAProbeProcessDoesNotExitAfterDestroy() throws Exception {
        Process process = new ProcessBuilder("sh", "-c", "exec sleep 30").start();
        RootRuntimeProbe.destroyProbeProcess(process);
        boolean exited = false;
        try {
            process.exitValue();
            exited = true;
        } catch (IllegalThreadStateException stillRunning) {
            // The timeout cleanup must leave no live probe process.
        }
        assertTrue(exited);
    }

    @Test
    public void probesLaterBusyBoxCandidatesInsteadOfStoppingAtTheFirstAppletList() {
        String script = RootRuntimeProbe.probeScript();

        assertTrue(script.contains("for required in unshare setsid mount umount chroot"));
        assertTrue(script.contains("for applet in $applets; do"));
        assertTrue(script.contains("if [ -z \"$missing\" ]; then"));
        assertTrue(script.contains("mount_test="));
        assertTrue(script.contains("if [ \"$score\" -gt \"$best_score\" ]; then"));
        assertTrue(script.contains("score=3"));
        assertTrue(script.indexOf("done") < script.indexOf("printf '__OC_BUSYBOX_PATH__=%s"));
    }

    @Test
    public void distinguishesMissingSuAndTimedOutAuthorization() {
        RootRuntimeProbe.Result missingSu = RootRuntimeProbe.parse(
            false, false, -1, ""
        );
        RootRuntimeProbe.Result timeout = RootRuntimeProbe.parse(
            true, true, -1, ""
        );

        assertEquals(RootRuntimeProbe.Status.SU_UNAVAILABLE, missingSu.status);
        assertEquals(RootRuntimeProbe.Status.TIMEOUT, timeout.status);
    }
}
