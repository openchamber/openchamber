---
name: desktop-shell
description: Use when changing Electron main/preload code, desktop IPC, native windows, menus, dialogs, notifications, updater behavior, deep links, SSH or tunnels, child processes, packaged startup, or Windows process spawning, and when driving or inspecting the desktop window (dev or installed) over CDP, or reading a user's desktop crash dump or log.
---

# Desktop Shell

## Required Context

Read `packages/electron/README.md` and nearby `packages/electron` code before editing. Context gathering is complete when each changed behavior is assigned to main, preload, renderer/shared UI, or web/runtime ownership.

Load `ui-api-decoupling` when a native change adds or alters a renderer-facing capability, `RuntimeAPIs`, runtime auth/URL behavior, or shared bridge contract. This skill owns the Electron privilege boundary; `ui-api-decoupling` owns the shared UI/runtime contract.

Before editing behavior a user can reach, write the surface list from `ui-api-decoupling`, *Name The Surfaces Before Editing*: one line per runtime, including the ones this change appears to leave alone. A native-looking change is the usual place this gets skipped: a shutdown order, an updater handoff, or a window lifecycle reads as desktop-only while the sequence around it is shared, and the platform guard that is correct on its own becomes a trap when the rest of the sequence does not account for it.

## Runtime Boundary

