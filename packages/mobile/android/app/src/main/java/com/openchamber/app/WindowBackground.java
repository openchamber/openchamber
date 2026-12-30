package com.openchamber.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.util.TypedValue;
import android.view.Window;
import android.webkit.WebView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/**
 * The color this app paints behind its page, kept equal to the in-app theme's background.
 *
 * Android draws the splash screen, the window and the WebView's blank canvas from the system's
 * night mode, so an app whose theme differs from the system flashes the wrong color at launch,
 * and on Android 15 and newer shows it in strips around the page. The page reports its
 * theme mode and both backgrounds through WindowLayoutPlugin; they are saved so the next launch
 * paints the right one from the first frame. An app that follows the system picks between them
 * by the night mode of that launch, which may have changed while the app was closed.
 */
final class WindowBackground {

    private static final String PREFERENCES = "window_background";
    private static final String KEY_MODE = "mode";
    private static final String KEY_LIGHT = "light";
    private static final String KEY_DARK = "dark";

    private final String mode;
    private final String light;
    private final String dark;

    private WindowBackground(String mode, String light, String dark) {
        this.mode = mode;
        this.light = light;
        this.dark = dark;
    }

    /**
     * Null for an unknown mode and for a color that is not "#rrggbb". A color may be missing: the
     * page leaves out one that is not opaque, and the system's colors stay in its place.
     */
    static WindowBackground of(String mode, String light, String dark) {
        if (!"light".equals(mode) && !"dark".equals(mode) && !"system".equals(mode)) {
            return null;
        }
        if ((light != null && parse(light) == null) || (dark != null && parse(dark) == null)) {
            return null;
        }
        return new WindowBackground(mode, light, dark);
    }

    /** The color to paint under a configuration's uiMode, or null to leave the system's. */
    Integer color(int uiMode) {
        boolean night = "system".equals(mode)
            ? (uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
            : "dark".equals(mode);
        return parse(night ? dark : light);
    }

    /** ID_NULL gives the splash screen back to the manifest's theme, which follows the system. */
    int splashTheme() {
        Integer color = color(Configuration.UI_MODE_NIGHT_UNDEFINED);
        if ("system".equals(mode) || color == null) {
            return Resources.ID_NULL;
        }
        return isDark(color) ? R.style.AppTheme_SplashDark : R.style.AppTheme_SplashLight;
    }

    /** Reads "#rrggbb" as an opaque color; any other text gives null. */
    static Integer parse(String hex) {
        if (hex == null || !hex.matches("#[0-9a-fA-F]{6}")) {
            return null;
        }
        return 0xFF000000 | Integer.parseInt(hex.substring(1), 16);
    }

    static boolean isDark(int color) {
        int red = (color >> 16) & 0xFF;
        int green = (color >> 8) & 0xFF;
        int blue = color & 0xFF;
        return (299 * red + 587 * green + 114 * blue) / 1000 < 128;
    }

    static WindowBackground saved(Context context) {
        SharedPreferences preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        return of(
            preferences.getString(KEY_MODE, null),
            preferences.getString(KEY_LIGHT, null),
            preferences.getString(KEY_DARK, null)
        );
    }

    void save(Context context) {
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_MODE, mode)
            .putString(KEY_LIGHT, light)
            .putString(KEY_DARK, dark)
            .apply();
    }

    /**
     * Capacitor's SystemBars sets the window's background back to the theme's color, and the
     * icons of both system bars back to the system's night mode, at launch and on every
     * configuration change, so this runs after each of those. The icons follow the color they
     * sit on, which keeps them readable when the app's theme differs from the system's.
     *
     * A new background drawable resets the decor view's padding, where SystemBars keeps the bar
     * and keyboard insets. Asking for the insets again restores it before the next layout.
     */
    static void paintWindow(Activity activity, int color) {
        Window window = activity.getWindow();
        window.setBackgroundDrawable(new ColorDrawable(color));
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(!isDark(color));
        bars.setAppearanceLightNavigationBars(!isDark(color));
        ViewCompat.requestApplyInsets(window.getDecorView());
    }

    /**
     * The splash theme only takes effect at the next launch, and Android 12 and newer are the
     * versions that let the app choose it. The WebView is left out of paintWindow because the
     * barcode scanner makes it transparent while it films. Without a color the window goes back to
     * the system's and the WebView to its default white, so an earlier theme's color does not stay.
     */
    void apply(Activity activity, WebView webView) {
        Integer color = color(activity.getResources().getConfiguration().uiMode);
        paintWindow(activity, color != null ? color : systemBackground(activity));
        webView.setBackgroundColor(color != null ? color : Color.WHITE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            activity.getSplashScreen().setSplashScreenTheme(splashTheme());
        }
    }

    private static int systemBackground(Activity activity) {
        TypedValue value = new TypedValue();
        activity.getTheme().resolveAttribute(android.R.attr.windowBackground, value, true);
        return value.data;
    }
}
