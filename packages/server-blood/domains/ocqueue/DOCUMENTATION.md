# Message queue state

The standalone durable server holds a separate `Queue` per confirmed root.
The launch queue still owns scheduled runs. A folder selected by request
header or query needs a live owner grant, including after restart and before
delivery. Settings metadata and queue snapshots grant no access. Give each
incarnation a fresh `epoch`. Use `Queue.new` only for a missing checkpoint.
`Queue.restore` rejects invalid data. On a read error or a corrupt snapshot
keep the file and block writes. `checkpoint()` contains private conversation
content. Persist it in a separate owner-only file by ordered atomic replacement.
The durable adapter in `server/queue_handoff.blood` splits the checkpoint
with `portable()`. Only sessions with no manual, scheduled or uncertain rows
go to `message-queue.json`. The remaining rows and receipts stay private.
Compact persists an action ID before posting. An imported reservation must
check inbox and history with that ID before it can post again. A native
session with an unreserved compact at its head carries `compactBarrier` and a
private digest of its session ID and entire entry. Main drops the marker on
every rewrite, including reorder. Only an unchanged pair proves that ordinary
rows behind the compact are still unsent. An ordinary head alone cannot prove
that: main can deliver it before making any change on disk.

Managed Chats use per-chat private checkpoints for every row, including an
unsent head. The original Core ID and reservation survive a restart. Startup
revalidates each chat directory before resuming delivery without a browser.
Host hydration includes those chats and sets a common revision floor for
their next events. An empty chat with a pending early cancel stays resident.

Other ordinary imports stay available for manual take. Imported scheduled
prompts have no Core ID and cannot be taken. On load `recover_imports` moves
them, including those in older private checkpoints, to `doubts`. Run now
requires confirmation and uses the current task and target checks. The
generated `web_` identity binds that confirmation, never a Core lookup.
For an automatic occurrence the timer also excludes stale slots through the
five-second early admission window used by main.

The adapter supplies validated, captured payloads including model, agent,
variant, attachment data and synthetic IDs. It enforces wire limits and assigns
fresh queue and OpenCode message IDs. The queue checks identity and lifecycle
fields. `payload` is opaque and must never be broadcast. `ids` and `sending`
are safe order and flight projections. The adapter owns clocks, event handling,
scheduled result notifications, permission checks, routing, network and storage.

## Dispatch protocol

1. Reconcile `sessions()` on startup and reconnect. Arm after 500 ms of quiet on enqueue, idle, completed assistant message,
   reconnect or release of a delivery hold. On abort call `abort`. On a real
   session move call `relocate`. Call `delete_session` on authoritative deletion.
2. Capture `probe` before reading the active set and trailing message. Supply
   `Idle` only after both succeeded and neither blocks. `Unfinished` carries
   the assistant's creation time. `Unknown` covers a failed read. Call
   `reserve` with current connection and hold state. Restart stale probes
   with fresh evidence, including when a concurrent queue changed the revision.
   `Wait` gives the remaining milliseconds. `Blocked` waits for a new event.
3. `Save` reserves exactly one item. Atomically persist `checkpoint()` before
   `saved`. On failure use `finish(.SaveFailed)` and send nothing. Serialize
   saves with all other mutations. Publish results only after durable commit.
   If a commit after acceptance fails, retain the receipt in memory and retry
   storage. A crash at that point restores the last uncertain reservation.
4. `Inbox` and `History` request authoritative reads in that order. Match
   session, message ID and kind. Call `observe` with `Found(id)`,
   `InboxAbsent`, `HistoryAbsent` or `Unavailable`. Only `Post` authorizes
   routing and one submission. Check `permitted` after awaits and before
   posting. Reuse the exact message ID and captured payload. A scheduled
   target refusal before delivery uses `TargetRefused`. If the host stops
   before the request for a reason that is not the target, use `unreserve`: the
   item keeps its place, unsent, and no attempt is counted. A known rejection
   uses `Rejected`, a lost response uses `Ambiguous`. Only a verified
   admission uses `Accepted`. An HTML app shell supplies no such evidence.
5. On `Delivered` wait for the next turn boundary. On `Recovered`, `Cancelled`
   or `Dropped` rearm the next head. Save every mutation before reporting it.
   `reconnect` clears retry delays. Abort, retry, live flights and the last
   500 early cancels are process-local.

`use_slot` and `slot_used` keep the last used occurrence per task, for schedules
that another program can set back. Save `use_slot` with the change that ended it.

## Differences from the web runtime

The native queue retains delivery receipts for the lifetime of the checkpoint.
They contain IDs and client keys only. Replaying a delivered key returns the
original ID even after restart. The web runtime remembers 500 delivered keys
for late cancellation only. Receipts grow with completed deliveries.
Native capacity eviction protects a reserved row even within a full session
and refuses a new session if all 50 are sending.

The web runtime checks for prior compact admission on retry. Native recovery
also checks ordinary prompts. Safe replay requires an upstream idempotent ID
and authoritative absence from both inbox and history. Commands without that
guarantee must set `command`. After an ambiguous command, absence alone keeps
it waiting for evidence or removal. It cannot safely trigger a second command.
An upstream deletion before recovery cannot be distinguished from absence by
this module. The adapter must supply `Unavailable` for inconclusive reads.
