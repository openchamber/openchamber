package com.openchamber.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;

/** Keeps the microphone open to the page while the phone is locked. The page does the recording. */
public final class DictationHoldService extends Service {
    private static final String CHANNEL = "dictation";

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String title = getString(R.string.dictation_recording);
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW));
        }
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        try {
            startForeground(4918, new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_notify).setContentTitle(title).setContentIntent(open)
                .setOngoing(true).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build());
        } catch (RuntimeException e) {
            // The app left the screen before the service came up; Android refuses the microphone then.
            Log.w("DictationHold", "Not held: " + e.getClass().getSimpleName());
            stopSelf();
        }
        return START_NOT_STICKY;
    }
}
