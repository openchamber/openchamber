# OpenChamber Mobile

Capacitor shell for the dedicated OpenChamber mobile web surface.

The mobile package reuses the web build, then rewrites `mobile.html` to `index.html` in `packages/mobile/dist` so native iOS/Android always launch `MobileApp` instead of the hosted surface selector.

## Runtime Model

- The native app bundles the mobile UI only; it does not embed the OpenChamber web server or OpenCode server.
- On first launch in Capacitor, the app shows a connection screen for an existing OpenChamber server.
- Connections are saved locally in the app and can be managed from `Instances` in the sessions drawer footer (a persistent left sidebar on tablets).
- The connection screen and the `Instances` entry are Capacitor-only. Hosted `mobile.html` in a normal browser keeps the regular web behavior.
- In chat, `+` → **Take photo** opens the system camera and inserts the result as an unsent attachment. Capacitor's Android WebView resolves the camera intent through the manifest's `IMAGE_CAPTURE` query and writes into the app's own `Pictures` folder through its `FileProvider`. Capacitor creates that `JPEG_*.jpg` before the camera opens and never deletes it, so `MainActivity` installs `CameraCaptureChromeClient`, which hands the files to `CameraCaptures`: a cancelled or failed capture deletes its file at once, a taken photo is deleted when the composer has copied its bytes (or dropped the photo) and calls the app-local `CameraCaptures` plugin (`packages/ui/src/lib/nativeCameraCaptures.ts`), and the first start of a process deletes every capture an earlier one left. Other files in the folder stay. iOS uses the system file input in WKWebView.
- Phones and tablets share one navigation model: a sessions drawer/sidebar on the left, the workspace drawer (Work status / Changes / Files / Terminal / Notes) on the right, and no overflow menu. Tablets differ only in that the sessions list is a resizable persistent sidebar and the header dropdowns are anchored popovers.
- The tablet layout is a live size class (`useTabletLayout`), not a device check: any surface whose short side is at least 600px gets it. Where the width hosts the sidebar, the workspace panel and a readable chat at once (1000px, landscape), both panels can be open; where it hosts one of them (from 900px: an unfolded iPhone Duo, a 13-inch iPad in portrait), both are side panels but only one is open at a time, and that class keeps the phone's composer. Narrower tablets and near-square book foldables keep the sidebar as a guest and the workspace as a full-cover drawer. Foldables pick the tablet layout up when unfolded and drop back to the phone layout when folded shut. The Android activity declares the matching `configChanges`, so folding resizes the WebView instead of recreating it. The soft keyboard shrinks the Android layout viewport while it is up, so the short side is judged with the height it took added back: without that, typing on an unfolded foldable would drop to the phone layout mid-keystroke, remount the surface holding the focused field and close the keyboard.
- Password-protected OpenChamber servers can be unlocked from the mobile app. The app stores the issued client token with the saved connection.
- **Additional headers** in Connect by address and the Instances add/edit form accepts proxy headers. Values use native secure storage and apply only to the entered address, including connection checks, password sign-in, HTTP event streams and native terminal WebSockets. Authorization is reserved for the client token. Files images, PDF, audio, video and font previews and prepared chat images load through header-aware HTTP. Files media is buffered up to the existing 10 MiB file-open limit, with a 30-second read deadline. HTML previews and inline Markdown video still use browser URLs and can fail behind a header-protected proxy.
- The Terminal workspace surface runs its PTY on the active OpenChamber server over the shared authenticated runtime transport; it never opens a local shell on the phone or tablet. Closing the surface detaches the renderer while the server session remains available for reattachment. On touch devices, dragging scrolls the buffer while long-pressing and dragging selects terminal text. The terminal toolbar's Paste button reads the clipboard: iOS through the web Clipboard API, which shows the system Paste bubble first; Android through the app-local `ClipboardText` plugin (`android/app/src/main/java/com/openchamber/app/ClipboardTextPlugin.java`, registered in `MainActivity`), because Android WebView rejects `navigator.clipboard.readText()` and has no prompt to grant it.
- iOS 18 and later offer a "New OpenChamber Session" action in Shortcuts and Siri (`ios/App/App/OpenChamberAppShortcuts.swift`). It takes an optional project and an optional message: it opens the app on a new session draft in that project, or where the user last worked, and sends the message as the first one once the project's models and agents are loaded. The project picker lists the projects the app last wrote into the widget snapshot (`packages/ui/src/apps/mobileWidgetSnapshot.ts`); a project the connected server no longer has opens an unsent draft with the message in the composer. A push from another server resets the snapshot to that server, which leaves the picker empty until the app is opened again. A draft whose composer already holds text, files or attached context gets the message appended and sends nothing. The request reaches the page through the app-local `ShortcutRequests` plugin (`ShortcutRequests.swift`, `packages/ui/src/lib/nativeShortcutRequests.ts`), never through an `openchamber://` link, because any app or web page can open a link and a link must not send a prompt.
- Android offers the entry point iOS has as a Control Center control, as a Quick Settings tile (`android/app/src/main/java/com/openchamber/app/NewSessionTileService.java`) that opens the app on a new session draft. It is a `TileService` that always reports inactive, because a tile is a toggle in the panel's model but there is nothing to toggle, and its tap opens the same `openchamber://new` deep link the iOS control opens. On a locked device the tap asks for unlock first. The tile's label and accessibility text are Android string resources in `res/values-*`, one per app locale, so they follow the system language; the `OpenChamber` subtitle stays untranslated. Its icon is the brand glyph generated by `scripts/brand/generate.mjs`.
- Text, links and files can be shared to the app from the Android and iOS share sheets. `MainActivity` declares `ACTION_SEND`/`ACTION_SEND_MULTIPLE` for any type, reads the intent off the UI thread into `SharedPayloadStore` (`SharedIntentReader`), and a share that arrives while the app runs comes through `onNewIntent`; a share counts as done only once the page has taken it, so a restored activity reads its intent again when the process died before the handoff, and never replays one the page already took. The page takes it through the app-local `SharedFiles` plugin (`android/app/src/main/java/com/openchamber/app/SharedFilesPlugin.java`), and `packages/ui/src/lib/nativeSharedFiles.ts` (Android with the plugin only) hands it to the deep-link navigation, which opens a new session draft of its own, leaving any draft the user was writing untouched, with the files attached unsent and local and a shared link or paragraph typed into the composer without being sent. Nothing is written to a server before Send: Office documents get the usual "Attach as is" / "Convert to text" choice, and "as is" keeps the original until the message is sent. The composer's own policy decides what can be attached, and every refusal is named in the "some files were skipped" toast, in the app's language: more than eight files, a file over 10 MB, a batch over 32 MB, an unsupported type or a HEIC the decoder cannot read, an empty file, a stream shorter than the size its provider promised, a URI that is not another app's `content://` URI, or a provider that stops responding (cut off after 15 s per file, 30 s per share so later shares are not stuck behind it). On iOS the `OpenChamberShare` extension has no screen: it copies the share, within the same limits and with the same refusal reasons, into the App Group inbox and posts a notification "Tap to open the draft in OpenChamber" after a one-second "Saved to OpenChamber" card (an alert with OK when notifications are off), because iOS lets a share extension open its app by no supported means. The app-local `SharedFiles` plugin (`ios/App/App/SharedFiles.swift`) hands every waiting share to the same page code whenever the app becomes active, oldest first. See `HANDOFF.md` for the guarantees and the tests behind them. The intent carries the content; the `openchamber://` link carries nothing by itself.
- Long-pressing the app icon offers *New session*, *Waiting on me* and *Dictate* on both platforms. Their titles are localized on both: iOS through the `SHORTCUT_NEW_SESSION_TITLE`, `SHORTCUT_WAITING_TITLE` and `SHORTCUT_DICTATE_TITLE` keys in `ios/App/App/*.lproj/InfoPlist.strings`, which `Info.plist` names, and Android through `shortcut_new_session`, `shortcut_waiting` and `shortcut_dictate` in every `res/values-*`. *New session* opens the `openchamber://new` link, and *Waiting on me* opens `openchamber://sessions?filter=attention`, the session list narrowed to the sessions waiting on you. iOS keeps it as a static `UIApplicationShortcutItem` in `ios/App/App/Info.plist`, carrying that link, and `SceneDelegate` forwards the item to Capacitor as a URL (a cold launch arrives through `connectionOptions.shortcutItem`). Android keeps it in `android/app/src/main/res/xml/shortcuts.xml`, declared through `android.app.shortcuts` on the launcher activity — the shortcut service ignores an application-level copy — and it is an `ACTION_VIEW` intent on that link, which the manifest's `openchamber` filter is what lets through. On Android a shortcut that cold-starts the app comes back through `App.getLaunchUrl()`, because `appUrlOpen` only covers a running app. The link routes through the web layer's deep-link vocabulary (`packages/ui/src/apps/deepLinks.ts`). *Dictate* opens a new session draft whose composer starts recording as soon as it shows that draft (`packages/ui/src/components/chat/composer/DOCUMENTATION.md`). It carries no link, because any app or web page can open one and a link must not start the microphone: on iOS `SceneDelegate` puts it in the `ShortcutRequests` inbox by its item type, and on Android the shortcut targets the unexported `DictateShortcut` activity alias of `MainActivity` (`DictateShortcut.java`), which only the launcher, starting shortcuts as this app, can reach. Both hand it to the page through the app-local `ShortcutRequests` plugin (`packages/ui/src/lib/nativeShortcutRequests.ts`). A relaunch from Recents or a restored activity does not record again.
- On Android 12 and later, OpenChamber can be the digital assistant (Settings → Apps → Default apps → Digital assistant app), which the press-and-hold power button gesture opens when that gesture is set to the digital assistant. The gesture does what *Dictate* does: `AssistantDictateService` registers the assistant, and its session (`AssistantDictateSessionService.java`) starts the same unexported `DictateShortcut` alias. Only the system can start that session. Nothing happens while the phone is locked. Android requires an assistant to name a speech recognizer, so `AssistantRecognitionService` exists and refuses every request. The service asks the system for no screen text or screenshot.
- Downloads (file viewer, saved message images) open the native share sheet instead of a browser download, because a WebView has no download manager. iOS uses the Web Share API; Android WebView lacks it, so Android goes through the app-local `FileShare` plugin (`android/app/src/main/java/com/openchamber/app/FileSharePlugin.java`, registered in `MainActivity`), which writes the file to the cache directory and shares it through the manifest's `FileProvider`. The shared helper is `packages/ui/src/lib/nativeFileShare.ts`.
- A chat picture can be saved straight to Photos on iOS and to the Gallery (`Pictures/OpenChamber`) on Android. iOS uses the app-local `PictureSave` plugin (`ios/App/App/PictureSave.swift`, registered in `BridgeViewController`); Android uses `PictureSaveChannel.java`, a web message listener only the app's own main frame can reach, installed by `MainActivity`. Both check the bytes before asking for access (`PictureBytes.swift`, `PictureBytes.java`). Their tests: `node --test scripts/picture-bytes.test.mjs` from `packages/mobile` on macOS, and `./gradlew :app:testDebugUnitTest --tests com.openchamber.app.PictureBytesTest` from `packages/mobile/android` after a `cap sync`. The contract and its rules are in `DOCUMENTATION.md` (*Saving a picture to Photos and the Gallery*).
- Image paste on Android goes through the input method, not the page. The IME reads the content types the focused editor declares in `EditorInfo.contentMimeTypes` and refuses an image paste when it finds none, which is why Gboard answers "image paste is not supported here" in a WebView and no paste event ever fires. `android/app/src/main/java/com/openchamber/app/OpenChamberWebView.java` declares image content and hands whatever the IME commits to the page as an `openchamber-native-image-paste` window event; `packages/ui/src/lib/nativeImagePaste.ts` turns that into a file and the composer attaches it the same way it attaches a pasted image. `MainActivity.load()` inflates that WebView in place of Capacitor's own, which is what makes the declaration take effect. The WebView is a single input connection for every editable element, so `ImagePastePlugin` narrows the declaration to the composer on focus and blur, and asks the IME to read it again when the composer takes focus, since the IME reads it at focus time and that can be before the report arrives. The media type comes from the bytes rather than from the clipboard description. Gboard is the only input method confirmed to insert content this way, and Android Chrome refuses the same paste, so a hosted mobile page still cannot do it.
- The Changes workspace has a top-level Changes / Branch / Commit / Pull Requests selector. Checkout, Sync, staging, and commit controls appear only under Changes. Comparisons show a read-only file list that opens one diff at a time. Their shared source pickers use bottom sheets on phones and anchored popovers on tablets. Commit lists the latest 50 commits of the checked-out branch. Pull Requests shows the published GitHub diff, excluding local edits and unpushed commits, with search and an explicit refresh action. Closing the workspace preserves the current detail and suspends comparison reads; changing repository or instance resets navigation, and a new file link from chat opens the working-tree diff.

