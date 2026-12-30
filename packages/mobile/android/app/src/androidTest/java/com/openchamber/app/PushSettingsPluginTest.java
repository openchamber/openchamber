package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.SdkSuppress;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Checks which Android settings page opens, and that opening it leaves the channel alone. */
@RunWith(AndroidJUnit4.class)
public class PushSettingsPluginTest {

    // Android restores a deleted channel's settings when its id comes back, so the
    // tests keep away from the channel real pushes use.
    private static final String CHANNEL_ID = "push_settings_test";

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Test
    @SdkSuppress(minSdkVersion = 26)
    public void opensABlockedChannelWithoutUnblockingIt() {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Test", NotificationManager.IMPORTANCE_NONE));
        try {
            Intent intent = PushSettingsPlugin.settingsIntent(context, CHANNEL_ID);

            assertEquals(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS, intent.getAction());
            assertEquals(context.getPackageName(), intent.getStringExtra(Settings.EXTRA_APP_PACKAGE));
            assertEquals(CHANNEL_ID, intent.getStringExtra(Settings.EXTRA_CHANNEL_ID));
            assertEquals(NotificationManager.IMPORTANCE_NONE, manager.getNotificationChannel(CHANNEL_ID).getImportance());
        } finally {
            manager.deleteNotificationChannel(CHANNEL_ID);
        }
    }

    @Test
    @SdkSuppress(minSdkVersion = 26)
    public void opensTheAppPageBeforeTheFirstPushWithoutCreatingAChannel() {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        String missing = CHANNEL_ID + "_missing";

        Intent intent = PushSettingsPlugin.settingsIntent(context, missing);

        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, intent.getAction());
        assertEquals(context.getPackageName(), intent.getStringExtra(Settings.EXTRA_APP_PACKAGE));
        assertNull(manager.getNotificationChannel(missing));
    }

    @Test
    @SdkSuppress(maxSdkVersion = 25)
    public void opensTheAppDetailsWhereChannelsDoNotExist() {
        Intent intent = PushSettingsPlugin.settingsIntent(context, CHANNEL_ID);

        assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, intent.getAction());
        assertEquals("package:" + context.getPackageName(), intent.getDataString());
    }
}
