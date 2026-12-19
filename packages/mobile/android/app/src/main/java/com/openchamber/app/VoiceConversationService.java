package com.openchamber.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioRecordingConfiguration;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.openchamber.app.VoiceConversationPlugin.Connection;
import java.util.UUID;
import java.util.List;

public final class VoiceConversationService extends Service {
    private static final String CHANNEL = "voice-conversation";
    private static final AudioAttributes SPEECH = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private final Handler main = new Handler(Looper.getMainLooper());
    private Connection owner;
    private String stopAction;
    private PowerManager.WakeLock wake;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private AudioManager.OnAudioFocusChangeListener focusListener;
    private AudioDeviceCallback devices;
    private AudioDeviceInfo selected;
    private BroadcastReceiver noisy;
    private AudioManager.OnModeChangedListener modeListener;
    private AudioManager.AudioRecordingCallback recordingCallback;
    private boolean communication;
    private volatile AudioRecord recorder;
    private AcousticEchoCanceler echo;
    private VoicePlayback playback;

    final class LocalBinder extends Binder {
        VoiceConversationService service() { return VoiceConversationService.this; }
    }

    @Override public IBinder onBind(Intent intent) { return new LocalBinder(); }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (owner == null) stopSelf(startId);
        else if (intent != null && stopAction.equals(intent.getAction())) owner.finish("ended", "notification");
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        if (owner != null) owner.finish("ended", "service-stopped");
        super.onDestroy();
    }

    private void showNotification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        String title = getString(R.string.voice_conversation);
        if (Build.VERSION.SDK_INT >= 26) {
            // Low importance can hide the stop action with silent notifications on the lock screen.
            NotificationChannel channel = new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_DEFAULT);
            channel.setSound(null, null);
            manager.createNotificationChannel(channel);
            if (manager.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) {
                throw new IllegalStateException("channel-disabled");
            }
        }
        if (!manager.areNotificationsEnabled()) throw new IllegalStateException("notifications-disabled");
        stopAction = UUID.randomUUID().toString();
        PendingIntent stop = PendingIntent.getService(this, 0,
            new Intent(this, VoiceConversationService.class).setAction(stopAction), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        startService(new Intent(this, VoiceConversationService.class));
        startForeground(4917, new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_notify).setContentTitle(title).setContentIntent(open)
            .setOngoing(true).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, getString(R.string.voice_end), stop).setDeleteIntent(stop).build());
    }

    @SuppressWarnings("deprecation")
    void begin(Connection session) {
        if (owner != null) throw new IllegalStateException("busy");
        owner = session;
        showNotification();
        wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "OpenChamber:Voice");
        wake.acquire();
        audio = getSystemService(AudioManager.class);
        if (audio.getMode() != AudioManager.MODE_NORMAL) {
            throw new IllegalStateException("in-call");
        }
        focusListener = change -> {
            if (change < 0) session.finish("paused", "audio-focus");
        };
        int result;
        if (Build.VERSION.SDK_INT >= 26) {
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(SPEECH).setWillPauseWhenDucked(true)
                .setOnAudioFocusChangeListener(focusListener, main).build();
            result = audio.requestAudioFocus(focus);
        } else {
            result = audio.requestAudioFocus(focusListener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
        }
        if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) throw new IllegalStateException("focus-denied");
        audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
        communication = true;
        watchInterruptions(session);
        int min = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, 16000,
            AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 4 * 2560));
        if (AcousticEchoCanceler.isAvailable()) {
            echo = AcousticEchoCanceler.create(recorder.getAudioSessionId());
            if (echo != null) echo.setEnabled(true);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            recordingCallback = new AudioManager.AudioRecordingCallback() {
                @Override public void onRecordingConfigChanged(List<AudioRecordingConfiguration> configs) {
                    for (AudioRecordingConfiguration config : configs) {
                        if (config.isClientSilenced()) session.finish("paused", "microphone-silenced");
                    }
                }
            };
            recorder.registerAudioRecordingCallback(getMainExecutor(), recordingCallback);
        }
        recorder.startRecording();
        AudioRecord input = recorder;
        if (input.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException("mic-unavailable");
        new Thread(() -> capture(session, input), "voice-capture").start();
    }

    /** False when Android refuses a connected Bluetooth headset. */
    @SuppressWarnings("deprecation")
    private boolean route() {
        if (Build.VERSION.SDK_INT < 31) {
            AudioDeviceInfo[] outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
            int[] types = new int[outputs.length];
            for (int i = 0; i < outputs.length; i++) types[i] = outputs[i].getType();
            audio.setSpeakerphoneOn(VoiceRoute.pick(types) == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
            return true;
        }
        List<AudioDeviceInfo> available = audio.getAvailableCommunicationDevices();
        int[] types = new int[available.size()];
        for (int i = 0; i < types.length; i++) types[i] = available.get(i).getType();
        int type = VoiceRoute.pick(types);
        for (AudioDeviceInfo device : available) {
            if (device.getType() != type) continue;
            if (selected != null && selected.getId() == device.getId()) return true;
            if (!audio.setCommunicationDevice(device)) return type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
            selected = device;
            return true;
        }
        if (selected != null) audio.clearCommunicationDevice();
        selected = null;
        return true;
    }

    private void watchInterruptions(Connection session) {
        if (!route()) throw new IllegalStateException("headset-unavailable");
        if (Build.VERSION.SDK_INT >= 31) {
            modeListener = mode -> {
                if (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_RINGTONE) {
                    session.finish("paused", "call");
                }
            };
            audio.addOnModeChangedListener(getMainExecutor(), modeListener);
        }
        noisy = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                session.finish("paused", "headphones");
            }
        };
        ContextCompat.registerReceiver(this, noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED);
        devices = new AudioDeviceCallback() {
            // The loudspeaker stays selected when a headset connects, so choose again.
            @Override public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                route();
            }

            @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                for (AudioDeviceInfo device : removed) {
                    switch (device.getType()) {
                        case AudioDeviceInfo.TYPE_WIRED_HEADSET:
                        case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
                        case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
                        case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                        case AudioDeviceInfo.TYPE_USB_HEADSET:
                        case AudioDeviceInfo.TYPE_USB_DEVICE:
                        case AudioDeviceInfo.TYPE_BLE_HEADSET:
                        case AudioDeviceInfo.TYPE_HEARING_AID:
                            session.finish("paused", "headphones");
                            return;
                    }
                }
            }
        };
        audio.registerAudioDeviceCallback(devices, main);
    }

    private void capture(Connection session, AudioRecord input) {
        byte[] block = new byte[2560]; // 80 ms, 16 kHz mono PCM16
        try {
            int filled = 0;
            while (recorder == input) {
                int count = input.read(block, filled, block.length - filled);
                if (count <= 0) break;
                filled += count;
                if (filled == block.length) {
                    String pcm = Base64.encodeToString(block, Base64.NO_WRAP);
                    main.post(() -> session.pcm(pcm));
                    filled = 0;
                }
            }
        } catch (RuntimeException ignored) {
            // Release can interrupt a blocking read.
        }
        if (recorder == input) main.post(() -> session.finish("ended", "recording-error"));
    }

    void play(String id, String encoded, float volume) {
        stopPlayback();
        playback = new VoicePlayback(SPEECH, encoded, volume, status -> {
            stopPlayback();
            owner.playback(id, status);
        });
    }

    void stopPlayback() {
        if (playback != null) playback.close();
        playback = null;
    }

    @SuppressWarnings("deprecation")
    void end(Connection session) {
        if (owner != session) return;
        owner = null;
        AudioRecord input = recorder;
        recorder = null;
        if (Build.VERSION.SDK_INT >= 29 && recordingCallback != null) {
            input.unregisterAudioRecordingCallback(recordingCallback);
            recordingCallback = null;
        }
        if (input != null) input.release();
        if (echo != null) echo.release();
        echo = null;
        stopPlayback();
        if (devices != null) audio.unregisterAudioDeviceCallback(devices);
        devices = null;
        if (noisy != null) unregisterReceiver(noisy);
        noisy = null;
        if (Build.VERSION.SDK_INT >= 31 && modeListener != null) audio.removeOnModeChangedListener(modeListener);
        modeListener = null;
        if (communication) {
            if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice();
            else audio.setSpeakerphoneOn(false);
            audio.setMode(AudioManager.MODE_NORMAL);
        }
        communication = false;
        selected = null;
        if (Build.VERSION.SDK_INT >= 26 && focus != null) audio.abandonAudioFocusRequest(focus);
        else if (focusListener != null) audio.abandonAudioFocus(focusListener);
        focus = null;
        focusListener = null;
        if (wake != null && wake.isHeld()) wake.release();
        wake = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }
}
