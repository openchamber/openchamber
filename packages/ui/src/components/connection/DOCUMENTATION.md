# Connection recovery

## Ownership

`ServerUnavailableScreen` shows recovery actions when the server does not answer. `lib/serverAvailability.ts` follows the config store and checks health only while the connection is down. The sign-in gate and the instance picker own their own recovery.

## Invariants

- It is the one place a dead server is reported. A session or directory read that fails while the app shows a cached copy keeps showing the copy; nothing per session or per directory offers a retry for a server that is down.
- Health is read only while the connection is down, after a 6 s grace period, every 5 s while the screen shows, and never while the window is hidden. A connected app makes no health requests for it.
- The verdict comes from OpenChamber's `/health`: no answer means OpenChamber is down (`server`); OpenCode not ready with `lastOpenCodeError` set means OpenCode is down (`opencode`); not ready without an error is a start or a restart, and shows nothing (the server reports no separate starting flag: `openCodeRunning` is false until OpenCode is ready). VS Code has no OpenChamber server, so OpenCode's own health decides there.
- The Capacitor app without a configured server checks nothing: its server picker stays reachable.
- A runtime switch while a check is in flight discards that answer and starts the new runtime's grace period.
- Coming back to a hidden window with the connection down starts the grace period again, and an answer to a check the window left behind is discarded. A screen that already shows stays up and is rechecked at once.
- The desktop window on its own local server never shows the screen while main is still starting that server. Main holds the window's requests to the server's address until it listens, so a health request then times out instead of being refused; until the server has answered once in this page, or main reported it already started when the page loaded (`__OPENCHAMBER_LOCAL_SERVER_STARTED__`), that timeout reads as starting. A startup that fails ends the app in main, so only a server that was up and went away shows the screen.
- After a successful connection to this instance, one status notice appears beside the visible composer or in the window chrome. It never takes focus. The transcript and editor stay mounted. The notice goes away when the connection returns. A warm notice above the composer keeps its own line: the btw, permission and form docks anchor above it and do not cover it, including while mobile viewport pinning fixes the composer form in place.
- A different runtime clears the record of a successful connection. A route change within the same instance keeps it. Before the first connection the existing full recovery screen stays beside the sign-in gate. Mini Chat keeps its original cold start. Capacitor keeps its picker when there is no endpoint.
- After the first connection, an unavailable health verdict disables chat submissions and visible Stop controls. A stream drop without a verdict keeps the normal send and retry path. The editor, local attachments and text selection remain available. Stop shortcuts and shared abort paths still attempt to stop the turn.
- The full screen leaves on its own when the connection returns. It covers the app without replacing it.
- A desktop window on a remote host offers the host switcher for either verdict, in the full screen and in the notice's Connection options.
- The Capacitor app's Use another server (`ServerListButton`) stops automatic reconnection before it switches to the disconnected runtime, so the server list stays on screen. It renders nothing in other runtimes. The OpenCode compatibility page offers the same button.
- The host switcher renders its dialogs in the recovery overlay layer (`OverlayContainerContext`). Add instance opens Settings in that same layer, which stays mounted after recovery.

## Actions per runtime

| Runtime | OpenCode down | OpenChamber down |
|---|---|---|
| Desktop, local server | Restart OpenCode (server reload route) | Restart OpenChamber (`desktop_restart`) |
| Desktop, remote host | Restart OpenCode, host switcher | Host switcher; nothing to restart from here |
| Web, hosted mobile | Restart OpenCode | Check again only |
| Capacitor | Restart OpenCode | Check again also probes the selected instance's routes; Use another server |
| VS Code | Restart through the extension (`settings.restartOpenCode`) | Same |

Every variant offers Check again and Copy logs, the diagnostic log `lib/diagnostics` builds (`buildDiagnosticLog`), copied to the clipboard.

## Decisions

### Why coming back to the app waits and does not check at once

Android cuts a backgrounded app's network after 5 s, so a phone returns disconnected almost every time, and name lookups can stall for 5 s after the return (measured on Android 17). A check made at that moment times out against a healthy server and covers the app each time the user comes back. After the grace period the network is usually back, so the check gets an answer even when the stream has not reconnected yet.

### Why a watcher of its own and not the event stream's reconnect state

A stream drop happens on every network blip and sleep, and its reconnect pacing is built to stay quiet. The screen needs a verdict about the server, so it asks the server's health once the connection has been down past a grace period, and only then. The startup connection check already retries for seconds, so a launch against a dead server shows the cached UI first and the screen after.

### Why one notice can move between the composer and the window chrome

Each runtime starts the watcher before rendering. One notice uses the active composer's slot when present. It stays reachable in other views without putting a second live status message over the transcript. Cold recovery can still offer its actions when the sign-in gate cannot reach the server.

### Why the full screen sits beside the sign-in gate

When `SessionAuthGate` cannot reach the server at launch, it shows its own network error. The full recovery screen can still offer actions beside the gate. A locked or rate-limited gate still answers, so the screen stays away.

### Why the overlay layer outlives the recovery UI

The full screen covers dialogs rendered into `document.body`. The overlay layer sits above the screen and keeps Settings open when the connection returns. The switcher dialog still closes when the recovery UI leaves.
