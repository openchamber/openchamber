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

The UI creates or reuses the reviewer. The runtime only indexes a run by
its original session, inside a single trusted owner profile. Keep one
`Reviews.open` per canonical private directory, use a unique epoch on every
start and serialize calls. Pass a verified `ReviewPair` from both current
session records to `start`, never derive authority from the body. `snapshot`
is owner-wide. The web v1 file has no owner field, so migrate only a trusted
same-owner profile. Native saves include the owner and refuse mismatches.
Never reuse the profile for a different machine or space.

An adapter that previously stored registrations without executing them opens
with `explicit_only` and supplies `activated` only for an authorized new
start. This bit is private to the project file. Neither shared imports nor
the request body can activate a saved run. `pending` tells the worker when
it can sleep until the next start.

On an activated run the acknowledgment retains the prompt ID in `awaiting`.
During shutdown Core can persist a completed assistant with `finish: error`
and `error.type: aborted` without a final idle record. After a live activity
check confirms quiescence, that answer stops the review only when its user
message matches the retained ID. An older checkpoint without an ID still
requires an idle record. Deleting a review does not interrupt an admitted
Core turn.

A profile with many projects gives each owner its own `file` and passes the web
file as `shared`. The owner must then be the project folder. While `file` does not
exist, the runs of `shared` whose folder is exactly the owner are used. A chat named
by two rows, or a file with another owner, gives nothing. The first change writes
`file`. `shared` is only read, even when it is damaged.

Wait for open before draining the message queue. `holds` applies to the
original session. `speaks_for` suppresses per-turn notifications for both.
Drain `ReviewNotice` after mutations, broadcast its event to this owner,
release the original queue on `release`, notify only for `ended`. Refresh
from snapshot on reconnect. Run `connection` on hub transitions, feed
Idle, Busy, Retry and Deleted via `event`, and pump `next` without UI clients.

For each probe, check `current` and both session permissions before every
effect. Read the live active list, then working children, then up to 50
newest-first messages of the watched session. Only pass `Idle(records)` for
confirmed quiescence. Read errors are Unknown and a missing session is
Deleted. Supply `ids_needed` fresh increasing `msg_` identifiers, one per
context and then the prompt. `observe` checkpoints those IDs and the newest
idle before returning a delivery. Route the prompt model and sync project
knowledge. For nonempty context read the session, commit a staged revert,
then send each synthetic with `resume:false`. Send the prompt last. Treat
409 only on admission as a duplicate success. `ack` takes the final result,
0 for an unknown response or transport error. A retry or restart reuses the
checkpoint. The SEND result journal monitors operator children and consumes
the oldest unseen turn. REVIEW instead uses the newest idle and newest
nonempty answer after its baseline, as in `readDispatchOutcome`.

The host provides authenticated I/O, cancellation, directory and owner
checks, 15 second upstream deadlines, ID minting and notification routing.
Drain or cancel outstanding effects before replacing the runtime. Removal
cannot recall an already admitted prompt. A stale completion cannot advance
a new run. Malformed stored sends with partial IDs fail closed so a replay
cannot admit unkeyed context.
