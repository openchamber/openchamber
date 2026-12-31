# Mobile

## Build and device tooling

### Ownership

`scripts/` owns local native build, device launch and simulator-stream orchestration. Blood builds the UI from `packages/ui/browser` into the repository's `dist`. The native projects own the packaged app.

### Invariants

- Without the web workspace, mobile build and sync consume the existing Blood UI export. Both native projects launch the export's `mobile.html` as `index.html`. Run `node scripts/check-blood-assets.mjs` from `packages/mobile` after copying both platforms to check the full export against `ui-dist.sha256` and both native copies.
- Validate the external UI export before replacing the last usable assets. Check lazy chunks in both native copies too. The connection screen can load even when the chat bundle is missing.
- The simulator build restores the original Podfile and reinstalls its pods in `finally` so device and TestFlight builds retain the barcode scanner, including after a build failure.
- Android Canary syncs from the same verified web build as desktop Canary. Gradle and signing still run on the Android runner. Standalone mobile releases and iOS build their web assets locally.

### Why the simulator build omits the scanner and not the device build

The scanner's ML Kit dependency lacks an arm64 simulator slice, and an x86_64-only app cannot install on arm64-only iOS 26+ simulators. Simulator QR scanning has no camera to use, and `mobileQrScan` reports scanning unsupported when the native plugin is absent, so omitting the pod preserves the available simulator functionality.

### Why Capacitor copy and not sync during simulator builds

The simulator build uses `cap copy ios` to update bundled web assets without regenerating pods before the temporary scanner exclusion.

### Why the selected Xcode and not a fixed application path

`with-mobile-env.mjs` respects `DEVELOPER_DIR`, then `xcode-select`, so beta and non-default Xcode installations keep their matching simulator runtimes. A fixed Xcode path can select an installation that cannot find the chosen simulator.

### Why the simulator loop adds the package bin directory to PATH

`ios-sim-dev.mjs` resolves the package-local `serve-sim` executable even when invoked outside `bun run`, where the package bin directory is absent from PATH.

## iPad window buttons

### Ownership

`BridgeViewController` (`AppDelegate.swift`) measures the buttons iPadOS draws over a windowed app and sets `--oc-window-controls-left/right` on the page's root. Which rows step aside is the web layer's (`packages/ui/src/apps/DOCUMENTATION.md`).

### Invariants

- Both values are 0 in full screen. On iPhone, and before iPadOS 26, they are never set and the page falls back to 0.
- The web view fills its window. The status bar plugin lowers it after every resize by the status bar's height minus its own top inset, which in a window below the status bar left an empty strip over the page, so `viewDidLayoutSubviews` puts it back.

### Why two corner-adapted regions and not the horizontal one alone

The horizontal safe area also avoids rounded corners: 9 pt on both sides of an 11-inch iPad in full screen, where no buttons show. Only the buttons push the top of the vertical region down, so a lowered top says they are there and the horizontal region says how wide they are. `UIWindowScene.isFullScreen` answers only on Mac Catalyst.

### Why a constrained probe view and not a layout callback

In a window as large as the screen the buttons come and go without the web view changing size, so `viewDidLayoutSubviews` does not run. A hidden view pinned to the region lays out whenever the region changes.

## Android keyboard and window insets

### Ownership

On Android the keyboard resizes the window natively (`windowSoftInputMode="adjustResize"`); the web layer still adapts its layout to the open keyboard (the `oc-keyboard-open` class and `mobile.css`). `MainActivity.keepKeyboardFromPaddingTheWebView` owns what happens to the insets between the window and the WebView on Android 10 and older.

### Invariants

- With the keyboard open on Android 10 or older, the WebView's parent has no bottom padding: the window is already as tall as the space above the keyboard.
- Android 11 and newer keep Capacitor's `SystemBars` handling untouched.

### Why SystemBars is replaced on Android 10 and older and not configured away

With a WebView 140 or newer and `viewport-fit=cover` (`mobile.html`), `SystemBars` pads the WebView's parent by the keyboard height on every API level. Before Android 11, `adjustResize` has already shrunk the window, so the keyboard height is taken out twice and a keyboard-high gap of the window background shows above the keyboard (seen on a Honor 9X, Android 10, WebView 158, with "Show layout bounds"). `insetsHandling: "disable"` would also switch off the edge-to-edge handling Android 15 and newer need, and the config is the same for every version. The activity therefore replaces the listener `SystemBars` installs during `bridge.create()`, only below API 30. In Capacitor 8.6 `SystemBars` installs that listener on the decor view.

### Smoke test after a Capacitor upgrade

`keepKeyboardFromPaddingTheWebView` replaces a private `SystemBars` listener, so an upgrade that moves it still compiles and the gap silently returns. After bumping `@capacitor/android`, check where `SystemBars.java` installs its insets listener, then run the app on Android 10 with a WebView 140 or newer: with the keyboard open the WebView stays flush with the keyboard, and dismissing the keyboard restores the full height.

## Android launch and window background

### Ownership

