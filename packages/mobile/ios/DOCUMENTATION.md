# Voice conversations

## Ownership

`VoiceConversation` owns the microphone, audio session, native playback and lock screen controls. The main-frame Capacitor client owns speech detection, requests and conversation state. No audio is persisted by the plugin.

## Invariants

- Subscribe to `pcm`, `playback` and `state` before `start({ id })`. A capture block contains 1,280 mono samples at 16 kHz, signed 16-bit little-endian, in base64. A new conversation needs a fresh id.
- `play({ id, playbackId, audio, volume })` accepts base64 audio and resolves when playback starts. The player applies `volume` before playback, clamped to 0 through 1. Omit it for full volume (1). Natural completion reports `ended`, decoder failure reports `error`. `stopPlayback`, replacement and session teardown cancel playback without a completion event.
- Interruption and route loss release capture and playback before reporting `paused`. Only an explicit foreground start can open the microphone again. `stop({ id })` and the lock screen button report `ended`. A stale button cannot end a newer conversation.
- On iOS 17 and later the active conversation requests normal WebKit scheduling. iOS can still suspend or kill the web process. Missing audio or an unresponsive page closes capture on the watchdog, and navigation closes it immediately. Capacitor debug payload logging stays off during capture.

## Decisions

### Why a Live Activity

The simulator showed no Now Playing controls while the microphone was active between replies. A Live Activity on iOS 17 and later keeps an end button available when the user allows Live Activities. The intent runs inside the app and accepts only the current activity's random token. Media commands also work when iOS routes them to the app.

### Why the WebView stays involved

The page owns authenticated connections and decides when speech starts and ends. Native background audio keeps the app running during capture, but WebKit and the network have independent lifetimes. Test both directions on a locked phone after a WebKit upgrade. Check acoustic echo cancellation, Bluetooth disconnection and incoming calls on hardware.
