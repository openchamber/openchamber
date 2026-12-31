# OpenChamber Desktop

Electron desktop runtime for OpenChamber on macOS, Windows, and Linux.

This package owns the native shell: windows, menus, deep links, native notifications, auto-updates, host switching, SSH connections, tunnel helpers, and packaged desktop builds. The web UI and OpenChamber server logic still live in `packages/web` and shared React UI lives in `packages/ui`.

## How It Runs

Packaged builds run the OpenChamber web server as its own long-lived process, started by main from the app's own executable and reached over a per-profile control channel; it keeps working after the app quits unless the user turns that off. The AppImage and development builds run the server in the Electron main process instead. Its contract is in [server-service/DOCUMENTATION.md](server-service/DOCUMENTATION.md).

Either way the server is `startWebUiServer()` from `@openchamber/web/server/index.js`: the service process calls it, or `main.mjs` does when the server stays in main. The Electron window then loads the UI from the local server in development, or from packaged `resources/web-dist` assets in packaged builds.

Electron loads `entry.mjs`, not `main.mjs`. Electron holds `ready` until the
entry module's import graph has evaluated, and importing the server module
graph blocks the main thread for a few hundred milliseconds, so the entry
stays small: the configuration that must precede `ready`, the single-instance
lock, and the first window. On `ready` it creates the main window on the HTML
splash through `early-startup.mjs`, waits (bounded) until the splash is on
screen, and only then imports `main.mjs`, which adopts that window through
`takeEarlyWindow()` and attaches its listeners. With packaged UI the splash is
served as `openchamber-ui://app/__splash` by the same scheme handler as the
application, so the navigation to the application stays on one origin and
Chromium keeps the splash frame until the application has painted; a splash on
a `data:` URL is another origin and the process swap shows an empty frame. Deep links and second launches
that arrive before `main.mjs` is loaded are buffered by the entry and replayed
once startup has resolved. The frame colour, window state, splash markup and
window options live in `early-startup.mjs` so the early window and any later
main window are built from one definition; both bundles import that module at
runtime rather than inlining it, or the handoff would see two copies.
Window state is saved only while the main window is not minimized, so transient
minimized bounds cannot replace the last normal size or maximized state. A
maximized or fullscreen window saves the windowed size it had before, so
un-maximizing after a restart returns to that size instead of the work area.
State written by an older build while maximized or fullscreen holds only the
maximized work-area or fullscreen display size and no `boundsSource`, so startup
ignores that size once and opens the window at its default windowed size on the
same display, picked by the saved rectangle; the next save records the windowed
size again. On macOS Electron's `getNormalBounds()` keeps the frame from the
app's last own resize, so a user resize followed by the green button or a
title-bar zoom would report the older size; the windowed rectangle last read
from the window wins there. Quit waits for a geometry write already started,
including one from a window that has closed, before the process exits.

Linux startup enables Chromium's speech-dispatcher backend before `ready` for
Browser read-aloud. It uses the host's `libspeechd` and speech-dispatcher service
with an installed synthesis module, such as espeak-ng. The shell does not install
or manage those system services. Windows and macOS keep their native speech backends.

Login-shell environment discovery starts as soon as `main.mjs` runs and
proceeds asynchronously, so shell startup files run while the window comes up.
Startup callers share one probe and await its result before reading
shell-provided server flags or importing the backend. The probe tries
interactive login, then login-only on failure, with a five-second timeout per
attempt; a background job started by a startup file keeps running and does not
hold the probe. Text that shell startup files print to stdout before the environment
is discarded, so a banner never fuses with the first variable. Failure
preserves the inherited process environment. Confirmed quit cancels an
in-flight probe and waits for its process to exit.

Packaged builds turn on Node's on-disk V8 code cache in `entry.mjs`, under
`<userData>/v8-compile-cache`, so later launches compile `main.mjs` and the
server's module graph from cached bytecode (`compile-cache.mjs`). The entry's
own static imports compile before it runs and stay outside the cache.
Development and AppImage launches skip it (an AppImage mounts at a new path
every launch, and entries are keyed by path). `NODE_COMPILE_CACHE` is kept out
of the environment, so OpenCode, terminals and git hooks never write into the
app profile. Five seconds after startup main flushes the cache and removes the
subdirectories of other Node versions left by an Electron upgrade. Removal is
confined to `<userData>/v8-compile-cache`, a root computed from userData and
never from the directory Node reports; when Node's active directory is not a
direct child of that root, nothing is removed.

On a plain local launch with packaged UI (no `OPENCHAMBER_SERVER_URL`, no
remote or SSH default instance, local server not skipped) main navigates the
splash to the application at once, before the login-shell probe and before the
local server is imported. The document ends with a parser-blocking
`<script src="/__runtime-config.js">`, held until main has the runtime values
(`packaged-runtime-config.mjs`). Main predicts them instead of waiting for the
server (`local-runtime-preflight.mjs`): the port the server will take (the
stored port if free, else the default), the boot outcome, and the window's
local client token, which main issues itself. It releases the script with
those values, so the application runs and paints its cached state while the
server starts. Until `activateMainWindow` has the resolved runtime, a
`webRequest` hold keeps every request to the predicted origin pending, so the
application sees a slow server, not a refused connection. When the server
took the predicted address the hold lets the requests through, even when the
window reloads for another reason (a different boot outcome). When it did not
(the port was taken in between, the server was skipped), the hold cancels them
and keeps cancelling every later request to that origin until the reload has
replaced the document, so the token never reaches whatever answers there, not
even from the old document; then the hold comes off, and the address is free for
anything the user connects to later. When the resolved runtime differs from the
prediction at all, main reloads the window with the resolved values. The boot
outcome rides in the same answer only for the main window during startup, so
the application never waits for the copy the init script sets at `dom-ready`;
other windows and later loads keep getting it there. Module scripts run only after parsing ends, so no application code runs
before the values are set.

Main serves every packaged document and chunk through the `openchamber-ui:`
protocol, so while it evaluates the server's module graph (about 250 ms) the
window waits for each chunk. On that plain local launch main therefore imports
the server only once the window reports its first content: the restored
session's cached transcript has been put on screen, or there was none to put
(`__OPENCHAMBER_STARTUP_CONTENT_READY__`, sent once from
`seedTranscriptFromCache`). A window that restores no session sends nothing, so
the import starts 400 ms after the document loads, and never later than 1.5 s
into the wait. The window's requests to the server wait in the hold meanwhile,
so live data arrives about as much later as the transcript arrives sooner. The
web build also preloads the transcript renderer's static imports on that scheme
(`vite-preload-app-graph.ts`), so the transcript does not fetch them one lazy
chunk after another.
The entry loads the application with a dynamic import, which the document's
own preload list does not follow, so the web build adds the application's
chunks to a preload list that applies on this scheme only
(`packages/web/vite-preload-app-graph.ts`): they are fetched during the wait
instead of after it.
Remote, SSH, environment-target, HMR and background launches keep the previous
order: resolve, then navigate, with the splash reporting the connection attempt.

Packaged documents and that script hold no runtime values. They ask for them
through the preload bridge, and main answers only the top frame of a window on
the packaged origin. The scheme answers every frame in the session, including
sandboxed ones, and a request to it carries nothing that says who is asking, so
main decides by the IPC sender's frame.

The main window is created before startup resolves, so its preload has no
request headers and leaves the headers global unset: a global the preload
exposes is read-only, and an exposed empty set would keep the document from
receiving the headers of a remote startup host. Main answers with the asking
window's own headers, so a window opened for another host never receives the
main window's.

A window can switch to another server in place, without a new document. A later
reload (an instance update ends with one) then boots on the server the renderer
last reported, not the one the window was created for
(`bootRuntimeForWindow` in `background-window-close.mjs`). The globals the
preload exposes keep the headers of the server the window was created for, so
the renderer takes its credentials only from main's answer and never falls back
to them. A window of a paired host has no address until its relay is up. Until
then main answers with the local server, not the one the app started on, because
the renderer already sends that host's credentials to the address it gets.

A launch runs one startup. The tray, a second launch, a deep link, a shortcut or
macOS `activate` can ask for a window while that startup still runs, and
`openMainWindow` then waits for it. Resolving next to it would call `main()` of
the server module a second time in the same process: depending on the timing,
that run fails to listen on the port, replaces the first run's listener handle
so the managed OpenCode cannot start, or binds a second port, and the failure
can reject the startup itself and exit the app. A background launch without a
local server still probes its remote again when the window opens, because
reachability from login time says little about later.

`bun run profile:startup` measures a packaged build's launch in an isolated
profile; see `scripts/perf/DOCUMENTATION.md`.

Quit, relaunch, and update installation await the in-process server's `stop()`
before exiting Electron. This lets the backend release its terminals, managed
OpenCode process, and guest services. `server-shutdown.mjs` bounds the server
wait to 35 seconds, allowing the terminal runtime's 20-second grace plus the
remaining backend cleanup. It uses the detached OpenCode killer only if normal
shutdown fails or times out. An external OpenCode server remains externally
owned. Closing to the tray does not stop the backend.

Update installation bounds the full background-service shutdown, including SSH,
to 40 seconds. This outer deadline leaves the backend's 35-second wait intact;
its timer is cleared when shutdown finishes.

