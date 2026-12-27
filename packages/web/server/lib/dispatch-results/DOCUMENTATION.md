# Dispatch Results

## Purpose

Delivers the result of a session an agent dispatched with `returnResult` back
into the session that dispatched it, and wakes that session. The agent's
`session.create`, `session.send` or `session.fork` call returns at once; when
the dispatched session's turn ends, its final answer arrives as a synthetic
message and the agent continues on its own. This is OpenCode 2's background
subagent report (core `session/subagent-completion.ts`) for primary sessions
the user can also follow and talk to.

It replaces the agent tool's blocking `wait`: a blocked tool call held the
agent's whole turn open for up to ten minutes. The CLI keeps `--wait`, since a
terminal has no session to deliver into.

## Files

- `runtime.ts` — `createDispatchResultsRuntime(...)`: pending entries,
  persistence, the delivery loop, event handling. `turns.ts` holds the pure
  `readDispatchOutcome` and the turns after a cursor. `message.ts` holds `buildDispatchResultMessage`, the
  one builder of the `<openchamber-session>` block for a local child and for a
  machine's (`machine="<name>"` and `metadata.origin` when a hub delivers it),
  `createMessageId` and `escapeAttribute`; `runtime.ts` re-exports them.
  `remote-owner.ts` is the owner key and the outbox write for a child another
  machine's hub owns (*Children a hub on another machine owns*). The runtime returns
  `pending()` (entries oldest first) and `flush()` (the queued write) for tests
  and diagnostics. Workflow runs
  (`../workflows`) reuse `readDispatchOutcome` to tell when an agent's turn
  ended, and `createMessageId` and `escapeAttribute` for their report.
  Auto-review (`../auto-review`) reads each step's end with
  `readDispatchOutcome(..., { withText: true })`, which takes the text from
  the newest reply of the turn that has any, and mints its ids with
  `createMessageId`.

Remote followers created with ownership are registered as followers before
their first tick. An ownership change schedules a check that survives busy
events, so Take over can send its final cancellation during the user's next
turn. The follower persists the cancellation ID and payload before writing
the outbox. Deletion and a standalone one-turn result also mark the outbox
entry final so the hub can stop collecting.
When no follower exists, the metadata write detects the removed remote owner
and writes the same final cancellation after OpenCode accepts the change.
This lets the hub close its delegation without waking the parent that opted
out of results.
- `report.ts` — the status a child states (`metadata.openchamber.report`): its
  schema and limits. The tool that writes it is
  `../openchamber-control/session-report.ts`.
- `status-delivery.ts` — `createStatusDelivery(...)`: what a follower does with
  a reported status, the watch over a wait, the messages sent into the
  child (*Delivery by status*), and the report tool for a child made before it
  (*Children made before the report tool*).
