# Auto-review

## Ownership

Owns the automatic review loop: a review session and the session it reviews
pass the review, the fixes and the re-review between them until the reviewer
has nothing left, without the user carrying the messages. The loop runs in the
web server, so a closed tab, a locked phone or a dropped connection does not
stop it halfway.

The UI (`packages/ui/src/lib/reviewFlow.ts`) owns the start: it creates or
reuses the review session (title, metadata link, model, agent, permission mode)
and renders every prompt the run will send from the magic prompts, with the
`{{handoff}}`, `{{review_feedback}}` and `{{implementation_response}}`
placeholders left in. From `POST /api/auto-review/runs` on, this module does
every send. The manual review (no auto-review) and the "send to the other
session" buttons stay in the UI and never touch this module.

Wiring: created in `server/index.js` before the message queue, routes in
`server-frame/feature-routes-runtime.js` (JSON bodies in `server-frame/core-routes.js`),
stopped by `server-frame/shutdown-runtime.js`.

## Run

`{ originalSessionID, reviewSessionID, directory, status, step, round, prompts,
send, awaiting, error?, dispute?, startedAt, updatedAt }`, keyed by the
reviewed session, at most one per session. `status` is `running`, or how it
ended: `clean` (nothing left, the reviewer's last word was delivered to the
implementer), `disputed` (only declines the reviewer still contests, with
`dispute`), `limit` (5 re-reviews without an end), `failed` (with `error`),
`stopped` (the user aborted the turn the run waited on, and the result row
stays to say why the review ended). The row's Stop
removes the run instead of keeping a status: the user asked for the row to go.
`step` is what the run is getting: the implementer's `handoff`, the
reviewer's `review`, the implementer's answer in `implement`.

Persisted in `<data-dir>/auto-review.json`, written atomically through a
serialized write chain, owner-readable only (prompts and handoffs are
conversation content). A missing file is no runs; a malformed one is moved
aside as `auto-review.json.corrupt-<timestamp>`: those bytes are the only copy
of the runs it holds. A failed read keeps writes off until a load succeeds. A
run whose first write fails is removed again and the start fails, because a
run missing from disk would be lost on a restart. One malformed run fails
alone: when it still names its sessions and directory it comes back as `failed`
("could not be read after a restart"), so its user sees why the review stopped,
otherwise it is dropped. At most 100 runs, the oldest finished ones dropped
first. Only the start input is capped (100 000 characters per prompt); the text
a run builds from a reply is stored whole, however long the reply. A provider
error can be a whole response body, so `error` is cut to 500 characters, one
line in the result row; `dispute` to 2 000, what the row unfolds. Timers and
failure counts are memory only; a restart re-arms every running run.

## Loop

Each step is one send and the end of the turn it starts.

1. A send waits until its session's turn is over: not in
   `/api/session/active`, no running subagent
   (`../opencode/session-activity.js`), so a prompt never steers into a live
   turn. Unknown is never idle: a failed read retries with backoff.
2. Before the first attempt the send gets its baseline, the session's newest
   `idle` record, and ids in OpenCode's `msg_` format for every record it
   admits (context first, prompt last, one millisecond apart so they sort in
   that order), and both are saved. A retry reuses them, and OpenCode answers
   HTTP 200 with the stored item on an idempotent retry of the same id, session,
   and kind, so a crash or a lost response never sends twice. HTTP 409 is not
   treated as delivered: `../opencode/synthetic-conflict.ts` retries the same id
   once to reconcile OpenCode's concurrent promotion race (which then answers
   200), and on a second consecutive 409 persists at most one fresh id per slot
   before retrying.
3. A session on the Auto model is routed first: this module posts to OpenCode
   directly, past the proxy's routing rewrite, so `routeSend` (the routing
   runtime's, wired in `server/index.js` for sessions it has marked Auto)
   picks the model for this prompt's text and switches the session onto it.
   A routing failure fails the attempt before anything is admitted. Then the
   session's project knowledge is synced, as for a UI send. A send with
   nonblank context reads the session record and commits a staged revert
   (`POST /session/:id/revert/commit`), because OpenCode's commit deletes
   everything admitted past the revert's boundary and the prompt's own commit
   would delete the context admitted just before it. A failed read or commit
   fails the attempt with nothing admitted. Then the context goes as synthetic
   messages with `resume: false`, and the prompt last. Any other
   session keeps the model and agent it holds. The UI puts the dialog's model
   and agent on a review session it reuses from an earlier review, since a new
   one is created on them.
