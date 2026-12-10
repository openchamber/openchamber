# Phone gate

The iOS simulator runs the packaged NSH app with the transcript, sidebar and composer. The transcript replays a recording locally. Pairing and listing sessions exercise the server separately; a successful listing does not turn the recorded conversation into a live server session.

The simulator evidence below predates integration with the live desktop shell and shared composer. The integrated cold-link test checks the authenticated requests headless; package and cold-launch iOS and Android again, and rerun iOS pairing, drawer and keyboard input before claiming device behavior from the combined build.

## iPhone 17 Pro, iOS 27.2

`capture/results.json` contains three process launches on the M5, with a 100-turn fixture mounted as 800 rows. From the host's `simctl launch` call to the app's first layout: 4052, 1186 and 998 ms. The median was 1186 ms. These starts terminate the process but share OS caches. Layout is an app callback, not a first-visible-frame measurement.

| Workload | App CPU, one Mac core | App physical footprint |
| --- | ---: | ---: |
| Idle, 10 seconds | 0.2% | 73 MB |
| Replay, 24.991 seconds busy | 3.1% | 101 MB after replay |
| Warmed native touch scroll, no per-gesture accessibility reads | 4.1–4.4% (6.6% with diagnostics off) | Not measured in the controlled passes |

The fixture contains 460 events and 6973 streamed characters. The measured stream was busy for 24.991 seconds against 24.994 seconds recorded; the CPU interval starts with the send command and ends at idle. See `capture/03-streaming.png`. CPU excludes the compositor, Simulator and input driver. Neither a battery budget nor device CPU, memory pressure, touch latency or sustained frame rate can be inferred from these runs.

The left edge opened the drawer and the right edge closed it. The app logged a 364 ms opening animation. `input/05-keyboard.png` shows the composer above a 328-point keyboard; `input/06-typed.png` shows the entered text. Simulated hardware typing dismissed the software keyboard before the explicit blur command, so the logged blur delay is not a dismissal latency. The focus command is polled twice a second and the initial keyboard appearance took 3.28 s from the driver on this host. There is no per-frame keyboard tracking measurement.

`capture/phone.mp4` is a 1206 × 2622 H.264 screen recording. Its drawer, sheet and focus transitions use driver commands; the edge-swipe evidence comes from the separate input run. The slow CLI-driven scroll series in `input/results.json` crossed only about 600 points and its CPU figure is unsuitable for a continuous-scroll budget.

The original 36.4% scroll series in `network/results.json` included a full accessibility-tree read before each swipe. Its first and last in-motion marks cover 10,757 points in 6.718 seconds. It does not measure scrolling alone. There is no frame-time series or Android/iOS hardware comparison. A long press on the model opened its details. Pulling at the top bounced back to offset −1; the gate has no pull-to-refresh action. The accessibility tree did not expose the target heading for the text-selection gesture. Native transcript views enable selection in `ext/openchamber-native/src/transcript/view.rs`, but dragging selection handles on iOS remains unverified.

### Warmed scroll controls

`scroll-cost/trials.json` contains the matched 16-gesture passes on the same simulator build and 800-row fixture. Each pass warmed up with four swipes before measuring process CPU. With the screen frame read once, two logged 8-second passes moved 13,910 and 16,923 points (1,738 and 2,115 points/s), at 4.1% and 4.4% of one core. Disabling scroll logs yielded 3.9% and 7.3%; disabling marks and the command watcher as well yielded 6.6%. The latter run's screenshots show the transcript actually moved. This sample did not isolate a benefit from removing fixture instrumentation.

Sixteen full accessibility reads without gestures cost 5.01 CPU seconds and moved zero points. Sixteen touches on the header cost 0.09 CPU seconds and also moved zero. With one accessibility read per transcript swipe, the two logged passes cost 6.01 and 4.26 CPU seconds (15.5% over 38.8 s and 31.5% over 13.5 s); with a cached frame they cost 0.33 and 0.35 CPU seconds. The slower AX passes could not sustain the requested cadence, so their percentages alone understate the added cost. The driver now measures the fixed portrait frame before sampling. These controls support changing the measurement driver, not the renderer. They do not establish device CPU, dropped frames or VoiceOver performance.

## LAN and process-cold links

The separate fixture server listened on the Mac's LAN IP with a random password and an empty data directory. Anonymous access to `/api/session` returned 401. On the iOS simulator, opening the v3 link passed the OS confirmation, `/health` returned 200, redemption returned a token, `/auth/session` authenticated, and `/api/session` returned an empty list with 200. After process termination, a synthetic expired link launched the app and opened its sheet. Health still returned 200, redemption returned 400 and both protected reads returned 401. The server and simulator were stopped afterward.

This proves the protocol against a real OpenChamber server from a simulator on the same host. It does not measure Wi-Fi, local-network permission on physical hardware or pairing-token persistence. The small built-in transcript lets a process started by the OS render without the simulator driver's environment.

## Android API 35

NSH 0.9.0 built an arm64-v8a APK with NDK 27.1 and signed it with the debug key. Compiling the native library took 9m 57s. A read-only run of the `ocpush` emulator installed it and launched `AppActivity` cold. Android reported 2004 ms `TotalTime` and 2016 ms `WaitTime` for one launch. `android/chat.png` shows the transcript and composer using the bundled fixture with no host fixture directory. This verifies installation and rendering; it does not establish Android scroll performance, LAN pairing or notification delivery.

## Account integration

* QR: the `nsh-extra` camera module takes photos. The port needs a live camera preview and QR decoder, for example an AVFoundation metadata delegate and Android CameraX analyzer, or an OS scanner bridge. Camera permission text does not implement scanning.
* Account keys: reuse the existing signing and agreement operations in `packages/mobile/ios/App/App/AccountKey.swift` and `packages/mobile/android/app/src/main/java/com/openchamber/app/AccountKeyPlugin.java` through a native module. Preserve app identity, Keychain groups, Keystore aliases and upgrade behavior. NSH `Storage` is ordinary app storage. The gate uses a distinct app ID and cannot establish upgrade compatibility.
* Push: NSH 0.9.0's `nsh-platform-ios/src/application.rs` forwards APNs registration and remote-notification callbacks to an observer. The observer must request registration. A signed app still needs the entitlement, token upload and notification-tap routing. The Android backend has no `FirebaseMessagingService` or FCM token callback; retain the Android messaging service and bridge it to NSH. Neither closed-app delivery nor tap-to-route was device-tested.
* Deep links: the app declares `openchamber` in `nsh.json` and listens with `UrlScheme.on("open")`. The platform URL scheme and the account's universal/app-link associations are separate; the latter are not configured by this gate.
