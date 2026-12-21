---
name: serve-sim
description: Use when working with the OpenChamber iOS Simulator app without opening Xcode - boot/install/launch the Capacitor iOS app, start a browser stream, tap/type/gesture/rotate, inspect accessibility, or hand a simulator URL to the user.
---

# serve-sim

## Scripted Workflow

Run the discrete scripts from the repository root:

1. Build the simulator app:
   ```sh
   bun run mobile:build:ios:simulator
   ```

   The script runs `pod install` twice and can re-resolve pods, which changes `packages/mobile/ios/App/Podfile.lock` (GoogleUtilities 8.1.4 → 8.1.5 once). Unless the change is about pods, copy the lockfile to a snapshot of its own before building (`snap=$(mktemp) && cp packages/mobile/ios/App/Podfile.lock "$snap"`; a fixed path would collide with another worktree's build), and afterwards, if the build changed the file, copy `"$snap"` back, then delete `"$snap"`. Never `git checkout` or `git restore` the file: it may hold another session's or the maintainer's uncommitted edits, and the snapshot keeps them.

   The build also runs the web build, which leaves `packages/web/build`, `packages/web/dist` and `packages/mobile/dist` behind. With `packages/web/build` present, the dead-code step of `bun run check:changed` runs out of memory (`dead-code` ends with SIGABRT). Once the app is installed on the simulator, delete those three folders before running the checks.

2. Boot if needed, install, and launch:
   ```sh
   bun run mobile:sim:run
   ```
   It reuses a simulator that is already booted; only when none is booted does it boot the one named `iPhone 17 Pro` (`packages/mobile/scripts/ios-sim.mjs`), which then has to exist. A fresh Xcode has no runtime and no devices. `xcrun simctl list runtimes` shows the installed runtimes; when none is there, `xcodebuild -downloadPlatform iOS` installs the one the selected Xcode ships with, and the list shows its identifier. Create the device with that identifier: `xcrun simctl create "iPhone 17 Pro" com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro <runtime identifier>`.

3. Start the detached browser stream:
   ```sh
   bun run mobile:sim:serve
   ```
   Surface the returned JSON `url`; it is the only authoritative stream address.

4. Stop helpers when finished unless the user asks to keep them running:
   ```sh
   bun run mobile:sim:kill
   ```

Completion means the app launched, the returned stream URL was surfaced, and requested interactions were verified.

## Manual Controls

- Tap normalized coordinates: `bunx serve-sim tap 0.5 0.5`
- Type focused text: `bunx serve-sim type "hello"`
- Hardware home: `bunx serve-sim button home`
- Rotate: `bunx serve-sim rotate portrait`
- List streams: `bunx serve-sim --list -q`
- Accessibility tree: `curl http://localhost:3100/ax`

Run direct CLI commands from `packages/mobile`. `serve-sim` is installed in that package and is absent from the root `node_modules/.bin`.

Coordinates are normalized `0..1`, not pixels. Prefer `tap` for simple taps; do not emulate taps using separate `gesture` begin/end commands because that can register as long press.

If accessibility lookup cannot identify a target, report the missing target instead of guessing coordinates.

## Pairing and Notifications

- Pair with a server from the welcome screen: copy the link from the server's add-device dialog (`openchamber://connect?v=2&p=…`), open Connect by address and type it into Server URL (`bunx serve-sim type -d <udid> "<link>"`). The app redeems it as soon as it parses, so a compact `v=3` QR link can redeem a cut-off address halfway through typing. `xcrun simctl openurl` with this link opens the app and pairs nothing. Account links are a different kind, see *Testing on the simulator* in `packages/mobile/DOCUMENTATION.md`.
- A link whose addresses are all plain `http`, with no relay candidate, pairs for the home network only. The server sends that device no push, so an app with no account and no other saved connection never asks for notification permission, and `xcrun simctl push` is refused until it is granted.
- To open a notification once the permission is granted, tap its live banner: `xcrun simctl push <udid> com.openchamber.app <payload.json>`, wait about 5 s for the banner, then `bunx serve-sim tap -d <udid> 0.5 0.125`.

## iPhone Duo (foldable)

- Runtime: the Duo-specific one (`xcodebuild -downloadPlatform iOS -buildVersion 27.2` gives `SimRuntime.iOS-27-2-iPhone19-4`). On the generic iOS 27.1 runtime AccessibilityUIServer crash-loops at launch and macOS shows endless crash dialogs.
- Xcode 27 has no Simulator.app; `DeviceHub.app` in `Xcode.app/Contents/Applications` replaces it.
- `bunx serve-sim fold <0..180>` sets the hinge; the stream shows the inner display. `simctl io <udid> screenshot --display=1` shoots the outer screen, `--display=3` the inner.
- `tap` and `type` reach the app only when folded. Unfolded, no touches arrive, so drive the WebView through lldb: attach to the app pid, `expr -l objc -- @import WebKit`, take the WKWebView at `[[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow] rootViewController] view]`, `evaluateJavaScript` a script that writes its result into `document.title`, then `po [webView title]`. The same route works on every simulator. `evaluateJavaScript` runs as a user gesture, so to see how an API behaves without a tap (`navigator.wakeLock` is refused then), make the call 12 seconds later from a timer.
- Geometry: safe-area insets top 0, right 84 (the status bar column), bottom 34; window 466×678 folded, 951×669 unfolded, which is the tablet layout (short side ≥ 600).

## Preconditions

- macOS host.
- Xcode installed; use `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` if `xcode-select` points at CommandLineTools.
- Node 18+.
- At least one simulator can be booted with `xcrun simctl`.