4. The turn is over when the session is idle and OpenCode has appended an
   `idle` record newer than the baseline (`readDispatchOutcome` of
   `../dispatch-results`, with `withText`: the text comes from the newest reply
   of the turn that has any). One that only ended a compaction does not count.
   `interrupted` settles it as `stopped`, `failed`
   settles it as failed with OpenCode's message, a turn with no text fails it
   too.
5. The reply decides the next send. The handoff fills `{{handoff}}` of the
   reviewer's first prompt, which carries the review rules and the loop rules
   as context. A review ending in `FINAL_REVIEW_STATUS: disputed` settles as
   disputed; the loop rules ask the reviewer to put a `Disputed findings:` line
   above the marker with both positions in two or three lines each, and
   `readDisputeSummary` keeps what follows the last such line (the whole review
   when there is none) as `dispute`. One ending in `FINAL_REVIEW_STATUS: no_remaining_findings` sends
   what came before the marker to the implementer and settles as clean (with
   nothing before it, it settles at once); anything else goes to the
   implementer. The implementer's answer goes back to the reviewer with the
   loop rules, until 5 re-reviews (`MAX_ROUNDS`) settle as `limit`. Five is
   on purpose: a loop that has not settled by then is going in circles, and
   each further round mostly grows the change.

The loop rules (`LOOP_RULES`) and their markers live here, since only this
module reads them. A send that fails five times in a row settles as failed; a
404 settles at once (the session is gone). Status events (`session.status`
idle) arm a 500 ms quiet timer for the session a run watches; startup settles
`startupLoad` without ticking OpenCode before the hub connects (`isConnected()`
when provided), and each hub `connect` clears retry backoff timers and failure
counts so running runs re-arm immediately; after a send the run checks once on its
own, so a turn that ends inside the send is still read. `session.deleted` of
the reviewed session removes its run.

## Message queue

