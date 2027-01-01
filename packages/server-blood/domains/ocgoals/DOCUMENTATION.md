# Session goals

`Store` owns `<data_dir>/goals/<session>.md`. Use a private, canonical profile
directory per runtime, with a single writer and no concurrent filesystem
changes by untrusted processes. Keep independent machines in separate profiles.
Authorize the session and directory before calling the store. File names never
come from metadata. The host parses JSON and returns `Reply.body` as JSON with
`Reply.status`. For a PUT with `goalId`, read the current session metadata in
the session write queue, pass `parse(metadata)` and propagate read errors.
Unconditional creation writes the file before installing the new metadata.
GET treats unreadable files as missing and DELETE is best effort. Unlike the
web handler, the store rejects symlinks, hides OS paths on errors and needs
valid UTF-8. Numeric content follows JS decimal and exponent thresholds. Splitting a surrogate
pair at the 5000 UTF-16 unit boundary stores a replacement character.

OpenCode metadata remains authoritative. Never write a second session store.
`Store.create` takes a new opaque goal id and the objective after any external
distillation, implements the head/tail fallback and returns an inline goal
when the file write fails. Merge `Goal.patch()` into session metadata without
replacing sibling fields. Report a save failure before dispatch. `Store.resolve`
reads the objective again each tick. An empty result makes the goal dormant.

## Scheduling contract

Keep one serialized `Scheduler` per runtime lifetime. Retire all callbacks
before replacing it. Times are Unix milliseconds. On each connection call
`connect`, poll `begin_recovery`, then supply `recover` with the returned
request id and the global root page ordered newest first, unarchived, limit
50. Failure is `.Null`, success is an array or `{data: [...]}`. Call
`disconnect` to cancel outstanding recovery. Restart rebuilds the timers from
metadata, including any persisted audit failure streak.

Feed translated live events with fresh goal metadata. `session.status` maps to
Idle, Busy or Retry. Aborted `session.idle` maps to Abort, `session.archived`
to Archive, root `session.updated` to Updated and `session.deleted` to Deleted.
Use Changed for a committed goal change through the metadata queue. Handle
each `due` ticket once. Drain `due` immediately after Abort or Archive,
independently of unfinished reads. A pause ticket only needs the metadata
transaction. The interrupted read's serial is already invalid. Its response
cannot displace the pause, even if it arrives during the write.
For other tickets, check the feature setting and eligible session, then live
parent, jobs and children. Pass Working for an active parent and Background for
running child or image work. After reading the tail, recheck jobs, including
shells started this round and running under 30 minutes unless resumed or
errored. Unknown activity and failed session reads are distinct from idle.
Use Dormant for disabled, ineligible or empty objectives. Use Archived for
archived sessions unless explicitly resumed.

The host supplies typed observations from those probes. `Report.turns` lists
assistant messages oldest first, including completed compactions. Use the
latest 40 messages, sum input, cache read and output for each snapshot, and
classify repeated truncation using completion and creation chronology. Do not
send a report for an unfinished tail. Before an external progress check call
`begin_audit`, cancel if `current` becomes false, and finish even cancelled
tickets. The checker, its provider policy and all network calls belong to the
host. `progress` accepts the three checker probabilities.

Call `finish` inside the session write queue with the inspected snapshot and
latest metadata. Its synchronous save callback merges the goal and returns
true only on persistence. Do not reenter the scheduler in that callback.
Missing metadata is `.None`. Use `MetadataUnknown` for a failed read.
`SessionUnknown` can retry without metadata. Supply the latest goal on the
fourth failure to block it. A failed pause retries until superseded or saved.
`Saved` allows a settlement notice except for pause. `Reserved` requires a
fresh tail and goal read, then exactly one `confirm` on the same ticket.
Dispatch only if it returns true. A failed tail read counts as a moved tail.
Only for user Stop or Pause before dispatch, retry `rollback` against current
metadata until persisted or superseded. No reservation survives as a send
authorization after restart. An unsent reserved turn can remain charged.

Blood tests use synthetic observations, explicit timestamps and no model.

`server/goal_loop.blood` is the only host. It creates one `Scheduler` per
server life, and only for the server that holds the profile's `schedule.lock`.
Call `wants_audit` before a progress check, so a spent budget, a reached turn
limit or a failed turn never pays for one. `next` tells the host how long it
may sleep. `working` keeps the desktop app from treating an open goal as idle.

## Automatic review

The UI creates or reuses the reviewer. The runtime indexes runs by their
original session in one profile-wide `<profile>/auto-review.json`, in the web
format (`version`, `revision`, `runs`), readable and writable by both servers.
A run may name any folder; its directory is kept for routing, not for
authorization. An old `owner` field is ignored. Keep one `Reviews.open` per
profile, use a unique epoch on every start and serialize calls. Pass the
request body to `validate_start` before loading the file, then to `start`.
`snapshot` lists all runs without prompts. A corrupt file is moved aside as
`auto-review.json.corrupt-<now>` and becomes empty. At most 100 runs are kept,
the oldest finished ones dropped first.

A run whose first write fails is removed again and the start fails. The
persisted send checkpoints message IDs, the newest idle baseline and context
IDs before any request; a retry or restart reuses them, and a 409 conflict
retries the same ID once then rotates it once per slot and persists the new
ID. `ack` accepts only 2xx as success; 404 fails at once, five failures settle
as failed with the detail. `awaiting` keeps the sent prompt ID for aborted
answers after shutdown.

For each probe, check `current` before each effect. Read the live active list,
then working children of the watched chat over at most 50 newest-first
messages, reading one older page when the baseline is missing. Only pass
`Idle(records)` for confirmed quiescence; read errors are Unknown, a missing
session is Deleted. Supply `ids_needed` fresh `msg_` identifiers, one per
context and then the prompt. `observe` checkpoints them and returns a delivery.
The host commits a staged revert before context, sends each nonblank context as
synthetic with `resume:false`, then the prompt last. REVIEW consumes the newest
idle after the baseline, skipping compaction-only idles, and the newest
nonempty reply text; failed, interrupted and textless turns settle as failed
or stopped. Removal of a running run releases the queue. `speaks_for`
suppresses per-turn notifications for both chats of a run.

`Reviews.connection` resets backoff on reconnect; feed Idle, Busy, Retry and
Deleted events for any folder via `event`. `next` returns one due probe;
timers and retry counts are memory only. The host provides authenticated I/O,
cancellation, folder-scoped requests, 15 second upstream deadlines, ID minting
and notification routing.
