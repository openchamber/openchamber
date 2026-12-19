# Android voice conversations

## Ownership

`VoiceConversation` bridges the current Capacitor page to the app's private microphone and playback service. The page owns the network connection and turn handling. The service owns native audio, audio focus, a partial wake lock and a notification with an End conversation action.

## Invariants

- Register `pcm`, `playback` and `state` before `start({id})`. Start requires the unlocked, resumed app, an isolated main frame, microphone access and notifications. The promise resolves once recording starts.
- `pcm` delivers `{id, pcm}` with 80 ms of base64 mono 16 kHz signed PCM16 LE per event. Android's voice communication input uses platform preprocessing. A separate acoustic echo canceller is enabled where the device provides one.
- `play({id, playbackId, audio, volume})` replaces the current reply with base64 WAV or MP3. Both channels use the supplied volume from 0 to 1 before the first sample, defaulting to 1. `playback` reports `{id, playbackId, status}` with `ended` or `error`. `stopPlayback({id})` cancels silently. A stale ID cannot stop a newer conversation.
- Keep `android.loggingBehavior` set to `none` in the Capacitor config. Android's `CapConfig.LOG_BEHAVIOR_NONE` matches `none`; `never` falls back to debug logging. Debug builds would write plugin arguments to logcat, including the base64 audio, before the plugin receives the call.
- An interruption releases the mic, playback, focus, wake lock and notification **before** `state` reports `{id, state: "paused", reason}`. Resume requires another explicit foreground start. Ending from the notification reports `ended`. The page's own `stop({id})` resolves silently.
- Locking the screen leaves Capacitor's default `KeepRunning` enabled. Hidden pages can have throttled timers. Drive capture from events. Page navigation, activity destruction and process death end the conversation. Nothing restarts the mic automatically.

## Decisions

### Why start and bind the service

The foreground service lets the mic continue while the app is hidden. The local binding ties capture to the page receiving its audio. A notification action can stop it without unlocking the phone or waiting for JavaScript.

### Why require notifications

Android can run a microphone service with its notification hidden. A hidden notification would leave no way to end the conversation directly from the lock screen. System lock screen privacy settings still control what appears there.
