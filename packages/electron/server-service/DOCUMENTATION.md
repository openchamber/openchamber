# Desktop server service

## Ownership

The desktop app's OpenChamber server as its own long-lived process. Packaged
builds start it instead of running the server in the Electron main process,
except the AppImage, whose mount point goes away when the app quits.
Development builds keep the server in main. `OPENCHAMBER_DESKTOP_SERVICE=1`
turns the service on anywhere and `=0` off, for diagnostics; with `0` main
first stops a service still running for the profile, so the two never open the
same data. The AppImage does the same with a service a `.deb` or `.rpm` install
left running for the profile. A registered macOS login agent, or a service
already answering for the profile, puts any other build in service mode
(`isServerServiceEnabled`, `serverServiceSwitch` in `desktop.mjs`). If the old
service will not stop, main fails to start rather than open the data beside it.

On Linux the app's own update stops the service before it installs the
package. apt or dnf can replace or remove the files without the app, so the
package scripts stop the services running from `/opt/<product>/`
(`resources/linux/after-install.tpl`, `after-remove.tpl`); each starts again
when its user opens the app. A window still open on the old version does not
bring the server back from the replaced files: when `app.asar` on disk is no
longer the file main started from (its inode, read through `original-fs`, since
Electron keeps reading the archive it opened), recovery relaunches the whole app
instead. Development builds skip this check.
An old service that holds the profile's endpoint but fails the handshake stops
startup with an error rather than counting as absent. On Windows the installer
finds the named processes by their path under the install folder.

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
- `oom-scope.mjs` gives the service a systemd scope of its own on Linux, so an
  out-of-memory kill of one process leaves the app running.
- `background.mjs` decides whether the server outlives the app, and serves the
  Settings commands. `locales.mjs` holds its native strings.
- `detached-update.mjs` answers a remote update check while no main is attached.

The default server's HTTP API, its auth and everything behind it stay in
`packages/web`. Windows, menus, the tray, dialogs, notifications while a window
is open, the updater and SSH stay in main.

## Blood launch