`WindowBackground` (`WindowBackground.java`) owns the color the app paints behind its page: the window, the WebView's blank canvas and the Android 12 splash screen. The page reports its theme mode and the backgrounds of its light and dark themes through `WindowLayout.setBackground`, sent by `nativeWindowBackground.ts` and described in `packages/ui/src/apps/DOCUMENTATION.md`. `WindowLayoutPlugin` saves them in the `window_background` preferences and paints the one in use, and `MainActivity.load` paints from the saved ones at the next launch, before the page runs. Below, the saved color is the one the mode picks: the mode's own in `light` and `dark`, and in `system` the one for the system's night mode at that moment.

### Invariants

- In `system` mode the color is chosen when it is painted, from the current `uiMode` at launch and from the new configuration on a change. The system can switch between day and night while the app is closed, so a color resolved at save time would be stale.
- A saved color is an opaque `#rrggbb`. The plugin rejects any other text. The page leaves out a background that is not one, such as a translucent theme's. When the mode picks a missing color, the splash theme is reset, the window and the bar icons go back to the system's colors and the WebView to its default white, so nothing of the theme before it stays.
- The page sends nothing during a QR scan. The scanner makes `body` transparent because the camera preview sits behind the WebView, and an opaque WebView would hide it. The scanner puts a white canvas back when it stops and the page's color returns when the overlay unmounts, so the page sends the color again then.
- A configuration change repaints the window and leaves the WebView alone, for the same reason.
- Every window paint asks for the insets again. `Window.setBackgroundDrawable` resets the decor view's padding, where `SystemBars` keeps the bar and keyboard insets, and nothing else would restore it until the next inset change: the page would slide under the bars or the keyboard.
- Android 12 and newer take the splash screen's background from `AppTheme.SplashDark` or `AppTheme.SplashLight`, chosen by the brightness of the saved color and used from the next cold start. In `system` mode the choice is reset with `Resources.ID_NULL`, and the manifest's theme follows the system's night mode again. The first launch after an install has no saved color and shows the system's night mode colors. Android 11 and older keep drawing `drawable/splash`.
- Android 15 and newer draw edge to edge. With a WebView older than 140 the decor view pads the WebView by the bar heights and the window's background shows in the strips behind the status and navigation bars, so the saved color covers them. A WebView 140 or newer draws the page under the bars and the page's own background shows there. Measured on Android 17 with WebView 145, the strips are the page's background with or without the saved color.
- The icons of both bars take their tint from the brightness of the saved color, so they stay readable when the app's theme differs from the system's. `SystemBars` resets the tint to the system's night mode at launch and on every configuration change, and the paint queued after it sets the tint again. Gesture navigation's handle follows the pixels under it. Three-button navigation drawn by the system follows the tint, and so does the Pixel launcher on Android 16 and 17. The Pixel and AOSP launchers of the Android 15 builds measured here draw the buttons themselves and color them from the system's night mode whatever the tint says. The last entry has the numbers.

### Why the saved in-app color and not a values-night style

Android picks the splash screen, the window and the WebView's blank canvas from the system's night mode. A `values-night` style would follow that mode, and an app set to dark on a light system, or the reverse, would still flash the other color. Only the page knows the in-app theme, so the page reports it and the app saves it. Only the `system` mode follows the night mode.

### Why the paint is queued and not run in onCreate

Capacitor's `SystemBars` posts a `setStyle` while the bridge loads and calls it again on every configuration change. Each call sets the decor view's background, which is the window's background, back to the system theme's color. `MainActivity.load` and `WindowLayoutPlugin.handleOnConfigurationChanged` queue the paint with `executeOnMainThread`, which runs after that call. A paint made earlier is overwritten.

### Why two splash themes and not one per color

Android keeps the theme chosen with `setSplashScreenTheme` by its resource name, and a theme cannot take a color at run time. Two fixed themes, picked by the brightness of the saved color, are the nearest a custom theme can get.

### Why the strips keep the app's color in three-button navigation and not the system's

The strips take the saved color in every navigation mode. The one place this lowers contrast is three-button navigation on the Pixel and AOSP launchers of the Android 15 builds AE3A.240806.043 and AE3A.240806.046.B2 with a WebView older than 140. Those launchers draw the three buttons and tint them from the system's night mode whatever tint the app sets: their taskbar dump keeps `mOnTaskbarBackgroundNavButtonColorOverride` at 1.0 while `mTaskbarNavButtonDarkIntensity` follows the app. With the app's theme different from the system's and a WebView 124, the buttons measured 1.66 and about 2 against the app-colored strips, where the system-colored strips of the old window gave 7.77 and 9.00. With a WebView 145 the strips are the page's background before and after this change, and the buttons measured the same 1.66 and 2.04 on both. The launcher source of Android 15 QPR2 and Android 16 skips that override in phone mode. The Android 16 image follows the tint, and so does the Android 17 image, where the old window left the buttons at 1.03 and 3.32 against the page-colored strips and the saved color gives 5.60 and 19.08. Painting the strips in the system's color would keep the WebView 124 buttons readable and bring the mismatched bands back on every device whose system draws the buttons. `Window.setNavigationBarColor` does not help: Capacitor's decor inset listener replaces `DecorView.onApplyWindowInsets`, the platform's navigation color view is never sized, and the call paints nothing.

## Dev-server preview

The workspace drawer's Browser tab (id `preview`) shows a dev server running on
the OpenChamber host. It exists only in the native app: hosted mobile cannot
reach the host's `localhost`, so there the tab is not offered, not in the strip
and not in Settings (`lib/mobileWorkspaceTabs.ts`).

