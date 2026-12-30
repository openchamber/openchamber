package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.res.Configuration;
import android.content.res.Resources;
import org.junit.Test;

public class WindowBackgroundTest {

    private static final String LIGHT = "#fdfcfa";
    private static final String DARK = "#120f0e";
    private static final int DAY = Configuration.UI_MODE_TYPE_NORMAL | Configuration.UI_MODE_NIGHT_NO;
    private static final int NIGHT = Configuration.UI_MODE_TYPE_NORMAL | Configuration.UI_MODE_NIGHT_YES;

    @Test
    public void aSixDigitHexColorIsReadAsAnOpaqueColor() {
        assertEquals(Integer.valueOf(0xFF120F0E), WindowBackground.parse("#120f0e"));
        assertEquals(Integer.valueOf(0xFFFDFCFA), WindowBackground.parse("#FDFCFA"));
    }

    @Test
    public void anythingElseIsRefused() {
        assertNull(WindowBackground.parse(null));
        assertNull(WindowBackground.parse(""));
        assertNull(WindowBackground.parse("120f0e"));
        assertNull(WindowBackground.parse("#120"));
        assertNull(WindowBackground.parse("#120f0e80"));
        assertNull(WindowBackground.parse("#12zf0e"));
        assertNull(WindowBackground.parse("rgb(18, 15, 14)"));
    }

    @Test
    public void theSplashFollowsHowDarkTheBackgroundIs() {
        assertTrue(WindowBackground.isDark(0xFF120F0E));
        assertFalse(WindowBackground.isDark(0xFFFDFCFA));
        assertTrue(WindowBackground.isDark(0xFF7F7F7F));
        assertFalse(WindowBackground.isDark(0xFF808080));
    }

    @Test
    public void systemModeTakesTheNightModeOfTheLaunchAndNotOfTheSave() {
        WindowBackground background = WindowBackground.of("system", LIGHT, DARK);
        assertEquals(Integer.valueOf(0xFF120F0E), background.color(NIGHT));
        assertEquals(Integer.valueOf(0xFFFDFCFA), background.color(DAY));
    }

    @Test
    public void anExplicitModeIgnoresTheSystemsNightMode() {
        WindowBackground light = WindowBackground.of("light", LIGHT, DARK);
        WindowBackground dark = WindowBackground.of("dark", LIGHT, DARK);
        assertEquals(Integer.valueOf(0xFFFDFCFA), light.color(NIGHT));
        assertEquals(Integer.valueOf(0xFF120F0E), dark.color(DAY));
    }

    @Test
    public void systemModeResetsTheSplashThemeAnExplicitModeChose() {
        assertEquals(R.style.AppTheme_SplashDark, WindowBackground.of("dark", LIGHT, DARK).splashTheme());
        assertEquals(R.style.AppTheme_SplashLight, WindowBackground.of("light", LIGHT, DARK).splashTheme());
        assertEquals(Resources.ID_NULL, WindowBackground.of("system", LIGHT, DARK).splashTheme());
    }

    @Test
    public void anUnknownModeOrColorIsRefused() {
        assertNull(WindowBackground.of(null, LIGHT, DARK));
        assertNull(WindowBackground.of("auto", LIGHT, DARK));
        assertNull(WindowBackground.of("system", LIGHT, "black"));
    }

    @Test
    public void anExplicitModeWithoutItsColorGivesEverythingBackToTheSystem() {
        WindowBackground background = WindowBackground.of("dark", LIGHT, null);
        assertNotNull(background);
        assertNull(background.color(DAY));
        assertNull(background.color(NIGHT));
        assertEquals(Resources.ID_NULL, background.splashTheme());
    }

    @Test
    public void systemModeWithOneColorLeavesTheOtherToTheSystem() {
        WindowBackground background = WindowBackground.of("system", LIGHT, null);
        assertNotNull(background);
        assertEquals(Integer.valueOf(0xFFFDFCFA), background.color(DAY));
        assertNull(background.color(NIGHT));
    }
}
