# Watch

## Ownership

The session receiving a dispatch owns its subscriptions and activity. `watch.start`,
`watch.list`, `watch.stop` and `watch.read` take the owner from the calling tool
session. `GET /api/openchamber/sessions/:sessionId/watch` reads the same store
newest first; no client reads it today. The agent reads oldest first. A cursor
continues in that direction, exclusive of the last returned sequence. `hasMore` covers both
the record limit and the page text budget. A single large report remains whole.

Web, desktop, hosted mobile and Capacitor share the server. A standalone VS Code
host has no Watch service. Watch handles OpenChamber dispatch reports, not
OpenCode's native subagent inbox, user messages, PR and extension waits or
workflow triggers. A lead's squad completions and silences join its batch; squad
questions go out at once.

## Invariants

- No subscription means normal dispatch, except for a lead (`lead.check`). Its
  first report that matches no watch creates a `batch` over every child, id
  `lead-default`, 2 minutes from the first result, in the transaction that admits the report.
  A catch-all watch the lead starts replaces the default and releases what it
  held. After `watch.stop` the next report creates it again. Only a catch-all
  may take that id.
- A lead check that cannot answer fails the admission, which the sender retries.
  It waits for the session index, then reads the session's own metadata if the
  index failed, so a report right after a restart is not taken for one of an
  ordinary session.
- A child-specific group wins over a catch-all. The newest matching
  registration wins within each scope. Quota watches are independent.
- For a lead, only three reports go through the original delivery path at once:
  `needs-decision`, and `metadata.cause` `asks` (something the child runs waits
  on an answer or an approval) or `answer` (the lead sent with `answerNow`).
  A child that still works (`status: 'waiting'` or cause `works`) is stored
  and never enters a batch. Everything else means the child stopped and joins
  the batch, failures included. A report without a status, a wait whose work is
  gone (cause `stopped`) and a failed turn are shown as `stopped without a
  result`. For other sessions failures, cancellations, decisions and
  `wakesLead` pass a watch at once.
- A lead's child that handed its changes over with `land` and needs no judging
  (`metadata.lands`, `../landing/`) is stored and wakes nobody,
  unless it also answers a message of the lead (`wakesLead`). A squad's result
  note is `quiet` the same way when all its work landed. An owner that is no
  lead, or that chose `immediate`, still gets both.
- `acceptNote` puts a squad's result and silence notes, and what waits past its
  limit (`../landing/`, state `overdue`), into the lead's
  catch-all batch, so agents and squads that stop together arrive as one
  message. It returns false for a session that is no lead or whose catch-all is
  `immediate`; the sender then sends its own message.
- A report going into Watch still advances the child's follower, including its
  bound-work checks and check-ins.
- A batch has a due time only while a report pends: the first one sets it and
  the flush clears it. An idle lead has no timer. Every deferred report
  reconciles the scheduler.
- `flush(owner, { everyoneStopped })` releases pending batches early once
  every session the lead runs stopped.
- A batch that goes out at its due time or on `flush` opens with the summary of
  the owner's board (`../work-board/`), read at each send: counts to judge,
  stopped, needing a decision, working and on the way to the branch, then the items that need the owner.
  It names any part of the board it could not read. 1,600 of the
  8,000 characters are kept free for it.
- Starting `immediate` for named children releases their pending reports and
  leaves the others in their batch.
- Reports in a batch share its 8,000 characters. A short one leaves its unused
  share to the longer ones, so a single report arrives whole when it fits.
- Rows stored with the retired modes `overview` and `intervention` are read as
  `batch`; their events and queued deliveries stay readable. An unreadable
  subscription releases its reports once it is due and loses its due time, so
  it cannot hold up other owners.
- The `watch_` tables in `<dataDir>/openchamber.sqlite` hold subscriptions, ordered
  activity, original admission decisions and outstanding sends. Activity survives
  a stop, replacement or archive. Session deletion removes it. Stopping or
  replacing a schedule releases pending results together. Archive stops subscriptions and cancels queued wakes.
- An event's owner and original message ID determine replay behavior. A remote
  outbox acknowledgement or local cursor advance follows a committed admission.
  The scheduler freezes a batch with its message ID and clears the due time in
  one transaction. Retries send the same reports and settle on OpenCode's
  idempotent HTTP 200. HTTP 409 reconciles once on the same ID and rotates the
  stored delivery ID at most once on a confirmed conflict (`../opencode/synthetic-conflict.ts`);
  an unresolved 409 stays unacknowledged and retries. New arrivals stay outside that batch.
- Startup and reconnect drain outstanding sends and check overdue subscriptions
  once. A stale asynchronous check cannot advance a changed subscription. Usage
  reads require the usage tool setting and only read the requested provider.
  Thresholds fire on downward crossings. A reset requires a newer reading past
  the old deadline with a new deadline. An unavailable reading preserves the
  baseline. The outage is reported once, after the third failed reading in a
  row, because the first readings after a restart can fail.
- A newly committed deferred report sends `openchamber:watch-changed` on the
  existing UI event stream with only the owner session ID. A replay sends
  nothing. The client parses the event, and no view subscribes to it.

## Decisions

### Why a lead hears only that a child stopped or needs a decision

Over four days one lead spent 187M of its 805M tokens on turns started only by
waiting notes, two thirds of which called no tool. A child that waits on its own
build or timer wakes itself, so its note changes nothing the lead can act on.
With those gone the length of the window hardly matters: replayed on the same
history, 2 minutes save another 1.2% and 20 minutes 5.1%. Two minutes merge
agents that stop together without keeping a result from the work it unblocks.

### Why intercept before synthetic delivery

Even `resume: false` adds a report to the model's next turn. The owner accepts
deferred results before the POST and before the remote reader acknowledges
them. A worker node cannot decide what its owner's other children report.

### Why persist the batch separately from the reports

The synthetic prompt is limited to 8,000 characters. Rebuilding it after a lost
response could include newer reports under an already accepted message ID.
The frozen prompt is temporary, while the original activity remains the single
source for reads and replay decisions.

### Why the opening of a batch is not frozen with it

It used to be fixed when the batch was released, and the lead read that
everyone had stopped after it had already given one of them new work. It says
how things stand now, so it is read when the message leaves. A retry may word
it differently under the same ID: if the first attempt landed, OpenCode
answers HTTP 200 with what it already holds and keeps the original text.