- A loopback URL resolves to an app-owned TCP listener on `127.0.0.1`, one per
  remote port. Each accepted connection is carried by the renderer over the
  authenticated `/api/dev-tunnel` WebSocket, through the relay when the
  connection is a relay one. A space's or another machine's dev server is the
  same tunnel with that upstream's root as `directory` in its path
  (`/spaces/<id>`, `/nodes/<id>`), one listener per upstream and port. A relay runtime counts as remote whatever base URL
  it names: on the phone it is the shell's own `https://localhost`.
- Native code moves opaque bytes only (Android `MobileDevTunnelPlugin`,
  ServerSocket; iOS `MobileDevTunnel.swift`, NWListener). Nothing rewrites the
  page or its headers, so absolute paths, cookies and HMR sockets keep the
  preview's own origin. The server limits destinations to the discovery
  allowlist.
- Native reads wait for the renderer's credit, one read in flight per
  connection. When the dev server closes a connection, the bytes already queued
  for the native socket are written before it closes.
- A runtime switch stops every listener and connection, also one still being
  opened.
- A listener that dies without a stop (iOS reclaims the listening sockets of a
  suspended app) reports `stopped`; its port leaves the cache, and the next
  navigation or Reload opens a new listener. Reload in the phone preview
  resolves the address again for that reason, and so also retries a tunnel
  that failed.
- The page is opaque to the app, so its own navigations are invisible to the
  toolbar. While a page shows, the preview keeps a guard entry on top of the
  app's history (`pushPreviewFrameGuard`); the page's navigations land above
  it in the WebView's history. Back, the toolbar's and Android's, asks the
  WebView to go back: inside the page while it has history, and off the guard
  once it has none, which takes the preview's own step to the previous address
  or the server list. At the server list Android Back closes the drawer.
- The page is for viewing: annotation and agent page control stay on desktop.
- Only the app's own document reaches native plugins. WebKit exposes
  Capacitor's `bridge` message handler to every frame, so the iOS shell
  replaces it with one that drops messages from other frames
  (`MainFrameBridgeHandler`, `AppDelegate.swift`); without it a previewed page
  or an extension panel could call any plugin. Android's Capacitor accepts
  main-frame messages only through a web message listener; on a WebView
  without one it falls back to a JavaScript interface every frame can call.
  There `isolatesFrames` answers false, the Browser tab shows no pages and
  says to update the WebView, and the native listener refuses to start.
- A chat switch while the preview holds its guard writes the route over it
  (`pushRouteEntry`). Back then takes the preview's own step and skips the
  page's history, because walking back under a route entry would make the app
  apply the older route.

### Why the WebView's history and not a count of the page's navigations

A cross-origin frame reports full loads at most, never `pushState`, so a
count misses every navigation of a single-page app and over-counts a reload.
An over-count walks back into the app's own routes. The WebView's history
holds every navigation, and the guard marks where the page's part of it starts.

# Sealed push for account devices (v2)

A push sealed to an OpenChamber account device arrives as `enc` = `v2.` + base64 of `ephemeralPublicKey (65, uncompressed P-256) || nonce (12) || ciphertext || tag (16)`. The AES-256-GCM key is HKDF-SHA256 over ECDH between the ephemeral key and the phone's static P-256 key (empty salt, info `openchamber-push-v2`, 32 bytes); the additional data is `instanceId.deviceId`, with `instanceId` from the push. The plaintext is `{ title, body, url?, sessionId? }` and is shown exactly as v1's; a sealed `sessionId` fills the push's `sessionId` only when the push has none. The server side is `sealPushContentV2` in `packages/web/server/lib/notifications/push-seal.ts`. v1 (`v1.`, a shared 32-byte key) is unchanged and keeps its own key.

## Ownership

- iOS: `AppDelegate.swift` makes the key once (`pushSealPrivateKeyV2`) and keeps its `rawRepresentation` in the App Group defaults under `pushSealKeyV2`, next to v1's `pushSealKey`. The public JWK reaches the web layer as the document-start global `__OPENCHAMBER_PUSH_SEAL_JWK__` (JSON text, empty when the App Group is unavailable). `PushSealDevices.set` (`PushSealDevices.swift`) writes the account device ids as a JSON array under `pushSealDeviceIdsV2`. `NotificationService.openSealedV2` opens the push.
- Android: `PushSealKeyV2.java` makes a `secp256r1` pair once and keeps it in the private preferences `openchamber_push` (private key PKCS#8 under `pushSealKeyV2`, public key X.509 under `pushSealPublicKeyV2`, because Java cannot derive the public point from the private key alone). `PushKey.sealPublicJwk` and `PushKey.setSealDeviceIds` (`PushKeyPlugin.java`) expose the JWK and store the device ids (`pushSealDeviceIdsV2`). `SealedPushMessagingService` opens `v2.` with it.
- Web layer: `packages/ui/src/apps/mobilePushSealKey.ts` (`readPushSealPublicJwk`, `writePushSealDeviceIds`).

## Account enrolment push

When another device asks to join the account, the account backend itself sends a `v2.` push to the account's enrolled phones: data `{ enc, kind: "enrolment", tag: "enrolment.<id>" }` with no `instanceId`, and a visible fallback alert ("OpenChamber" / "New activity"). Its additional data is `account.<deviceId>` instead of `<instanceId>.<deviceId>`, tried for each stored device id as for a host push; `kind: "enrolment"` is what selects the `account` scope, and only a `v2.` seal is accepted for it. The sealed content is `{ kind: "enrolment", enrolmentId, deviceName, deviceKind, title, body }`.

- The phone builds the text from `deviceName` and does not show the sealed English strings: "Add this new device?" / "Add <deviceName> to your account?". Android takes both from string resources (`enrolment_push_title`, `enrolment_push_body`), translated like the rest of its strings. The iOS notification service extension has no localization of its own, so it shows the English text.
- A tap opens `openchamber://settings/account`: the phone puts it in the notification's `url` (userInfo on iOS, the tap intent's extras on Android), as a host push's sealed link, and `notificationTapIntent` routes it to the Account settings page.
- A push that cannot be opened, whose sealed `kind` is not `enrolment`, or whose `deviceName` is empty keeps the fallback text and opens the app without a target.
- On Android the push must arrive as a data message, as host pushes do: a message with a notification block is shown by the system and never reaches `SealedPushMessagingService`. Without a sealed text it shows the data's `title`, else "OpenChamber", with an empty body.