Android read-aloud requests transient audio focus through the app-local `ReadingAudioFocus` plugin before playback. Manual readings, automatic readings, and Settings voice previews use the same focus lease. Other media is asked to pause; whether it does depends on that player. Transient focus loss, including MAY_DUCK, pauses playback and resumes from the same position when focus returns. Permanent loss stops playback. Existing playback keeps its lease when the user switches apps. Completion, stop, errors, and native teardown release it. No background playback service is added.

## Commands

Run these from `packages/mobile`, or use the root `mobile:*` aliases.

- `bun run build`: prepares the mobile UI. Without `packages/web/package.json` or with `OPENCHAMBER_RUNTIME=blood`, run `bun run build:blood:ui` at the repository root in a fresh export first. Keep `dist` and `ui-dist.sha256` together. In a web workspace, `build` builds `packages/web` by default.
- `bun run build --blood-ui`: selects the existing root `dist` even with the web workspace present. `build:assets`, `sync` and `sync:assets` accept the same flag. Preparation checks the export against `ui-dist.sha256` when present, then checks the mobile entry, its assets and service worker before replacing `packages/mobile/dist`.
- `bun run build:assets`: stages the selected export without rebuilding it.
- To stage an existing Blood UI export in both native projects without updating native dependencies, run these commands from `packages/mobile` with the workspace dependencies installed:

  ```sh
  bun run build:assets --blood-ui
  bun run cap copy ios
  bun run cap copy android
  node scripts/check-blood-assets.mjs
  ```

  Capacitor writes `ios/App/App/public` and `android/app/src/main/assets/public`. Each `index.html` must match the export's `mobile.html`. Capacitor also generates `cordova.js` and `cordova_plugins.js` in each directory. Use `bun run sync --blood-ui` when native plugins need updating.
