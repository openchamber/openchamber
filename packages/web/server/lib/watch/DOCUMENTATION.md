# Watch

## Ownership

The session receiving a dispatch owns its subscriptions and activity. `watch.start`,
`watch.list`, `watch.stop` and `watch.read` take the owner from the calling tool
session. `GET /api/openchamber/sessions/:sessionId/watch` reads the same store
newest first for the UI. The agent reads oldest first. A cursor continues in
that direction, exclusive of the last returned sequence. `hasMore` covers both
the record limit and the page text budget. A single large report remains whole.

Web, desktop, hosted mobile and Capacitor share the server. A standalone VS Code
host has no Watch service. Watch handles OpenChamber dispatch reports, not
OpenCode's native subagent inbox, user messages, PR and extension waits,
workflow triggers or pool notifications.

## Invariants

- No subscription means normal dispatch. A child-specific group wins over a
  catch-all. The newest matching registration wins within each scope. Quota
  watches are independent.
- Failures, cancellations, decisions and `wakesLead` go through the original
  delivery path. Waiting notes stay out of the owner's conversation unless an
  overview or intervention is due. Intervention-only results remain readable
  without a scheduled wake. A report going into Watch still advances the child's
  follower, including its bound-work checks and check-ins.
- The `watch_` tables in `<dataDir>/openchamber.sqlite` hold subscriptions, ordered
  activity, original admission decisions and outstanding sends. Activity survives
  a stop, replacement or archive. Session deletion removes it. Stopping or
  replacing a schedule releases pending results together, without a waiting-only
  wake. Archive stops subscriptions and cancels queued wakes.
- An event's owner and original message ID determine replay behavior. A remote
  outbox acknowledgement or local cursor advance follows a committed admission.
  The scheduler freezes a batch with its message ID and advances the due time in
  one transaction. Retries send the same payload. Success or an ID conflict
  acknowledges it. New arrivals stay outside that batch.
- Startup and reconnect drain outstanding sends and check overdue subscriptions
  once. A stale asynchronous check cannot advance a changed subscription. Usage
  reads require the usage tool setting and only read the requested provider.
  Thresholds fire on downward crossings. A reset requires a newer reading past
  the old deadline with a new deadline. An unavailable reading preserves the
  baseline and reports the outage once.
- A newly committed deferred report sends `openchamber:watch-changed` on the
  existing UI event stream with only the owner session ID. A replay sends
  nothing. The open Activity view reads the authoritative history on that
  signal, on stream recovery and when the document becomes visible again.

## Decisions

### Why intercept before synthetic delivery

Even `resume: false` adds a report to the model's next turn. The owner accepts
deferred results before the POST and before the remote reader acknowledges
them. A worker node cannot decide what its owner's other children report.

### Why persist the batch separately from the reports

The synthetic prompt is limited to 8,000 characters. Rebuilding it after a lost
response could include newer reports under an already accepted message ID.
The frozen prompt is temporary, while the original activity remains the single
source for reads, UI history and replay decisions.