## Invariants

- The extension and the messaging service try each stored device id as additional data; a push for an id this phone did not store, or from another instance, stays generic.
- A sender point off the curve is refused: CryptoKit's `x963Representation` initializer throws, and Android checks the curve equation before building the key.
- Any failure leaves the generic text the relay sent.

## Decisions

### Why the v2 key lives in App Group defaults and app preferences, not the Keychain or Keystore

It has the same protection as the v1 key next to it. On iOS the notification service extension runs in its own process and reads the App Group, as it already does for v1. On Android, ECDH with a Keystore key needs API 31 and the app's minimum is 24, so the key stays in app-private preferences like v1's. The device-id list is not secret; it sits beside the key so the extension and the messaging service can read it without the app running.

# Android notification settings

`SealedPushMessagingService` creates one channel, `openchamber_sealed_push`, on the first push it shows. Vibration, sound, importance and blocking then belong to the user in Android settings. `PushSettingsPlugin` only opens that page from Settings → Notifications; it never creates or changes a channel. Before the first push the channel does not exist and Android closes its page at once, so the app's notification page opens instead; Android 7 has no channels and gets the app details page.

An in-app vibration switch was rejected: an app cannot change a channel's vibration after creating it, so a switch needs replacement channels, which lose the user's block, sound and importance.

# Checking push handling without a device

