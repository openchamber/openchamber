# Isolated Blood launcher

`createNativeHost({ binary, directory, profile, dist, version, connectDesktop })`
returns `{ startWebUiServer }` for a disposable launch. Supply a trusted absolute
executable and separate canonical fixture directories in `/tmp/opencode`. The
caller creates a private `oc-profile-*` and removes it after `stop()` or a failed
start. Use one profile per running server. The child receives only local fixture
settings. It has no managed OpenCode, tunnel or external upstream. The launcher
owns signals and process exit.

The child reports its own bound port on stderr. A successful Blood `/health`
response establishes HTTP readiness. `isReady()` reflects OpenCode readiness,
which is false in this configuration. `onReady({ port, pid })` runs before
handoff. `onExit({ pid, code, signal, stopping })` runs on close, including a
failed bind. The optional `signal` cancels startup or stops the running child.
`stop({ exitProcess: false })` and `closed` share one completion promise.
When the launcher has `process.send`, startup waits for acknowledgement of
`openchamber:ready`. The test supplies a private `ipc` object in its place.
The host sends SIGTERM to its child and escalates after four seconds. The
launcher must await stop before quitting. Abrupt parent death can orphan the
child because the server does not yet monitor a parent descriptor.

`connectDesktop(callbacks)` is a synchronous trusted JS subscription returning
an unsubscribe function. It must never accept renderer messages directly.
Retained callbacks refuse calls after shutdown. The check drives this boundary
from JS. Native desktop event production and Electron integration belong to DESK.
Unsupported controls throw or return unknown. Electron shares the child lifecycle
through `launchBloodChild`. Its adapter supplies the persistent profile and
desktop environment separately from `createNativeHost`'s fixture checks.

The [embedded npm API](../distribution/npm/DOCUMENTATION.md#embedded-server)
also uses `launchBloodChild`. Only this host sets `embeddedDir`. Its existing
Node listener owns the requested TCP port before launch. The child binds a
private Unix socket and acknowledges `Embedded HTTP ready`. The host checks
health on that socket with the public Host value and its own bearer before
accepting requests. A missing IPC acknowledgement fails startup.
On Windows the npm host reaches that socket through the launcher's local
named pipe. The launcher checks the connecting process against its pinned
Node parent and watches for parent exit. Updater and SSH callbacks travel
on the inherited standard streams, never on HTTP or Electron's descriptor 3.

From `packages/server-blood`, use Node 24 or Bun:

```sh
bash isolated.sh node host/check.mjs /absolute/path/to/openchamber-server
```

The check prints the binary digest and uses only loopback and disposable
directories. It verifies the configured port, bind error and startup IPC.

### Host control protocol notes

The host answers calls a server makes to its owner program, one per line with the call number and its JSON, and the answer repeats the number. The `installed` callback runs after an installed update and may return a ticket for the server. The server takes requests before its OpenCode is up, and OpenCode can restart later; a failed health read is ignored so the next look may succeed.
