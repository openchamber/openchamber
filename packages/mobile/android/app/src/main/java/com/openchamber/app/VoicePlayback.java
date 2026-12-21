package com.openchamber.app;

import android.media.AudioAttributes;
import android.media.MediaDataSource;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.function.Consumer;

/** One reply. Keep the bytes off disk and release a superseded player before it can start. */
final class VoicePlayback {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final MediaPlayer player = new MediaPlayer();
    private boolean closed;

    VoicePlayback(AudioAttributes speech, String encoded, float volume, Consumer<String> finished) {
        player.setAudioAttributes(speech);
        player.setOnPreparedListener(p -> {
            if (closed) return;
            p.setVolume(volume, volume);
            p.start();
        });
        player.setOnCompletionListener(p -> {
            if (!closed) finished.accept("ended");
        });
        player.setOnErrorListener((p, what, extra) -> {
            if (!closed) finished.accept("error");
            return true;
        });
        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
                completeStreamingWave(bytes);
                main.post(() -> {
                    if (closed) return;
                    try {
                        player.setDataSource(new AudioBytes(bytes));
                        player.prepareAsync();
                    } catch (RuntimeException e) {
                        finished.accept("error");
                    }
                });
            } catch (IllegalArgumentException e) {
                main.post(() -> {
                    if (!closed) finished.accept("error");
                });
            }
        }, "voice-decode").start();
    }

    // FFmpeg writing to a pipe leaves both sizes at UINT32_MAX. Android's WAV extractor
    // rejects that header even when we have received the entire response.
    private static void completeStreamingWave(byte[] bytes) {
        ByteBuffer wav = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        if (bytes.length < 44 || wav.getInt(0) != 0x46464952 || wav.getInt(8) != 0x45564157
            || wav.getInt(4) != -1) return;
        for (int pos = 12; pos <= bytes.length - 8;) {
            int length = wav.getInt(pos + 4);
            if (wav.getInt(pos) == 0x61746164 && length == -1) {
                wav.putInt(4, bytes.length - 8);
                wav.putInt(pos + 4, bytes.length - pos - 8);
                return;
            }
            if (length < 0 || length > bytes.length - pos - 8) return;
            pos += 8 + length + (length & 1);
        }
    }

    void close() {
        closed = true;
        player.release();
    }

    private static final class AudioBytes extends MediaDataSource {
        private final byte[] bytes;
        AudioBytes(byte[] bytes) { this.bytes = bytes; }
        @Override public long getSize() { return bytes.length; }
        @Override public void close() {}
        @Override public int readAt(long position, byte[] buffer, int offset, int size) {
            if (position < 0 || position >= bytes.length) return -1;
            int count = Math.min(size, bytes.length - (int) position);
            System.arraycopy(bytes, (int) position, buffer, offset, count);
            return count;
        }
    }
}
