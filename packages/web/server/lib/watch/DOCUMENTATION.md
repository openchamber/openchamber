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
OpenCode's native subagent inbox, user messages, PR and extension waits,
workflow triggers or squad notifications.

## Invariants

- No subscription means normal dispatch, except for a lead (`lead.check`). Its
  first report that matches no watch creates a `batch` over every child, id
  `lead-default`, every 20 minutes, in the transaction that admits the report.
  A catch-all watch the lead starts replaces the default and releases what it
  held. After `watch.stop` the next report creates it again. Only a catch-all
  may take that id.
- A lead check that cannot answer fails the admission, which the sender retries.
  It waits for the session index, then reads the session's own metadata if the
  index failed, so a report right after a restart is not taken for one of an
  ordinary session.
- A child-specific group wins over a catch-all. The newest matching
  registration wins within each scope. Quota watches are independent.
- Failures, cancellations, decisions and `wakesLead` go through the original
  delivery path, and so does a lead's report without a status. Waiting notes
  are stored and never enter a batch. A report going into Watch still advances
  the child's follower, including its bound-work checks and check-ins.
- A batch has a due time only while a report pends: the first one sets it and
  the flush clears it. An idle lead has no timer. Every deferred report
  reconciles the scheduler.
- `flush(owner, { everyoneStopped })` releases a lead's default batch early.
  `../dispatch-results` calls it once nobody the lead runs is working: each
  one stopped or waits. A batch the lead started itself goes out early only
  when everyone stopped.
- The first line of an early batch is written at each send from `readTeam`:
  who still works, who stopped, who waits for what and how long. When that
  cannot be read the line is left out. 1,600 of the 8,000 characters are kept
  free for it.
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
  baseline and reports the outage once.
- A newly committed deferred report sends `openchamber:watch-changed` on the
  existing UI event stream with only the owner session ID. A replay sends
  nothing. The client parses the event, and no view subscribes to it.

## Decisions

### Why a lead's reports are batched by default

Each report used to start a turn over the lead's whole context, so a team that
finished one by one cost a full turn per child. Leaving the batch to
`watch.start` relied on the lead remembering to ask for it. Twenty minutes
bounds the delay, and the flush when nobody works ends it early, so a lead
never sits out an interval while its agents are done or only wait. A waiting
agent used to hold the batch, and one stuck wait kept finished results of the
others from the lead.

### Why a report without a status is urgent

A child that ended its turn without a status neither works, waits nor reports,
and an ordinary session that answers `session.send` has no status to give. In a
batch either could sit unnoticed while the lead thinks it still works. Sessions
that are not leads keep the batching they asked for.

### Why intercept before synthetic delivery

Even `resume: false` adds a report to the model's next turn. The owner accepts
deferred results before the POST and before the remote reader acknowledges
them. A worker node cannot decide what its owner's other children report.

### Why persist the batch separately from the reports

The synthetic prompt is limited to 8,000 characters. Rebuilding it after a lost
response could include newer reports under an already accepted message ID.
The frozen prompt is temporary, while the original activity remains the single
source for reads and replay decisions.

### Why the first line of an early batch is not frozen with it

The line used to be fixed when the batch was released, and the lead read that
everyone had stopped after it had already given one of them new work. It says
how things stand now, so it is read when the message leaves. A retry may word
it differently under the same ID: if the first attempt landed, OpenCode
answers HTTP 200 with what it already holds and keeps the original text.
