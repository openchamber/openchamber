# Server unavailable screen

## Ownership

`ServerUnavailableScreen` covers the app while the server the window talks to does not answer. `lib/serverAvailability.ts` owns when it shows: it follows the config store's connection state and reads health itself only while the connection is down. The chat's own load errors, the sign-in gate and the startup recovery screen belong to their modules.

## Invariants

- It is the one place a dead server is reported. A session or directory read that fails while the app shows a cached copy keeps showing the copy; nothing per session or per directory offers a retry for a server that is down.
- Health is read only while the connection is down, after a 6 s grace period, every 5 s while the screen shows, and never while the window is hidden. A connected app makes no health requests for it.
- The verdict comes from OpenChamber's `/health`: no answer means OpenChamber is down (`server`); OpenCode not ready with `lastOpenCodeError` set means OpenCode is down (`opencode`); not ready without an error is a start or a restart, and shows nothing (the server reports no separate starting flag: `openCodeRunning` is false until OpenCode is ready). VS Code has no OpenChamber server, so OpenCode's own health decides there.
- The Capacitor app without a configured server checks nothing: its server picker stays reachable.
- A runtime switch while a check is in flight discards that answer and starts the new runtime's grace period.
- Coming back to a hidden window with the connection down starts the grace period again, and an answer to a check the window left behind is discarded. A screen that already shows stays up and is rechecked at once.
- The desktop window on its own local server never shows the screen while main is still starting that server. Main holds the window's requests to the server's address until it listens, so a health request then times out instead of being refused; until the server has answered once in this page, or main reported it already started when the page loaded (`__OPENCHAMBER_LOCAL_SERVER_STARTED__`), that timeout reads as starting. A startup that fails ends the app in main, so only a server that was up and went away shows the screen.
- The app stays mounted under the screen, cached content included, and the screen leaves on its own once the connection is back. While it shows, the startup recovery screen does not replace the app.
- A desktop window on a remote host offers the host switcher under either verdict: with that host's OpenCode down, Restart OpenCode may not bring it back from here, and the way out is another host.
- The screen sits above everything portalled to `document.body`, so what it opens renders into an overlay layer right after it at the same level (`OverlayContainerContext`): the switcher's dialogs, and Settings when the switcher's Add instance asks for it. The layer stays mounted while the screen is away, so Settings opened from the screen stays open and keeps its state when the connection comes back.

## Actions per runtime

| Runtime | OpenCode down | OpenChamber down |
|---|---|---|
| Desktop, local server | Restart OpenCode (server reload route) | Restart OpenChamber (`desktop_restart`) |
| Desktop, remote host | Restart OpenCode, host switcher | Host switcher; nothing to restart from here |
| Web, hosted mobile | Restart OpenCode | Check again only |
| Capacitor | Restart OpenCode | Check again only |
| VS Code | Restart through the extension (`settings.restartOpenCode`) | Same |

Every variant offers Check again and Copy logs, the diagnostic log `lib/diagnostics` builds (`buildDiagnosticLog`), copied to the clipboard.

## Decisions

### Why coming back to the app waits and does not check at once

Android cuts a backgrounded app's network after 5 s, so a phone returns disconnected almost every time, and name lookups can stall for 5 s after the return (measured on Android 17). A check made at that moment times out against a healthy server and covers the app each time the user comes back. After the grace period the network is usually back, so the check gets an answer even when the stream has not reconnected yet.

### Why a watcher of its own and not the event stream's reconnect state

A stream drop happens on every network blip and sleep, and its reconnect pacing is built to stay quiet. The screen needs a verdict about the server, so it asks the server's health once the connection has been down past a grace period, and only then. The startup connection check already retries for seconds, so a launch against a dead server shows the cached UI first and the screen after.

### Why the screen renders beside the sign-in gate and not inside the app

`App.tsx`, `MobileApp.tsx` and `VSCodeApp` render different roots, and the screen must stay up when the app shows its startup recovery or when `SessionAuthGate` cannot reach the server at launch and shows its own network error. The entry files (`main.tsx`, `apps/renderMobileApp.tsx`, `apps/renderVSCodeApp.tsx`) render it beside the gate with the same runtime APIs and start the watcher before the first render. A locked or rate-limited gate still answers, so the screen stays away there.

### Why an overlay layer beside the screen and not the screen element itself

Dialogs rendered into the screen's own element are removed with it. The screen leaves by itself as soon as the server answers, which would take down a Settings window the user is typing in. A layer that outlives the screen keeps that window; a dialog the screen itself owns still closes with it, because React unmounts it.
