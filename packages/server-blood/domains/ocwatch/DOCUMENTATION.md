# Watch

`ocwatch` owns the `watch_` rows on the shared web schema. Give it a separate
`ocorchestrator.open(data_dir)` connection per trusted profile, serialize its
use and close it after stopping the scheduler. No other dispatch consumer may
send the same posts. A failed operation does not authorize an acknowledgement.

## Calls

`apply(db, ctx, op, input)` takes the original JSON object for `watch.start`,
`watch.stop`, `watch.list` and `watch.read` as `.Start`, `.Stop`, `.List` and
`.Read`. Set `ctx.owner` from the authorized calling tool session. `.Http`
uses the authorized route session and GET query, with `Cache-Control: no-store`.
It reads newest first. Return `Reply.status` and `Reply.json`. A database
failure on GET maps to 503 with `Could not read watch activity`.

Pass current Unix milliseconds, current archive state, and a fresh UUID in
`Context.nonce` for revisions and automatic watch IDs. Provide fresh OpenCode
message IDs in `Context.messages` for operations that can release reports.
One ID per released batch is consumed in subscription order, up to 65 for a
stop, replacement or flush and one per advance. Use new IDs on every call.
Insufficient IDs roll back the transaction. Usage requires live authorization.
Pass the requested provider's reading as `usage` on quota start and advance.
`start_input` fills an omitted mode and minutes. Resolve the mode with it
before deciding to read usage, because `providerId` alone means quota. When
the read is refused, pass `{status,error}` as `usage` so the agent sees why.
`.Stop` without `watchId` or `all:true` refuses to choose between watches.
Never take state, owner, lead, readings or IDs from untrusted control fields.

## Dispatch

Save the SEND journal containing the outgoing `ocdispatch.Post` before
`accept(db, ctx, post, wake)`. Verify the live parent-child relationship
and check Lead status, then record the report. An unknown lead fails admission.
On `.Deliver` use the original SEND path. On `.Deferred` and `.Replay`
acknowledge the saved post in SEND and persist the advanced cursor. Only
`.Deferred` emits `openchamber:watch-changed` with the owner session ID and
requests reconciliation. The original owner and message ID identify a retry.
Run follower checks even for deferred posts.

Record Lead reports under `lead-default` without creating a subscription.
Only a final report consumes a finish request. Keep `waiting`, ongoing work
and decisions on the board. A decision and an unreported stop also raise
an alert. Match remote children by `machineId:sessionId`. Use the owner's
event cursor from before dispatch to catch a result that beat its receipt.
After restart, reconcile armed owners even if no delivery is pending.
Check live children and squads before sending a last-stop alert.
`read_quota` continues a Lead's separate quota history by sequence.

Leads can start quota watches. Their team alerts wait in SQLite while the
owner is active or has a user turn or a waking synthetic message queued.
Call `ready_alarm` only after checking the live owner and inbox. It seals
one owner's alerts under the oldest message ID in a single transaction.
Retry that ID before newer alerts, checking each question against its pool,
task, attempt and text again. A coordinator can keep a question open across
attempts. Silence alerts are separate and expire on progress. Send alerts
and lead quota notices with `delivery: "queue"` and `resume: true`.

## Scheduler

Reconcile once on startup, reconnect, successful start, stop, deferred
admission and flush. Serialize drains and schedule another pass for changes
during a drain. Use `due(db, now)` and recheck each ticket's owner before
`advance(db, ctx, ticket)`. Cache one authorized reading per provider within
the drain. The ticket checks revision and deadline after asynchronous reads.
Use a null reading on failure. Continue other owners after failures.

For each `recipients(db)` owner check archive state and read `deliveries(db,
ctx, opening)` in order. Supply the newly described team line or an empty
string. Only early batches use it. Serialize a send with removal, recheck
authorization and delivery existence immediately before sending, and send
the returned batch to the host's synthetic delivery service. `ack(db, owner,
id, status)` accepts success or 409. Confirmed 404 forgets that owner.
Leave uncertain sends pending under the same ID. Retry errors in 30 seconds,
otherwise arm `next_due(db)` if present. An unknown archive state must retry.
Use `remove(db, owner, deleted)` on archive or deletion. Only deletion clears
history.
