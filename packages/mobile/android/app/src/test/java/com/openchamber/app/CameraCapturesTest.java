package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class CameraCapturesTest {

    @Rule
    public TemporaryFolder folder = new TemporaryFolder();

    private File dir;

    @Before
    public void setUp() throws IOException {
        CameraCaptures.resetForTest();
        dir = folder.newFolder("Pictures");
    }

    private void create(String... names) throws IOException {
        for (String name : names) assertTrue(new File(dir, name).createNewFile());
    }

    private Set<String> files() {
        return new HashSet<>(Arrays.asList(dir.list()));
    }

    @Test
    public void recognisesOnlyTheNamesTheCameraChooserCreates() {
        assertTrue(CameraCaptures.isCapture("JPEG_20261209_142233_4185093847201.jpg"));
        assertFalse(CameraCaptures.isCapture("JPEG_20261209_142233_.jpg"));
        assertFalse(CameraCaptures.isCapture("holiday.jpg"));
        assertFalse(CameraCaptures.isCapture("JPEG_20261209_142233_1.jpg.part"));
        assertFalse(CameraCaptures.isCapture(null));
    }

    @Test
    public void aCancelledCaptureDeletesOnlyTheFileItCreated() throws IOException {
        create("JPEG_20261209_100000_1.jpg", "holiday.jpg");
        Set<String> before = CameraCaptures.list(dir);
        create("JPEG_20261209_100500_2.jpg");

        CameraCaptures.settle(dir, before, false);

        assertEquals(new HashSet<>(Arrays.asList("JPEG_20261209_100000_1.jpg", "holiday.jpg")), files());
    }

    @Test
    public void aTakenPhotoStaysUntilThePageReleasesIt() throws IOException {
        create("holiday.jpg");
        Set<String> before = CameraCaptures.list(dir);
        create("JPEG_20261209_100500_2.jpg");

        CameraCaptures.settle(dir, before, true);
        assertTrue(files().contains("JPEG_20261209_100500_2.jpg"));

        CameraCaptures.release(dir);
        assertEquals(new HashSet<>(Arrays.asList("holiday.jpg")), files());
    }

    @Test
    public void releaseLeavesACaptureThatWasNeverHandedOver() throws IOException {
        Set<String> before = CameraCaptures.list(dir);
        create("JPEG_20261209_100500_2.jpg");
        CameraCaptures.settle(dir, before, true);
        create("JPEG_20261209_100600_3.jpg");

        CameraCaptures.release(dir);

        assertEquals(new HashSet<>(Arrays.asList("JPEG_20261209_100600_3.jpg")), files());
    }

    @Test
    public void theFirstSweepOfAProcessDeletesEveryLeftCapture() throws IOException {
        create("JPEG_20261209_100000_1.jpg", "JPEG_20261209_100500_2.jpg", "holiday.jpg");

        CameraCaptures.sweepOnce(dir);
        assertEquals(new HashSet<>(Arrays.asList("holiday.jpg")), files());

        create("JPEG_20261209_110000_3.jpg");
        CameraCaptures.sweepOnce(dir);
        assertTrue(files().contains("JPEG_20261209_110000_3.jpg"));
    }

    @Test
    public void aMissingFolderIsNotAnError() {
        File gone = new File(dir, "missing");
        CameraCaptures.sweepOnce(gone);
        CameraCaptures.settle(gone, new HashSet<>(), false);
        CameraCaptures.release(gone);
        CameraCaptures.sweepOnce(null);
        assertTrue(CameraCaptures.list(null).isEmpty());
    }
}
