---
name: desktop-shell
description: Use when changing Electron main/preload code, desktop IPC, native windows, menus, dialogs, notifications, updater behavior, deep links, SSH or tunnels, child processes, packaged startup, or Windows process spawning, and when driving or inspecting the desktop window (dev or installed) over CDP, or reading a user's desktop crash dump or log.
---

# Desktop Shell

## Required Context

Trace the affected part of main, preload, renderer or server. `packages/electron/README.md` covers packaging and IPC. For renderer capabilities, runtime URLs, auth or bridges see [runtime APIs](../openchamber-change-discipline/references/ui-api-decoupling.md). For platform differences see [Name The Surfaces Before Editing](../openchamber-change-discipline/references/ui-api-decoupling.md#name-the-surfaces-before-editing). A shutdown sequence can run everywhere with one platform-specific guard.

## Runtime Boundary

- Electron runs `@openchamber/web` as its own long-lived process started through `packages/electron/server-service/` in packaged builds, or in the main process in development and the AppImage (`OPENCHAMBER_DESKTOP_SERVICE=1`/`0` overrides; the contract is in that folder's `DOCUMENTATION.md`). Route launches through the existing lifecycle so two servers cannot compete for a profile. Main talks to the separate server only over its control channel and HTTP, never through shared module state.
- Keep renderer contracts and domain logic in `packages/ui`, server behavior in `packages/web`, and Electron focused on inherently native behavior: windows, menus, dialogs, notifications, updater, deep links, runtime host switching, privileged IPC, SSH, and tunnel lifecycle.
- Electron is the desktop release target.

## IPC And Security

For native capabilities follow *IPC Pattern* in `packages/electron/README.md`. Enforce access in main because a renderer can send IPC directly. Shared UI code imports nothing from Electron.

Expose the narrowest payload and never expose filesystem, shell, tokens, or host secrets to remote pages.

Remote runtime pages must not gain local desktop privileges. Treat deep links, host imports, stored credentials, and runtime switching as trust-boundary operations that require explicit in-app confirmation before they change anything.

## Windows Background Processes

Non-user-visible child processes open no console window on Windows.

- Spawn the target executable directly with `windowsHide: true`.
- Use `stdio: 'ignore'` for detached/background helpers and call `unref()` when they must outlive Electron.
- Avoid `cmd.exe /c`, batch shims, `taskkill`, `ping` delays, and pipelines that create console grandchildren. `windowsHide` reliably controls only the directly spawned process.
- For delayed work that must survive app exit, spawn one first-level hidden helper, such as `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ...`; perform delay and work inside that process with cmdlets.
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

For real installer and quit tests see `openchamber-change-discipline`'s `references/updater-testing.md`.

Only the packaged renderer (`openchamber-ui://app`) is cross-origin and attaches the client bearer (`Authorization: Bearer oc_client_…`). Dev web and dev Electron run same-origin without it.

For a separate packaged window on macOS, use a fresh home, server data directory and Electron profile. Choose free loopback ports for CDP and the optional main-process inspector. This example runs the server in process to avoid sharing the installed service:

```sh
launch_test_app() {
  root=$(mktemp -d) || return 1
  mkdir "$root/profile" "$root/data" || return 1
  (
  cd "$root" || exit 1
  exec env -i PATH="$PATH" HOME="$root" TMPDIR="$root" \
    OPENCHAMBER_DESKTOP_USER_DATA_DIR="$root/profile" OPENCHAMBER_DATA_DIR="$root/data" \
    OPENCHAMBER_DESKTOP_SERVICE=0 \
    /Applications/OpenChamber.app/Contents/MacOS/OpenChamber \
    --remote-debugging-port=9339 --inspect=127.0.0.1:9229
  ) &
  pid=$!
}
launch_test_app
```

Match both listeners to `$pid` with `lsof -nP -a -p "$pid" -iTCP -sTCP:LISTEN` before attaching. The app picks a free server port and records `desktopLocalPort` in `$root/data/settings.json`. Logs go to `$root/profile/logs`. Quit that instance and remove its temporary directory after use. For service lifecycle or separate-process measurements, use the default service in a disposable OS account.

Restarting the ordinary app interrupts active sessions. For an agreed restart after quit, `/Applications/OpenChamber.app/Contents/MacOS/OpenChamber --remote-debugging-port=9222` uses the regular `~/.config/openchamber/settings.json` and `~/Library/Logs/OpenChamber/main.log`. On either launch, connect to the page's `webSocketDebuggerUrl` from `http://127.0.0.1:<cdp-port>/json/list`. Browser-level `connectOverCDP` times out.

Dev windows share the `OpenChamber Dev` single-instance lock by default. `OPENCHAMBER_DESKTOP_USER_DATA_DIR` separates the window profiles and locks. The HMR server still shares settings through `OPENCHAMBER_DATA_DIR`, which defaults to `~/.config/openchamber-dev`.

For an isolated dev window, use the [clean environment and scratch OpenCode directories](../openchamber-change-discipline/references/live-dev-instance.md#isolate). Set `D` to a fresh temporary directory and `cdp` to a free loopback port. In that clean shell, launch from the checkout:

```sh
HOME="$D/home" XDG_CONFIG_HOME="$D/xdg" XDG_DATA_HOME="$D/data" \
  XDG_CACHE_HOME="$D/cache" XDG_STATE_HOME="$D/state" BUN_INSTALL_CACHE_DIR="$D/cache" \
  OPENCHAMBER_DESKTOP_USER_DATA_DIR="$D/profile" OPENCHAMBER_DATA_DIR="$D/oc" \
  OPENCHAMBER_ELECTRON_REMOTE_DEBUGGING_PORT="$cdp" bun run electron:dev
```

The dev script drops a plain `--remote-debugging-port` argument. Packaged builds ignore the dev variable. Check that the CDP listener belongs to your Electron process and that the server uses `$D/oc` before writing settings. Stop your `node ./packages/electron/scripts/electron-dev.mjs` by PID and remove `D` after shutdown. The `bash -c` wrapper does not forward the signal.

`Runtime.evaluate` reads page and React state. `Input.dispatchMouseEvent` and `Input.dispatchKeyEvent` exercise Chromium's hit-testing and focus. A scripted `element.click()` skips both.

Test the affected Electron path. Compare HMR and bundled UI when startup, preload, routing or packaging crosses their different launch paths. For Windows background spawning, inspect the process tree and watch for console flashes. Command success can hide a visible grandchild.