- `bun run sync`: prepares assets and runs `cap sync`.
- `bun run add:ios`: creates the native iOS project.
- `bun run add:android`: creates the native Android project.
- `bun run build:android:debug`: builds a debug Android APK without launching an emulator.
- `bun run build:ios:simulator`: builds an iOS Simulator app without launching Xcode or Simulator.
- `bun run sim:run`: boots a simulator if needed, installs the built iOS app, and launches it.
- `bun run sim:dev`: one-command dev loop — builds the simulator app, installs + launches it, starts the `serve-sim` stream, and prints the preview URL; Ctrl+C stops the stream. Pass `--no-build` to skip the build step.
- `bun run sim:serve`: starts `serve-sim` in detached JSON mode and prints the browser preview URL.
- `bun run sim:list`: lists running `serve-sim` streams.
- `bun run sim:kill`: stops running `serve-sim` streams.
- `bun run open:ios`: opens the iOS project.
- `bun run open:android`: opens the Android project.

## Headless Quickstart

```sh
bun run build
bun run sync
bun run build:ios:simulator
bun run build:android:debug
```

These commands build and sync the native projects without launching Xcode, Android Studio, Simulator, or an emulator.

## Local Tooling

The default scripts assume the local Homebrew/Xcode paths prepared for this workspace:

- Xcode: `/Applications/Xcode.app/Contents/Developer`
- JDK 21: `/opt/homebrew/opt/openjdk@21`
- Android SDK: `/opt/homebrew/share/android-commandlinetools`

Override `DEVELOPER_DIR`, `JAVA_HOME`, `ANDROID_HOME`, or `ANDROID_SDK_ROOT` when using a different local setup.

Required local tools:

- Xcode with iOS Simulator support.
- CocoaPods for iOS dependency installation.
- JDK 21 for Android Gradle builds.
- Android SDK command-line tools with platform/build-tools 35.

## Cloudflare Access setup

This setup uses a named Cloudflare Tunnel, a hostname such as `oc.example.com`, and an Access service token. It supports HTTP requests, streamed chat updates, terminal WebSockets, Files media previews and prepared chat images in the native iOS and Android apps. HTML previews and inline Markdown video still require browser access without custom headers.

1. In **Zero Trust → Access controls → Service credentials → Service tokens**, create a service token and save its Client ID and Client Secret.
2. In **Access controls → Applications**, add a self-hosted application for `oc.example.com`, with no path restriction. Add a policy with **Action: Service Auth**, **Include: Service Token**, and select the token from step 1.
3. In the tunnel's published application routes, map `oc.example.com` to the OpenChamber server, for example `http://127.0.0.1:3000` when both run on the same machine. Use the server's actual listening port.
4. In the Access application's **Advanced settings → CORS settings**, configure Cloudflare to answer preflight requests:
   - Allowed origins: `capacitor://localhost` and `https://localhost`.
   - Allow credentials: enabled.
   - Allowed methods: `GET, POST, PUT, PATCH, DELETE, OPTIONS`.
   - **Bypass OPTIONS requests to origin**: off.
   - Allowed headers: all names in the following list.

   ```text
   Content-Type
   Authorization
   Accept
   X-Requested-With
   Cache-Control
   X-OpenCode-Directory
   X-OpenCode-Directory-Encoding
   Ngrok-Skip-Browser-Warning
   X-OpenChamber-Surface
   X-OpenChamber-Provider
   X-OpenChamber-Model
   X-OpenChamber-Part-Shells
   CF-Access-Client-Id
   CF-Access-Client-Secret
   ```