- `asked.ts` — the messages the parent sent after the creating prompt, and
  which turn took each one in (*An answer to the parent's own message*).
- `team-standing.ts` — who of a lead's sessions works, waits or has stopped,
  the early release of its batch and the words for it (*Delivery*).
- `tick-timers.ts` — the one timer per session. A timer an event armed is never
  put off by a poll.
- `parent-delivery.ts` — sends one minted result to its owner: the outbox, Watch
  or the parent session, with the 409 rules (*Delivery*).
- `result-text.ts`, `own-work.ts`, `store.ts` — message bodies, what a session
  still runs, and the locked file store.
- `bound-wait.ts` — what a waiting report is bound to: binding the ids a child
  names to what it runs, and what became of an item that ended (*Bound
  waits*).
- `runtime.test.js` — delivery, bound waits, waiting on running sessions, not waiting on
  their children,
  archived and deleted parents, a deleted dispatched session, idempotent
  retries, one result for several sends into one run, unknown versus idle,
  restart, a corrupt file, delivery by status, check-ins and the upgrade of
  older children.

Wiring: created in `server/index.js` after the message queue, handed to the
control service as `dispatchResults`, stopped by
`server-frame/shutdown-runtime.js`. The control service registers an entry after a
dispatch whose prompt landed (`promptDispatched: true`); the calling session
comes from the agent tool (`contextSessionId`).

## Invariants

- Raw JSON from the results file, from OpenCode and from hub events is parsed
  only through the boundary schemas at the top of `runtime.ts`, the status
  fields of an entry in `status-delivery.ts` and the report in `report.ts`; the
  rest of the module branches on what those schemas return.
- Public entry, registration, outcome, message and dependency types belong to
  `runtime.ts`. Entry types derive from the persistence schema, including its
  optional and nullable fields. Relative imports retain `.js` specifiers.

### Why requests receive a response schema

Each HTTP read parses its response before returning it to the delivery loop.
Synthetic delivery ignores the response body, so its schema accepts any value
and discards it; HTTP failures still determine retry and acknowledgement.

### Why exception properties use guards

File reads, JSON parsing and injected requests can throw arbitrary values.
The guards preserve property reads on objects and functions, including inherited
properties, and retain the existing nullish fallback when a message is absent.

### Why hub events are checked before processing

The unconverted hub can translate unrelated events. Its callback narrows payloads
through the dispatch event schemas before passing them to the typed handler.
The public `processPayload` entry also retains validation for JavaScript callers.
The activity probe's unconverted signature infers `signal` as required despite
its optional runtime behavior; passing `undefined` preserves the existing timeout.

## Entry and persistence

`{ id, parentSessionId, sessionId, dispatchedAt, afterIdleId?, messageId?, reportId?, follow?, awaitingTurn?, targetIdleId?, held?, watching?, outgoing?, reportAt?, silent?, waiting?, episode?, interim?, promptedAt?, checkIn?, reminded?, unreported?, statusNote? }` in
`<data-dir>/dispatch-results.json`, written atomically through a serialized
write chain, owner-readable only. A file lock serializes writers across server
processes. Each write updates only the entries changed by that operation and
compares their previous values with the current file. A conflict restores the
authoritative entries so the next delivery attempt starts from the saved cursor,
hold, watch or outgoing message. `register` resolves once the entry is on
disk, so a restart right after the tool answers still delivers; when the write
fails it rejects and drops the entry, and the tool tells the agent no result is
coming. A failed write leaves the chain running for the next one. A missing file
is nothing pending; a file that is not JSON or has no `entries` array is moved
aside as `dispatch-results.json.corrupt-<timestamp>`; a failed read keeps writes off
until a load succeeds; one malformed entry is dropped alone. At most 200
entries. A registration that finds 200 frees the place of the follower that
has been idle longest (oldest cursor, `afterIdleId`; message ids rise with
time) and owes nothing: its answer went out (`awaitingTurn` is set at registration
and on every new prompt to the pair, and cleared when a turn is delivered),
nothing of it is held, minted or waiting, a check-in is not out, OpenCode does
not list it as running, and no timer or tick of this server is on it. With no
such follower, or when the running sessions cannot be read, the registration
is refused (*Why only an idle follower that answered gives its place*). Every
field after `dispatchedAt` is optional, so a file an older server wrote still
loads; its followers have no `awaitingTurn`, so the live checks alone decide
for them.

Timers, retry counts and the in-flight guard are memory only: after a restart
`start()` re-arms every watched session from a fresh tick.

### Why only an idle follower that answered gives its place

Every entry in the file stands for a parent that was told its result will
arrive, and a parent that was told so ends its turn and waits. Dropping one to
make room broke that promise in silence: the parent never heard again, and
only a server log said why (#7802). A follower whose answer already went out
and that runs nothing has kept that promise; freeing its place lets the new
dispatch work, at a price the maintainer accepted: a later turn of that
session no longer reaches its parent on its own, and the `pending` note the
agent gets says so. The follower idle longest goes first because a worker the
parent keeps prompting is the one most likely to end another turn soon. A one-answer entry, a
follower that still owes an answer and one that still runs never give their
place. When only those are left the registration is refused, a promise not
yet made: the tool answers `not-scheduled` and tells the agent to read the
answer itself, so no agent waits for a message that cannot come.

## When the turn is over

Event-driven like `../message-queue`: `session.status` idle for a watched
session arms a 500 ms quiet timer, busy clears it, and startup and hub
reconnects reconcile watched sessions once the hub is connected (`isConnected()`
when provided). On hub `connect`, retry backoff timers and failure counts are
cleared so failed sessions re-arm immediately without clobbering intentional
`holdMs` wait timers. `register` arms once too, because a short turn can end
before its entry exists. An idle event that lands while a tick is reading
re-arms that session: the tick may have seen the session busy a moment earlier,
and the event would otherwise be lost. The tick then asks OpenCode, and unknown
is never "over": a failed status read, a message page that does not parse, and
a malformed record all leave the entry waiting.

1. `/api/session/active` lists it → running; its next idle event re-arms.
2. The newest page of its records (`order: desc`, 50), then the session
   record: a report is written before the idle record that ends its turn, so
   a page that shows the turn comes with a record that has its report. When
   the report names an idle record the page does not have (a turn ended and
   the next one reported between the two reads), the page is read once more,
   so one tick works on one consistent pair. OpenCode appends an
   `idle` record with `outcome` (`succeeded`, `failed`, `interrupted`) when a
   run ends. The dispatch route reads the newest one before the prompt goes
   out (`afterIdleId`, null when the session has none); a newer idle record
   ends the dispatched turn, and the answer is the newest assistant reply
   between the two. Matching by record order keeps OpenChamber's clock out of
   it, so a remote OpenCode whose clock lags still matches; only an entry
   stored without the baseline compares `time.created` with `dispatchedAt`.
   No newer record yet → not over; three 2 s rechecks cover a record trailing
   its event, then events take over. A `session.send` into a session that is
   already running can end on that running turn when OpenCode steers the
   prompt into it; that turn's answer then includes the prompt's work.
3. The session itself answers 404 → it was deleted; reported as stopped.

A failed read retries with backoff (2 s doubling to 60 s).

### Why the tick waits for a quiet period

Idle events arrive in bursts around a turn boundary. A tick on each event asks
OpenCode several times about the same boundary, and the first tick can still see
the session busy. One 500 ms quiet timer per session collapses the burst into a
single confirmation.

### Why an answer of a session the parent does not run goes out while its children still run

Subagents in OpenCode 2 run in the background, as do workflow agents and
sessions started with `ownWork`: the session answers and goes idle while they
work, and their results arrive later as messages that start a new turn.
Waiting on them, as `hasWorkingChildren` does for goals and notifications,
kept a question to an orchestrating session from coming back for hours while
its workflow ran, though the session had answered in 36 seconds. A session the
parent runs says itself whether it is done or waiting (*Delivery by status*).

## Delivery

### Why context comes from the reporting machine

The last measured assistant step before the report's idle marker gives the
window size. A successful compaction invalidates earlier readings, also an
idle compaction after the reported turn: the reading is taken at the newest
idle record standing for that turn (`latestIdleId`). Assignment
and session totals measure spend across steps and stay separate. Only the
worker's directory knows the answering model's limit. OpenCode 2.6.6 sets
`cursor.next` on every nonempty message page. Its SQL query filters before
applying the requested limit, so a shorter page covers the full history.
At the limit, read one page filtered to compactions. Omit the count if that
page also reaches the limit or the read fails. Both optional reads share
250 ms. Omit unavailable figures and keep the original answer intact. The
line travels inside the envelope so Watch and older hubs keep it on replay.

Before posting to a local owner, offer the minted report to `../watch`.
Acceptance commits the original report and replaces the POST. The follower
still advances and checks its bound work. An approval that releases a legacy
answer carries `wakesLead` even if there is no notice text. `cause` says why a
report goes out beside its status: `asks`, `answer`, `stopped` or `works`
(`message.ts`); the lead policy in `../watch/` reads it. The hub applies
the same policy to remote results in `../nodes/result-delivery.ts`.

A lead's routine reports wait there in a batch. `flushWhenNobodyWorks`
(`team-standing.ts`) releases it once every session the lead runs stopped. It
runs after each tick, after `unregister` and after each result from another
machine. `readStandings` and `withInboxes` place every session the lead runs in one of three states:

- `stopped`: a local child whose entry owes nothing and that is not active in
  OpenCode;
- `waiting`: the same with a `waiting` report standing, or a child whose turn
  is still open and whose newest report, made in that turn and after the
  newest prompt to it (`promptedAt`), is `waiting`;
- `working`: everything else, including a child with a user prompt in its
  OpenCode inbox, one with a check-in on its way, and one whose newest event
  no tick has handled yet. A timer that only polls a wait is no such event.

A child on another machine is read from the lead's team
(`../session-lead/directions.ts`, `remoteTeam`): `working` while it is busy or
its newest report is older than the lead's newest prompt to it, otherwise by
that report. Its open turn counts as working, because the hub hears a report
only when the turn ends. A failed read of any part answers null and releases
nothing; the batch then goes out at its own time. Squads, workflows and native
subagents are not part of this check. The opening of
the batch comes from the owner's board (`../work-board/`).

`POST /api/session/:parent/synthetic` with
`{ id, text, description, metadata, delivery: 'steer', resume }`:

- `text`: `<openchamber-session sessionID="…" state="…" title="…">answer</openchamber-session>`,
  the answer cut at 50 000 characters with a pointer to `session.messages`.
  An `openchamber-session` tag inside the answer gets a backslash after its
  `<`, so the answer cannot close the block or open another one.
  A message delivered by a reported status also has `status="…"` after
  `state`, and its body opens with `Status: <state>` (*Delivery by status*).
  A failure or stop says so ("The session failed: …", "stopped before it
  finished") and keeps any last reply; an empty completed answer says it had
  no text, never silence. A session stopped at its budget (`../budgets/`) adds
  what it spent and the owner's choices, with `status` `needs-decision`.
- `metadata`: `{ source: 'openchamber-session', sessionID, state, status?, title?, origin?, chosenByAuto?, wakesLead?, cause?, wait?, lands? }`,
  `state` one of `completed`, `error`, `cancelled`: how the turn ended.
  `status` is what the child reported (`done`, `waiting`, `needs-decision`,
  `failed`) and is absent when it reported nothing. The UI reads it in
  `packages/ui/src/lib/opencode/dispatched-session.ts` and renders a compact
  "Session finished: <title>" row that opens to the answer. Its separate
  place label uses `origin` for a named machine and `chosenByAuto` to show
  how the placement was picked. `wakesLead: true` marks a `waiting` note sent
  to wake the parent (a blocker it must answer, a wait check-ins could not
  end); the chat draws only those waiting notes and hides the quiet ones. It
  rides the outbox to the hub like `chosenByAuto`. `wait` is on every note
  with `status: 'waiting'`: `{ since, at, minutes, first, reports, waitingFor,
  escalated? }` from the entry's `waiting`, so a hub can tell the age of a wait
  against its first estimate (`lead.team`, `../session-lead/`) without reading
  the prose. A machine without this change leaves it out. `blocked` is not in
  it, because a blocker clears without another note. `lands: true` says the
  report handed its changes to the landing queue and nobody has to judge them.
- `delivery: 'steer'`: a parent that is busy reads it at its next step, the
  way OpenCode delivers a subagent report; an idle one is woken by `resume`.
  A parent waiting on a page or a secret card reads it right after the user's
  answer, and the chat shows the row only then (`../openchamber-control/`,
  *Why a background message waits behind a page*).
- `resume: false` for an archived parent, and for a waiting note (`silent` on
  the entry, persisted with the message so a retry stays quiet): the answer is
  recorded, nothing runs behind the user's back. A failed archive lookup counts as not archived
  and wakes the parent: the agent asked for this result. The lookup is awaited
  before that decision; `isSessionArchived` returns a Promise, and a Promise
  read as a value is truthy, which would record every answer without waking
  anyone.
- `id`: minted in OpenCode's `msg_` format at the first attempt and persisted
  before it; when that write fails the minted ids are dropped from memory and
  the attempt waits for the next retry, because an unsaved id would be minted
  again after a crash and the same run could arrive twice. OpenCode answers HTTP
  200 with the stored item on an idempotent retry of the same id and session, so
  a retry after a crash or a lost response cannot deliver twice. HTTP 409 is not
  treated as delivered: `../opencode/synthetic-conflict.ts` retries the same id
  once to reconcile OpenCode's concurrent promotion race (which then answers
  200), and on a second consecutive 409 rotates and persists at most one fresh
  id for the entry or group before retrying. The first id stays on the entry as
  `reportId`, in the same write: Watch knows the report by it, so a retry after
  a restart is not a new report, and an entry that has one rotates no more.
  404 means the parent is gone and the entry is dropped. A deleted
  parent's entries also go on its `session.deleted` event.
- A parent that still answers 409 keeps its entries, and the rest of the tick
  skips them: other parents of the same child get their results, and the
  session retries with the usual backoff. A refused follower is also kept when
  the child no longer reports to that parent, because its message is still owed.

## Sessions a parent runs keep reporting

A session that is the parent's `operator-child` (created with `ownWork`, or
handed to a lead) reports every turn it ends, not only the one after a
prompt: a turn its own subagents' reports, a wait or a pull request event
started reaches the parent the same way. Every tick reads the session's
record first, running or not; while its link names the entry's parent and it
is not archived, the entry is marked `follow`, so a session taken over or
archived before its first turn ended is already known as followed. How each
turn is delivered depends on the status the session states (*Delivery by
status*). One
follower per parent and session carries the cursor (`afterIdleId`); other
entries of the pair fold into it. The tick delivers every turn that ended
after the cursor: turns that ended before one read go out together in one
message, each with its own body, so a failed turn still says it failed, and the message's state is `error` when any of them failed. Before posting, the follower persists the minted `messageId` with the
idle record it covers (`targetIdleId`); a retry after a crash resends exactly
those turns under that id, so OpenCode's idempotent 200 acknowledges them, and newer
turns follow under a new id in the same tick. An idle record whose records since the previous idle record hold a `compaction` and no `assistant`, `user` or `synthetic` record, whatever its outcome, is OpenCode compacting the idle session, not a turn of the child: it is not delivered, gets no status check-in and is no turn after the cursor. A compaction that also started a reply or took in input is a turn as any other, so a failed or stopped turn that took in input is still reported. An idle record with no older idle record in view is never treated as compaction-only. When the page of 50 ends before it shows what its oldest idle record ended, and an entry's cursor is not on that page, one older page is read and joined to it, so neither the compaction nor an answer behind it is misread; a failed read of that page retries the tick. Workflow steps and auto-review do the same with their own baseline (`withOlderRecords`). A compaction-only idle record stands for the newest idle record before it that is a turn (`realIdleId` in `turns.ts`): a report's `afterIdleId`, the newest idle record and a saved cursor are resolved that way where they are compared (the raw cursor still bounds history and retries), since the report tool records the compaction's id when a compaction came just before its turn. `readDispatchOutcome` looks past such records too, down to the caller's baseline, so a compaction neither uses up a one-answer entry nor ends a workflow or auto-review step, and an answer it followed is still found. When the link goes (the user
took the session over), the follower is dropped without sending what came
after. An idle session sends no further status event, so its `session.archived`
event ticks it at once. An archived session can still run again: after OpenCode
alone restarts, OpenChamber posts its continuation into an interrupted session
although it is archived. A turn that still runs, or ended and was not sent, reaches
the parent in full once it ends, with the kept answers. The follower posts
nothing into the session, though OpenChamber's restart recovery can. A `done`,
`needs-decision` or `failed` status goes with them only when every unsent turn
succeeded and the last one was reported; it carries `wakesLead` when one of
those turns, or a kept one, answers the parent's own message. That message, or one of its own for an
open wait, ends with `ARCHIVED_NOTICE`. A last turn with no idle record is waited
for five minutes, since OpenChamber resumes an interrupted turn a minute after it
restarts OpenCode; then it is reported as stopped (`cancelled`, with its last
reply). That is what was observed, not proof that it cannot come back. An earlier
unsent turn that failed keeps the message at `error`. `lastMessage` drops the
entry, which would otherwise wait and send it again; a prompt sent before then
gets its own entry. With nothing left to send the entry
leaves the file. A one-answer entry is not made a follower there: its turn may
not have started. A parent that answers 404 drops it too; a deleted session
still reports that it stopped. A session record that does
not parse is a failed read and retries, never a lost link. A hand-over
registers the session whether or not it is running, without a baseline when
the last idle record could not be read (then the time taken before the hand-over
began is the baseline). A registration for a pair that already has a follower
folds into it, marks it `awaitingTurn` again and takes no new place, so it is
accepted at 200 too. An entry stored before
`targetIdleId` existed settles its delivery and keeps following from the newest
idle record. A session the parent only sent a prompt to, one
the user talks to, keeps the one-answer entry.

## Children a hub on another machine owns

A session a hub started here (`metadata.openchamber = { kind: 'operator-child', remoteOwner: { hub, hubLabel, sessionId } }`, no `parentID`) is followed the same way; its entry carries `remoteOwner: { hub, hubLabel }` and `parentSessionId` is the hub's session id. Its owner is compared by key (`remote:<hub>:<session>`), never as a local session id, so a local session with the same id deleted here drops nothing and a local delivery never reaches it. Only delivery differs: the minted message goes to the outbox (`../node-self/outbox.ts`) under the entry's `messageId`, with `recipient: { kind: 'session', sessionId }`, `wake` (not for a silent entry) and the hub's server id. The crash order is the local one: the follower persists the minted id and the exact outgoing message, then writes the outbox entry (a repeated id changes nothing), and only then advances its cursor and clears `outgoing`, so a server stopped before or after the outbox write sends the result once. A metadata change that removes the owner schedules reconciliation even when the session is idle. Take over writes one last `cancelled` entry marked `final`, also for an archived child still followed, then stops. Archiving sends no such notice: the follower delivers what is owed, as for a local child, in an entry that is not `final`, and is then dropped. Registration happens before prompt admission, and a failed admission unregisters the follower. Known residual: when the user takes the child over and starts a turn at once, the busy turn postpones the takeover notice until that turn ends.

### Why writers merge entry changes under a lock

The same data directory can be opened by two servers during development or a
service replacement. Writing one server's full in-memory snapshot can move an
unrelated follower's cursor backward or forget an outgoing message ID that the
parent already accepted. Registration also uses that snapshot, and
a server that finds an existing follower uses its cursor. When concurrent
registrations are promoted, the oldest pending registration wins unless a
registration is already following or has an in-flight message. The lock
covers the local read, compare and atomic write only. Requests to OpenCode
stay outside it: a full file's registration reads what runs before it joins
the write chain, then frees a place under the lock, and only a follower whose
copy in this server matches the file, so a change not yet written cannot
bring it back. A fold marks `awaitingTurn` through the same per-entry write
as every other change, so a write of that entry already queued is not taken
for a change by another server. Once a server has persisted a message ID, retries reuse
that same ID.

## Delivery by status

A session the parent runs ends every turn by calling `openchamber_report`
(`../openchamber-control/session-report.ts`), which writes
`metadata.openchamber.report = { state, summary, waitingFor?, waitingOn?, minutes?, question?, at, afterIdleId? }`
on that session; `afterIdleId` is the session's newest idle record at the
call. The tick reads it with the session record. When there was no preceding
idle record, the schema reads the stored empty string as `null`, since writing
`null` in a metadata patch would delete the key. A report is unused while its
`at` is newer than the last report this entry used (`reportAt`) and newer than
`dispatchedAt`; both are this server's clock, and they only tell one report
from the next. Which turn it belongs to is decided by record order: the turn
whose preceding idle record is `afterIdleId`.

- That turn is among the turns after the cursor: it and the turns before it go
  out with the report; later turns follow without it.
- `afterIdleId` is the newest idle record: the report's turn still runs. The
  turns are left for it and go out with it once it ends.
- The cursor already passed that turn (it went out without a status, or was
  kept for a reminder): the report goes out now, by its status, with the turns
  kept for it or with the status alone, and the turns after the cursor follow.
- A report stored without `afterIdleId` (the records could not be read at the
  call) belongs to the turns being delivered, by its time.

A report speaks only for its own turn. The session keeps one report, so a
child that ends two turns before a tick has replaced the first turn's report
with the second. Turns the report does not belong to, and turns kept for a
reminder, go out as turns without a status: full answers, waking the parent.
Under a `done`, `needs-decision` or `failed` report they share its message;
before a `waiting` report they go in a message of their own, so the silent
waiting note only ever stands for the waiting report's own turn.

The follower then delivers by `state`:

- A failed or stopped turn goes at once and wakes the parent, with or without a
  report. The watch over a wait stops; its episode goes on (*What a wait
  episode is*).
- `done`, `needs-decision`, `failed`: at once, `resume: true`, whatever the
  child still runs. The body is `Status: <state>`, the summary, `Question: …`
  for a decision, then the full answer of every turn delivered.
- `waiting`: a short note with `resume: false`, sent only while the parent is
  idle (rechecked every few seconds while it runs): a steered item that lands
  in a running parent, even in the last milliseconds of its turn, is drained by
  that run and starts another turn, which `resume: false` does not prevent. A
  busy lead answered such notes with a turn of "nothing new" dozens of times an
  hour. The note carries `Status: waiting`, the summary,
  `Waiting for: <waitingFor> (about <minutes> min)` and a pointer to
  `session.messages` in place of the answer. The parent reads it with whatever
  wakes it next. When something the child runs waits on an answer or an
  approval at that moment, the note says so and wakes the parent, because
  nobody else can answer it.
- No report in the turns: the turns are kept (`held`, as below), the child gets
  one reminder to call the tool, and `reminded` is set. When its next turn
  reports, the kept turns go out with it. When that turn has no report either,
  `unreported` is set and the session is delivered as *Held answers* describes,
  with no more reminders, until a turn of it reports.
- No report, while the wait the child reported still stands and what it waits
  for still runs (an item of `on` that is live, or for a wait without `on`
  anything the child runs): the turn passes in silence. The cursor moves past
  it, the child gets no reminder and the parent hears nothing. Its answer is
  kept (`passed`, the last three) and goes out with the child's next report
  that is not `waiting`, so a child that finished in such a turn and forgot
  its status loses nothing; a `waiting` report in between keeps it.

While a child is `waiting` (`waiting` on the entry: when the wait began, the
last report or check-in, the estimate, what it waits for, the summary, how many
check-ins it got, and `on`, the work it is bound to), the server watches the
wait and talks to the child:

- once an item of `on` ended or is gone without waking the child (*Bound
  waits*), it sends the child a check-in that says what became of it;
- for a wait stored without `on` (one an older server bound to nothing), once
  nothing the child runs is left to wake it (`own-work.ts`, after the same
  30 seconds a wake gets to start a turn), it sends the child a check-in;
- once the wait is older than `max(minutes * 1.5, minutes + 10)` minutes, it
  sends the child a check-in;
- once the whole episode (`since`) is twice its first estimate (`first`), also
  while the child's turn is still open (*What a wait episode is*), it wakes
  the parent once (`overTold`) with the age, the first estimate and the count
  of waiting reports, and on the next poll sends the child one check-in
  (`stopAsked`) that tells it to stop polling and report the cause. Both
  flags hold for the rest of the episode, so a child that then reports `waiting`
  with the cause is watched by its new estimate alone;
- once something the child runs (itself, a subagent, a child or a workflow
  run) waits on an answer or an approval, checked on every poll of the wait,
  it wakes the parent (`resume: true`) with the note and that line. It does so
  once per blocker because the parent is the one that can answer; `blocked`
  on the wait holds until a poll sees nothing
  waiting, and a later blocker wakes it again.

A check-in is a synthetic message into the child (`delivery: 'steer'`,
`resume: true`, metadata `{ source: 'openchamber-check-in', reason, parentSessionID }`,
`reason` one of `overdue`, `nothing-runs`, `no-status`, `ended`). Its id and text are
persisted on the entry (`checkIn`) before it is sent; OpenCode answers 200 on
an idempotent retry of the saved id, while HTTP 409 reconciles once and rotates
at most one fresh id on a confirmed conflict (`../opencode/synthetic-conflict.ts`),
so a restart resends the same message once. A check-in counts
toward the two once OpenCode admitted it (200 on initial post, reconciliation,
or conflict recovery),
not when it is saved; saving moves the wait's clock and keeps the clock it
replaced (`waitAt`) on the check-in. A saved check-in goes
out only from a tick that read the child idle with no unused report and no
turn after the cursor; when the child reported or ended a turn since it was
minted, it is dropped, since the child already said where it stands; a
dropped check-in counts for nothing and puts the wait's clock back. The turn it starts is an
ordinary turn of the child, delivered by the rules above. After a check-in only
the estimate, counted again from the check-in, can trigger the next one, so a
child that has not answered yet is not asked twice. A wait keeps its count of
check-ins across the waiting reports that answer them. After two the server
only watches. Once nothing the child started runs, the parent is woken (`resume: true`, cause `stopped`) with the
note and how long the child waited on what. The watch then stops until the child
reports again. `done` and `failed` end the wait and its count.
While the work still runs the parent hears nothing until the wait has lasted 4
times its first estimate and at least 2 hours. Then it hears once (`hungTold`,
cause `hung`), and the wait stays watched.

The check-in that says to stop polling (`stop` on it) goes out whatever the
child did since, unless its newest report is no longer `waiting`.

### An answer to the parent's own message

The quiet rules above cover the prompt that created the session and the turns
nobody asked for: background results, timers, check-ins. Every later message
the parent sends is a question or a correction, with or without
`returnResult`. The first turn that took it in goes to the parent with
`wakesLead`, whatever status the child reports. For a lead it follows the
lead's batching (`../watch/`) unless the message was sent with `answerNow`,
which marks it `now` in `asked` and the answer with cause `answer`. Later turns
are quiet again until the parent writes again.

- `waiting`: the note wakes the parent (a lead with its next batch) and carries the full answer instead of
  the pointer.
- No status while a wait stands: the answer goes out with the line that the
  child goes on waiting. No reminder, and the wait is not touched.
- No status and no wait: the one reminder still goes first, so the answer
  arrives with a status. Without one the kept answer goes out when the
  reminded turn ends (`held.asked`), not after the work the child still runs.

The wait episode keeps its clock, first estimate, count and overdue handling.
Quiet turns that ended before the answering one stay in `passed`, so each text
reaches the parent once.

The entry keeps the messages as `asked`. `session.send` hands over the id
OpenCode gave the prompt, through `register` with `returnResult` and through
`noteParentMessage` without it. `noteParentMessage` starts no delivery: it
marks an entry that exists, so a child created with `returnResult: false`
stays silent. The tick finds the `user` record with that id, and the first idle
record after it is the turn that answers, also when something else started that
turn. OpenCode returns no id for a command, so
`../openchamber-sessions/command-position.ts` reads the newest record and the
pending inbox items right before the dispatch call. The command is the first
`user` record after that position that was not pending, is not signed by an
agent (`metadata.openchamber.promptedBy`) and is not in `claimed`, the last
twenty messages already placed. Accepted window: a sibling's command that
lands during the dispatch call itself can be taken for it. A message
that is neither on the page nor in the inbox began a turn longer than the
page, so it belongs to the oldest undelivered turn.

The child can answer before the send is noted here. `quiet` keeps the idle ids
of the last three turns that passed quietly, and a message found in one of
them sends that turn's answer late instead of losing it. A child another
server registered after this one loaded is read from the file before the note
is given up. When another server
changed the entry meanwhile, the mark is applied again to the stored one.

### What a wait episode is

An episode is one thing a child waits for, from its first accepted `waiting`
report until the child ends it or waits for new work. The report carries it
(`report.episode`: `since`, the time of the first report; `first`, its
estimate; `reports`, the count; `restarts`), written by the report tool from the report it
replaces, under the metadata lock. So the first report is never lost, even
when a second one replaces it inside the same open turn before a tick reads it.

Ends an episode: a `done` report, a `failed` report, or `waitOver: true` on a
`waiting` or `needs-decision` report, which says that what the child waited
for has come or is no longer needed. A `waiting` report with it begins a new
episode. So does a `waiting` report bound only to work the previous `waiting`
report did not name, such as a landing started after the first one ended, but
at most twice in a row (`restarts`): a poll is a new command each time too, and
the third one keeps its clock. New words alone never restart it. Everything
else leaves it going: a `needs-decision` and its answer, a
new prompt, a turn that failed or was stopped, a turn without a report. While
the child is not waiting the follower keeps the episode aside (`episode` on
the entry) with what was already told, so one episode wakes the parent for its
age once. Nobody is told about an episode set aside; the next `waiting` report
brings it back with its real age.

While the child's turn is open, the tick reads the report too. A `waiting`
report made in that turn is kept as `episode` with `openTurn`, the time of
that report, and the timer runs to twice the first estimate; busy events do
not put it off (`tick-timers.ts`). At that moment the parent gets the note
(`interim`: it moves no cursor, so the turn itself is delivered when it ends)
and the child gets the check-in, which lands in its open turn. In a later open
turn, where the child has not reported, the same happens only while an item
the wait is bound to still runs: with all of them ended the child has what it
waited for and is working on it. A wait without `on` counts while anything the
child runs is left.

An older server's report has no `episode`. The follower then measures from
what its own entry holds, and an entry without `first` counts `minutes`.

## Bound waits

A `waiting` report names what will wake the child in `waitingOn`: ids of a
background shell (`sh_…`), another background job, a subagent (its session id,
or its job id), a session the child sent a prompt to or runs (`ses_…`), a wait
(`wait.start`, a pull request) or a workflow run. Left out, the wait is bound
to everything the child runs at that moment. The report tool reads what the
child runs (`own-work.ts`) and refuses, with how to bind it, a wait on nothing
that runs and an id that does not run. When that cannot be read (an OpenCode
before 2.2.6 has no job list) the wait is accepted unbound and watched as an
unbound one. A bound shell
carries its output file and its directory. The items are copied into the
entry's `waiting.on`.

On each poll of the wait every item that has not ended is checked against what
OpenCode and the server list: a shell or job whose job OpenCode lists as
running, a subagent that is busy or owns a running job, itself or through a
subagent of its own, a pending session result, a listed wait, a workflow run that has not ended. Once per
connection to OpenCode (start and every hub reconnect) a bound shell is also
asked of OpenCode's shell route itself. A command a subagent runs is asked
there on every read (`own-work.ts`): OpenCode goes on listing it as running after
a restart that ended it, and the subagent would look at work forever. For the
same reason a subagent's own subagent counts only while it is busy or owns
running work. An item that ended is reported to the
child once, after the same 30 seconds a wake gets to start a turn, counted
per item (`ended` on
the item, persisted), in a check-in that says per item what became of it:

- OpenCode's notice about it is in the child's inbox (an idle child, a notice
  admitted without a wake): it arrives with the check-in;
- the notice is in its history after the wait's turn: the result is there;
- OpenCode lists the job as finished but has not delivered it: so it says;
- nothing is left: a shell is gone (with its output file), a subagent stopped
  without reporting, a session, wait or workflow run no longer runs.

When OpenCode woke the child itself, the child's new turn replaces the wait
with its next report before the 30 seconds are up, so nothing is sent. A read
that fails (the job list, the shell route, the inbox) leaves the item unknown
and the wait is polled again; it never counts as ended, and the other items
and the overdue check go on. The check-in does not
count toward the two check-ins before the parent hears. Items persist with the
entry, so a restart, or a crash of the app, checks them again from the start.

### Why the wait is bound to items and not to "anything still runs"

The server used to check only whether the child ran anything at all. A job
that had nothing to do with the wait kept it quiet, and after a restart
OpenCode went on listing a shell whose process died with it as running, so a
wait on a finished or lost build never woke its session. Bound to ids, each
item has its own place that says whether it runs, and the child learns about
the one it waited for.

### Why a working subagent is found from what is busy and not from its job

OpenCode removes a subagent's job once its report is delivered, and it reports
every time the subagent goes idle, also with an interim note while its own
command runs. The job list then holds only that command, under the subagent's
session, and nothing at all once the command's end wakes the subagent again.
Read from the subagent's job, such a subagent counted as ended: the child was
told so with the interim note as the result, and its next `waiting` report was
refused as a wait on nothing. So `own-work.ts` starts from the busy sessions
and the owners of running jobs and follows OpenCode's `parentID` up to the
child's direct subagent. A link never changes, so each session is read once
and kept in memory; a link that cannot be read makes the work unknown.

### Why a bound shell is asked of the shell route once per connection

OpenCode's job list is authoritative while the OpenCode that started the shell
runs; a shell that dies with OpenCode stays listed as running until something
recovers its session, which needs a wake nobody sends. The shell route is
directory-scoped and starts the session's location, so it is asked once per
connection, the only time the job list can be stale this way, not on every
poll.

### Why the child states its status and the server does not guess it from jobs

A running background job says nothing about whether the answer is final: a dev
server kept for later held finished results for 30 minutes, and each hold that
ran out woke the parent with a notice that changed nothing. Only the child
knows whether it is done, stuck or waiting, and on what. Its report also gives
the parent a question as a question, which no job list can.

### Why a check-in goes to the child and not the parent

The child holds the context of the wait: it knows whether a slow build is
normal and can look at what happened to it. A parent woken for the same
question spends a full turn of a larger context to ask the child anyway. The
parent hears only when two check-ins did not end the wait. The check-in offers
"report waiting again with a new estimate" first, because a message that reads
as "you are late" makes an agent stop work it still needs.

### Why a waiting note is recorded without waking the parent

"Still waiting" asks nothing of the parent. Recorded with `resume: false`, it
is in the parent's history the next time something real wakes it, and a parent
that wants the state sooner reads `session.list` with `mine`, which carries
each child's report.

### Why an answer is known by the message and not by the status

A lead asked a waiting child a question, the child answered and reported
`waiting` again, and the answer stayed in the child: the note said "its full
answer is left out" and woke nobody. Without a status the turn passed in
silence. The status says where the work stands, not whether someone waits for
this turn. Guessing from the text whether it answers anything would fail both
ways, and the `returnResult` flag says how a session was set up, while a parent
that writes to its child again wants to hear back either way. The creating
prompt is the assignment: `waiting` after it is the normal course and stays
quiet. `awaitingTurn` could not decide this, since it is set by the creating
prompt too and any delivered turn clears it, the quiet one before the answer
included.

### Why a report is tied to its turn by record order and not by time

The tick reads what runs, the records and the session record one after the
other. A child that reported and went idle between those reads had its turn
handled without the report, and the report then found no turn; a child that
reported in its next turn before the read had that report attached to the
turn before. The idle record that preceded the call is fixed when the tool
runs, so it names the turn whatever the reads see and whatever the clocks say.

### Why a wait is measured from its first report and its first estimate

A waiting report used to restart the clock and replace the estimate, so a
child that reported `waiting` every few minutes was never overdue: one waited
551 minutes over 191 reports on a first estimate of 90, and three more passed
nine hours, while the parent heard of one overdue wait all day. The first
estimate is the only one made before the wait went wrong, so the age is
counted against it, and the parent hears once at twice that. The child is
told to find the cause instead of being asked where it stands again, because
it already answered that question dozens of times.

### Why the episode is carried by the report

A lead once heard "waiting 32 min, first estimate 12" of a wait that had run
69 minutes on an estimate of 3. The session keeps one report and the follower
read it only once the turn ended, so a child that polled inside an open turn
replaced its first report before anyone read it. Then its question to the lead
ended the episode, and the answer "keep waiting" began a new one with a new
clock. The tool sees every report, so it keeps the clock. A question does not
mean the awaited thing came, and neither does a crashed turn; whether two
reports wait for the same thing cannot be told from their words or from the
ids alone, since each poll is a new command. Only the child knows, so it says
so. Children forget to: one landing 2 minutes old was called stalled because
the wait before it had begun 54 minutes earlier. New work therefore restarts
the clock by itself, twice at most, so a loop of polls is still caught.

### Why a turn without a status is silent while the wait still runs

Every idle of a subagent wakes its parent in OpenCode, so a waiting child is
woken by interim notes that change nothing. A reminder after such a turn
made it report `waiting` again, which cost a second full turn and a note to
the parent: 165 turns of one team did nothing else. The wait the child
reported is still true while what it names runs, so the server keeps it.

### Why a missing report gets one reminder and then the old rules

A model can forget the call, and an agent whose permissions exclude the tool
never has it. One reminder recovers the first; a second turn without a report
means reminders will not help, so the session is delivered by what it runs, as
before the tool existed, and is not reminded again until it reports once.

## Children made before the report tool

A session made an operator child before the report tool existed has no allow
rule for it and got the older standing note. On start, on a hub reconnect and
when a tick first makes a row a follower (its ownership confirmed), each
follower whose child is still the parent's operator child and lacks the rule
gets the status part of the standing note (`OPERATOR_CHILD_STATUS_NOTE`,
`resume: false`, so it is read on the child's next turn and starts nothing)
and then the rule. `statusNote` on the entry holds the note's id from before
the post, so a retry lands it once via OpenCode's idempotent 200 (with 409
reconciled and rotated once on a confirmed conflict), and `true` once both are done; a
child that already has the rule is marked done without a note. A failure for
one child is logged and retried on the next start; the others go on.

The rule is added from a fresh read of the session taken right before the
write, adding only the allow rule, and only while the session is still this
parent's operator child. After the write the session is read once more; when
the owner link is gone by then, the allow rule is taken out again and the rest
of the list is left as that read shows it.

### Why the rule is written with a re-read and a self-heal and not under a lock

The user takes a child over in the UI, which writes the session's metadata and
permissions through OpenCode's own session update. There is no lock both sides
share, so the write is narrowed to the moment after a fresh read, and a
takeover that still lands in that moment is undone by the read that follows.

## Held answers

This is how a followed session is delivered once it is marked `unreported`,
and what keeps the turns a reminded child has not reported on.

When the turns after the cursor all completed and the session still has work of
its own that will wake it (`own-work.ts`: OpenCode's running background jobs of
the session and its subagents, a wait, a running workflow run, its own running,
held or waiting `ownWork` children, sessions whose answer to it is still owed), the follower sends nothing yet. The decision reads
state only, never the answer's text. The held turns go out, all of them, with
the next turn that ends with nothing running, or earlier:

- a failed or stopped turn goes at once, with what was held before it;
- so does a turn while the session, a subagent or child of it waits on an
  answer, or its workflow run waits for approval;
- work that cannot be read (an OpenCode without the job route, a failed read)
  never holds;
- 30 minutes after the first held turn the held turns go out with a list of
  what still runs, and the session stays watched (`watching`, persisted): when
  that work ends without waking it, one more message says so, and nothing is
  sent in between;
- when the work is gone and no turn followed within 30 seconds, they go out
  saying nothing is left to wake the session.

A held turn's text is persisted in the entry (`held`) in the same write that
moves the cursor past it, so a restart, a long later turn, a deleted child, an
archive or a takeover cannot lose it: each of them sends it first. The exact
message is persisted with its minted id (`outgoing`), so a retry, also after
a takeover or a deletion, repeats it and later turns go under their own id.
The 30 minutes
count while a later turn runs too. Texts sent together share the 50 000
characters, each cut to its share, so no later failure is cut off. A hold is
re-checked every minute and on every idle event.

### Why a session without a status is held and others are not

A lead with a child on a long build was woken by every "waiting for the run",
each time for a full turn that changed nothing. Without a status the text is
not what decides, because a short answer can be the one that matters; the price
is that an answer or a question such a child gives while its own work runs can
be up to 30 minutes late. A session the user talks to has the one-answer entry
and is never held.

### Why every turn and not only the answer to a prompt

A dispatched session that starts background subagents answers "started the
reviews", goes idle, and gives its real answer in a later turn their reports
start. With one entry per prompt that answer reached nobody. OpenCode 2.3
reports every turn of its own `parentID` children to the parent for the same
reason.

### Why an archived session's answer is sent and not only a closing note

The answer exists, and a one-answer entry already delivers it after archiving. A
note alone would leave the parent to fetch it; the note ends the answer instead,
so the parent does not wait for more.

## One result per run and parent

Every entry ready in a tick reads the same newest run, so entries of one
parent that are still without an id share one minted id and one delivery,
then all go. A parent that sends several prompts into a running session hears
back once, with the run that took them all. Another parent watching the same
session gets its own result. An entry that already holds an id from an earlier
attempt keeps it and delivers alone.

### Why one shared result and not one receipt per send

The prompts steer into one run, which produces one answer; a receipt per send
put the same answer into the parent's context once per prompt (eight times in
#6109).

### Why an entry with an id is never grouped

Its id may already have landed with an earlier run whose response was lost.
Grouping a newer entry under that id would make OpenCode reconcile the retry
with 200 for the earlier message, and the newer run's result would be dropped as delivered.

### Why a group's text can come from any entry in it

An entry stored without `afterIdleId` compares `time.created` with
`dispatchedAt`, so its turn can miss a reply that began before its send while
another entry of the same run holds it. The delivery uses the outcome in the
group that has text, and the newest outcome otherwise.

## Context in native subagent reports

`subagent-context.ts` puts the same `Context:` line at the top of the reports
OpenCode sends for its own subagents. The hook is part of the managed agent
tool plugin and of the external bridge plugin, so the line also reaches an
agent on the shared service. It asks the server's
`/api/openchamber/agent-tool/subagent-context` for the reading.

- Only the request copy changes. The stored message, and so the chat, never
  contains the line.
- Only a report the model has not answered yet gets a new reading. An answered
  one gets its saved line or none, because a changed message in the history
  would invalidate the provider's prompt cache.
- The line is saved in OpenCode's plugin storage under the message id and
  under a hash of the report text. The hash finds it in a fork, which copies
  messages under new ids. Lines older than 30 days are removed at plugin start.
- A failed or slow read leaves the report as it is.

### Why a request hook and not a patch in the bundled server or a separate note

A patch of OpenCode's delivery reached only the bundled server, stored the line
in the report the user opens, and had to be ported on every OpenCode update.
A note from the experimental `experimental.step` hook is a message of its own
that has to name its subagent, and the plugin cannot see there which reports
the step delivers.

## Runtime parity

Web and desktop with a managed OpenCode: active (the agent tool exists only
there). VS Code and external OpenCode: the agent tool is not injected, so no
entry is ever registered. Mobile clients see the delivered message through the
server they are connected to.
