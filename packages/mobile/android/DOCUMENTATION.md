# Android voice conversations

## Ownership

`VoiceConversation` bridges the current Capacitor page to the app's private microphone and playback service. The page owns the network connection and turn handling. The service owns native audio, audio focus, a partial wake lock and a notification with an End conversation action.

## Invariants

- Register `pcm`, `playback` and `state` before `start({id})`. Start requires the unlocked, resumed app, an isolated main frame, microphone access and notifications. The promise resolves once recording starts.
- `pcm` delivers `{id, pcm}` with 80 ms of base64 mono 16 kHz signed PCM16 LE per event. Android's voice communication input uses platform preprocessing. A separate acoustic echo canceller is enabled where the device provides one.
- `play({id, playbackId, audio, volume})` replaces the current reply with base64 WAV or MP3. Both channels use the supplied volume from 0 to 1 before the first sample, defaulting to 1. `playback` reports `{id, playbackId, status}` with `ended` or `error`. `stopPlayback({id})` cancels silently. A stale ID cannot stop a newer conversation.
- Replies play through the loudspeaker unless a headset or hearing device is connected. Connecting one during a conversation moves the reply to it. Disconnecting one pauses the conversation, so a private reply never continues aloud.
- Keep `android.loggingBehavior` set to `none` in the Capacitor config. Android's `CapConfig.LOG_BEHAVIOR_NONE` matches `none`; `never` falls back to debug logging. Debug builds would write plugin arguments to logcat, including the base64 audio, before the plugin receives the call.
- An interruption releases the mic, playback, focus, wake lock and notification **before** `state` reports `{id, state: "paused", reason}`. Resume requires another explicit foreground start. Ending from the notification reports `ended`. The page's own `stop({id})` resolves silently.
- Chromium freezes a page five minutes after it is hidden, which failed a locked conversation and cut a locked dictation. `RecordingPageGuard` runs for both. Every four minutes it reports the WebView's window as visible for 100 ms, which restarts that countdown. The page sees a short `visibilitychange`, so `useNativeMobileLifecycle` treats it as a return only when the native app is active: a return checks the connection again and can switch it, which ends a recording. Keeping it visible throughout would tell the app that the user is looking.
- Locking the screen leaves Capacitor's default `KeepRunning` enabled. Hidden pages can have throttled timers. Drive capture from events. Page navigation, activity destruction and process death end the conversation. Nothing restarts the mic automatically.

## Decisions

### Why start and bind the service

The foreground service lets the mic continue while the app is hidden. The local binding ties capture to the page receiving its audio. A notification action can stop it without unlocking the phone or waiting for JavaScript.

### Why the service selects the loudspeaker

Echo cancellation needs communication mode, and that mode plays through the earpiece by default. The selected loudspeaker also outranks a headset plugged in later, so the route is chosen again whenever a device appears. Wired, USB and hearing devices are left to Android, which prefers them once nothing is selected. Below Android 12 a Bluetooth headset keeps the system route.

### Why require notifications

Android can run a microphone service with its notification hidden. A hidden notification would leave no way to end the conversation directly from the lock screen. System lock screen privacy settings still control what appears there.

# Dictation on a locked phone

## Ownership

The page records dictation through the WebView's microphone. `DictationHold` runs `DictationHoldService`, a foreground service of the `microphone` type, from the moment the microphone is granted until the recording stops. The service records nothing. `packages/ui/src/lib/dictation/dictationHold.ts` calls it.

## Invariants

- The hold starts while the app is on screen. Android refuses the microphone to a service started later, and the recording then runs without the hold.
- A new document in the WebView, activity destruction and removing the app from Recents all stop the service, because the recording ended with the page.
- Dictation never asks for notifications. Without that permission the service still holds the microphone and Android hides its notification.

## Decisions

### Why a foreground service and not a screen wake lock

Once the screen is off, Android gives an app without a microphone service silence in place of sound, after a few seconds and with no error. The page kept counting time over an empty recording. Keeping the screen on avoids that only until the user presses the power button. The service covers the timeout, the button and switching to another app.

### Why the page keeps recording and not `VoiceConversation`

`VoiceConversation` takes audio focus, switches the phone to communication mode, requires notifications and pauses on every interruption. Dictation needs none of that, and its buffer, retry and reconnect already work on the page's microphone.