- Electron runs `@openchamber/web` as its own long-lived process started through `packages/electron/server-service/` in packaged builds, or in the main process in development and the AppImage (`OPENCHAMBER_DESKTOP_SERVICE=1`/`0` overrides; the contract is in that folder's `DOCUMENTATION.md`). Do not add another server process or a third way to start one. Main talks to the separate server only over its control channel and HTTP, never through shared module state.
- Keep renderer contracts and domain logic in `packages/ui`, server behavior in `packages/web`, and Electron focused on inherently native behavior: windows, menus, dialogs, notifications, updater, deep links, runtime host switching, privileged IPC, SSH, and tunnel lifecycle.
- Electron is the desktop release target.

## IPC And Security

Add a native capability the way `packages/electron/README.md`, *IPC Pattern*, orders it; the gate lives in main, never in the renderer. Shared UI code imports nothing from Electron.

Expose the narrowest payload and never expose filesystem, shell, tokens, or host secrets to remote pages.

Remote runtime pages must not gain local desktop privileges. Treat deep links, host imports, stored credentials, and runtime switching as trust-boundary operations that require explicit in-app confirmation before they change anything.

## Windows Background Processes

Non-user-visible child processes open no console window on Windows.

- Spawn the target executable directly with `windowsHide: true`.
- Use `stdio: 'ignore'` for detached/background helpers and call `unref()` when they must outlive Electron.
- Avoid `cmd.exe /c`, batch shims, `taskkill`, `ping` delays, and pipelines that create console grandchildren. `windowsHide` reliably controls only the directly spawned process.
- Never start PowerShell with `detached: true`: it starts PowerShell without a console (`DETACHED_PROCESS`), and PowerShell exits at once without running its command. For work that must survive app exit, start the app's own executable detached with `ELECTRON_RUN_AS_NODE=1`, which needs no console, and let it start PowerShell with `windowsHide: true` and wait for it (`opencode-killer.mjs`).
- Omit hidden-process behavior only for intentionally user-visible terminals or applications.

## Packaging And Lifecycle

- Keep native/external modules configured according to `packages/electron/README.md` and `bundle-main.mjs`.
- Preserve startup, quit, updater, notification, and deep-link behavior across development and packaged builds.
- Ensure cleanup tolerates partial startup and repeated shutdown signals.
- Every quit path goes through `prepareForQuit()` (`main.mjs`), which flushes renderer storage before `app.exit()`: that exit skips the pages' unload handlers, and unwritten localStorage would be lost.
- Do not infer readiness from stdout when an in-process callback or returned server handle exists.

## Webview Compositing

`webContents.capturePage()` on a `<webview>` guest fails with `UnknownVizError` when Chromium stops compositing it: `visibility: hidden`, clipped to zero by an ancestor (`width: 0` plus overflow clip), or placed outside the window. It captures at `opacity: 0` (an ancestor's counts too) or inside the window behind an opaque layer. The browser panel's screenshot action relies on this (`revealStage` in `BrowserPane.tsx`). Real input sent over the guest's debugger (`Input.dispatchMouseEvent`) has the same need and one more: a hidden guest takes none and the call hangs, and `pointer-events: none` on the view or any ancestor sends a press meant for a cross-origin iframe to the page around it, so for input the stage takes pointer events and sits under the app's content (`z-index: -1`). Inactive browser tabs still hide with `invisible` (`ContextSurfacePanes.tsx`); Electron can leave a macOS webview permanently blank after that, and the remedy, if a tab is ever reported blank after switching, is to park inactive guests offscreen with `visibility: visible` instead. Extension panes (sandboxed cross-origin iframes) already hit this: `display: none` flashed a blank frame on every switch back and `invisible` left a frame mounted while the window was minimized blank for good, so they hide at `opacity: 0` with `inert` (`components/layout/guestPaneVisibility.ts`).

## Reading A User's Crash Report

`entry.mjs` starts a local `crashReporter` that only writes minidumps to disk. On Windows a user finds them in `%APPDATA%\OpenChamber\Crashpad\reports\*.dmp`, and the log in `%APPDATA%\OpenChamber\logs\main.log` (plus `main.old.log`). Builds before `8dc5956178` write no dumps. A dump holds process memory, so it stays out of the repository, issues and public channels.

Read a dump on the maintainer's Mac with `minidump-stackwalk` (rust-minidump, installed through `cargo install --locked minidump-stackwalk`). Without symbols it already shows the exception code and the module that crashed. For a full stack pass the Electron and Microsoft symbol servers: `minidump-stackwalk --symbols-url https://symbols.electronjs.org --symbols-url https://msdl.microsoft.com/download/symbols <file.dmp>`. The Electron version is in the dump's module list.

## Validation

Before judging any change to the update or quit/install sequence, read `openchamber-change-discipline`'s `references/updater-testing.md`.

Auth and header bugs reproduce only in the installed app: only the packaged renderer (`openchamber-ui://app`) is cross-origin and attaches the client bearer (`Authorization: Bearer oc_client_…`); dev web and dev Electron run same-origin without it. To inspect the installed app, quit it and relaunch `/Applications/OpenChamber.app/Contents/MacOS/OpenChamber --remote-debugging-port=9222`, then talk CDP over the page's own `webSocketDebuggerUrl` from `http://127.0.0.1:9222/json/list` (a browser-level `connectOverCDP` times out). Its server answers on `desktopLocalPort` from `~/.config/openchamber/settings.json`; logs are in `~/Library/Logs/OpenChamber/main.log`.

To test the dev window the same way, start it with `OPENCHAMBER_ELECTRON_REMOTE_DEBUGGING_PORT=9222 bun run electron:dev` (Electron drops a plain `--remote-debugging-port` passed through the dev script; packaged builds ignore the variable) and use the same CDP route. Every dev window shares the `OpenChamber Dev` profile and its single-instance lock, so a second one exits at once while another is open; give yours its own with `OPENCHAMBER_DESKTOP_USER_DATA_DIR="$(mktemp -d)"` and remove that folder when you stop it. Stop the window by the pid of `node ./packages/electron/scripts/electron-dev.mjs`: the `bash -c` that `bun run` wraps it in does not pass the signal on. `Runtime.evaluate` reads page and React state, and `Input.dispatchMouseEvent`/`Input.dispatchKeyEvent` go through Chromium's real input pipeline, so they exercise hit-testing and focus the way a user's click does; a scripted `element.click()` skips both.

Run focused Electron tests and package checks. For startup, preload, routing, or packaging changes, completion requires both HMR development and bundled UI validation. For Windows process work, completion requires inspection of the complete process tree with no console flash; command success alone is insufficient.