What the shells do with a push (sealed text, clearing handled notifications, see the server's `packages/web/server/lib/notifications/DOCUMENTATION.md`) can be checked locally, within limits:

- **iOS Simulator.** `xcrun simctl push <udid> com.openchamber.app payload.json` delivers visible pushes, but it refuses a background push ("no user visible content") and does not run the notification service extension. Call the background handler through lldb instead: `[(id)[[UIApplication sharedApplication] delegate] application:... didReceiveRemoteNotification:@{...} fetchCompletionHandler:^(unsigned long r){}]`, and read `getDeliveredNotificationsWithCompletionHandler:` the same way. The notification permission prompt comes from `PushNotifications.requestPermissions()` evaluated in the WebView. The extension's path needs a device. What Notification Center holds can be read without lldb: the simulator keeps it in `data/Library/UserNotifications/<id>/DeliveredNotifications.plist` under the device folder (`plutil -p`). Attach lldb only while the app is in front: on a backgrounded app the attach hangs, and stopping that lldb kills the app.
- **Android emulator.** `am startservice` cannot hand a message to the messaging service: Firebase takes messages from its own queue, which only Google Play services fills. A temporary `Instrumentation` class (declared in the manifest, run with `am instrument -w`) can build a `RemoteMessage` from a `Bundle` and call `onMessageReceived` on the service in the app's process. `notify` and `cancel` reach the system asynchronously, so wait before reading `getActiveNotifications()`. A debug build cannot replace an installed release build; use a separate AVD.

# Android home-screen widgets

## Ownership

`WidgetRenderer` and the two `AppWidgetProvider`s under `android/app/src/main/java/com/openchamber/app/` draw the Sessions and Usage widgets with `RemoteViews`. They read only snapshots in app-private preferences. `packages/ui/src/apps/useNativeWidgetSync.ts` writes those snapshots through the `WidgetBridge` plugin. Sessions come from `buildMobileWidgetSnapshot` (`mobileWidgetSnapshot.ts`, the snapshot the iOS widgets read too); usage comes from `createWidgetUsageSnapshot` over the quota store.

## Invariants

- The widgets never hold credentials or reach the network. Every fetch runs in the connected app; a refresh tapped on a widget is a counter in preferences that the app picks up, then acknowledges or reports failed. While the app is not connected the footer says so.
- Nothing syncs while no widget is placed (`WidgetBridge.installed`). Placing or removing one notifies the running app.
- A store that has not loaded yet is not written: an empty list before the first load would read as "No sessions yet".
- Colors come from the app's active theme and text from the app's language, both inside each snapshot; English and the default dark theme apply only until the first snapshot.
- The session row matches the iOS widget (unread mark, title, project) plus one live status from the global status channel: running, retrying or error.
- Both widgets are scrolling lists. A Usage row repeats the Usage page's window card: the app formats the value, reset text and bar tone with the page's own helpers (`lib/quota`), so the widget and the page never disagree; the native side only draws the bar.

## Decisions

### Why one layout tinted from code and not a dark and a light copy of each

Every surface is a shape recolored with `setColorFilter` and every text color is set by the renderer, so a theme change needs no new resources and the two copies cannot drift apart, as the earlier light empty state did with white text on a light background.

### Why the app pushes snapshots and not a native pull on background, as on iOS

The Sessions widget shows live activity, which changes while the app sits in the background with its WebView still running. Store subscriptions keep the widget current without polling; the iOS widgets only show unread state, which a pull on background covers.

# Native runtime WebSockets

## Ownership

The app-local `RuntimeWebSocket` plugins own header-bearing direct WebSockets on iOS and Android. Shared selection and socket lifecycle live in `packages/ui/src/lib/relay/native-websocket.ts` and `runtime-socket.ts`. Feature callers use `openRuntimeWebSocket`; SSE remains in the fetch-based event reader.

## Invariants

- Only Capacitor connections with custom headers use the native adapter. Private relay selection happens first. The target must match the active runtime origin and base path before headers cross the bridge.
- Native clients refuse redirects, use platform TLS verification and send their packaged-client Origin. Proxy headers never enter query parameters. OpenChamber authentication continues to use the resolver's short-lived URL token.
- A listener is installed before opening. Text stays text; binary frames cross the JSON bridge as base64 and reach consumers as ArrayBuffer. Sends are ordered and queued payloads are bounded at 16 MiB. Close follows accepted sends; cancellation during open cannot leave an active socket behind.
- Closing removes native socket ownership and the JS listener. Late native callbacks cannot reopen a closed socket. Native failures expose no URL or credential details.
- iOS receives messages up to 4 MiB. Terminal snapshots can expand the server's 512 KiB history sixfold through JSON escaping, so the platform's default 1 MiB limit is insufficient. The task factory sets the bound before resume.

## Decisions

### Why the socket task factory is separate from the Capacitor plugin

The Foundation-only factory lets the native regression test receive large snapshots through the production URLSession task configuration without loading a WebView or building the app. Run `node --test scripts/runtime-websocket.test.mjs` from `packages/mobile` on macOS with Swift installed. This covers Foundation receive behavior; plugin bridge delivery and device reconnect still need an app check.

### Why native sockets and not browser WebSockets

Browser WebSockets cannot attach proxy headers. OkHttp on Android and URLSessionWebSocketTask on iOS can send them without adding a local proxy server or changing feature callers. OkHttp 5.5 requires compile SDK 37, which needs Android Gradle plugin 9.5 or later; the app compiles against 37 and still targets 35.

The Android build leaves the Kotlin standard library to Gradle's resolution. A forced version applies to every configuration: a pin to 1.9 pulled OkHttp and AndroidX below the 2.x stdlib they are compiled against, and crashed AGP 9's lint.

### Why SSE stays in fetch and not a native stream plugin

The existing fetch reader supports headers, streaming and cancellation. It also preserves the event pipeline's reconnect behavior. The proxy must permit browser CORS preflight requests.

# iOS share extension

## Ownership

`ios/App/OpenChamberShare` is the share extension: it reads what another app shares and writes it into the App Group inbox (`ShareInbox.swift`, compiled into the extension and the app). The app-local `SharedFiles` plugin (`ios/App/App/SharedFiles.swift`) hands inbox shares to the page with the same contract as Android's `SharedFilesPlugin`. What happens on the page (a draft of its own, the composer's attachment policy, the refusal toast) belongs to `packages/ui` (`lib/nativeSharedFiles.ts`, composer `DOCUMENTATION.md`).

## Invariants

- The extension never sends anything anywhere and never talks to a server. It copies files with `FileManager.copyItem` from the provider's file representation, so no file is read into the extension's memory.
- Limits are Android's: eight files (items past the eighth are refused without reading them), 10 MB per file, 32 MB per share, 15 s per item and 30 s per share. Every refused item reaches the page with a name and a reason from the page's list (`too-many`, `too-large`, `batch-limit`, `unsupported-type`, `unreadable`, `timed-out`).
- A share is written under `<id>.partial` and renamed into place after its manifest is written, so the app never reads half a share. Abandoned partial shares older than ten minutes are swept when the plugin loads.
- `takePending` returns the oldest share until the page calls `accept` with its id; only then is the share deleted and its notification taken down. A share whose manifest cannot be read is deleted instead of handed over, so it cannot block the ones behind it.
- Logs carry counts and reasons only, never a file name, text or URL.

## Decisions

### Why a notification and not opening the app from the extension

iOS gives share extensions no supported way to open their app: `NSExtensionContext.open` works only for Today and iMessage extensions, and reaching `UIApplication` through the responder chain is unsupported and a review risk (Guideline 2.5.1). The extension posts a local notification ("Tap to open the draft in OpenChamber"), whose tap opens the app on the share's draft. With notifications off it shows a one-button alert, and the share waits in the inbox for the next time the app becomes active, however it is opened.

### Why a confirmation card even when the notification is posted

