package com.openchamber.app;

import android.app.ActivityManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/**
 * Replaces the push plugin's messaging service (see AndroidManifest.xml) to
 * show sealed pushes. A sealed push arrives as a data message: the relay
 * leaves out the visible notification so this service runs even with the app
 * in the background, opens `enc` with this phone's key and shows the real
 * title and body. If it cannot be opened, the generic title the relay sent in
 * `title` is shown instead. Everything else, and every message while the app
 * is in front (where pushes are not shown, as before), goes to the plugin.
 *
 * It also removes notifications whose cause the server saw handled (the
 * question answered, the session continued or viewed elsewhere): a `clear`
 * data message lists them as `tag@nid`, the tag and the id of the newest push
 * under it the clearing covers, and every later push repeats the recently
 * cleared ones in case that message was missed. A notification newer than
 * the id stays, since a clearing message can arrive late.
 */
public class SealedPushMessagingService extends MessagingService {

    static final String CHANNEL_ID = "openchamber_sealed_push";
    // A notification's tag is its collapse key, which the relay cuts to 64 characters.
    private static final int MAX_TAG_LENGTH = 64;
    static final String NOTIFICATION_ID_EXTRA = "openchamber.nid";
    // An account enrolment push (kind "enrolment") asks to add another device; a tap opens this.
    private static final String ACCOUNT_SETTINGS_URL = "openchamber://settings/account";
    private static final String PAGES_URL = "openchamber://pages";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        Map<String, String> data = remoteMessage.getData();
        removeHandled(data.get("clear"));
        if ("clear".equals(data.get("type"))) return;

        String sealed = data.get("enc");
        if (sealed == null || remoteMessage.getNotification() != null || isInForeground()) {
            super.onMessageReceived(remoteMessage);
            return;
        }

