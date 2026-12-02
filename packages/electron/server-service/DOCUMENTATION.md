# Desktop server service

## Ownership

The desktop app's OpenChamber server as its own long-lived process. With
`OPENCHAMBER_DESKTOP_SERVICE=1` the app starts it instead of running the server
in the Electron main process; that flag goes away once the service is the
default.

- `service.mjs` is the process. It runs under the app's own executable with
  `ELECTRON_RUN_AS_NODE=1`, applies the desktop's V8 flags and idle heap trim,
  takes the profile's control endpoint, then starts `startWebUiServer` with the
  port, LAN binding and password it reads from the settings itself
  (`../local-server-config.mjs`), so it can start without a window.
- `protocol.mjs` is the control channel both sides speak: the endpoint, the
  framing, the handshake and the request helpers.
- `control-server.mjs` is the service's end; `client.mjs` and `desktop.mjs` are
  main's end. `desktop.mjs` starts the process, hands it the window token, mirrors
  window focus and the runtime config into it, and brings it back when it goes
  away.
- `launch.mjs` is the contract between main and a service it starts: what main
  puts in the environment and what the service takes out of it again.
- `background.mjs` decides whether the server outlives the app, and serves the
  Settings commands. `locales.mjs` holds its native strings.

The server's HTTP API, its auth and everything behind it stay in
`packages/web`. Windows, menus, the tray, dialogs, notifications while a window
is open, the updater and SSH stay in main.

## Invariants

- One service per Electron profile (`userData`). The control endpoint is the
  lock: whoever binds it is the service; a second starter that finds it
  answering exits. A stale Unix socket is removed only under the bind lock, and
  the bind lock is taken over only from an owner that no longer runs.
- Nothing talks on the channel before both sides proved they hold the key the
  service wrote for this start (`run/server.key`, 0600). The key is written only
  after the endpoint is bound, so a losing starter never replaces it.
- Main mints the window's bearer token and hands it to every service it
  attaches to. The window keeps one token and one address across a service
  restart; main holds the window's requests to that address while the service
  is gone and releases them only after a service of this profile answered on it.
- Main reuses a running service only when it is the same build and reads the
  same settings file (`buildId`, `launchKey`); otherwise it stops it and starts
  its own. A service that is stopping is waited out, never reused.
- Secrets never go on the command line. The login shell snapshot goes in a 0600
  file the service reads and deletes. The service removes every launch variable
  and `ELECTRON_RUN_AS_NODE` from its own environment before it starts children.
- On Linux the service closes, first thing, the descriptors main handed down
  (`inherited-descriptors.mjs`). libuv starts children with fork and exec there
  and closes nothing, so the service would otherwise keep about 45 of
  Electron's descriptors (Local Storage and GPU cache files, sockets, the
  debugging port) open after main exits and hand them on to OpenCode. Right
  before the spawn main lists its descriptors without `O_CLOEXEC` in
  `OPENCHAMBER_SERVICE_INHERITED_FDS`; the service closes exactly those numbers
  and drops the variable. Matching by object instead is wrong: Electron opens
  `app.asar` without `O_CLOEXEC` in both processes, and closing the service's
  own copy kills its module loading. macOS and Windows children inherit
  nothing by default.
- A service without an attached main stops after the grace period
  (`OPENCHAMBER_SERVICE_LEASE_GRACE_MS`, 10 s), unless the background setting,
  the policy and the platform allow it to keep running; it checks them when the
  timer fires, so a change applies without a restart.
- Quit detaches from the service only when it is to keep running. Quit and Stop
  Server, an update install (asked for or on quit), an AppImage run, and the
  policy key `desktopBackgroundServer: false` stop it. Stopping has one 25 s
  deadline, inside the 35 s the quit path gives a server, then kills the
  service's process group and hands the OpenCode process to the existing
  fallback.
- The window gets a complete running-session snapshot only from a service that
  already ran (`complete: true`), once, through
  `openchamber:take-boot-session-status`, which only the main window's packaged
  frame may call while its API is the local server. The UI asks for it right
  after the session list loads, uses its statuses and turn starts when it is at
  most ten seconds old, and reads fresh state from the server next. A fresh or
  incomplete snapshot is never shown as idle.

## Decisions

### Why the app's own executable as Node and not a bundled Node or Bun

It ships nothing new, runs the asar archive as is, and measured the lowest
total memory of the separate-process options (study on the Linux VM). Node and
Bun cannot resolve modules inside `app.asar` without a physical copy.

### Why the control endpoint is the lock and not a PID or lock file

A bound socket or named pipe disappears with its process, so the lock cannot go
stale the way a PID file does, and the same connection proves the owner is alive
and answers. PID checks alone mistake a reused PID for the owner.

### Why main mints the token and not the service

The window may load before the service answers, with the token already in its
runtime config. A token main owns survives a service restart, so the window
keeps working without a new token; the service only has to be told it again.

### Why the first-frame snapshot is asked for after the list loads

The snapshot only helps once the window knows the sessions it names, and with
the packaged UI the window starts loading before main has reached the service:
early navigation releases the runtime config as soon as the port is predicted,
and the server start itself waits for that page. A snapshot riding on the
runtime config or the init script therefore arrived empty on every warm start.
By the time the list has loaded, the server answered, so main has read the
snapshot.

### Why every long-lived process gets its own name

Five rows called OpenChamber in a task manager tell nobody which one holds the
memory. Node's `--title` names the service `OpenChamber Server`, bundled OpenCode
`OpenCode`, and the server's helpers `OpenChamber Git`, `OpenChamber Files` and
`OpenChamber Extension <id>` (`packages/web/server/lib/process-title.ts`). On
Linux that sets the process name (`comm`, cut at 15 bytes) and the command line
`ps` shows; the command line then no longer names the script, and nothing in
OpenChamber identifies its processes by command line. Under Bun the flag is left
out. Windows and macOS name a process after its executable. On Windows the
installer hard-links `OpenChamber Server.exe`, `OpenCode.exe`, `OpenChamber
Git.exe`, `OpenChamber Files.exe` and `OpenChamber Extension.exe` to
`OpenChamber.exe` (`resources/installer.nsh`; the same signed file, no extra
disk), and `titledExecutable` starts each process from its link when it exists.
Extensions share one name there. The installer finds running processes by
their path under the install folder, so it stops these before replacing files.
macOS still needs helper bundles.

### Why measured in PSS

Linux RSS counts the Electron framework's shared pages once per process, which
made the second process look about 100 MiB heavier than it is. On the packaged
Linux build at 60 s idle, the app as a whole read 665 to 668 MiB of PSS with the
server in main and 698 to 701 MiB with the service: main fell from 165 to 113
MiB and the service read 95 to 97 MiB.
