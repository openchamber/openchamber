# Desktop work and update readiness

`Dep { name: "ocdesk" }` needs no capabilities. Keep one `Work` and one `Readiness` per server and serialize their transitions. The host owns transport, timers, cancellation, live session data and authentication. Electron owns the power blocker, updater callbacks, process ownership and quit policy.

## GET /api/desktop/work

Construct `Access` from trusted server configuration and the socket. `desktop` means the runtime configuration callback exists. `dev` means `OPENCHAMBER_ELECTRON_DEV=1`. For packaged desktop, `trusted_desktop` requires the current desktop window bearer verified by the local token owner. The service can replace this token after startup. A general server credential cannot supply this authority. For development, `authorized` means the UI authorization check passed. Reject relay provenance even on a loopback socket. Never decode `Access` from an HTTP body.

`gate` returns 404 for an unregistered route, 403 for denied access and 200 for a stream. Use `Stream {}` for the headers and per-client heartbeat byte and interval. After authorization and before the first write, check the socket is still open. Send `subscribe()` immediately to the new client. Broadcast every subsequent `Some(byte)` in order. Bytes 0, 1 and 2 mean idle, working and unknown. On close cancel the heartbeat and call `unsubscribe()` exactly once. Abort outstanding probes and unwatch jobs after the last close.

Call `connection(.Local | .Remote | .Disconnected)` on every hub transition, including reconnects to the same runtime. `update(Live)` replaces the complete projection on each live change. Include each active session and workflow continuation. `pending` means any blocking request. `workflow` means a call can advance if this session can continue. `independent_workflow` covers runnable, parking or stopping executions, local calls and reports in flight. Never infer activity from history.

Drain `next(now_ms)` to `None` after transitions. Run reads outside the lock. Times use the same monotonic millisecond clock. Arm the next timer from `wake_at()` when present. Zero means immediately. Discard old results after replacing the owner.

* `.Remote` completes synchronously with `remote()`. Remote turns and jobs cannot keep the local desktop awake.
* `.Pending(ticket)` joins or starts active-session reconciliation. Once ready, reconcile local permission and form requests with the live runtime and pass the unresolved IDs to `reconciled(ticket, ids, now_ms)`. Respect forms-only sessions and abort after 10 seconds. Pass `None` on failed reconciliation.
* `.Jobs(ticket)` reads running jobs with subagents excluded. Pass their kinds to `background(ticket, kinds, now_ms)`. The activity probe treats an unsupported jobs route as empty and read failures as `None`. Call `jobs_changed()` on `experimental.job.updated`. Changes during a read invalidate that read and coalesce into one follow-up.

For `Readiness`, call `begin(now_ms, true)` on hub connect, explicit reconciliation or a demand for missing readiness. Reuse an existing read when it returns `None`. Capture the read timestamp and request `/api/session/active`. Under the same lock, only a true `finish(ticket, success, now_ms)` permits adopting the non-quiet active IDs at that timestamp and notifying listeners. On failure schedule `begin(now_ms, false)` at `wake_at()`. Call `disconnect()` on loss of the hub and cancel outstanding reads.

## Update and quit

`idle` and `count` answer different questions from the stream. Supply one merged `Session` row per ID from the status, activity and blocking request snapshots. Use `None` for an absent status. Mark `readable` only after successful live reconciliation. `count` takes snapshots before and after the background job read plus the running job session IDs, including subagents. A failed read yields `None`.

For `idle`, load the queue and review catalogs first. Use `None` for unavailable terminal lists, nonfinite scheduled counts or a failed job read. Supply only running terminal modes, mapping a missing mode to the empty string. `scheduled` is true if either running or queued count is positive. Other owner failures return unknown at the host. A busy result can short-circuit the jobs read. Only `State.name() == "idle"` permits a pending update while keeping the server alive.

`withDesktopReaders(handle, read, signal)` adapts the HOST handle. Bind `read("state" | "count", signal)` to the current child over a private channel with a bounded timeout. Abort the signal on disconnect or launch cancellation. The adapter rejects stale completion after stop. The current standalone HOST binary has no reader or desktop token rotation channel.