        String title = data.containsKey("title") ? data.get("title") : "OpenChamber";
        String body = "";
        String url = null;
        Map<String, String> shown = data;
        boolean enrolment = "enrolment".equals(data.get("kind"));
        boolean page = "page".equals(data.get("kind"));
        boolean fromAccount = enrolment || page;
        String opened = sealed.startsWith("v2.")
            ? PushSealKeyV2.open(this, sealed, fromAccount ? "account" : data.get("instanceId"))
            : fromAccount ? null : PushSealKey.open(this, sealed);
        if (opened != null && page) {
            try {
                JSONObject content = new JSONObject(opened);
                String fromName = content.optString("fromName", "").trim();
                if ("page".equals(content.optString("kind", "")) && !fromName.isEmpty()) {
                    title = getString(R.string.page_push_title);
                    body = getString(R.string.page_push_body, fromName);
                    url = PAGES_URL;
                }
            } catch (Exception ignored) {
            }
        } else if (opened != null && enrolment) {
            try {
                JSONObject content = new JSONObject(opened);
                String deviceName = content.optString("deviceName", "").trim();
                if ("enrolment".equals(content.optString("kind", "")) && !deviceName.isEmpty()) {
                    title = getString(R.string.enrolment_push_title);
                    body = getString(R.string.enrolment_push_body, deviceName);
                    url = ACCOUNT_SETTINGS_URL;
                }
            } catch (Exception error) {
                // Keep the generic title.
            }
        } else if (opened != null) {
            try {
                JSONObject content = new JSONObject(opened);
                title = content.optString("title", title);
                body = content.optString("body", "");
                // The app's own link a tap follows, such as the pull request a notification
                // names. It travels sealed because it names a repository.
                String link = content.optString("url", "");
                if (link.startsWith("openchamber://")) url = link;
                String sessionId = content.optString("sessionId", "");
                if (!sessionId.isEmpty() && !data.containsKey("sessionId")) {
                    shown = new HashMap<>(data);
                    shown.put("sessionId", sessionId);
                }
            } catch (Exception error) {
                // Keep the generic title.
            }
        }
        show(remoteMessage, shown, title, body, url);
    }

    private void show(RemoteMessage remoteMessage, Map<String, String> data, String title, String body, String url) {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                new NotificationChannel(CHANNEL_ID, getString(R.string.sealed_push_channel_name), NotificationManager.IMPORTANCE_HIGH)
            );
        }

        // The extras match what the system puts on a notification it shows itself,
        // so the push plugin reports the tap and the app opens the session.
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        String messageId = remoteMessage.getMessageId() != null ? remoteMessage.getMessageId() : String.valueOf(System.currentTimeMillis());
        intent.putExtra("google.message_id", messageId);
        for (Map.Entry<String, String> entry : data.entrySet()) {
            if (!"enc".equals(entry.getKey()) && !"url".equals(entry.getKey())) intent.putExtra(entry.getKey(), entry.getValue());
        }
        if (url != null) intent.putExtra("url", url);
        int requestCode = messageId.hashCode();
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setContentTitle(title)
            .setContentText(body)
            // The body can be the agent's reply; expanding shows all of it.
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(pendingIntent);
        Bundle extras = new Bundle();
        String notificationId = data.get("nid");
        if (notificationId != null) extras.putString(NOTIFICATION_ID_EXTRA, notificationId);
        // The tap intent's extras do not reach the notification itself, and the
        // web layer reads these to remove a session's banners once the user
        // opens it on the server that sent them (getDeliveredNotifications
        // exposes notification extras; PushBannersPlugin removes them).
        for (String key : new String[] { "sessionId", "serverId" }) {
            String value = data.get(key);
            if (value != null) extras.putString(key, value);
        }
        if (!extras.isEmpty()) builder.addExtras(extras);
        String badge = data.get("badge");
        if (badge != null) {
            try {
                builder.setNumber(Integer.parseInt(badge));
            } catch (NumberFormatException error) {
                // No count.
            }
        }

        // One notification per tag, as on iOS: a newer push about the same thing
        // replaces the older one instead of stacking under it.
        String tag = remoteMessage.getCollapseKey();
        int slotId = tag != null ? 0 : requestCode;
        // PushBannersPlugin removes a banner the user opened only while the slot
        // still holds that push; see SeenBanners for why this holds its lock.
        synchronized (SeenBanners.LOCK) {
            SeenBanners.notePosted(tag, slotId, notificationId);
            try {
                NotificationManagerCompat.from(this).notify(tag, slotId, builder.build());
            } catch (SecurityException error) {
                // Notification permission withdrawn; nothing to show.
            }
        }
    }

    private void removeHandled(String list) {
        if (list == null || list.isEmpty()) return;
        // tag -> the newest push id it covers, or null for any.
        Map<String, Long> covered = new HashMap<>();
        for (String item : list.split(",")) {
            int at = item.indexOf('@');
            String tag = at >= 0 ? item.substring(0, at) : item;
            if (tag.isEmpty()) continue;
            covered.put(tag.length() > MAX_TAG_LENGTH ? tag.substring(0, MAX_TAG_LENGTH) : tag, at >= 0 ? parseId(item.substring(at + 1)) : null);
        }
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || covered.isEmpty()) return;
        // The system can still list the push a newer one just replaced; see SeenBanners.
        synchronized (SeenBanners.LOCK) {
            for (StatusBarNotification shown : manager.getActiveNotifications()) {
                String tag = shown.getTag();
                if (tag == null || !covered.containsKey(tag)) continue;
                Long upTo = covered.get(tag);
                Long latestId = parseId(SeenBanners.latestNid(tag, shown.getId(), shown.getNotification().extras.getString(NOTIFICATION_ID_EXTRA)));
                if (upTo == null || latestId == null || latestId <= upTo) {
                    manager.cancel(tag, shown.getId());
                }
            }
        }
    }

    private static Long parseId(String value) {
        if (value == null) return null;
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException error) {
            return null;
        }
    }

    private static boolean isInForeground() {
        ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(info);
        return info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
    }
}