A Focus holds banners back without telling the extension: on a device in a Work Focus the notification was posted and SpringBoard dropped the banner ("do not disturb: 1"), so the sheet closed and nothing on screen said the share had landed. The extension shows "Saved to OpenChamber" for about a second before it closes, whatever the notification does; the notification stays in Notification Center until the page takes the share.

### Why a queue of shares and not Android's single waiting slot

On Android the system opens the app with every share, so a newer share replacing an untaken one loses nothing the user was promised. On iOS the extension has already told the user the share was saved, and several shares can pile up before the app opens. They are kept and handed over one at a time, oldest first; the share whose notification the user tapped goes last, so its draft is the one left on screen.

### Why the extension's strings live in Swift and not in strings tables

The extension shows at most a notification line or an alert, seven strings in all. A table per language would add a variant group per file to the hand-maintained Xcode project; `ShareStrings.swift` picks the phone's language with `Bundle.preferredLocalizations` and falls back to English, and the Mac test checks that every app language has every line. The page's toast follows the app's own language setting; the extension, running outside the app, follows the phone's.

### Why JPEG when Photos offers both JPEG and HEIC

Photos lists HEIC first. A shared HEIC goes through the composer's decoder, which refuses one it cannot read; the JPEG Photos also offers attaches without a conversion.

Run `node --test scripts/share-inbox.test.mjs` from `packages/mobile` on macOS for the inbox (admission, commit, order, broken shares, sweep) and the strings. Reading real providers, the notification and the plugin bridge need a simulator or device run.

# Home-screen quick actions

## Ownership

The app icon's long-press menu is declared natively on each shell: static `UIApplicationShortcutItem`s in `ios/App/App/Info.plist` and entries in `android/app/src/main/res/xml/shortcuts.xml`, mounted on the launcher activity. *New session* and *Waiting on me* are forwarded by `SceneDelegate` as a URL on iOS and are `ACTION_VIEW` intents on Android; they carry the same links on both shells, `openchamber://new` and `openchamber://sessions?filter=attention`, and the route it opens belongs to `packages/ui` (`apps/deepLinks.ts`), so a navigation action is a plist or XML entry and never a second list of destinations. *Dictate* is the exception: it starts the microphone, so it never travels as a link (see the decision below).

## Invariants

- No `openchamber://` link, notification tap or intent another app can send starts or confirms a recording. Only the Dictate quick action does, through the native `ShortcutRequests` channel. On Android the digital-assistant gesture reaches the same channel through the Dictate alias.
- The assistant gesture does nothing while the keyguard is up: the activity would open behind it and record to nobody.
- A Dictate request is delivered once: a restored or Recents-relaunched Android activity, and Capacitor's replay of the launch intent into `onNewIntent`, do not deliver it again.

## Decisions

### Why Dictate goes through the ShortcutRequests plugin and not a link

Any app or web page can open an `openchamber://` link, and a link that starts the microphone would let it record the user, so Dictate carries no link. iOS delivers a quick action only from SpringBoard: `SceneDelegate` recognizes the Dictate item by its type and puts it in the `ShortcutRequests` inbox (`ShortcutRequests.swift`), the channel Siri and Shortcuts requests already use. On Android the shortcut targets the unexported `DictateShortcut` activity alias of `MainActivity`; another app cannot start an unexported component, while the launcher starts shortcuts as this app and may. `MainActivity` checks the intent's component (`DictateShortcut.java`) and hands the request to `ShortcutRequestsPlugin.java`. The page (`packages/ui/src/lib/nativeShortcutRequests.ts`) brings chat to the front and opens a new draft whose composer starts recording.

### Why the Android assistant gesture is a voice-interaction service and not an `ACTION_ASSIST` activity

Pressing and holding the power button starts the digital assistant the user picked, and OpenChamber can be that assistant. An app becomes selectable either with an exported activity that handles `ACTION_ASSIST` or with a `VoiceInteractionService`. Any installed app can start an exported activity with any action, so an `ACTION_ASSIST` filter on `MainActivity` would let another app start the microphone. The service and its session service require `BIND_VOICE_INTERACTION`, which only the system holds, so only the gesture reaches `AssistantDictateSessionService`. The session shows no UI: it starts the unexported Dictate alias from inside the app and finishes, so the gesture and the quick action are one path. Android refuses voice-interaction metadata without a recognition service, so `AssistantRecognitionService` exists and refuses every request; transcription happens on the OpenChamber server. Its `selectableAsDefault="false"` keeps the system from falling back to it as the phone's speech recognizer.

### Why the assistant needs Android 12

Up to Android 11, choosing an assistant also made its recognition service the phone's default speech recognizer, and every app that asks the platform for speech recognition would get OpenChamber's refusal. Android 12 stopped doing that, so the three assistant services are enabled from API 31 only (`values-v31/bools.xml`).

### Why the service turns off assist context

By default every press has the system capture the foreground app's view text and a screenshot and deliver them to the assistant. The session only opens the app, so `AssistantDictateService.onReady` disables both and no other app's content crosses into this process.

### Why the Android title lives in `values-*/strings.xml`

