---
name: serve-sim
description: Use when working with the OpenChamber iOS Simulator app without opening Xcode - boot/install/launch the Capacitor iOS app, start a browser stream, tap/type/gesture/rotate, inspect accessibility, or hand a simulator URL to the user.
---

# serve-sim

On macOS with Node 18+ and Xcode, set `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` if `xcode-select` points at CommandLineTools. Confirm `xcrun simctl` can boot the target.

## Scripted Workflow

Use the scripts you need from the repository root. Reuse an installed build if it includes the behavior under test.

1. Build the simulator app:
   ```sh
   bun run mobile:build:ios:simulator
   ```

   The script runs `pod install` twice and can change `packages/mobile/ios/App/Podfile.lock`. In a disposable clean worktree the changes can go with the tree. In a shared or persistent checkout, a private snapshot before building preserves existing edits: `snap=$(mktemp) && cp packages/mobile/ios/App/Podfile.lock "$snap"`. Undo only incidental changes from your build. If anyone edited the file meanwhile, reconcile the differences by hand. Restoring the whole file from Git or the snapshot would overwrite their work. Remove the snapshot when done.

   The build also runs the web build, which leaves `packages/web/build`, `packages/web/dist` and `packages/mobile/dist` behind. With `packages/web/build` present, the dead-code step of `bun run check:changed` runs out of memory (`dead-code` ends with SIGABRT). After installation remove disposable outputs you created before running dead-code checks. Isolate the build if those paths are already in use.

2. Identify your device with `xcrun simctl list devices available`. For parallel runs, set `udid` to your simulator's UDID and `app` to the absolute path of your built `App.app`. `getBuiltAppPath` in `packages/mobile/scripts/ios-sim.mjs` resolves it from Xcode's `TARGET_BUILD_DIR`. `bootstatus -b` boots the target if needed:
   ```sh
   xcrun simctl bootstatus "$udid" -b &&
     xcrun simctl install "$udid" "$app" &&
     xcrun simctl launch "$udid" com.openchamber.app
   ```

   When yours is the sole booted device or the unique default with none booted, the shortcut is:
   ```sh
   bun run mobile:sim:run
   ```
   It reuses a simulator that is already booted; only when none is booted does it boot the one named `iPhone 17 Pro` (`packages/mobile/scripts/ios-sim.mjs`), which then has to exist. A fresh Xcode has no runtime and no devices. `xcrun simctl list runtimes` shows the installed runtimes; when none is there, `xcodebuild -downloadPlatform iOS` installs the one the selected Xcode ships with, and the list shows its identifier. Create the device with that identifier: `xcrun simctl create "iPhone 17 Pro" com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro <runtime identifier>`.

3. For browser access in parallel runs, use `bunx serve-sim --detach -q "$udid"` from `packages/mobile`. Without a target the stream can include every booted device. Pass `-d "$udid"` to input commands. For a single booted device of your own, start the detached stream from the repository root:
   ```sh
   bun run mobile:sim:serve
   ```
   For a handoff send the returned JSON `url` because the port can vary. Keep that stream running for the recipient.

4. Stop your temporary stream with `bunx serve-sim -k "$udid"` from `packages/mobile`. Use the shared cleanup command only if it cannot stop another session's stream:
   ```sh
   bun run mobile:sim:kill
   ```

Verify the requested interaction on the intended simulator.

## Manual Controls

- Tap normalized coordinates: `bunx serve-sim tap 0.5 0.5`
- Type focused text: `bunx serve-sim type "hello"`
- Hardware home: `bunx serve-sim button home`
- Rotate: `bunx serve-sim rotate portrait`
- List streams: `bunx serve-sim --list -q`
- Accessibility tree: `curl <stream-origin>/ax` using the returned port

Run direct CLI commands from `packages/mobile`. `serve-sim` is installed in that package and is absent from the root `node_modules/.bin`.

Coordinates are normalized `0..1`, not pixels. Prefer `tap` for simple taps; do not emulate taps using separate `gesture` begin/end commands because that can register as long press.

If accessibility misses a target, locate it on the live display or through WebView geometry. A fresh accessibility snapshot after the transition can identify the target.

## Pairing and Notifications

- Use a disposable test server for pairing. Keep its connection link out of logs, shell arguments and screenshots. From the welcome screen use the link from the server's add-device dialog (`openchamber://connect?v=2&p=…`), open Connect by address and type it into Server URL through the simulator UI. The app redeems it as soon as it parses, so a compact `v=3` QR link can redeem a cut-off address halfway through typing. `xcrun simctl openurl` with this link opens the app and pairs nothing. Account links are a different kind, see *Testing on the simulator* in `packages/mobile/DOCUMENTATION.md`.
- A link whose addresses are all plain `http`, with no relay candidate, pairs for the home network only. The server sends that device no push, so an app with no account and no other saved connection never asks for notification permission, and `xcrun simctl push` is refused until it is granted.
- To open a notification once the permission is granted, tap its live banner: `xcrun simctl push <udid> com.openchamber.app <payload.json>`, wait about 5 s for the banner, then `bunx serve-sim tap -d <udid> 0.5 0.125`.

## iPhone Duo (foldable)

- Runtime: the Duo-specific one (`xcodebuild -downloadPlatform iOS -buildVersion 27.2` gives `SimRuntime.iOS-27-2-iPhone19-4`). On the generic iOS 27.1 runtime AccessibilityUIServer crash-loops at launch and macOS shows endless crash dialogs.
- Xcode 27 has no Simulator.app; `DeviceHub.app` in `Xcode.app/Contents/Applications` replaces it.
- `bunx serve-sim fold <0..180>` sets the hinge; the stream shows the inner display. `simctl io <udid> screenshot --display=1` shoots the outer screen, `--display=3` the inner.
- `tap` and `type` reach the app only when folded. Unfolded, no touches arrive, so drive the WebView through lldb: attach to the app pid, `expr -l objc -- @import WebKit`, take the WKWebView at `[[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow] rootViewController] view]`, `evaluateJavaScript` a script that writes its result into `document.title`, then `po [webView title]`. The same route works on every simulator. `evaluateJavaScript` runs as a user gesture, so to see how an API behaves without a tap (`navigator.wakeLock` is refused then), make the call 12 seconds later from a timer.
- Geometry: safe-area insets top 0, right 84 (the status bar column), bottom 34; window 466×678 folded, 951×669 unfolded, which is the tablet layout (short side ≥ 600).