A build with `resources/openchamber-native` selects Blood. In development,
`OPENCHAMBER_DESKTOP_BLOOD_ROOT` selects an absolute unpacked distribution.
Both launchers use its `dist`. Unix runs `bin/openchamber-server` with exec.
Windows checks the PE architecture and native manifest, then starts
`libexec/server.exe` directly with a hidden window and a system-only
search path. An intermediate process would change the parent PID.
The [desktop input requirements](../scripts/DOCUMENTATION.md#blood-package)
exclude the temporary Windows and macOS check images. A selected
distribution must work on loopback with the existing private settings
directory. Both launchers use the saved desktop password and bind to all
IPv4 interfaces only when LAN access is enabled, the trimmed password is
nonempty and enterprise policy permits it. Blood rechecks policy and browser
authentication before binding. LAN browsers use the server's IP and port.
Blood refuses
projects containing the profile, so the default home directory becomes a
private workspace under Electron's user data. Set `OPENCHAMBER_OPENCODE_CWD`
to select a separate project.

With `OPENCHAMBER_BLOOD_OPENCODE_CLI`, `package:blood` installs the checked
Linux x64 executable as `resources/opencode-cli/opencode`. The service and
embedded launcher both use that private path without changing `PATH`.
On Linux, for a prepared server outside the checkout and distribution, set
`OPENCHAMBER_BLOOD_OPENCODE_BUNDLE` to its absolute directory instead.
The CLI and bundle inputs are mutually exclusive. The selected server
contributes to the service build ID.
Without either input Linux `package:blood` prefers `libexec/opencode-server` from
the distribution and falls back to the staged `resources/opencode-server`.
A `node_modules` bundle uses the distribution's checked
Core dependencies. Linux runs the selected bundle with Electron in Node mode.
Mac and Windows use the verified `libexec/opencode-server` inside the distribution.
Mac passes `serve.mjs` to the server, which uses the adjacent `node`. Windows
passes `launch.exe`. Blood starts the adjacent `node.exe` directly for
managed tools so the private pipe client is its immediate child.
Without a bundle the Linux launcher keeps its usual
CLI discovery. The running server reports conversation-only rewind support
separately from its version.

The launch key includes the distribution path, manifest and working directory.
Main sends its bearer over the authenticated control channel after matching
that key and before waiting for readiness. Detaching leaves the child running
under the normal background policy. The service sends each new window bearer
over an inherited Unix socket or Windows duplex byte pipe on fd 3. Blood
checks the peer PID and user against the parent and its own user, then
disables inheritance before launching children. The reactor replaces the window
key, retires the previous window's URL grants and streams, then acknowledges
the change. Other signed-in clients keep their streams. The service fails
closed if the channel breaks or the child cannot acknowledge a change.
The macOS login agent resolves Blood from the current app bundle. At login
the service starts without a window using a private temporary token. The
first window waits for startup and rotates that token before it can connect.
The launch key includes the LAN block reason because Blood reads it at
startup even when both configurations bind to loopback.
For update and rebuild decisions both desktop modes read `/api/desktop/idle`
on the child's loopback port with the current window token. A token rotation
or shutdown invalidates outstanding reads. Only a confirmed idle state with
zero working sessions permits installing on quit with the service kept alive.
Zero alone is insufficient because a terminal or queued message can be busy.
Terminal and dictation sockets use the renderer's short-lived URL grant.
On the packaged UI origin only a local owner grant is accepted. Main never
adds a bearer to an outgoing socket, even for the embedded server.
Both launchers opt in to notifications over that channel when a desktop
receiver exists. The child sends newline-delimited notification frames.
The single-byte acknowledgement separates successive windows. Only the main
connection that registered the current bearer receives notifications. A warm
reattach with the same bearer transfers that role without rotating the key.
The first notice for a new window can arrive in the same read as its
acknowledgement. A notification display failure must leave the channel open
for the next window.
For notices already on the UI stream, desktop delivery flags let the local
renderer skip a duplicate. If the bounded queue fills the renderer handles
the overflow. Core can also finish a turn with only a session ID. Blood
checks the session's known directory against the exact launch root and reads
the session again before notifying the attached window. These notices use
only fd 3, with no push or UI stream fallback. The child asks
for the desktop updater and the port of a machine linked over SSH on fd 4,
one numbered JSON line per call, so a long download does not hold up a port.
`desktopHostCalls` answers through main, or as an app without a window when
main is gone. Outside-file grants have no such channel.

## Invariants

- Session notifications posted while the app is closed name `host=local` in the link. The window that receives the click may have restored a remote machine.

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
- `oc-dev`'s Rebuild desktop app reads the running service before it replaces
  the app (`probe.mjs`). It connects as an observer, and only to a service
  whose challenge says it takes observers: the control server leaves an
  observer out of the windows it routes to, runs no attach or detach hooks,
  and closes it on shutdown like a window. An older service gets no hello at
  all. The probe reads `buildId` and asks `getWorkingSessions`: the number of
  sessions working, waiting on the user or running a background job (jobs
  read first, sessions after), and whether a relaunched app would keep this
  service (Keep working on and the launch settings unchanged, the
  `launchKey` main compares). A server that answers nothing about its work is
  "unknown", never "idle"; only a socket nobody listens on means "no server".
  It asks before installing when the new build replaces the server (another
  `buildId` from `build-id.mjs`, the one main and the login agent use) or the
  relaunch would not keep it, and that number is not 0.
- Main reuses a running service only when it is the same build and reads the
  same settings file (`buildId`, `launchKey`); otherwise it stops it and starts
  its own. A service that is stopping is waited out, never reused.
- The build is the server code, not the app: `buildId` is the app version, the
  hash of `service.mjs` and the hash `bundle-main.mjs` writes to
  `dist-bundle/server-build.json` over the web server build, the emitted SDK,
  the bundled OpenCode and `bun.lock` (whichever of them the build has; Nix
  writes it too). The packaged window's UI comes from the app's own
  resources, so a rebuild that changed only the UI keeps the running server and
  its sessions, and one that changed the server replaces it even at the same
  version. Without that file (a development checkout) only `service.mjs` counts.
  Both parts follow only what the service runs, so a rebuild of unchanged code
  gives the same id: `service.mjs` is bundled on its own (built with the other
  entries, Bun kept in it every export of a shared module any entry used, so a
  change to `main.mjs` moved it), and the server hash is taken over the web
  server as tsc built it, before `packages/web/scripts/bundle-server-runtime.mjs` bundles it in place
  (`server-build-view.mjs` leaves out the chunks a previous run left and reads
  the entry's runtime import one way). The bundle's chunk names follow the
  checkout path and its split follows what main imports, so hashing after it
  moved the id between worktrees and on main-only changes; the bundler script
  itself is hashed instead. The hash also skips type declarations, source maps
  and `.tsbuildinfo`, which tsc emits differently from identical sources (a
  Nix build's stack traces map through those maps; a rebuild that moves only
  them keeps the running server and its older line numbers). The skip is a list of build metadata, not a list of runtime files:
  a runtime file type nobody listed must move the id, since missing a server
  change leaves the app on old server code without a word.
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
- On Linux the service starts in a systemd scope of its own with
  `OOMPolicy=continue` (`oom-scope.mjs`). Chromium puts everything the app
  starts into one scope, `app-openchamber-<pid>.scope`, and with the default
  `OOMPolicy=stop` systemd stops a scope when the kernel kills any process in
  it. One runaway agent command then ends the window, the server and every
  session, with exit code 0 and no crash dump. In a scope of its own, only the
  process the kernel picked dies, and the server, OpenCode and the other
  sessions keep running.
  `systemd-run --scope` replaces itself with the server, so the pid main holds
  is the server's and the quit path still stops its process group. Before every
  start main tries the scope with a harmless command, without blocking its
  event loop and for at most two seconds. When that fails, because there is no
  systemd, no user bus, a systemd older than 253, a sandbox or a user manager
  that does not answer in time, the server starts directly as before, and the
  next start tries again. The AppImage, development
  builds and `OPENCHAMBER_DESKTOP_SERVICE=0` keep the server in main, inside
  Electron's scope, and are not covered.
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
  frame may call while its API is the local server. The page never waits for
  it: main sends `openchamber:boot-session-status-ready` once it holds the
  snapshot, and the UI takes it then or on any change of a directory's session
  list, marks each running session busy as soon as some list knows it, for up
  to 15 seconds and only while the snapshot is at most ten seconds old, and
  after the global list loads checks those sessions against the server's
  active list. A fresh or incomplete snapshot is never shown as idle.
- On a warm start (the service's control endpoint answers within 300 ms) main
  attaches at once instead of waiting for the first page to load; that wait
  only keeps a cold server start from competing with the page.

- With main attached, its electron-updater answers every update check and
  install. Without it the service only says what is offered: the installed app
  version against the desktop manifest of this platform and architecture, on the
  saved `desktopUpdateChannel`, from the mirror and then GitHub. The answer
  always carries `installBlocked: 'desktop-host'`, reports no usage, and a
  manifest neither source could give is an error, never "up to date".

## Decisions

### Why a closed app's update check reads the manifest and not npm

npm and the desktop app are published separately and have separate channels, so
the server package's check can offer a version with no desktop build, or miss
one. electron-updater itself needs Electron's `app`, which a process running as
Node does not have; the service reads the same manifests from the feeds in
`updater-feed.mjs`.

### Why the app's own executable as Node and not a bundled Node or Bun

It ships nothing new, runs the asar archive as is, and measured the lowest
total memory of the separate-process options (study on the Linux VM). Node and
Bun cannot resolve modules inside `app.asar` without a physical copy.

### Why the server gets its own systemd scope on Linux

Chromium creates `app-openchamber-<pid>.scope` before any app code runs, so the
app cannot give it a policy. A drop-in under
`~/.config/systemd/user/app-openchamber-.scope.d/` can, but that is the user's
systemd configuration and the app does not write there. Agent commands run
under the server, so a scope of its own with `OOMPolicy=continue` covers what
was seen: a build inside an agent session fills memory, the kernel kills it,
and the window, the server, OpenCode and the other sessions keep running. A
kill inside Electron's own scope, such as a renderer on a machine that is out
of memory altogether, still stops the app. The server then keeps running in its
scope for the grace period, or for good when the background setting allows it.

`systemd-run --user --scope` becomes the server in place, so the process
group, the inherited descriptors and the quit path are the ones a plain spawn
has. A transient service would make the user manager the server's parent, and
main could no longer stop its process group. The unit name is left to systemd,
since a fixed one collides with the scope of a server that is still stopping.

systemd 258 and newer expand `${NAME}` in a scope's command line, the
executable's path included, unless `--expand-environment=no` is passed; 253 has
no such option and never expands. The check therefore runs `test -n` on a
reference to a variable nobody sets, first with the option and then without
it, and uses a form only when the reference arrives unchanged. Reading the
version number instead would miss a distribution that changes the default.

The check for systemd is not remembered. One failure, such as a user manager
that is restarting or a machine under heavy load, would otherwise leave every
later start of the server in Electron's scope for the rest of the run. The
check takes tens of milliseconds and runs only when the server starts.

### Why the control endpoint is the lock and not a PID or lock file

A bound socket or named pipe disappears with its process, so the lock cannot go
stale the way a PID file does, and the same connection proves the owner is alive
and answers. PID checks alone mistake a reused PID for the owner.

### Why main mints the token and not the service

The window may load before the service answers, with the token already in its
runtime config. A token main owns survives a service restart, so the window
keeps working without a new token; the service only has to be told it again.

### Why the page does not wait for the boot snapshot

Holding the page until main had attached to the service (up to 1.5 s) and the
window's first requests until it took the snapshot made the row show running
in its first frame, but measured on the packaged Linux build it bought nothing:
over five warm starts each, the first painted frame came at 725 ms (median)
with the wait and 692 ms without, and the session row appeared already running
in the same frame in both, at 1521 and 1644 ms, with no idle-running-idle
flicker. With a session open (three starts each through its deep link) the
waits cost time: the row came at 1510 ms with them and 1351 without, the first
transcript message at 1898 and 1736. The row comes from the server's answer, which arrives after the
snapshot either way, so the snapshot lands before the row without delaying the
page. An instant start from cache wins over the first frame; a snapshot riding
on the runtime config or the init script arrived empty, since the page reads
those before main reaches the service.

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
On macOS each starts from the app's own helper stub (`<Product> Helper.app`)
with `--title`: libuv then checks the process in with LaunchServices under that
name as a background element, which is what Activity Monitor shows, and the stub
is already signed and notarized with the app. Separate helper bundles with
their own executables do not work: the stub finds Electron's framework only
when its executable name ends in ` Helper` or ` Helper (...)`, and otherwise
traps at start.

### Why login on macOS is a launchd agent and how it finds its profile

"Start at login" with the server kept running registers
`Contents/Library/LaunchAgents/<appId>.server.plist` through `SMAppService`
(`setLoginItemSettings({ type: 'agentService' })`, `login-agent.mjs`).
`after-pack.cjs` writes the plist; it runs the helper stub with
`ELECTRON_RUN_AS_NODE`, `--title=OpenChamber Server` and a one-line bootstrap
that imports `dist-bundle/agent.mjs` from the bundle it runs in. The agent only
starts the server at login, the way the app login item starts the app on the
other systems: it spawns the server detached, as main does, and exits. There is
no `KeepAlive` and `AbandonProcessGroup` is set, so launchd never owns the
server. Owned by launchd, a server main started or restarted ran unsupervised,
one the agent started came back after Quit and Stop Server or an update killed
it, and unregistering the agent (turning "keep running" or "start at login"
off) terminated the server under an open window. The agent exits without a
server when its settings or enterprise policy no longer keep the server running
without the app; a server it starts beside a running one exits on its own. It
applies the login shell environment before reading the policy, as main does.

"Start at login" stays one choice with two registrations: the agent while the
server keeps running after quit, the app login item otherwise. Main moves
whichever is on to the one that applies at startup and whenever "keep running"
changes (`reconcileMacLoginItems`), so Settings reads what actually starts and
never both; the switch reads on while either is registered and turning it off
clears both. Main reconciles after it imports the login shell environment, so
it reads the settings the shell's data directory points at. A registered agent,
or a server already answering for the profile, also puts main into service
mode, so an app opened without the flag attaches instead of starting a second
server. Main checks every server it attaches to, also the one it finds
after starting its own, and replaces one from another build or launch.

The agent cannot take its profile from the app name: every packaged build is
named OpenChamber, so a test build's agent would start the real profile. Main
writes the launch on every service start to
`~/Library/Application Support/<bundle id>/server-agent.json`, with the
profile, settings and logs paths and the data-location variables it runs with
(`OPENCHAMBER_DATA_DIR`, `XDG_*`, `OPENCHAMBER_RELAY_HOST`), never secrets. The
agent reads its bundle id from `Contents/Info.plist`, so it finds only its own
app's launch, and rebases bundle paths to the bundle it runs from, so an updated
or moved app starts its own files. It reads the login shell environment itself,
as main does.

### Why measured in PSS

Linux RSS counts the Electron framework's shared pages once per process, which
made the second process look about 100 MiB heavier than it is. On the packaged
Linux build at 60 s idle, the app as a whole read 665 to 668 MiB of PSS with the
server in main and 698 to 701 MiB with the service: main fell from 165 to 113
MiB and the service read 95 to 97 MiB.

On macOS the same measure is `footprint` (what Activity Monitor shows as
Memory). On the packaged arm64 build with a window open, 60 s idle, the app as
a whole read 478 MiB with the server in main and 482 MiB with the service in one
run, 525 against 471 in another, the GPU helper alone moving by 47 MiB between
them: main fell from about 120 to 73 MiB and the service read 84 MiB.

### Service lifecycle and environment notes

The control server must let the app read why a server stops; on Windows a destroyed pipe drops what was just written. The notifier tolerates `spawn` failing when the machine is out of file handles because the next notification still gets its turn. The previous service closes its channel before ending, so its exit can arrive a moment later.

A signed-in browser's URL key opens sockets from the packaged app's origin as it did on the Node server; a key nobody issued opens nothing. The server accepts requests before its OpenCode is up. Windows process listings are read in one PowerShell call because a question per process restarts PowerShell every time and busy Windows is slow at each start. The idle check uses a disposable home and private loopback like `blood-check.mjs`, and controls Core answers while exercising the real Blood work reader.

`blood.mjs` names the launch-decided variables so values inherited from another OpenChamber terminal cannot reach the server; Windows environment names are case-insensitive, and two spellings of one name would reach the server. It mirrors `stripAppImageLauncherEnv` from host-shared because the packaged smoke check runs this file unbundled and cannot import it. The user environment combines the app environment with login-shell knowledge and both path folders because the app alone leaves out the shell path when its own already looks like the user's.

Only one watcher is kept because the app service and Electron already watch the server. Background `openchamber serve` servers of versions that cannot share the profile, including the Node one, are taken over all-or-nothing on the same port and password; if one stays, as in a terminal or under a service manager, neither they nor this app could start. Windows cannot replace a program running from the app folder, and an AppImage's folder ends with the app. A server that starts right now signs its place a moment later. The failure reason must fit inside the app's 60 second wait for its service; a busy server on a cold disk answers the window late, and the update answer waits long enough to reach the browser that asked for it.