`shortcuts.xml` points `android:shortcutShortLabel` at `@string/shortcut_new_session`, `@string/shortcut_waiting` and `@string/shortcut_dictate`, so the launcher reads the title from the app's resources and Android resolves it per device language without the app running. The keys therefore exist in the default `values/strings.xml` and in every shipped `values-*` file, New session carrying the same wording as that locale's `tile_new_session` (the quick-settings tile) so the two home-screen-adjacent surfaces say one thing, and Waiting on me the wording of the sidebar's *Waiting on me* section template, which is what the list it opens shows. The file lists are not identical by name across the shells: iOS spells Hebrew `he` where the Android resources use `iw`.

### Why the iOS title is an InfoPlist.strings key and not the Swift table the share extension uses

SpringBoard builds the menu before the app runs, so only iOS can translate the title, and it does so by looking the plist value up in the phone's `InfoPlist.strings`. A title built at runtime would replace the static item the system already registered and would stay English until the first launch. Each shipped language therefore has a `<lang>.lproj/InfoPlist.strings`, and `SHORTCUT_NEW_SESSION_TITLE`, `SHORTCUT_WAITING_TITLE` and `SHORTCUT_DICTATE_TITLE` in the plist are the keys they answer. The share extension's lines are runtime copy rather than plist values, which is why those stay in Swift (`ShareStrings.swift`). Xcode spells Hebrew `he` where the Android resources use `iw`; both are the same language.

## Account keys (`AccountKey` plugin)

### Ownership

`AccountKey` (iOS `App/AccountKey.swift`, Android `AccountKeyPlugin.java` with `AccountKeyFormats.java`) keeps the phone's two account-storage key pairs and the key state the web layer writes (`packages/ui/src/lib/account/phoneKeys.ts`). The ceremonies and the runtime are `@openchamber/account-core`; the plugin only makes keys, agrees, signs and stores. An alias is `<accountId>.<deviceId>`, so a sign-out that gives the phone a new device id never meets old keys.

### Invariants

- iOS: keys in the Secure Enclave on a device and as Keychain keys on the simulator (it has no enclave), accessible after first unlock, this device only, labelled `openchamber.accountkey`; the state is a Keychain generic password in the service `com.openchamber.app.accountkey.state`. Keychain items outlive an uninstall, so the first launch of a fresh install (no `openchamber.accountkey.installed` marker in `UserDefaults`) deletes them.
- Android: the signing pair is always a Keystore key. Key agreement inside the Keystore needs API 31, so on API 24 to 30 the ECDH pair is a software key whose private part is sealed by a Keystore AES-GCM key; StrongBox is tried first and used only when its self-test passes. A stored key is used where it was made: a phone updated from API 30 to 31 keeps reading its software key, and only new keys go into the Keystore.
- Android, API 31 and later: a Keystore ECDH key can still be software-backed. A phone whose TEE cannot do key agreement (seen on a Redmi M2007J20CG, API 31: securityLevel 0, `isInsideSecureHardware` false) keeps the ECDH key in the Keystore's software implementation: not extractable by the app, but without hardware protection. The signing key and the AES wrapping key were in the TEE on the same phone.
- Public keys cross the bridge as raw 65-byte points in standard base64, signatures as 64-byte P1363, shared secrets as the raw X coordinate.

### Testing on the simulator

The Keychain refuses an unsigned app with -34018, so `scripts/ios-sim-build.mjs` signs the simulator build ad-hoc (`CODE_SIGN_IDENTITY=-`, `CODE_SIGNING_ALLOWED=YES`, `CODE_SIGN_STYLE=Manual`, no team). Unsigned, a pairing is redeemed on the server but never saved, and the app stays on the welcome screen. A build made outside the script needs the same settings, and its own `-derivedDataPath`: a shared DerivedData lets another worktree's build replace the app. Target the simulator by UDID, never `booted`, when more than one is running. The scanner is stripped from simulator builds, so a QR code's link goes in by hand, and the way depends on the link:

- A server's add-device dialog gives a pairing link. Type its copyable `openchamber://connect?v=2&p=…` form into Connect by address → Server URL on the welcome screen (commands in the `serve-sim` skill, *Pairing and Notifications*). The app's deep links have no `connect` route, so `simctl openurl` pairs nothing.
- Account storage has links of its own, `openchamber://join-account` and `openchamber://add-device`, which do have a route: `xcrun simctl openurl <udid> '<link>'` opens Settings → Account with the link, the way the system camera does.

### Why a Capacitor plugin is never the value a promise resolves to

A Capacitor plugin object is a proxy that answers every property, `then` included, so a promise that resolves to the plugin itself treats it as a thenable, calls its `then` and never settles. Code that loads a plugin lazily destructures it inside the `then` callback or wraps it (`{ plugin }`) before returning it (`packages/ui/src/lib/account/phoneNotifications.ts`).

# Saving a picture to Photos and the Gallery

## Ownership

Two native pieces save a picture the page already holds. On iOS it is the `PictureSave` plugin (`ios/App/App/PictureSave.swift`), with the byte checks in `PictureBytes.swift`. On Android it is `PictureSaveChannel.java`, a web message listener that gives the app's document `window.ocPictureSave`, with the byte checks in `PictureBytes.java`. `packages/ui` decides when the picture viewer offers the save and what each result's toast says.

The contract the page uses:

- iOS: `PictureSave.save({ data, name })`, where `data` is the picture in standard base64 and `name` its display name. It resolves `{ status: "saved" }`; any other result rejects with the result as the error `code`.
- Android: the page posts the JSON text `{"id": <number>, "name": <string>, "data": <standard base64>}` to `window.ocPictureSave` and gets `{"id": <same number>, "status": <result>}` back as a message on that object. A malformed message gets `"failed"` with its id, or -1 when it had none. Without web message listener support the object does not exist and the page offers no save.

The results are `saved`, `denied` (access refused), `denied-permanently` (Android only: refused with "don't ask again"), `storage-full`, `unsupported` (not a supported picture, over a limit, or it does not decode), `busy` and `failed`.

## Invariants

- Only the app's own document can save. On iOS the plugin is reached through Capacitor's bridge, which `MainFrameBridgeHandler` already limits to the main frame. On Android WebView injects the channel only into documents of the app's origin (`Bridge.getLocalUrl()`, `https://localhost`), and the channel ignores any message that is not from the main frame of that origin.
- The bytes say what the picture is: PNG, JPEG, GIF, WebP, or HEIC/HEIF by the major brand of its `ftyp` box. SVG and everything else is `unsupported`, whatever the name says. The saved name takes the extension of the detected format.
- Limits: a 50 MB picture file and 100 million pixels. The size comes from the header, and only a picture within the pixel limit is decoded, at about 256 px on its long side; one that does not decode is `unsupported`. BitmapFactory reads HEIC from Android 9, so on Android 7 and 8 HEIC is `unsupported`.
- Every check runs before any permission prompt.
- The saved name is the last path segment of the page's name, without control characters (U+0000 to U+001F, U+007F to U+009F) and bidi controls (U+200E, U+200F, U+061C, U+202A to U+202E, U+2066 to U+2069), with `"*:<>?|` replaced by `_`, a trailing extension of 1 to 5 ASCII letters or digits and any leading dots removed, and at most 100 characters before the detected extension. An empty result is `image`.
- One save at a time. A request while a save runs, Android's storage prompt included, gets `busy`.
- `saved` comes only after the system confirms the write: the Photos change completes on iOS; on Android 10 and later the MediaStore row is published (`IS_PENDING` 0); on Android 7 to 9 the complete temporary file is renamed into place.
- Nothing partial stays behind. Photos applies a change whole or not at all. On Android a failed write deletes its pending MediaStore row or its temporary file. A process killed mid-write leaves a pending row, which the Gallery never shows and MediaStore deletes after a week, or a hidden `.openchamber-save-*` file, which the next save on Android 7 to 9 deletes once it is ten minutes old.
- Nothing is overwritten. Android saves into `Pictures/OpenChamber` and gives a taken name a number, `name (1).ext`, `name (2).ext` and so on, comparing names case-insensitively; from Android 10 MediaStore also refuses to overwrite.
- Nothing is logged: neither the bytes nor the name nor the message.

## Decisions

### Why Android uses its own message channel and not a Capacitor plugin

A Capacitor plugin call does not say which frame sent it. Capacitor falls back to a JavaScript interface every frame can call when the WebView has no web message listener or installing one fails (`MessageHandler.java`), and its bridge logs each call's data (`methodData`) when logging is on. The channel's listener gets the frame and origin of every message, accepts only the app's main frame, has no fallback, and logs nothing.

### Why add-only Photos access on iOS

Saving only adds an asset. Add-only access is what the existing `NSPhotoLibraryAddUsageDescription` covers, the prompt asks for nothing more, and the app never reads the library.

### Why storage access only up to API 28, and both READ and WRITE

From Android 10 an app adds pictures through MediaStore without any permission. The manifest declares the permissions with `maxSdkVersion="28"`, so the prompt appears only on Android 7 to 9, at the first save. The channel asks for `READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE` together: Android 7 to 9 mount shared storage writable for a process only when both are granted, and from Android 8 a prompt grants only what it asked for. Asking for write access alone left the app with a read-only `Pictures` folder, and every save failed after the user allowed it.

### Why the decode check trusts the platform decoder and not a format validator

The check refuses what the platform cannot read: a header it cannot parse, image data far too short for the size it claims, no image data at all. Like a browser, ImageIO decodes a PNG whose pixel data is damaged and fills in the rest, so such a picture is saved as the viewer showed it. A validator of each format's structure would refuse pictures the chat displays.

## Testing

Run `node --test scripts/picture-bytes.test.mjs` from `packages/mobile` on macOS for the iOS checks, and `./gradlew :app:testDebugUnitTest --tests com.openchamber.app.PictureBytesTest` from `packages/mobile/android` for Android's (Gradle needs a `cap sync` first). Photos access, MediaStore and the storage prompt need a simulator, emulator or device.

### Smoke test after a Capacitor or WebView upgrade

The Android channel depends on `Bridge.getLocalUrl()` matching the origin WebView reports for the app's document. After bumping `@capacitor/android` or `androidx.webkit`, save a chat picture on Android 10 or later and on Android 9 or older, there once with storage access allowed and once after denying it with "don't ask again" (`denied-permanently`), and check that a page in the Browser tab has no `window.ocPictureSave`. After bumping `@capacitor/ios`, save a picture and check that `MainFrameBridgeHandler` still replaces the `bridge` message handler.