5. In the mobile app, select **Connect by address**, enter `https://oc.example.com`, and add `CF-Access-Client-Id` and `CF-Access-Client-Secret` under **Additional headers**. Enter their corresponding service-token values. Leave Client token empty for password sign-in, then enter the OpenChamber password when asked. Use the final HTTPS address. Requests with custom headers refuse redirects so proxy credentials cannot reach a different address.

The Service Auth policy still protects actual requests. Preflight requests contain header names but no service-token values, so Access must answer them before the app can send authenticated HTTP requests. Without this configuration, native sign-in can succeed while session loading and chat fail.

Alternatively, turn **Bypass OPTIONS requests to origin** on and let OpenChamber answer preflights: the server allows these headers, including both `CF-Access-Client-*` names, for the app's origins. Actual requests still need the service token and OpenChamber authentication.

To check the preflight without sending credentials:

```sh
curl -i -X OPTIONS https://oc.example.com/api/config/settings \
  -H 'Origin: capacitor://localhost' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Headers: authorization,cf-access-client-id,cf-access-client-secret'
```

Expect a successful response that allows the requested origin and headers. Repeat with `Origin: https://localhost` for Android. A GET to `/health` without service-token headers should still return `403` with this Service Auth policy. Then check streamed chat, terminal input/output and reconnect on the device.

See Cloudflare's [service-token documentation](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) and [preflight response configuration](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/cors/#configure-response-to-preflight-requests).

## Troubleshooting

- If `xcodebuild` reports that the active developer directory is Command Line Tools, keep using the provided scripts or set `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.
- If Android builds fail with `Unable to locate a Java Runtime` or `source release: 21`, install/use JDK 21 and set `JAVA_HOME` accordingly.
- If Android SDK packages are missing, install `platform-tools`, `platforms;android-35`, and `build-tools;35.0.0`, then accept SDK licenses.
- If CocoaPods cannot find Capacitor pods after reinstalling dependencies, run `bun install` from the workspace root, then rerun `bun run sync`.
- If connecting to a remote OpenChamber server fails from the app while `/health` works in curl, check that the server build includes the packaged-client CORS allowlist for `capacitor://localhost` and local dev origins.
- Header-protected proxies must answer CORS preflight requests for `capacitor://localhost` on iOS and `https://localhost` on Android. See [Cloudflare Access setup](#cloudflare-access-setup) for the tested configuration. Native WebSockets reject redirects; enter the final server address in the app.
- If `serve-sim` preview says the stream is not producing frames, check the raw MJPEG stream before assuming the simulator stopped. In prior testing the raw stream worked while the browser preview UI stayed stale.

## Generated Assets

Launcher icons (Android adaptive, legacy, round and themed layers, `assets/icon-*.png`), the Android notification icon and the iOS Control Center symbol are written by `bun run brand:generate` from the workspace root (`scripts/brand`). The iOS app icon is the desktop's `AppIcon.icon`. Launch splash images are still Capacitor's placeholders.