See [process ownership and the #3589 investigation](./process-lifecycle.md)
for the launch paths, controlled reproductions, and Windows validation limits.

Additional windows keep their own per-window runtime bootstrap instead of being overwritten by the main window. Child pages (extension iframes, the browser panel) never receive this runtime state.

The packaged UI protocol rejects relative `/api`, `/auth`, and `/health` requests with JSON `503`; runtime calls must use the per-window HTTP base and never fall back to the app shell.

Extension frames load from `/api/guest-files/<grant>/…`, or `/api/guests/<id>/…` on a server without grants; the desktop navigation guard treats both prefixes as the extension's own pages.

The HTML file preview runs in a sandboxed iframe without `allow-same-origin`, so it has an opaque origin like an extension frame. The desktop navigation guard lets the main app frame load `/api/fs/preview/<grant>/…` into an empty direct child, or reload a preview child with a new grant after the file is saved, and lets the preview follow its own links between pages of the same grant. A preview cannot reach another grant or any other route, and loaded extension frames and their children cannot navigate to a preview.

For a saved host, the guard treats both its `url` and its `apiUrl` as the app's own origin. When a relay host's LAN address changes, the candidate refresh in `packages/ui/src/lib/desktopRelayRestore.ts` rewrites only `apiUrl`, and the window then loads extension pages from that address.

PDF iframes also start with an opaque origin under the packaged UI protocol. The guard lets the main app frame load the HTTP `/api/fs/raw` route into an empty direct child, including under a host path prefix. This does not let loaded extensions, HTML previews, or nested frames navigate to raw files. Isolated-space raw routes are not part of this exception.

The preload bridge exposes desktop-only APIs to the web UI through `window.__OPENCHAMBER_DESKTOP__`. Privileged commands are checked in `main.mjs`, not only in the UI.

Confirmed chat application links and mail links clicked in chat use the local-page-gated
`desktop_open_external_url` command and the OS protocol handler. Preload exposes
`openExternal` only on local pages, so remote-served pages cannot reach it.
`external-url-policy.mjs` validates schemes again in main, with the same exclusions
as the shared UI classifier, and admits `mailto:` only with RFC 6068 compose headers.
Native opening failures do not fall back to a browser window for application or mail links.
Automatic popup and navigation fallbacks in main and Mini Chat windows
(`window-navigation-guards.mjs`) open only normalized `http:` and `https:` URLs
externally; every other scheme is refused without calling `shell.openExternal`.

Native menu actions reach the renderer as one DOM event per click. Main must not also send them over IPC: preload turns every IPC emit into a call to its bridge listeners and a DOM event, so the action would run again. Update-check notifications go over IPC only, for the same reason.

The Edit menu's Copy targets `webContents.getFocusedWebContents()`, including
browser guests and undocked DevTools. The additional app copy event goes only
to a matching app window's document, identified by exact `webContents` identity
among live BrowserWindows excluding browser-panel popups. Host presence cannot
identify app documents because DevTools can have no `hostWebContents`.

Native Copy link uses `context-menu-clipboard.mjs` to write URL text and bookmark
metadata together through Electron's `ClipboardItem` API. `electron-context-menu`
5.1.0 writes the same item but shows an error dialog when the write fails. Inside its `prepend` hook,
`defaultActions.copyLink()` returns the existing item, so replacing that item's
handler preserves menu order, visibility and live translations. Copy failures are
logged without clipboard data. `showFileUrlItems` keeps Copy Link on `file://`
links, which the library hides by default since 5.0.

Native Copy Image copies through `webContents.copyImageAt`, which hit-tests only
the window's main frame. An image in a sandboxed agent page or a cross-origin
extension pane sits in a frame that runs in another process, so for those frames
the same hook file replaces the item's handler and copies from the image's URL.
A base64 `data:` URL is decoded in main, and an `http(s)` URL is fetched through
the window's session without cookies. PNG and JPEG copy, up to 32 MiB, an area
of 8192 by 8192 pixels and 15 seconds. GIF, WebP, SVG, `<canvas>`, `blob:` URLs
and data URLs over 2 MiB cannot be copied from those frames; each is logged once
as a warning without the URL, and the clipboard stays as it was. Images in
frames that share the main frame's process keep the default copy.
`DOCUMENTATION.md`, *Why Copy Image in another process reads the image's URL in
main*, has the reasons.

Save Image As downloads through `electron-dl`, which since 5.0 resumes an
interrupted download whenever Chromium reports it resumable. A server that
answers the image with an error is asked again on every resume, thousands of
times a second, until the app quits. `download-interrupt.mjs` cancels a download
as soon as it is interrupted. With 4.x nothing resumed it either: the download
stayed interrupted.

Linux exposes a second clipboard, PRIMARY, that the web Clipboard API cannot
reach. The local-page preload bridge publishes `clipboard.selection` only on
Linux, with `readText` and `writeText` for terminal selection and middle-click
paste. Both commands stay out of `COMMANDS_SAFE_FOR_REMOTE`; remote pages never
receive the bridge.

`scripts/smoke-context-menu.mjs`, run with Electron on an isolated display and
clipboard, checks the real dependency's menu identity, translations, native
clipboard writes, Paste and Match Style (a formatted clipboard pasted as plain
text into a textarea and a contenteditable element) and Save Image As: a window
reloaded before the image arrives still saves it without a main-process error,
and an image server that answers
500 is asked once. For Copy Image it right-clicks images in the main frame, a
same-process frame, sandboxed frames and a cross-origin frame through the
window's debugger, because `sendInputEvent` reaches only the main frame. The
image reaches the clipboard at its own size. A GIF, a
`<canvas>`, a data URL over 2 MiB and an image over 8192 by 8192 pixels leave
the clipboard as it was and report their reason, and a remote image is requested
without a cookie. On Linux, run it inside a disposable container with its own Xvfb
display; it writes synthetic data to that display's clipboard and selection.
The fixture clicks the built menu item programmatically. A live right-click,
menu selection and paste in the app still need a separate interaction check.

From the repository root inside that disposable container:

```bash
xvfb-run -a packages/electron/node_modules/.bin/electron --no-sandbox packages/electron/scripts/smoke-context-menu.mjs
```

On a Wayland session, add `--ozone-platform=x11` after `--no-sandbox`. Without it
Electron picks Wayland and ignores the Xvfb display: the window opens on the real
session, the clipboard writes go there, and the sandboxed-frame cases can fail.

`scripts/smoke-packaged-speech.mjs` checks local speech in a built or installed
app: it speaks a sentence with Kokoro and transcribes it with Whisper tiny
through the app's own speech worker, downloading both models into the given
folder on first use. Run it with the packaged executable so the worker forks
the app's runtime; the optional last argument fails the run when the app runs
as another architecture, as an x64 build under Windows on ARM emulation would.
The desktop smoke workflow runs it on Windows x64 and on a Windows on ARM
runner.

```bash
ELECTRON_RUN_AS_NODE=1 /Applications/OpenChamber.app/Contents/MacOS/OpenChamber \
  packages/electron/scripts/smoke-packaged-speech.mjs /Applications/OpenChamber.app/Contents/Resources "$(mktemp -d)" arm64
```

The local diagnostics IPC combines the desktop log with the SSH manager's in-memory history. `main.mjs` classifies SSH messages in the native process before returning them; host names, stderr and other raw SSH output never cross to the renderer. Remote SSH files are not read.

A window whose renderer crashes is reloaded (`renderer-recovery.mjs`). A crash
counts as one in a row when it comes within two minutes of the previous one.
The first two in a row reload as they are. The third reloads once in a safe
start: preload asks main over sync IPC before any page script runs and exposes
`window.__OPENCHAMBER_SAFE_START__`. The shared UI then forgets expanded
folders, open files and open panels before the first render, saves that, and
says so in a toast. A fourth crash in a row leaves the window alone; View >
Reload is still there. A quiet spell of two minutes starts the count again.

### Why a safe start and not a fixed reload budget

Issue 4907: a restored expanded folder with 28,000 files crashed the window
about 25 seconds after every load. The earlier budget of three reloads per
minute never ran out at that pace, and every reload restored the same folder,
so the window crashed for hours. Counting crashes in a row stops any such
loop, and dropping the saved layout removes the trigger seen so far. Settings
and the open chat stay; a crash they cause still stops at the fourth crash.

The compatibility gate can reuse the embedded managed OpenCode preflight
through `desktop_managed_opencode_compatible`. Main matches the requested
API origin to the local backend and reads the lifecycle-owned preflight promise.
A pending check is shared; successful checks allow UI initialization before
server health becomes ready. Restart invalidates the result. This avoids a second
version process during startup.
External OpenCode, remote instances, HMR backends without an embedded handle,
and unavailable IPC retain the HTTP compatibility check. The renderer discards
IPC results if its endpoint changes while the read is pending.

## Main Files

| File | Purpose |
|------|---------|
| `entry.mjs` | What Electron loads: pre-`ready` configuration, single-instance lock, the first window, then a dynamic import of `main.mjs` |
| `compile-cache.mjs` | Node's V8 code cache for the packaged main process: enabling it under userData, keeping it out of child environments, flushing and pruning after startup |
| `packaged-runtime-config.mjs` | Runtime values for packaged application documents: the script that asks main for them, the check on the asking frame, and the blocking script and gate used while the first navigation runs ahead of the local server |
| `local-runtime-preflight.mjs` | What the first window gets before the local server starts: the predicted server port (shared with the server's own port choice), the local client token main issues, and the `webRequest` hold on the predicted origin that lets requests through or cancels them once the server's real address is known |
| `early-startup.mjs` | Settings and window-state reading, splash markup, main-window options, the early window handoff and buffered app events; shared by both bundles. Its window icon in an unpackaged Windows run is `dev-icon.ico`, the Windows icon behind construction tape (source `resources/icons/dev-icon-win.svg`), so the taskbar tells a dev copy apart; Linux keeps the usual icon, because GNOME takes the dock icon from the installed app's `.desktop` entry |
| `main.mjs` | Electron main process, app lifecycle, windows, menus, deep links, native IPC handlers, updates, local server startup |
| `electron-host-probe.mjs` | Chromium direct-host probes, identity checks, attempt deadlines, and response cleanup |
| `host-probe-policy.mjs` | Selector fast attempt and unreachable-only retry policy |
| `startup-url-selection.mjs` | Pure bundled/HMR startup probe and loopback connection-limit policy |
| `app-cache.mjs` | Help > Clear Cache: drops the HTTP cache only, keeps site storage (device settings, pinned sessions, login cookies), reloads windows |
| `session-link-gate.mjs` | Whether the main window's current document listens for session links: it does once it asks for its pending links, or after a fallback delay for a remote page that never asks. Until then links wait in the queue |
| `pairing-deep-link.mjs` | Validates an `openchamber://connect` pairing link for the confirmation prompt. A link with request headers is checked by the renderer's own rules (`packages/ui/src/lib/pairingHeaders.ts`), so the prompt names exactly the origin and headers that will be installed, values masked, in the app's language. After the user confirms, the main window's renderer redeems it (`desktop_take_pending_host_actions`) with the same code as Import Link, so relay-only links pair over the E2EE tunnel. `openchamber://host/<id>` for a host with a relay leg goes through the same queue |
| `remote-page-policy.mjs` | What remote-safe IPC accepts from and returns to another server's page: the commands remote pages may invoke, splash colour parsing, tray locale codes, host list without credentials |
| `file-download-sink.mjs` | Local-page streaming save sink for desktop file downloads: `dialog.showSaveDialog`, backpressured sibling `.part` writes, atomic commit, and navigation/quit cleanup |
| `shell-environment.mjs` | Asynchronous login-shell environment discovery and shared one-shot probe |
| `windows-app-discovery.mjs` | Windows "Open in": which apps are installed, their icons, and launch candidates. Every `where.exe` and PowerShell lookup is awaited, because a synchronous spawn per candidate froze the window for the whole scan |
| `linux-app-discovery.mjs` | Linux "Open in": installed FreeDesktop entries, their icons, launch candidates and the chain that runs them. The generic "Terminal" id tries `xdg-terminal-exec` first with `--dir=<path>`, the only spelling the reference implementation parses. The binary runs only after its file, or the file a packaged launcher forwards to, shows support for `--dir=`, and `--print-id` runs bounded only where that file lists it, because older versions ignore that flag and `--help` and open a terminal. Explicit apps reach it only after their own entry fails. Every terminal candidate starts in the project directory; entries get it as an argument through `%f`/`%F` or a known working-directory option. A single-instance terminal without either opens in its own directory. A candidate that exits non-zero within 1 second counts as failed and the chain moves on (#6092). Antigravity and Antigravity IDE match by exact desktop id first and exact name second, because one name contains the other and substring matching opened the wrong app (#8951) |
| `preload.cjs` | Safe bridge from the rendered UI to Electron IPC |
| `remote-hosts-policy.mjs` | The policy's `remoteMachines` for the desktop's own windows: while it is off, main opens no window, probe, login, update or SSH tunnel to a saved machine, reads the saved default as this computer without rewriting it, shows the policy instead of the connect prompt, and returns every window that reaches another machine (in the page too, reported through its runtime key) to this computer. The policy is watched, so turning it off mid-session sends open windows home and stops SSH tunnels. `OPENCHAMBER_SERVER_URL` at another machine is refused the same way: the app opens on its own server and says why once, and without a local server it shows the policy and quits; an address of this computer stays allowed |
| `ssh-manager.mjs` | SSH host import, connection lifecycle, tunnel/port forwarding helpers |
| `startup-ssh.mjs` | Opening the default SSH instance's tunnel during startup, bounded, with teardown so a failed attempt boots Local (`sshStartupFallbackHostId` in the boot outcome) |
| `dev-dock-identity.mjs` | Unpackaged macOS runs only: the dev icon, the app icon behind construction tape, in the Dock and the issue or PR number from the checked-out branch on its badge, so copies from several worktrees can be told apart. On a numbered branch the number keeps the badge over the unread-chats count; without a number the count works as in the packaged app |
| `dev-window-tape.mjs` | Unpackaged runs only, every platform: a 5px strip of the same construction tape along the top edge of the main and mini chat windows, so a dev window can be told apart on screen. It ignores the pointer, so clicks and window dragging pass through |
| `scripts/electron-dev.mjs` | Desktop dev launcher with Vite HMR support |
| `scripts/ensure-electron.mjs` | Verifies the installed Electron binary is complete and repairs it via the postinstall under Bun |
| `scripts/build-web-assets.mjs` | Builds `packages/web` and stages UI assets into `resources/web-dist` |
| `opencode-server/` | The OpenCode server the app ships, built from OpenCode's npm packages; see its `DOCUMENTATION.md` |
| `scripts/prepare-opencode-server.mjs` | Bundles the pinned OpenCode server and stages it, with the target's native files, into `resources/opencode-server` |
| `scripts/verify-opencode-server.mjs` | Checks the staged (`--staged`) or packaged (`--packaged`) OpenCode server: version, target natives, `--version` |
| `scripts/windows-executable.mjs` | Reads the CPU architecture of a Windows executable from its PE header |
| `scripts/bundle-main.mjs` | Bundles Electron main code into `dist-bundle/{entry,main,early-startup,linux-window-blur-start}.mjs` for packaging |
| `scripts/rebuild-native.mjs` | Rebuilds native modules against the Electron runtime |
| `scripts/package.mjs` | Runs `electron-builder`, with unsigned Windows builds when signing env is missing. With `OPENCHAMBER_DESKTOP_CHANNEL=canary` it passes the configuration from `scripts/canary-build-config.mjs`, which swaps in the Canary icons |
| `scripts/windows-signpath.mjs` | Two-pass Windows build for SignPath signing, and the electron-builder sign hook it uses (see *Windows signing through SignPath*) |
| `resources/` | Packaged web assets, icons, macOS entitlements, and the NSIS include for the Windows installer. Every file in `resources/icons` is written by `bun run brand:generate` (`scripts/brand`); do not edit them by hand. `resources/icons-canary` holds Canary's: its `AppIcon.icon` is hand-made, the rest is generated from it |

## Development

### Direct-host probe invariants

After app readiness, direct-host probes use Chromium `net.fetch`, not Node fetch.
Each attempt shares one deadline across optional `/health` identity verification,
`/api/version`, and `/auth/session`, including JSON body reads. The fast attempt
has a 2-second budget. The selector retries once with a 10-second budget only
after Unreachable. Reported latency is the final attempt's application-probe
duration, excluding an earlier failed attempt. It is not raw network ping.

Probes never follow redirects. A redirected identity check returns Wrong Service
before any bearer-bearing request. An explicit server ID mismatch also stops the
probe. Electron 43 reports a manual redirect as a rejected fetch rather than a
3xx response; the identity gate handles both forms. Identity requests carry
neither the client token nor custom headers;
version and session requests use sanitized custom headers and the client bearer
token. Older servers without identity metadata remain supported. HTTP 401 and
403 mean authentication is required, not that the instance is offline.

`/api/version` must advertise `api.runtime-url.v1` and report an
`openchamberVersion` of 2 or later, or the host is Incompatible and the app asks
to update OpenChamber on the server. A server before 2.0 runs OpenCode 1.x with
the same API version and capabilities, so its own version is the only thing that
tells it apart. A version that does not parse does not block.

The Incompatible recovery screen can ask the host to update itself
(`desktop_host_update_server`, local pages only, `remote-host-update.mjs`). The
command takes only a saved host id and reads the address, client token, and
request headers from the hosts file, so a page cannot aim the token at another
address. It posts to the host's `/api/openchamber/update-install`, the route
every server since 1.9 serves to its own web UI, and reports `started`, `auth`,
or `failed` with the host's reason. The renderer then probes the host until it
answers compatible and restarts the app to boot against it again.

Every exit aborts the attempt's requests and cancels unused response bodies before
clearing the deadline timer. This includes early HTTP classifications and a
successful session response whose body is not needed. TLS verification remains
enabled. These rules do not change relay probing or the preload/IPC contract.

From the repo root:

```bash
bun install
bun run electron:dev
```

`bun run electron:dev` starts the web dev server with HMR, then launches Electron against `packages/electron/entry.mjs`. An in-app restart under this script skips `app.relaunch()`: Electron exits with the code the script passes in `OPENCHAMBER_ELECTRON_DEV_RELAUNCH_EXIT_CODE`, and the script starts Electron again while the HMR server keeps running. On Windows, the HMR launcher resolves npm's `bun.cmd` shim to the underlying `bun.exe` before spawning Bun child processes.

Unpackaged desktop and its HMR server default to `~/.config/openchamber-dev` for OpenChamber data. An explicit `OPENCHAMBER_DATA_DIR` takes precedence. OpenCode's own data is unchanged. The existing custom-data-directory migration copies projects, themes and speech models when they are absent from the new directory; it does not copy `settings.json`.

The HMR launcher starts the Electron splash while it resolves the login-shell environment and starts the dev server. It passes the resolved data directory through a temporary start file after the API is healthy. Electron waits for that file before loading main, so its settings and the HMR server use the same directory without racing an in-process fallback server.

The Electron workspace package trusts Electron's install script so `bun install` downloads the platform runtime in fresh checkouts and worktrees.

Electron's postinstall (`node install.js`) is run by `bun install` with the system Node. Older Electron releases bundled `extract-zip@2.0.1`, which under Node 24 silently unpacked only the first entry of the Electron zip, leaving `dist/` without the binary and `path.txt` missing. Electron 43+ ships its own fixed extractor (`@electron-internal/extract-zip`), but to keep interrupted or wrong-architecture installs from blocking desktop work:

- The root `postinstall` runs `ensure-electron.mjs --best-effort`, which detects an incomplete Electron install (missing binary, stale `dist/version`/`path.txt`, or a binary of the wrong architecture) and repairs it by re-running the postinstall under Bun (which extracts correctly), falling back to Node.
- `electron-dev.mjs` runs the same check (fail-fast, not best-effort) before launching, so `bun run electron:dev` self-heals even when an install was interrupted. On Windows, the repair resolves npm's `bun.cmd` shim to the underlying `bun.exe` before spawning it from Node.
- The check can be run on demand with `bun run --cwd packages/electron ensure:electron`; set `ELECTRON_SKIP_BINARY_DOWNLOAD=1` to skip repair (e.g. CI without a network).
- Unit tests in `scripts/ensure-electron.test.mjs` (run via `bun run --cwd packages/electron test:architecture`) cover healthy/missing/stale installs, wrong-architecture binaries, repair fallback, and `--best-effort`.

Useful variants:

```bash
bun run electron:dev:bundled
bun run --cwd packages/electron ensure:electron
bun run type-check:electron
bun run lint:electron
```

`electron:dev:bundled` builds and uses packaged web assets instead of the HMR server. Use it when testing behavior closer to a packaged app.

Both dev variants run the staged OpenCode server from `resources/opencode-server` (the one `prepare:opencode-server` stages and packaged builds ship), not the `opencode` on PATH. `electron-dev.mjs` passes the directory to the backend as `OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR`; the HMR backend runs it on the machine's Node. A staged bundle from an older OpenChamber build recipe is rejected with the command to restage it. When the bundle is missing, the launcher warns and falls back to PATH.

## Packaging

Built-in SDK extensions ship in `@openchamber/web/build/server/built-in-extensions`. Electron Builder unpacks that directory from ASAR, and `main.mjs` supplies its physical path to the backend. Sources and the registry live in `packages/extensions`; user data remains in the instance data directory.

The server and CLI ship from `@openchamber/web/build/{server,bin}` through the
package exports map. `build:web-assets` builds that output as well as the UI.
Development selects the `openchamber-source` export condition and preloads
`packages/web/scripts/register-server-sources.mjs`. The resolver maps missing
server and CLI `.js` imports to their converted `.ts` sources, so development
keeps working without a backend build.

From the repo root:

```bash
bun run electron:build
```

That runs, in order:

1. `build:web-assets` to build the web UI and copy it into `packages/electron/resources/web-dist`.
2. `prepare:opencode-server` to bundle the pinned OpenCode server and stage it, with the target architecture's native files, into `packages/electron/resources/opencode-server`.
3. `prepare:ripgrep` to download/cache the target architecture's ripgrep and copy it into `packages/electron/resources/ripgrep`.
4. `bundle:main` to create `packages/electron/dist-bundle/{entry,main,early-startup,linux-window-blur-start}.mjs`.
5. `rebuild:native` to rebuild native modules for Electron.
6. `package.mjs` to run `electron-builder`; its `afterPack` hook stages the compiled macOS icon asset catalog and gives the macOS main executable its own UUID.

Build output goes to `packages/electron/dist`.

Electron Builder copies workspace packages regardless of their `files` field.
The top-level `build.files` rules exclude the web package's original `server`,
`bin`, UI `dist`, sources, configs and tests. The UI ships once in
`Resources/web-dist`, selected through `OPENCHAMBER_DIST_DIR`. The web package's
inline-source maps stay packaged; other dependency maps, TypeScript and
non-license Markdown stay out. Existing exclusions for Bun-only modules,
unused luxon builds and other-platform native binaries remain in place.
`afterPack` checks the resulting ASAR for the emitted entry, its source map,
manifest, built-in registry and unpacked git helpers. It rejects original
server and CLI trees, duplicate web UI output and unexpected app files.

Windows voice-model installation uses the native decoder from `7zip-bin`, a runtime dependency of the web backend. Its executable stays in `app.asar.unpacked` so the server can spawn it directly with a hidden window. Windows packaging keeps only the target decoder architecture; macOS and Linux packaging exclude all decoder binaries. The `afterPack` check requires the target Windows decoder in both the ASAR header and the unpacked directory, including ARM64 builds on x64 hosts. Extraction and staging remain owned by the [dictation module](../web/server/lib/dictation/DOCUMENTATION.md).

macOS builds produce `dmg` and `zip` artifacts. Windows builds produce an NSIS installer. Linux builds produce an AppImage, a `.deb` and an `.rpm` for the native x64 or arm64 host; the `.rpm` needs `rpmbuild` on the build host.

### Why the macOS executable gets its own UUID

macOS Local Network privacy identifies an app by its main executable's Mach-O `LC_UUID` (Apple TN3179). Electron ships one prebuilt executable per version and architecture, so every app on the same Electron release shares that UUID, and macOS applies the Local Network answer of whichever of those apps it met first. OpenChamber then never gets its own prompt: its terminals and the managed OpenCode get `No route to host` for LAN addresses when the other app was denied or never asked, and the prompt, when one shows, names the other app. The `afterPack` hook (`scripts/macos-executable-uuid.cjs`) writes a UUID derived from the `appId` before electron-builder signs, so it stays the same across releases and the user's answer survives updates; the first update to such a build asks once. The hook then signs the executable ad hoc, so a build that skips signing still launches on arm64. Only the small launcher changes; `Electron Framework.framework` and the helper apps keep Electron's binaries. A thin executable is required, so a `--universal` build fails here.

Making terminals and OpenCode their own responsible process (a private `responsibility_spawnattrs_setdisclaim` launcher) also gets them LAN access, but it moves every other privacy prompt they raise, such as Documents or Desktop, away from OpenChamber. With the UUID fix they stay attributed to OpenChamber.

### Windows signing through SignPath

`.github/workflows/windows-signed-build.yml` builds and signs the Windows app; the signing policy, organization and project are the `env` block at its top. Two workflows call it: the desktop smoke workflow (`sign_windows` input) and `release-windows.yml`, run from a release tag. Releases still come unsigned from `release.yml` until the SignPath Foundation certificate is issued; then `release.yml` stops building Windows and publishing, and `release-windows.yml` adds the signed files to the draft and publishes it. `scripts/windows-signpath.mjs` drives the build in two passes, each followed by one signing request that holds both architectures, so a build needs two approvals in SignPath:

1. `build-app` builds the app and stages `OpenChamber.exe`, the NSIS uninstaller and the notification helper `openchamber-notifier.exe` (`resources/notifier/`, built by `build:notifier`). The request uses the `windows-app` artifact configuration, which has to list all three in both the `windows-app-x64` and `windows-app-arm64` folders; a file it leaves out comes back unsigned, and `build-installer` stops on it.
2. `build-installer` puts the signed `OpenChamber.exe` and notifier into the same unpacked app and builds the installer from it (`--prepackaged`), with the signed uninstaller in place. The request uses `windows-installer`.
3. `finalize` regenerates the blockmap and `latest.yml`, which electron-builder computed from the unsigned installer.

Only those executables are ours. Electron's DLLs, `elevate.exe`, the bundled OpenCode server's native files, ripgrep and node-pty's binaries come from upstream projects, and SignPath Foundation's terms forbid signing them with our certificate; they ship unsigned inside the signed installer.

#### Why Windows releases get their own workflow

SignPath refuses a signing request from a run where any job ran on a runner other than GitHub-hosted, including jobs that never touched the Windows files. `release.yml` runs npm, macOS and Linux on Blacksmith runners, so signing inside it fails. `release-windows.yml` builds and signs in a run of its own. Re-signing the installers `release.yml` built is ruled out: SignPath vouches that a file was built from the source in the run that asks for the signature.

#### Why the second pass reuses the unpacked app instead of building again

`OpenChamber.exe` carries the hash of `app.asar` in its resources. A fresh pack writes a new `app.asar`, and the signed executable from the first pass would no longer match it.

#### Why the uninstaller is swapped in a sign hook

electron-builder compiles the uninstaller and embeds it in the installer within one NSIS step, and SignPath signs only files a workflow step uploads. The `win.signtoolOptions.sign` hook is the one point between those two: in the first pass it copies the uninstaller out, in the second it replaces the freshly compiled uninstaller with the signed copy. Both come from the same NSIS script and version.

## Platform Notes

The main and detached context windows use native sidebar vibrancy on macOS
and Acrylic on Windows 11 22H2 or newer. The sidebar, header and gaps between
panels show the blurred desktop through a theme tint. The chat and panels keep
their canvas fill. Turning off transparency in system settings makes the tint
opaque.

On Linux the same look is available on Wayland compositors that support
`ext-background-effect-v1`, such as COSMIC. It is off by default and takes a
restart to turn on (Settings, Appearance, Window transparency). It needs the
frameless window and the helper that `build:notifier` builds from
`native/window-blur`; a development checkout without that build does not offer
the setting. Mini Chat stays solid. If a start with it on never shows a window,
the next start turns it off and says so; `main.log` has the reason under
`[window-blur]`.

Linux frameless windows can also opt into a native alpha channel with
`OPENCHAMBER_TRANSPARENT_WINDOW=1` at launch. Themes then control background
alpha through the alpha of their surface colours. The early window,
additional app windows and Mini Chat share the same eligibility check.
Preload exposes `transparentWindow` as a read-only window capability. An unset
variable, any other value or a native Linux title bar keeps theme colours
opaque. There is no whole-window opacity adjustment.

macOS packaging needs Xcode/build tools for notarized builds and icon asset compilation.

Windows packaging needs NSIS support through `electron-builder`. If no Windows signing env is set, `package.mjs` disables code signing and builds an unsigned installer. `build.nsis.include` adds `resources/installer.nsh`, which declares the installer and uninstaller DPI-aware; without it Windows scales their windows as a bitmap and they look blurred at a display scale above 100% (#5010). It also makes an update swap versions in one step, so an interrupted install keeps a working app (`DOCUMENTATION.md`, *Why the Windows installer swaps versions in a transaction*). `windows-installer.test.mjs` installs, updates and interrupts small installers built from the same files; it needs Windows and runs in `.github/workflows/windows-installer.yml`. The desktop smoke workflow runs `scripts/windows-update-interruption.mjs`, which interrupts an update from the latest release to the new build. Windows updates use `latest.yml` for x64 and the `latest-arm64.yml` channel for ARM64 so each installation resolves an architecture-matching installer.

Linux packages must be built natively. Set `OPENCHAMBER_TARGET_ARCH=x64` or `OPENCHAMBER_TARGET_ARCH=arm64` when packaging; the build rejects a target that does not match the Linux host. The same target selects the bundled OpenCode server's native files, native Electron rebuild, and Electron Builder architecture. Linux identity is stable across architectures: executable `openchamber`, desktop file `openchamber.desktop`, icon `openchamber`, and `StartupWMClass=openchamber`.

The Linux icon is the 512×512 `resources/icons/app-icon.png`, which the AppImage carries at `usr/share/icons/hicolor/512x512/apps/openchamber.png`. Keep it a PNG of at most 512×512: electron-builder's default AppImage path puts an SVG at `hicolor/scalable/` without the `apps/` directory, and the hicolor theme declares no size above 512, so in both cases launchers cannot resolve `Icon=openchamber` (#4766, #2934).

GNOME 46+ shows a window's icon only through a `.desktop` file that matches its app id (`openchamber`); a window without one gets the generic executable icon on Wayland and XWayland alike. So a packaged AppImage started directly, with no integration tool, writes its own launcher entry at startup (`linux-desktop-entry.mjs`): `$XDG_DATA_HOME/applications/openchamber.desktop`, marked `X-OpenChamber-Managed=true`, with the image's 512×512 icon copied to `$XDG_DATA_HOME/icons/hicolor/512x512/apps/openchamber.png`. Each start rewrites `Exec` and `TryExec` if the AppImage moved; `TryExec` hides the entry once the file is deleted. The app never touches an entry without that marker, and it withdraws its own once another integration exists: a launch with `DESKTOPINTEGRATION` set (Gear Lever), or another entry in `$XDG_DATA_HOME/applications`, where those tools write theirs, that is named `openchamber.desktop`, claims `StartupWMClass=openchamber`, or starts this AppImage. An entry the user hid with a menu editor (`NoDisplay=true` or `Hidden=true`) is left as it is. GNOME re-matches open windows when the entry appears, so the first launch gets its icon a few seconds after start. The `.deb` and `.rpm` install their own `openchamber.desktop` under `/usr/share/applications`, which a user entry of the same name would hide. So while a system data directory holds `openchamber.desktop`, a packaged start that is not an AppImage removes the marked user entry and an AppImage start writes none. An extracted AppImage, which also runs without `APPIMAGE`, leaves the entry alone when no package is installed.

The `.deb` and `.rpm` install to `/opt/OpenChamber` and use their own `resources/linux/after-install.tpl` and `after-remove.tpl`: electron-builder's scripts minus the `/usr/bin/openchamber` link, because `openchamber` on `PATH` is the CLI of `@openchamber/web` and the link would replace it. The menu entry starts `/opt/OpenChamber/openchamber`. The package `Maintainer` and `Homepage` come from `linux.maintainer` and `homepage` in `package.json`; `fpm` refuses to build a `.deb` without them.

After packaging, run `bun run --cwd packages/electron verify:linux-appimage`. The verifier extracts the final AppImage and checks its ELF architecture, desktop identity, theme icon and `.DirIcon`, Electron executable, the bundled OpenCode server (pinned version and the architecture of its native files), and all packaged native `.node` modules.

Running the Linux `.AppImage` file directly requires FUSE (`libfuse.so.2`, typically `libfuse2` / `libfuse2t64` on Debian/Ubuntu). Keep the file on a writable path so in-app updates can replace it. Without FUSE, use the `.deb` or `.rpm`, or follow the [extracted AppImage instructions](../docs/content/docs/install.mdx#desktop). In-app updates are unavailable when running `AppRun` from an extracted folder.

Desktop clears AppImage `ARGV0` from `process.env` before probing the login shell and starting the in-process server. Leaving it set makes zsh rewrite argv[0] for integrated-terminal and managed-OpenCode child commands to the AppImage path.

The variables Desktop sets for the in-process server (`OPENCHAMBER_RUNTIME`, `OPENCHAMBER_HOST`, the UI password, and the rest in `main.mjs`) go through `assignInjectedEnv` (`packages/web/server/lib/injected-env.js`), which records their names in `OPENCHAMBER_INJECTED_ENV`. The integrated terminal and agent shells inherit the record, so `openchamber startup enable` run from them keeps Desktop's configuration out of the startup service (#4604). Add a new variable the same way; a bare `process.env.X = ...` would leak into the service again.

The AppImage launcher also prepends its own directories to `PATH`, `LD_LIBRARY_PATH`, `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS`, leaving a trailing `:` when a variable was unset. Desktop keeps them in its own process and removes them only from the integrated terminal, the managed OpenCode server, and the git environment the server builds (`stripAppImageLauncherEnv` in `packages/web/server/lib/inherited-env.js`), so user tools, agent commands and git hooks started from those paths see the user's values (#4177). `XDG_DATA_DIRS` keeps the standard system directories the launcher adds around the user's value.

Linux updates are supported when the packaged app runs from a writable AppImage or from an installed `.deb` or `.rpm`. electron-updater picks its installer from `resources/package-type`, which electron-builder writes into the packages: the AppImage is downloaded by electron-updater and replaced in place, under its current name, by `appimage-install.mjs`. A package is downloaded by electron-updater but installed by `linux-package-install.mjs`: one `pkexec` call running `apt install` for a `.deb`, or the first of `zypper`/`dnf`/`yum`/`rpm` for an `.rpm`, so the system asks for the administrator password once. It runs asynchronously because electron-updater's installers use `spawnSync`, which freezes every window through the prompt and the install, and because its dpkg path retries a cancelled `dpkg -i` with `apt-get install -f`, a second prompt. Package installs relaunch through `linux-relaunch.mjs` instead of `app.relaunch()`: Chromium starts the relaunched process with `no_new_privs`, which every later `pkexec` refuses ("must be setuid root"), so the next update would fail without a prompt. An AppImage relaunches through it too, from its own file, because its mount is gone once the app exits. A failed install after the backend stopped, a cancelled prompt included, relaunches the current version on every platform. Update checks, downloads, and installation report an actionable error when neither an AppImage nor a package type is found, or the AppImage is invalid or read-only; a missing release feed (`latest-linux.yml` 404 before the first Linux publish) is treated as “no update available”. Authenticated Web clients connected to the embedded Desktop Host use this same `electron-updater` check, download, and restart flow rather than a package-manager command, except on a `.deb` or `.rpm` host: its password prompt would appear only on the host's screen while its server is down, so the check reports `installBlocked: 'desktop-host'` and the install route refuses with 409, and clients tell the user to update on that computer. Release builds keep `latest-linux.yml` (x64) and `latest-linux-arm64.yml` separate; each lists that architecture's AppImage, `.deb` and `.rpm`, each updater takes the file of its own format, and `verify-update-manifest.mjs` checks every listed file against its bytes before upload. Linux updates download full files (no `.blockmap` differential channel yet).

`desktop_restart` does not answer the renderer before the install is decided. On the apply-update path, including a countdown that reaches zero, it calls `quitAndInstall()` and keeps the IPC call open until the app quits or `autoUpdater` emits `error`, which the platform installers do asynchronously (a rejected code signature, or a Squirrel session disabled by an earlier failure). A failed install rejects the IPC call and rolls back the quit/install flags. A failure before backend shutdown leaves the app running; one after it relaunches the current version, because the in-process server does not restart in place. A Linux package install runs its own async install in place of `quitAndInstall()` and detaches the `error` listener first, so an unrelated update-check error during the password prompt cannot relaunch the app under a running install. A still-running app after the grace period resolves the call. The installer grace period starts after backend cleanup, so a slow terminal shutdown cannot remove the error listener before installation begins.

An updater error that ends an install attempt after the backend stopped, meaning a failed cleanup, a failed Linux package install, an installer error after `quitAndInstall()`, or one during an install on quit, is written to `update-install-failure.json` in user data (`auto-update.mjs`) with the installed version, the target version and an id for that failure. It is the error the dialog would have shown had the process stayed alive. An error before the backend stopped leaves the app running, where the dialog shows it, and is not kept; neither is an error without a readable message. After the grace period, while the app is still running, an error is kept only when no check or download is in flight. The record belongs to one attempt: an install started from Restart now or the idle install drops the reason of the attempt before it, so an error that cannot be attributed to the new attempt leaves none instead of the earlier reason. An install on quit replaces the reason only when it fails itself. The rejected IPC call dies with the renderer, so the reason would otherwise only reach `main.log`. The next update check of a local window returns it as `installFailure`, `installFailureId` and `installFailureVersion`; the dialog shows the reason while the feed offers the release it was for, and the first window in view asks the main process to hand it the failure with `desktop_claim_update_install_failure`, which marks the record as shown, and then shows one toast naming the running version. Only the window that wins the hand-over shows it, so a reload, another window of the same app and a later launch leave it to that one; the reason itself stays in the record. The record stays until the next attempt or a later installed version, so a check that offers another release does not hide a failure the user has not seen. A page loaded from another origin gets none of the fields and cannot claim the failure: the file names this computer's installation and its paths. Every window of the desktop app itself counts, including one connected to another machine's server, because that window already shows this installation's update dialog and restarts this installation.

### Updater End-to-End Fixture

Updater checks preserve downloaded payloads for the same version. Feed errors
preserve an existing pending record; a missing feed with no pending record
keeps the first-release "no update" behavior. An authoritative no-update
response clears the record. Downloads for the same version share one process-wide
promise until the payload is on disk, including cached downloads without an event.
A request for another version fails as busy until that promise settles. Both the
download event and promise completion mark readiness only for their own version,
so an intervening check for a newer release cannot attach the old installer to it.

A loopback-only updater fixture is available for contributor QA of N-to-N+1 AppImage replacement and restart behavior. It is test infrastructure, not a user-configurable update source. See [`scripts/updater-e2e-fixture.md`](./scripts/updater-e2e-fixture.md) for the controlled test procedure. Unit tests cover feed selection, check failures, no-update results, and fixture generation; actual AppImage replacement and restart remains a manual native N-to-N+1 release boundary because it requires executing two packaged versions on each supported architecture.

The package supports macOS, Windows, and Linux desktop features. Linux builds include in-app window controls, auto-update, system tray (right-click Show / Hide / Close), and launch-at-login (XDG autostart). Opening files in installed apps, installed-app discovery, and FreeDesktop icon lookup (including the default file manager) work on macOS, Windows, and Linux.

On Windows and Linux, the General setting persisted as `desktopMinimizeToTrayEnabled` keeps the app running in the tray when the main window is **closed**. Minimize — the in-app control, the native title-bar button, and the taskbar — always performs a normal window minimize, so the taskbar entry stays available.

Every path that hides a window instead of closing it goes through `hideWindow` (`window-hide.mjs`). On macOS a native full-screen window leaves full screen before hiding so its empty Space does not leave the display black. Hide and toggle shortcuts restore full screen when shown again; closing returns a normal window. Explicit show paths use `showWindow` to cancel pending hiding before showing or focusing, even while the window is still visible during the native transition. A repeated hide shares the pending transition, and closing discards its full-screen restoration. Windows and Linux hide in place.

An exit requested during entry remains queued in Electron even after an explicit show. The hide helper keeps its exit listener until that exit completes so Hide can restore full screen. Early entry remains a known gap: Electron exposes no public entry-start event or transition-state getter, and `isFullScreen()` can still report false while entry is pending, allowing an immediate hide before entry completes.

The macOS menu bar item is enabled by default and can be disabled in General settings. The setting applies after restart. While disabled, Desktop skips the native tray controller, tray-specific subscriptions, polling, and quota refresh. Dock badges remain independent: unread activity, session membership, and badge preferences still update the Dock through the shared IPC command. Turning off the Dock badge clears its count without enabling the menu bar item.

The Dock's context menu lists up to 10 unread sessions, newest completed turn
first, from the same sidebar-visible set as its badge. A session opens through
the tray's session action route. Mark all as read reaches the renderer even
with the menu bar disabled. Turning off the Dock badge also clears this menu;
an empty unread list offers no actions. Native labels follow the preferred UI locale.

Packaged Windows exposes the same unread set in a custom taskbar jump-list
category and a Mark all as read task. Session items launch the executable with
the existing session deep link, strictly validating its ID and checking global
session membership before selection. Mark-all launches with `--mark-all-read`;
main queues it until the renderer has registered its action listener, and the
renderer waits for the global list. Unchanged lists are not rewritten. Empty
lists clear the custom jump list. Windows-removed items are excluded by their
launch arguments before deduplication, so re-adding one cannot drop the category.
Development skips jump lists because Electron's
executable needs a separate app-path argument to relaunch this checkout.

An enabled tray loads the dropdown providers' quota once after renderer runtime
initialization when no sample has loaded. The native Menu `menu-will-show` event
requests a quota refresh through `openchamber:tray-action` before or as the menu
opens on macOS, Windows and Linux. It shares the readouts' 15-second freshness
window and works while the main window is hidden or minimized without revealing
it. The menu can open with cached usage; the renderer pushes a new tray snapshot
when the fetch lands. No quota timer runs for the tray.

The tray menu and tooltip use `tray-locales.mjs`, sharing locale normalization
and common actions with `menu-locales.mjs`. The controller seeds the initial
empty menu in the preferred locale before the renderer sends live state.
The controller retains its last snapshot so `desktop_set_tray_locale` can rebuild
labels immediately, even while session activity is idle. That command is
remote-safe and accepts only a locale the tray has labels for, so a window
loading its UI from a remote instance moves the tray to its language while
`desktop_set_locale` (native menus) stays local-only. Only the window that
published the snapshot the tray shows relabels it; a Mini Chat or another
window's locale is kept and applied when that window publishes next. The renderer resolves
instance and quota fallback text again when its dictionary loads; user-provided
host and session names remain literal.

## Bundled OpenCode server

Packaged Desktop builds include OpenCode's server at the exact `@opencode/server` version pinned in `devDependencies` of `packages/electron/package.json` (OpenChamber requires OpenCode 2.x), built from OpenCode's npm packages rather than shipped as OpenCode's CLI binary. `prepare:opencode-server` bundles `opencode-server/serve.mjs` with Bun into `resources/opencode-server`, downloads the target platform's native packages (node-pty, the file watcher, FFF and its FFI binding, OpenCode's persistent PTY daemon) from npm at the versions their parent packages name, caches them under `packages/electron/.cache/opencode-server`, and stages their files under `resources/opencode-server/assets` with a `manifest.json`. The target architecture comes from `OPENCHAMBER_TARGET_ARCH` or `ELECTRON_BUILDER_ARCH`, falling back to the build host. `verify:opencode-server` and `verify:opencode-server:packaged` check the version, read the header of every native file (Mach-O, PE or ELF, `scripts/binary-architecture.mjs`) against the target architecture, and run `--version`: on the packaged app's own executable on macOS and Windows when this host can run it, else on Node, which needs no native code for it (the Linux executable loads GTK first, which CI runners need not have). The app runs the server on its own executable with `ELECTRON_RUN_AS_NODE=1`; `opencode-server/DOCUMENTATION.md` has the contract.

Managed local Desktop startup prefers OpenCode binaries in this order:

0. `opencodeBinary` in the machine policy file, when an administrator pinned one. It has no fallback: an unusable pin stops startup instead of trying the entries below (see `packages/web/server/lib/enterprise-mode.js`).
1. `settings.opencodeBinary`.
2. Environment overrides: `OPENCODE_BINARY`, `OPENCODE_PATH`, `OPENCHAMBER_OPENCODE_PATH`, or `OPENCHAMBER_OPENCODE_BIN`.
3. The bundled Desktop server in `process.resourcesPath/opencode-server` (`OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR` in development). It is a script, so it never goes on PATH or into `OPENCODE_BINARY`: terminals and agent shells keep the user's own `opencode`.
4. System installs discovered from PATH.
5. Known npm/Bun/Homebrew/Scoop/Chocolatey and other standard install locations.
6. Platform discovery through `where opencode` on Windows or a login shell on macOS/Linux.

Use an explicit override when testing a different OpenCode CLI build or when a user needs to point Desktop at a custom binary. The configured path must point to the standalone CLI, not the OpenCode Desktop app executable.

## Bundled ripgrep

Find in files (the contents mode of the sidebar's file search) runs ripgrep, which `@openchamber/web` gets from `@vscode/ripgrep`. That package installs one platform package (`@vscode/ripgrep-<os>-<arch>`) for the machine running `bun install`, so a desktop build for the other architecture would ship the wrong binary. `prepare:ripgrep` downloads the target architecture's platform package tarball from npm at the version the lockfile pins, checks the tarball, downloaded or cached, against the sha512 that `bun.lock` records for that package, caches it under `packages/electron/.cache/ripgrep`, stages `rg` or `rg.exe` into `resources/ripgrep`, and runs `rg --version` on it. A Windows arm64 build runs on an x64 runner, so its workflow step passes `OPENCHAMBER_TARGET_ARCH` and the version run is skipped there. `extraResources` ships that directory as `Resources/ripgrep`, and `build.files` keeps every `@vscode/ripgrep-*` platform package out of the asar. The `afterPack` check fails the build when the staged binary is missing or a platform package was packed; the Linux AppImage verifier also checks the binary's ELF architecture.

The server (`packages/web/server/lib/fs/ripgrep.js`) looks for ripgrep in this order: `Resources/ripgrep` in a packaged build, the installed `@vscode/ripgrep` platform package (desktop development, web installs, Docker), then `rg` on the PATH. Without any of them the search route answers 501 and the file tree says the server cannot search contents.

## Common Env Vars

| Variable | Use |
|----------|-----|
| `OPENCHAMBER_ELECTRON_DEV=1` | Marks the runtime as desktop development mode |
| `OPENCHAMBER_ELECTRON_USE_BUNDLED_UI=1` | Uses staged web assets instead of the HMR dev server |
| `OPENCHAMBER_DESKTOP_SERVICE` | `1` runs the local OpenChamber server as its own process (`server-service/`) in any build, `0` keeps it in the main process and stops a running one first; unset, packaged builds except the AppImage use the separate process |
| `OPENCHAMBER_SKIP_LOCAL_SERVER=1` | Skips the in-process local OpenChamber server and uses the configured default remote instance; Desktop imports this from the user's login-shell environment, and packaged/bundled UI remains available for connection recovery. The host switcher then lists no Local entry and names the window's address as the current instance. Every start that skips the server, or opens `OPENCHAMBER_SERVER_URL`, says so in `main.log`, because a launcher that inherits these variables leaves no other trace |
| `OPENCHAMBER_HMR_UI_PORT` | Preferred Vite UI port for desktop dev, default `5173` |
| `OPENCHAMBER_HMR_API_PORT` | Preferred API port for desktop dev, default `3901` |
| `OPENCHAMBER_ELECTRON_REMOTE_DEBUGGING_PORT` | Development only: opens Chromium's DevTools protocol on this loopback port so a debugger can attach to the dev window; ignored in packaged builds |
| `OPENCHAMBER_RUNTIME=desktop` | Set by Electron before starting the web server |
| `OPENCHAMBER_TARGET_ARCH` | Explicit desktop package architecture (`x64` or `arm64`); Linux requires it to match the native host |
| `OPENCHAMBER_DESKTOP_NOTIFY=true` | Enables desktop notification flow in the web server |
| `OPENCHAMBER_SKIP_API_COMPRESSION=true` | Defaulted by Desktop to reduce local CPU overhead |
| `OPENCHAMBER_STARTUP_PERF=1` | Enables privacy-safe startup phase timings in Desktop/server logs; disabled by default |
| `OPENCHAMBER_DESKTOP_USER_DATA_DIR` | Test hook used by `profile:startup`: moves the Electron profile (single-instance lock, Chromium caches) so a measured launch does not share it with the installed app |
| `OPENCODE_HOST` / `OPENCODE_PORT` / `OPENCODE_SKIP_START` | Connect Desktop to an external OpenCode server instead of starting one locally |

## Native Features Owned Here

- Floating Mini Chat windows. Each new one opens pinned on top of other
  windows; its pin button unpins that window only, and nothing is persisted.
  The window is shown the moment it is created, in the theme colour
  (`resolveSplashBackgroundColor`, as the main window), and its document
  paints into it; it does not wait for `ready-to-show`.
- Quake Mode (Windows Terminal-style): one configurable global hotkey
  (``Ctrl+` `` by default, deliberately without the Win key) toggles the existing
  main window between hidden and a top-attached dropdown on the display holding
  the cursor. Startup always opens a normal window; Quake geometry (fullscreen
  by default, adjustable down to 30%) applies only when the hotkey is pressed
  while Quake Mode is enabled. The window stays an ordinary window otherwise
  (taskbar, Alt+Tab, minimize/maximize all behave normally). Hiding never
  destroys the renderer or its sessions; showing never reloads it. The hotkey
  hides the window only when it is visible and focused; a window behind
  another app is brought forward instead. Closing the window hides it while
  Quake Mode is enabled and its hotkey is registered; without a registered
  hotkey close behaves as usual, since nothing could bring the window back.
  A shortcut given to another action is stored as `__unassigned__` and never
  falls back to the default. See `quake-mode.mjs` (pure
  settings/geometry/toggle helpers) and the `desktop_get/set_quake_mode*` IPC
  commands in `main.mjs`.
- Mini Chat loads from the resolved local UI origin in HMR development, not the
  API server origin. Bundled mode keeps `openchamber-ui://` assets. Native zoom
  targets the focused window directly; composer focus adjusts interface scale,
  while terminal and file-editor focus adjust their own font sizes.
- New Mini Chat windows default to the managed Chats target. Explicit project/worktree drafts retain their target, existing managed chat sessions reopen in their own directory, and the compact header omits project/branch metadata for Chats. Opening a managed draft back in the main window preserves that target.
- Multiple native windows.
- Native notifications. On macOS, viewing a session (the UI's
  `markSessionViewed`: opening it, or returning to the window while it is
  open) removes that session's delivered notifications from Notification
  Center through `desktop_clear_session_notifications`. Main removes only
  notifications it delivered in the current run. A click opens the session
  in the window that shows its instance and raises that window; the
  receiving window is brought forward first only when it already shows the
  same instance, so the local window does not jump in front of a remote one.
  A pull request notification (`itemUrl`, an http(s) address, and `directory`;
  main checks the address and opens nothing itself) waits in main
  (`notification-tracker-item.mjs`), the newest one only and for a minute at
  most, and main sends the main window `openchamber:tracker-item-waiting`, which
  carries nothing, unless the window is loading: a page on its way out must not
  take the click. The listener (`useDesktopTrackerItemClicks`) takes the click
  with `desktop_take_pending_tracker_item` on that nudge and whenever it mounts,
  so a click made while the main window is missing, loading, on a startup or
  recovery screen or remounting its main view opens once a listener is there.
  A Mini Chat has no Tracker and takes none. A missing main window is opened. The
  renderer hands a notification of another instance to
  `desktop_open_host_tracker_item`, which opens it in that instance's window,
  reusing an open one, the way `desktop_open_host_session` does for sessions;
  a new window starts on the web route `?item=&itemDir=`.
- User-confirmed local folder selection. The shared UI supplies the requested directory as the picker `defaultPath`; confirmation is required before filesystem access is retried.
- Theme-file selection uses the local `~/.vscode/extensions` directory when present.
  The local-page-gated `desktop_pick_theme_file` command returns only the selected
  filename, bounded text, and byte size. Its host stays local when the renderer
  connects to a remote API server; remote pages receive no native picker privileges.
- One-click open/reveal/open-in-app actions.
- Desktop host switcher and deep-link imports.
- Local and remote instance handling. The switcher lists Local only with the origin main reports for the local server, never with the page's own origin. A window can show another instance's own page, for example after a connect link redirects to that server. Such a page cannot switch to Local in place, because the local server answers only the app's own origins and the local token stays with local pages. The switcher asks main through the remote-safe `desktop_switch_to_local`, and main loads the Local UI into the main window the way `openchamber://host/local` does. The command acts only for the main window, because other windows keep the runtime they were opened with. Everywhere else it returns false and the switcher switches in place.
- Which instance a new window opens on. The main window and the menu New Window open the default instance: on launch the renderer reconnects a relay-capable default host (`restoreDesktopRelayRuntime` with no target). A window opened for a specific instance (the switcher's "Open in new window", a host deep link, Mini Chat) is marked with `--openchamber-explicit-runtime` and keeps that instance. A direct instance arrives as an injected endpoint and skips the restore; a relay-capable one arrives as `--openchamber-relay-host-id`, and the renderer connects it with `reconnectActive`, because boot already set that host's runtime key and a plain restore would treat the window as connected. Mini Chat passes the parent's runtime key, so main resolves a relay-capable parent to its host id. Windows opened for a configured host carry the host's id as a tag (`__ocHostWindowId`), and the renderer reports its live runtime key to main at boot and on every switch (`desktop_set_window_runtime_key`), so `openHostWindow` finds the window to reuse by the live key first and the tag second: a link or notification click for a host that is already open lands in that window instead of opening another.
- SSH host import, connections, logs, and port forwarding.
- SSH uses OpenSSH ControlMaster on macOS/Linux. Windows uses independent hidden OpenSSH processes for setup commands and each long-lived forward because Win32 OpenSSH does not support ControlMaster reliably.
- With ControlMaster, every forward, the main one included, is added with `ssh -O forward`: the master holds the listener, and that command's exit status is the answer. A `-N -L` client through the master would open a remote login shell and exit with that shell's status, which says nothing about the forward. The connection monitor then watches the local port and the master.
- A managed SSH instance runs one server per remote host. The server outlives the SSH session by default (`keepRunning`), so every connect first asks the remote CLI (`openchamber status --json`) what is already running and reuses a server that fits the instance's password. `/api/system/info` is public, so an answer proves nothing about the password: the server has to accept it on `/auth/session`, or have none when the instance has none. An instance without a password starts servers with the `OPENCHAMBER_UI_PASSWORD` the remote login shell sets, so a protected server is checked against that one; the probe pipes it to curl on the remote, so the desktop never asks for it and it stays out of command lines. Among the servers that fit, a CLI-started daemon of another app version, or one whose bind address no longer matches the instance's network setting, is stopped and replaced. A registered server that is passed over gets a line in the connect log saying why. Foreground servers and servers with another password are neither reused nor stopped. With `keepRunning` off, disconnecting stops an adopted daemon the same way it stops one this session started. The server is shared by every client that fits it, so that stop also ends it for any other client still connected. Starting a server without this lookup leaks one server plus its opencode per reconnect.
- Tunnel lifecycle integration through the web server runtime.
- Remote dev-server previews use a direct WebSocket tunnel when the instance has an HTTP address. Relay-only instances keep the encrypted relay transport in the renderer and bridge its raw bytes to the browser panel through a local Electron listener.
- Auto-update checks, downloads, and restart/apply flow.
- Browser keys and mouse buttons for a page in the browser panel (`browser-panel-navigation.mjs`): Cmd+R (Ctrl+R off macOS) reloads the page, with Shift past the cache, and a mouse's side buttons go back and forward in that page's history. A focused page takes the keyboard before the app's shortcuts and menu, so main reads these on the page's own `before-input-event` and `before-mouse-event`. The toolbar's Cmd+R is handled in the renderer (`BrowserPane.tsx`). Off macOS the View menu's Reload still reloads the whole window when the focus is outside the page.
- Camera on macOS: the app is signed with the camera entitlement so commands run
  in its terminals and session shells can get the macOS camera prompt; without it
  macOS refuses them with no prompt. Pages in the app's own windows (the default
  session) are still refused the camera; the microphone stays allowed for
  dictation.
- The browser panel's own session (`persist:openchamber-browser`): its storage is
  cleared only through the scoped clear-data command, and camera, microphone,
  location, and device-picker requests from pages shown there are denied. A focused
  page can write to the system clipboard, so its normal Copy controls and native
  paste work across tabs and local applications. Clipboard reads are limited to a
  focused page on the literal `localhost` hostname. External and tunnelled pages
  cannot read the system clipboard. Electron
  grants permission requests by default when no handler is set, and the panel
  loads whatever address the user types. Tab favicons are fetched in this
  session too, so icons behind the page's own login resolve and the app's origin
  never requests anything from a third-party host. Loopback HTTPS pages still
  load when the certificate issuer is untrusted. The panel can offer to trust
  a blocked main page's certificate if Chromium reports an untrusted issuer, a
  host mismatch, or an invalid date. The prompt is limited to IP addresses. A DNS
  name never gets one, local names included, because Electron does not say
  whether a name enforces HSTS; HSTS does not apply to IP addresses (RFC 6797
  section 8.1.1). Trust applies to main pages with that certificate, host,
  port, and panel session until OpenChamber quits. Chromium reports only one
  error, so proceeding can accept other problems with the same certificate. The
  session's cookies and storage are flushed to disk before quitting, because `app.exit()` skips
  Chromium's own shutdown write and a fresh sign-in would be lost. Electron
  drops session cookies (no expiry) on quit, and many sign-ins live in one, so
  before quitting they are rewritten with an expiry (`browser-panel-cookies.mjs`),
  as Chrome keeps them when it continues where you left off.
  Pages see a reduced Chrome user agent (`Chrome/<major>.0.0.0`), without the
  `OpenChamber/` and `Electron/` tokens, because some sites refuse Electron.
  Chrome 101+ puts only the major version in the UA string, so the panel does
  too. Navigation and
  subresource requests to `https:` and to `localhost`/`127.0.0.1` also send
  `sec-ch-ua`, `sec-ch-ua-mobile`, and `sec-ch-ua-platform` with a Google
  Chrome brand, and the session's default `Accept-Language` is the app locale
  followed by the OS language list so it matches `navigator.languages`; a value
  the page sets itself is kept. Google's sign-in
  hosts (`accounts.google.com`, `accounts.youtube.com`) are the exception:
  Google rejects an embedded browser that claims to be Chrome ("This browser
  or app may not be secure") and lets one that names Electron through, so
  requests to those hosts get the `Electron/` token back in their header and
  no `sec-ch-ua*` headers.
- `window.open` from a page in that session (`browserPanelWindowOpenTarget`): a
  scripted popup opens as a sandboxed child window of the app window, keeping
  `window.opener`, so a Google, GitHub or SSO sign-in can post its result back;
  the popup itself may open nothing further. The popup runs in the panel's
  session, with its sign-ins and permission rules. Electron gives such a window
  the session's plain Chrome user agent only on navigations the app starts
  (electron/electron#45897), so main cancels the popup's first navigation before
  it is sent and starts it again itself; later navigations keep that agent. A
  form posted into a new window is not repeated and keeps Electron's agent.
  Chromium reports `window.open(url)` without window features as a new tab, the
  same as a target=_blank link; main tells them apart by whether the created
  page kept `window.opener` (`browser-panel-window-open.mjs`), so a bare
  `window.open(url)` still opens a popup with its opener while `window.open`
  stays the native function. The session's preload (`browser-panel-preload.cjs`)
  exposes nothing; it fills `chrome.app` on `window.chrome`, creating that
  object in frames where Chromium leaves none, so an iframe has it the same as
  the top page. A popup that is not a POST
  and opens while an agent's click, hover, typing or dialog answer runs on
  the page, or within 5 seconds after that action (`browser-panel-agent-actions.mjs`), becomes a background panel tab
  owned by the acting session instead, without `window.opener`, so the agent
  can drive and close it; it keeps the sign-ins of the page that opened it; the user's own key, mouse or touch press on the page ends
  that window early. The panel tells main which session acts through
  `desktop_browser_agent_action`. A link aimed at a new tab is
  noopener by default and becomes a panel tab
  (`openchamber:browser-panel-open-tab` to the renderer). The event carries
  Electron's referrer URL and policy for the new tab's first load; a renderer
  older than the shell ignores it. Pages of an isolated space keep everything in
  place, so nothing leaves the space's session; a link loaded in place sends the
  same referrer.
  Popups close with the window that opened them and do not count as app windows
  when closing the last one hides the app on macOS.

## IPC Pattern

`desktop_get_current_window_state` includes the native `visible` boolean, true
only for a shown, non-minimized window. The read-only
`openchamber:window-visibility` event carries that same boolean on show, hide,
minimize and restore. Shared quota readouts use it to stop provider refresh in
hidden windows. Focus changes do not change visibility. Chromium's document
visibility is insufficient here because desktop disables background throttling.

`openchamber:window-focus` carries whether the native window is active. A page's
`document.hasFocus()` is also false while the browser panel's `<webview>` holds
the keyboard in the active window, so the transcript reads both before it holds
back native `title` tooltips.

On macOS, `openchamber:window-resized` asks the renderer to refresh titlebar
geometry after a resize and when the window enters or leaves fullscreen. Native
fullscreen transitions can change the titlebar insets without changing window
bounds.

Renderer code should call the desktop bridge exposed by `preload.cjs`. Do not import Electron from shared UI code.

Add new native capabilities in this order:

1. Add or update the `preload.cjs` bridge only if a new renderer-facing shape is needed.
2. Add the real command handling in `main.mjs` under `openchamber:invoke`.
3. Gate privileged commands in main process logic so remote pages cannot access local filesystem or shell capabilities. A command added to `COMMANDS_SAFE_FOR_REMOTE` (`remote-page-policy.mjs`) takes input from, and answers, another server's page: parse what it stores and strip credentials from what it returns (`remote-page-policy.mjs`). Splash colours, for example, end up in the trusted splash page, and `desktop_hosts_get` hands remote pages the host list without tokens or auth headers.
4. Keep shared UI runtime contracts in `packages/ui` and server/runtime APIs in `packages/web` when the behavior is not inherently native.

## Update channels and Canary

The desktop app updates from one of two channels, chosen under Settings → About → Updates and stored as `desktopUpdateChannel` in `settings.json`:

- **Stable**: the latest full release, read from its mirror on Cloudflare R2 (`https://downloads.openchamber.dev/desktop/stable/`, the `generic` provider), with the GitHub release as the fallback (the `github` provider). `release.yml`'s `finalize-release` copies the draft's desktop files and `latest*.yml` manifests there with `scripts/release-mirror/mirror-to-r2.mjs` before anything announces the release: publishing it, the Discord post and the website rebuild wait for the upload, and a failed upload leaves the release a draft (`.github/workflows/mirror-release.yml` mirrors a published release again by hand). The script uploads files first and manifests last, keeps the previous release whole (the website links its files until it is rebuilt) and deletes older releases' files except their `.blockmap`s, which a Windows update reads to download only the changed blocks. A check or download that fails on the mirror sends checks to GitHub for an hour (`pickUpdaterSource`, `updater-feed.mjs`); a missing manifest on the mirror counts as a failure there, while on GitHub it still means "no release for this platform yet".
- **Canary**: the nightly build of `main`. `.github/workflows/canary.yml` builds it when `main` moved, mirrors the night to `https://downloads.openchamber.dev/desktop/canary/` with the same script (`--channel canary`; blockmaps stay for the nights `canary-notes.json` covers), then replaces the files of one pre-release tagged `canary`. The app reads the mirror first and that pre-release's manifests as the fallback (the `generic` provider on `releases/download/canary/`), with the same one-hour switch as Stable. Stable never sees them, because the GitHub provider reads only the latest full release.

Picking Canary checks at once and offers the Canary build as an ordinary update; after it installs, the app is Canary and keeps updating from Canary. Picking Stable from a Canary build offers the latest release, which is older: `applyUpdaterChannel` (`main.mjs`) sets `allowDowngrade` for exactly that case, and `updater-check.mjs` takes electron-updater's verdict instead of comparing versions itself. A release build never downgrades. Without a stored pick the app follows its own build, so a Canary build downloaded from the canary pre-release stays on Canary and is not offered the older release on its first check. On a Linux .deb or .rpm install the downgrade tells the package manager the older package is wanted (`linux-package-install.mjs`), or it would keep the newer one. Every check re-reads the stored channel, so a switch needs no restart; a switch during a running check waits for that check first, because electron-updater answers a running check for the feed it started on.

A Canary build is the release app with other icons: same name, bundle id, install location, profile and `openchamber://` registration, so an update replaces one with the other in place. `OPENCHAMBER_DESKTOP_CHANNEL=canary` while packaging makes `scripts/package.mjs` apply `scripts/canary-build-config.mjs`, which only swaps `resources/icons` for `resources/icons-canary` (Dock and taskbar icon, menu bar and tray glyphs). Its version is the release it leads to with a `canary` pre-release part, `2.5.4-canary.20261030.123` on a `main` at 2.5.3: above the latest release, so Stable installs update into it, and below the next one; the workflow sets it in every workspace. A remote host reached over SSH gets the same Canary version from npm, like a release build installs its own: the workflow publishes the GitHub pre-release only after `@openchamber/web` reached npm, so every Canary desktop build has its version there.

### Why a channel switch and not a separate Canary app

A separate app (own name, id, profile) was built first. It meant two installs, two Dock icons and two sets of windows for one set of data, and most of the identity code existed only to keep them apart. One app that moves between channels is what people know from browsers' release channels, and going back is one update.

### Why Stable after Canary downgrades at once and not at the next release

Waiting for the next release would leave the person on a build they asked to leave for up to a few days. The downgrade is offered right away, knowing that a Canary build may have written settings or data in a form the older release does not read yet.

### Why Stable reads a mirror on R2 and not GitHub alone

GitHub's release downloads fail now and then, answering 504 from `releases/download` for hours while its API serves the same files, and they download at a few MB/s. R2 is served by Cloudflare's network with free egress and downloaded about twice as fast in a measurement on 2.7.0. GitHub stays the fallback, so a broken mirror costs one failed request an hour, never an update.

### Why one rolling pre-release and not a release per night

The download link stays the same, the releases page does not fill up with nightly entries, and the update feed is one fixed address.

## Logs And Data

Electron uses `electron-log`. In development, console logs are also visible in the terminal. In packaged apps, logs are written through the platform log path for the `OpenChamber` app name.

Development builds use a separate user data directory named `OpenChamber Dev`, so dev state does not overwrite normal packaged app state.

## Things To Be Careful With

- Keep desktop-specific code in this package. Do not move OpenCode feature backend logic into Electron.
- Use hidden Windows process launches for background helpers. Avoid visible console flashes.
- Keep `@openchamber/web`, `bun-pty`, `node-pty`, and native modules external in `bundle-main.mjs`; bundling them can break Electron startup. Keep `early-startup.mjs` and `linux-window-blur-start.mjs` external too: the entry and main bundles must share their one instance.
- Keep `entry.mjs` small. Anything imported there delays Electron's `ready`; everything else belongs behind the `main.mjs` import.
- Rebuild native modules after dependency or Electron version changes.
- Test both HMR dev mode and bundled UI mode when changing startup, preload, routing, or packaged asset behavior.

## Quick Checks

```bash
bun run type-check:electron
bun run lint:electron
bun run electron:dev:bundled
```

For full repo validation before shipping:

```bash
bun run type-check
bun run lint
```
