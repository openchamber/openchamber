# Watch

## What reaches a lead

For coordinated squads the subscription tracks an assignment through planning,
review and corrections until the coordinator saves a result. Watch sends that
result once. An unanswered decision or a coordinator failure or stall uses the
squad ID. Member interruptions stay inside the squad. Manual squads retain
their first-ending batches. A pace alarm counts member tasks only.

`reports.accept` runs on the owner machine for local and remote dispatches.
It commits the report and its alarm changes together so a restart cannot lose
a requested wake. It records the report for the board and takes over delivery
before OpenCode gets a synthetic prompt. Even a prompt with `resume:false`
would add the report to the next turn. In 15 leads, 3,259 of 6,570 automatic
turns ended without action. Waiting accounted for 78.6% of child messages.

- A blocking question or a child stopping without a result wakes the lead.
  Immediately before delivery, Watch checks each squad question against the
  current task, the attempt that asked and the question. A coordinator can
  resume for another event while its question stays open. Answered or withdrawn questions and
  stopped squads drop out, including on retry. An empty batch sends nothing.
  A `failed` report remains a result even if the turn then errors or is
  cancelled. An interruption or error without a final report, or a missing
  status after one reminder, is a stop without a result.
  All `waiting` notes stay on the board, including old escalation notices.
- A lead's background assignment wakes it once per prompt or per
  `squad.create` or `squad.enqueue` call. `wakeOnDone:true` is the default,
  `{note}` adds a reminder and `false` leaves the result on the board.
  Older task fields are ignored. Running sessions and squad batches show
  their setting on `lead.board`. `lead.wake` takes that item id and
  `wakeOnDone`. It changes only the caller's running work.
  `answerNow:true` on send accepts older callers. Questions leave the
  completion request open. After the last worker asks a question, Watch
  still checks the pending squad batch when the lead closes the result.
  A session wake includes up to 4,000 characters
  and a pointer to the full report. A squad wake summarizes the unit.
  The server saves the choice before submitting a local prompt or squad
  change. A remote send binds the machine and session before the call.
  For a new remote session the hub binds them before admitting its delegation,
  the first point at which it can accept a result. The receipt never recreates
  a consumed request. If the receipt is the first source of the session ID,
  Watch matches the earliest final report for that session and machine after
  the event cursor captured before dispatch. A refused launch rolls back
  its subscription. Legacy subscriptions drain after restart. Only an
  already open legacy subscription can accept a remaining session.
  The request token prevents a late failure from undoing a newer assignment.
  Watch and squads write through separate connections to the same SQLite
  file, so the Watch write must precede the squad write transaction.
- `attention.ts` arms one last-stop alarm for work in progress. Activity
  changes, dispatch ticks, remote results, squad updates and workflow ends
  check it. The check reads live descendants, background jobs, squads,
  workflow runs, dispatches and their inboxes. Unknown activity waits for
  a retry. A revision change invalidates a check in flight. The transition
  to idle consumes the alarm in the same transaction as its queued message.
  A result that already woke the lead covers that same stop. In particular,
  OpenCode sends the lead its own background job results. A child's job
  wakes the child instead, so that exception belongs to the owner alone.
  Before each send, including a retry, Watch checks the lead's active
  status, inbox and last idle time against the start of the stop check.
  It discards the fallback if the lead is working, has a wake queued, has
  since taken a turn, or started new work. The inbox omits `resume`, so
  only user prompts and known waking sources count. A model switch notice
  (`resume: false`) or an unknown synthetic source leaves the wake intact.
  A discarded stop aborts delivery. Only a successful send is acknowledged.
  Reading the board or finishing a lead turn cannot rearm it.
- Team alerts accumulate in SQLite while a lead is active or has a turn
  queued. On idle, Watch combines pending alerts for that owner and freezes
  the text and message id before sending. A retry preserves that payload.
  Team alerts and lead quota notices use `delivery: "queue"` with `resume: true`.
- A lead can still set a quota watch and use `wait.start` for named alarms.
  Legacy batch schedules and frozen batch deliveries retire on the lead's
  machine. Their complete events remain readable with `watch.read`.
  No board summary is added to a wake.

## Other owners

Without a subscription the normal dispatch path posts each result.
`watch.start` in mode `immediate` or `batch` applies to `childIds` or to all
children. Specific beats general, newest match wins. Failures, cancellations,
decisions and replies marked `wakesLead` pass through. A batch starts with the
first deferred report. Its reports share 8,000 characters. Replacement or
`watch.stop` releases pending reports. `immediate` for named sessions also
releases their pending results from wider subscriptions. Retired `overview`
and `intervention` configurations read as `batch`.

## Persistence and recovery

The `watch_` tables in `<dataDir>/openchamber.sqlite` store schedules,
ordered activity, outstanding sends and pending completion requests.
An event's owner and original ID determine replay behavior. A dispatch cursor
or a remote outbox acknowledgement follows committed admission. Each queued
message keeps its ID and body until acknowledgement. HTTP 409 reconciles once
on that ID and rotates it on confirmed conflict (`../opencode/synthetic-conflict.ts`).
Startup and reconnect resume delivery. Archive cancels subscriptions and
wakes, deletion also clears history.

`watch.read` returns oldest first. The session Watch route returns newest
first. Its cursor continues in that direction, exclusive of the last event.
`hasMore` covers the record and text limits. One oversized report stays whole.
The UI stream gets `openchamber:watch-changed` once per deferred event.
Web, desktop, hosted mobile and Capacitor share this server. Standalone
VS Code has no Watch service.

Quota watches read the requested provider with the usage tool enabled.
Thresholds fire on downward crossings. Reset requires a newer reading past
the old deadline with a new deadline. A failed reading preserves the baseline.
The third consecutive failure reports the outage once.
