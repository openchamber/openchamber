# Self-update

## Ownership

This module owns OpenChamber's own update routes: the update check, release notes, installation and restart, and the models metadata and Zen model list routes registered beside them. Package-manager detection lives in `../package-manager.js`; the release notes source lives in `../changelog`.

## Invariants

- A failed install never leaves the server stopped. The install-and-restart
  scripts (POSIX and Windows) run the restart command after the install
  whatever its result, so a failure brings back the version still installed.
  A failure also leaves `<data dir>/update-install.failed`; the systemd job
  and the Supervisor install leave it too, with their server still running.
  Starting an install deletes the file, and while it exists
  completion polls (`updateStatus=true`) get 503 `UPDATE_INSTALL_FAILED` with
  the running `currentVersion`, so the update dialog says the update failed
  and which version still runs. `openchamber update` likewise starts the
  instances it stopped again before it reports the failure.
- Before the script starts, the server closes through `gracefulShutdown`
  (capped at 15 seconds), which stops the managed OpenCode. A bare
  `process.exit` left that OpenCode running after the server was gone. The
  process exits after the spawn either way, with code 1 if the script could
  not start, so a closed server never stays up without a listener.
- A paired hub may call the update check and the install route
  (`isHubCaller`, the hub's client token). Its check never reports usage, and
  in enterprise mode both answer it 403 `enterprise_mode` while this
  computer's own window still checks and updates. The hub reaches these routes
  through its `node/update-*` aliases (`../nodes/DOCUMENTATION.md`, *Policy*).
- Restarted OpenChamber servers receive the existing UI password through the update child's environment because flags appear in process lists and logs. Batch log text escapes command syntax and percent expansion, and restart commands double literal percent characters so cmd preserves them.

## Modules

- `packages/web/server/lib/self-update/openchamber-routes.ts`: OpenChamber update and models metadata route registration.

## Public exports (openchamber-routes.ts)
Browser completion checks use `appType=web&updateStatus=true` to stay on the
Desktop Host's native updater. A rejected native restart is retained in the
server process and returned to these polls as `DESKTOP_UPDATE_RESTART_FAILED`;
ordinary availability checks remain usable so a browser reload can offer a
retry. Starting another installation clears the previous restart error.
The shared UI's `lib/web-update.ts` parses install/check responses and waits
for the installed native target version, rather than treating absence of a
newer release as installation success. Poll requests have individual deadlines
within a ten-minute overall deadline. A server that refused connections and then answers on
its previous version ends the wait as a failed update, so the dialog says which
version still runs instead of waiting out the deadline; a timed-out check is no
proof of a restart and does not count.

- `registerOpenChamberRoutes(app, dependencies)`: registers OpenChamber endpoints:
  - `GET /api/openchamber/update-shells` returns the serving PID, the systemd unit that owns the server (or null, also under Supervisor), and `idle`, `busy` or `unknown` for the CLI. The normal API authentication applies. It returns no command text or directories. Only shells owned by the managed OpenCode can block the restart. External and shared servers keep running independently.
  - `GET /api/openchamber/update-check`
    - Web server checks compare against the running process's startup
      `openchamberVersion`, so files replaced on disk while an update is still
      installing cannot report the new version before the server restarts.
    - A server installed from npm follows the update channel picked in
      Settings → About (`serverUpdateChannel` in `settings.json`; without a
      pick, Canary for a Canary build and Stable otherwise). On Canary the
      target is the `canary` npm dist-tag, published nightly by
      `.github/workflows/canary.yml`; Stable from a Canary build offers the
      `latest` dist-tag even though it is older, which is the way back. Both
      read npm, since the website API serves only the release; it still gets
      the check-in. The install route and `openchamber update` read the same
      channel through `checkForUpdates`. A registry that cannot be read makes
      the check fail with the cause in `error`, also when the website API
      offers a release, since npm must confirm it before an install. The
      cause is the HTTP status, the network error code or the error's name,
      never its message: Node's fetch quotes an invalid `Authorization` value. The desktop app keeps its own
      `desktopUpdateChannel`. The Android app ships only as Canary until it
      has a store release: every Android build, an APK from an earlier release
      included, is offered the newest APK of the `canary` GitHub pre-release, downloaded from the R2 mirror (`downloads.openchamber.dev/desktop/canary/`) once canary.yml put it there. Other app types stay on releases.
  - `GET /api/openchamber/release-notes?version=&since=`
    - Settings → About shows these. The answer is the releases of `version` as data, `{ releases: [{ version, date, title, intro, groups: [{ key, bullets }] }] }`,
      read from the website API's `/v1/changelog/full`, which keeps the last
      good copy through a GitHub outage, else from `changelog/index.json` on
      `main`; a Canary version reads the Canary nights
      (`lib/changelog/update-notes.js`). With an older `since`
      it lists what an update brings, `(since, version]`; otherwise `version`
      alone. An empty list means the changelog has no notes for it; 502 means
      no source could be read, so the page never shows an outage as "no notes".
  - `POST /api/openchamber/update-install`
    - A Linux npm update with a confirmed permission denial answers 409
      `UPDATE_NPM_PERMISSION_DENIED` before clearing the previous status,
      starting an install, or stopping the server. The response carries the
      directory for the localized dialog and complete terminal guidance in
      `error` for older clients. It never runs `sudo`.
    - A release that needs a newer OpenCode than this server runs answers 409
      `OPENCODE_TOO_OLD` before any command runs, and the update check marks
      it `installBlocked: 'opencode-version'` with `requiredOpenCodeVersion`
      and `openCodeVersion`, ahead of the other blocks except `container`,
      whose answer carries both versions so clients add the warning to the host
      steps; clients keep the Update
      button disabled with the reason under it. The new build would refuse to
      start against that OpenCode, and an external one cannot be updated from
      the app. The requirement is `engines.opencode` (`>=2.2.4`) in the
      release's published `package.json`, which repeats
      `MINIMUM_OPENCODE_VERSION` (a test keeps the two equal). A release
      without the field, a registry that cannot be read, or an OpenCode
      version that cannot be read blocks nothing. Desktop-managed hosts update
      through `electron-updater`, whose feed carries no requirement.
    - A copy no package manager installed answers 409 before any command
      runs: a global install would add a second copy and leave the running
      one as it is. Detection reports such a copy as `unmanaged-install` when
      no package manager claims it and its path is outside any `node_modules`
      folder: an unpacked tarball, the Docker image, a source checkout. A copy
      inside `node_modules` that no check attributes keeps `default-fallback`
      and the npm install, since a version manager's npm may still own it.
      The update check marks an
      unmanaged copy's update `installBlocked: 'manual-install'`, and a
      foreground server without a service manager `installBlocked:
      'service-manager'`, so clients show manual steps in place of an Update
      button.
    - Desktop-managed hosts delegate authenticated Web update requests to the Electron main process, which checks, downloads, and applies the update through `electron-updater` before restarting the host. A host installed from a Linux `.deb` or `.rpm` asks for the administrator password on its own screen, so its check reports `installBlocked: 'desktop-host'` and the install route answers 409 `DESKTOP_UPDATE_LOCAL_ONLY` before anything stops; clients say to update on that computer. While the desktop app is closed, its
      server service answers the check itself from the desktop release
      manifests (`packages/electron/server-service/DOCUMENTATION.md`); the npm
      channel and dist-tags never decide for a desktop host.
    - Foreground servers running under a systemd unit check for managed shell
      commands before queuing the install. A running command or an incomplete
      check returns 409. The transient unit installs the package and sets the
      new release aside (*Why the old release stays in place until the
      restart*). The running server checks again when the unit ends and
      restarts only on a confirmed idle result. A late refusal leaves the
      original process running on its own files. Completion polls return
      `UPDATE_RESTART_FAILED`, and a retry restarts into the release already
      set aside instead of installing it again. Polls report the running
      version until the new process answers them.
    - `systemd-run --wait` tracks each transient unit. A slow start is not a
      failure: after five seconds the route answers and keeps tracking. If the
      client dies or reports an error, the unit may still be running, so the
      guard against a second install holds until `systemctl show` reports the
      unit inactive. Installer output stays in the unit's journal, which is why
      the client runs without `--pipe`.
      `OPENCHAMBER_SYSTEMD_UNIT` overrides the default `openchamber.service`.
      The job goes to the manager that started the server: the user manager when
      systemd set `MANAGERPID` (it does so only for user units), else the system
      manager, which has no user bus to reach (#7429). Only a system unit whose
      server runs as root updates in-app: a system-manager job runs as root with
      the server's `PATH`, so for a non-root system unit the route answers 409
      `SYSTEM_UNIT_UPDATE_MANUAL`, before any job is queued and with the service
      left running. It names no command: the server's package manager may sit in
      the service account's home, which root must not run. The job starts with the
      manager's environment, so the route forwards `HOME` and the global-prefix
      variables (`NPM_CONFIG_PREFIX`, `BUN_INSTALL`, `PNPM_HOME`) that pick where
      the server's copy is installed. A system manager that refuses
      the job for a root unit answers 409 with its error. `openchamber update`
      from a shell still restarts only the user unit (#7429 stays open for it).
    - Foreground servers running under a macOS launchd User LaunchAgent update the
      package and trigger a `launchctl kickstart` (with a `launchctl bootstrap`
      fallback, as `openchamber startup enable` uses) against
      `~/Library/LaunchAgents/dev.openchamber.web.plist`. The server counts as the
      LaunchAgent only when the plist exists and launchd set `XPC_SERVICE_NAME` to
      its label, so a manual `serve --foreground` keeps the 409.
    - Foreground servers running under Supervisor update only when
      `supervisorctl pid <group>:<program>` answers with this server's own pid.
      That proves both that supervisord owns the process and that this account
      may control it; `SUPERVISOR_ENABLED` alone is inherited by every child, a
      terminal included. The route then runs the install and
      `supervisorctl restart` in one detached shell while the server stays
      online. A failed install or a refused restart writes
      `update-install.failed` and leaves the server running. A second request
      during the install answers with the version being installed. An unconfirmed
      Supervisor server is refused like any other foreground server, and its
      inherited systemd `INVOCATION_ID` is ignored, because that names
      supervisord's unit.
    - In a container (`/.dockerenv`, `CONTAINER`, `container=docker`) an update is
      offered only when Supervisor is confirmed as above, or when the systemd
      unit can queue the job and `systemctl show` gives this server as its
      `MainPID`: the default unit name is a guess, and restarting another unit
      would leave this server on replaced files. Everything else, a CLI daemon and the published image
      included, reports `installBlocked: 'container'`, and the install route
      answers 409 `CONTAINER_UPDATE_MANUAL` before any file is replaced. Both
      read `resolveInstallBlock`, so the button and the refusal agree. Clients
      show how to update from the host. They never name `openchamber update`:
      it stops the server, which ends a container whose PID 1 is that server.
    - On Windows the install-and-restart script is written to
      `<data dir>/update-install.cmd` before the response and run with
      `cmd.exe /c <file>`. A newline ends a `cmd.exe /c` command line, so the
      same script passed as an argument ran nothing and exited 0; the batch
      file keeps every line. The package-manager line is `call`ed because
      npm, pnpm and yarn are `.cmd` shims that would otherwise end the script,
      the pre-install pause is a loopback `ping` because `timeout` rejects a
      detached child's stdin, and the file deletes itself on its last line
      because the restart command carries the server's flags. If the file
      cannot be written the route answers 500 and the server keeps running.
      The server is closed before the batch is spawned: on Windows the
      detached child inherits the listening socket and would hold the port
      for the whole batch, so the restart inside it failed with "port already
      in use" and the update ended with no server.
  - `GET /api/openchamber/models-metadata`
  - `GET /api/zen/models`

### Why the running server checks shells twice

A session shell can run with no active agent or background job. The server
checks the shell list of each loaded OpenCode location under one deadline.
Reading every saved project would start locations and their MCP servers.
On Linux a command can survive location eviction in OpenCode's process
daemon. When the API lists no running commands, the server also checks
`/proc` for live children without a controlling terminal under OpenCode's
`opencode-pty` child. The PID from `/api/info` must be the managed launcher
or one of its descendants: a wrapper may stay alive as the server's parent.
Interactive PTYs have a controlling terminal.
An unreadable process tree leaves the state unknown.

The systemd service stays online during installation, so a command can start
after the first check. Keeping the second check in the server keeps its
OpenCode credentials out of the transient unit. Neither check reserves the
server against new work after the last read.

### Why the old release stays in place until the restart

The running server loads modules, workers and UI files from its package folder
long after start. When a command started during the install and the restart was
held, the old process went on with the new release's files. `retained-release.ts`
copies the folder before the install. After it, the copy goes back to the live
path and the new release waits beside it as `.<folder>.openchamber-next-<version>`.
Two renames activate it right before the restart. A restart that fails or is
cancelled swaps them back, so a server that is still alive always has its own
files. The restart runs in its own transient unit: it outlives the server and
deletes the old copy once the server's process is gone.

The package manager still works on the live path, so files change under the
running server during the install itself. Installing elsewhere and moving the
result was rejected: pnpm shims and lock files record absolute paths, and each
manager needs its own redirection. The unit of swapping is the package folder
for npm, which nests dependencies inside it, and the shared `node_modules` (or
pnpm's `global` folder) for the others. If another global package changed in the
meantime, the release set aside is stale and the retry installs again.

The copy gets its `previous` name by a rename, so a folder under that name is
always complete. When an install unit is killed (out of memory, a cancelled
job), its script cannot clean up: the server puts that copy back once systemd
confirms the unit stopped, before it allows another install.

A browser install and `openchamber update` are separate processes working on the
same folder. Both take the lock file beside it (`release-lock.ts`) before they
touch anything and keep it until the restart or the recovery. The lock names its
process and, for the server, the transient unit: the unit outlives a server
that stops midway. A lock is stale only when both are gone. An unreadable unit
state counts as held.

### Why launch options retain decoded JSON types

The instance file has no schema validation. Its fields retain JSON types until
an operation needs a string. Non-null primitive documents still behave like
missing fields; a null document and a truthy non-string host retain the original
property-access errors. The host guard preserves the error before either shell
command is built.

The UI password passes unchanged through `withUserEnv`. Node converts environment
values when spawning the update child. The local `child-process.d.ts` overload
describes that existing acceptance for ignored or numeric output descriptors;
it leaves pipe-returning overloads unchanged. The shared environment helper's
generic value type describes its existing spread without claiming validation.

### Why desktop updater methods need no repeated callable checks

Server composition admits the desktop updater only after checking all 3 methods.
The route dependency uses that contract and retains the absent-updater response.
Request query, header and environment strings still use primitive-string checks.
Thrown values retain optional `name` access without requiring an `Error` instance,
so plain objects and primitive throws keep their status-code behavior.

### Why the OpenCode requirement rides in `package.json` and not in the update check's answer

The running build cannot know what a later release needs, so the release has to
say it. The npm server installs that release from the registry, so
`engines.opencode` in the published `package.json` reaches the check through
`bun publish`, with no change to the website API, the R2 mirror or the release
workflows. npm (even with `engine-strict`) and bun install a package whose
`engines` names OpenCode.

### Why Supervisor updates restart through `supervisorctl`

Exiting after the install and counting on `autorestart` was rejected: with
`autorestart=false`, or with the exit code listed in `exitcodes`, the server
stays down, and Supervisor reports neither `autorestart` to its children nor
through its API. `supervisorctl restart` stops and starts the program whatever
its policy, and needs the same control access the pid check has just proved.
The install runs before the restart so supervisord never starts a half-replaced
package. Leaving the old process running after an in-place install was rejected
too: its lazy imports ask for chunks npm has already removed (#8862).