A running run holds the reviewed session's queue (`isDeliveryHeld` of
`../message-queue`, answered by `holdsDelivery`), because the session goes idle
between steps and a queued follow-up would land in the middle of the review.
Settling or removing a run calls `release`, which delivers what waited. After
a start, every session counts as held until this module's first load settles
(`startupLoad`, the queue's `deliveryHoldReady`): the two files load
independently, and a queue that loaded first would otherwise deliver into a
run it did not know about yet. A failed load releases the hold rather than
keep every queue waiting.

## Notification

Every step ends a turn of one of the two sessions, and each would announce
itself as a "ready" notification. `speaksFor(sessionID)` tells the
notification runtime (`../notifications/runtime.js`, `isInAutoReview`) that a
turn belongs to a run: either session of a running run, or of one that
settled after that turn ended, since a run settles on the idle of its last
step and may do so before the notification asks. A turn that ends after the
run settled, such as a queued follow-up the end released, notifies as usual. Those turns announce nothing. A run
that ends on its own (`clean`, `disputed`, `limit`, `failed`) calls
`onRunEnded`, and the notification runtime sends one notification for the
reviewed session (`notifyAutoReviewEnded`), under the completion toggle. A
`stopped` run announces nothing: the user just stopped it. The host's
notifications for a chat of an isolated space do not ask the space's runs
(`spaceId` skips the check), so a review inside a space keeps its per-step
"ready" notifications.

## Routes and events

| Route | Purpose |
|---|---|
| `GET /api/auto-review` | `{ revision, runs[] }` without the prompts |
| `POST /api/auto-review/runs` | Start: `{ originalSessionID, reviewSessionID, directory, handoff?: { text, instructions }, prompts: { reviewStart, reviewRules, feedbackToImplementer, responseToReviewer } }`; 409 while a run of that session is running |
| `DELETE /api/auto-review/runs/:originalSessionID` | Stop a running run or dismiss a finished one |

Every change broadcasts `openchamber:auto-review.updated`
`{ revision, originalSessionID, directory, run | null }` on the control stream
(`/api/openchamber/events`) and the WS fan-out. `revision` is one counter per
server; the UI projection (`packages/ui/src/stores/useAutoReviewStore.ts`)
orders by it per owner.

A session in an isolated space has its run in the server inside the space,
which sees that space's OpenCode: the UI addresses the request by the
session's directory. The host forwards the space's changes from the same
control-stream connection it opens for the space's queue, marked with
`spaceId`, only when the space speaks for both sessions of the run
(`../spaces/space-events.js`); an over-long `error` is cut there rather than
the update dropped. A space's own snapshot reaches the browser through the
proxy unfiltered, so the UI keys every run by its owner and a chat reads under
the owner of its own directory: a space that names a host session lands its
run under itself, where no host chat looks.

## Runtime parity

Web, desktop and both mobile clients start and see runs on the server they are
connected to, and the result row shows on every client of that server. VS Code
has no OpenChamber server: the review dialog offers no auto-review there, and
the manual review works as before.

## Invariants

- Every piece of raw JSON the module reads (the store file, client bodies,
  OpenCode answers, hub events) is inspected through a zod schema in
  `runtime.ts`; no other code trusts those shapes.
- A 2xx answer that is not OpenCode's JSON, such as an app shell served by a
  proxy, is a failed request even though the status says otherwise.
- A failed read is unknown, never idle, and retries with backoff. A send that
  fails five times in a row ends the run, because the loop cannot move further
  and the user would wait on nothing.
- Idle events arrive in bursts around a turn boundary, so the 500 ms quiet
  timer waits for the burst to pass. An idle session whose run `idle` record is
  missing gets three rechecks 2 seconds apart: the record trails the event
  briefly, or the prompt has not started.
- A tick that finds another tick reading the same run re-arms, so an idle event
  that lands during the read is not lost.
- `flush()` drains the ticks under way and the writes they queue, and after
  `stop()` nothing writes once it resolves; tests call it before removing the
  data dir.

## Decisions

### Why the loop runs on the server and not in the window that started it

The loop used to poll the browser's session stores. Closing the tab, locking
the phone or switching the runtime stopped it, and the message queue needed a
hold the UI re-asserted every two minutes, which expired when the UI was gone.
On the server the loop sees OpenCode directly, survives the window, and holds
the queue by asking the run itself.

### Why the UI renders the prompts and the server fills the placeholders

Magic prompt defaults live in the client (`packages/ui/src/lib/magicPrompts.ts`),
and the server only stores overrides. Rendering at start with the placeholders
kept means one read of the overrides for the whole run, the same text a manual
review sends, and no second copy of the defaults on the server.

### Why the reviewer can end on a dispute

With one marker, a finding the implementer declined and the reviewer kept
contesting went round until the limit, and the run ended looking the same as a
manual stop. The second marker ends the run as soon as only contested declines
are left, and the result row tells the user it is their call. The row unfolds
the reviewer's summary of both positions, so deciding does not start with
reading two sessions.

### Why `fill` replaces in one pass with a function

The replacement is a function, so `$&` and the other replacement patterns in a
handoff, review or answer stay literal. One pass means a placeholder inside the
inserted text is not filled again.

### Why the knowledge sync leaves the response style out

A handoff or feedback send lands in the user's own session, so passing a
response-style instruction would overwrite the style entry that session already
holds. The send syncs only the project knowledge.

### Why route types describe only this module's HTTP contract

The web package has no Express declarations. `AutoReviewRoutes` describes the
three handlers and the response methods they use without adding a dependency
or a declaration shim. Start bodies, stored runs, OpenCode responses and hub
payloads keep their existing zod validation.

### Why saved sends keep independent optional identifiers

The stored schema accepts a message ID without context IDs, and context arrays
may be shorter than their text arrays. Tightening that schema would change
which saved runs load. A nonblank context still fails with a `TypeError` when
the ID array is missing; a missing array element still sends no ID. The
awaiting-state check likewise preserves the existing invariant failure.

### Why thrown values keep unparsed message and status fields

Dependencies can throw arbitrary values. The error guard checks the property
container and preserves the fields as received, including a non-string message
or non-integer status. Boxing primitives preserves optional property access;
only integer statuses reach the HTTP response, as before.
