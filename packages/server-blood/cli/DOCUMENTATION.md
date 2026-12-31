# Private CLI

`createCliServer(config)` in `server.mjs` returns `startWebUiServer(options)`
for an isolated sibling of the built web CLI. Use Bun and `serve --foreground
--api-only --host 127.0.0.1`. The CLI owns its PID file and signals, sets
`attachSignals: false` and `exitOnShutdown: false`, and awaits
`stop({exitProcess:false})`. The listener reports the launcher's PID at
`/api/system/info`, proxies Blood `/health` and closes with the native child.
There is no public shutdown endpoint. CLI stop uses its PID fallback.
For `serve --daemon`, the staged server entry calls `serveDaemon(startWebUiServer)`
only when run as main. The parent receives the adapter port through IPC after
the listener binds. SIGINT and SIGTERM stop the private child.

Supply trusted `binary`, `directory` and `profile` as for
`../host/controller.mjs`. Give each instance its own random `desktopClientToken`
and keep the matching `desktopLocalClientToken` and `desktopLocalPort` in its
private CLI settings. Bind `project` to the ID from `projects.list` for this
canonical directory. The private disposable fixture uses one launcher and
one writer. Never expose a launcher token to the UI or pass server internals,
release permissions, Git write switches or OpenCode credentials to the CLI.

## Authority and dispatch

`client` is the absolute path to the executable built from `client/main.blood`
with `occaller`, `ocdispatch` and `ocsession`. All client frames travel over
private stdin. The adapter checks loopback host, bearer, browser headers,
method, body size and media type before admission. Only the handler builds the
scope. Supply synchronous functions from the trusted owner:

* `authorize({action,directory,project,sessionId,taskId,input})` must return
  exactly `true` for the current identity, project, operation and target.
  Expect repeated checks before and after owner I/O. Enforce all local grants,
  session ownership, placement, trust and execution policy. The HTTP client
  cannot choose the owner endpoint or grant itself write access.
* `pending(sessionId)` returns a current array of public waiting requests for
  an active session. An empty array confirms no requests. Unknown fails closed.
* Optional `cancelled(scope)` supplies live host cancellation in addition
  to the HTTP abort signal. Cancellation after a prompt cannot undo it.

The adapter sends its bearer and pinned `x-opencode-directory` to a child on a
private ephemeral port. Only `projects.list`, `models.list`, `session.list`
and `session.status` use read-only CALL. The owner checks scope on status
before the adapter reads `/api/session/{id}` and `/api/session/{id}/message`.
SESSION validates rows and projects message pages. The adapter caps history at
32 pages and 16 MiB. SESSION and SEND check payloads and receipts for plain
create and send. Writes use owner `POST /api/session` and
`POST /api/session/{id}/prompt`. A prompt acknowledgement is distinct from
activity. The Blood wait decision requires observed activity followed by idle,
a new completed assistant message, or a terminal wait for user input. A failed
status read never becomes idle. The host supplies clocks and sleeps.

No automatic retry follows an uncertain write. Reconcile a failed create or
send against OpenCode before retrying. The gate serializes writes inside this
adapter through receipt, not across other clients or the wait loop. A shared
install would require the server's own atomic admission and session lock.
Enable `ownerFork: true` only for a disposable launcher whose child has
`OPENCHAMBER_LOCAL_OWNER_FORK=1` and `OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE=1`,
an external synthetic loopback upstream, no UI and no managed provider.
`POST /api/session/{sourceSessionId}/fork` takes `{prompt,messageId?}`.
The owner detaches inherited grants before the prompt. Validate its six
public receipt fields and wait on the new ID. No fallback or retry.
Without that opt-in fork fails closed. Slash commands, worktrees, explicit
models, goals and remote dispatch fail before writing. Do not emulate fork by
copying a session or enable writes on CALL.

## Schedule host

Optional `scheduler` binds a private project snapshot to `schedule/main.blood`
with `ocschedule`, `ocqueue` and `ocdispatch`. Provide `client`, `owner`,
`now()`, unused task ID `fresh()` and unique run ID `ticket()`. `read()` must
load the whole configuration and `commit(before,next)` compare and atomically
replace it or throw. `cancel(taskId)` and `publish(event)` are synchronous.
`enqueue(sessionId,directory,payload,{project,id,run})` returns `{queued:true}`
only after saving the queue entry. Optional `complete()` confirms `"sent"` for
the synchronous recording queue. Interrupted claims need reconciliation by
the owner. Never replay an uncertain enqueue.

This slice covers local UTC tasks targeting existing sessions, one synchronous
queue, and no active external scheduler or loop files. Never point it at a
shared scheduler store. Production timers, asynchronous settlement, concurrent
writers and event reconnection require the scheduler host.

## Checks

Run `bun run verify:blood owner-fork` from the repository root for the
HTTP fork receipt and cleanup. The [distribution check](../distribution/integration/DOCUMENTATION.md)
exercises CLI startup, status, stop and rollback with the packaged client.
