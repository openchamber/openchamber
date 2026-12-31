# Squad control

Use `Dep { name: "ocsquad", allow_ffi: true }`, `ocorchestrator` with
FFI, `ocplacement`, SQLite with JSON operators and ICU. Include the
POSIX `evidence.c` next to `package.blood`. Use one trusted directory per
scheduler. Do not mix live schedulers. The hub owns the squad and its
database even when a named machine runs the worker.

The hub polls the paired machine through `workflow-agent.attach`. The
worker journals its tool request under the paired client and claim fence
before waiting up to 45 seconds. Reports and messages remain deliverable
after a timeout. The hub derives `Scope.node`, `hub_owner`, `agent_key`,
session and fence from the admitted ticket. The transaction matches all
five against the stored attempt. A local caller cannot use a placed claim.
Remote evidence comes from the worker. Never open or remove a hub file
using a name from a remote report.

The paired hub returns replies in order. Chunk zero replaces an incomplete
reply on retry. Only the matching request can accept a final chunk.
Message and knowledge notices use the same live claim and stable Core
message ID. Advance the notice cursor only after confirmed delivery.
Outside a mailbox exchange, `attach` returns `activity` (`active`, `job`
or `idle`), running `jobs`, and `lastOutput` with a job ID and timestamp
when available. Match the job against the current wait before advancing
progress. The hub receives no shell output or file paths. After a wake,
only the latest completed turn can settle the claim.

Set `Scope.lead` from the authenticated owner's current session. Creating
or extending a squad arms a Lead wake per assignment unless `wakeOnDone`
is false. Resuming a stopped coordinated squad reuses its pending batch.
Registration and settlement use Watch inside the queue transaction.
An identical enqueue retry must not arm a finished task again. Manual
batches retain the first ending of each task across retries and wait for
pending questions. Coordinated batches use the request's saved result,
even when the next request has already started. A Watch alarm replaces
the ordinary squad result notification.

An outcome with authority and no initial tasks creates a coordinator.
`requests` is the ordered assignment log. The first entry without a result
owns the current goal. The coordinator uses a dedicated worker binding;
members may suggest tasks, but only a coordinator report adds them to the
managed queue. Validate the entire decision set before saving the report.
An answer to a running worker marks its question answered without releasing
the claim. Only the scheduler's idle boundary releases its resources.

Worker sessions deny `opencode_api` and `opencode_session_*` even after
a project-wide allow. On a new claim, replace the complete pre-API rule
blocks (with or without the old `execute` denial). Preserve independent
rules and their order. A read-only reply starts with a deny-all rule.
Reject automatic machine selection on role edits. When a saved role still
uses it, ask for `squad.configure` before creating or reclaiming a session.
Named reservations are scheduler inputs and stay out of worker prompts.

Each coordinator claim records the ordered reasons for another pass and
the current message count on the request. Count a pass once at idle only
when the same need persists without action, new mail or a member event.
Parked needs use the original wait timestamp, never elapsed minutes.
On the sixth such pass ask the lead and keep the request open. An older
claim without a recorded need cannot count toward this threshold.

The host sets `collect` on `next`. A returning coordinator waits 250 ms
from its queue time so reports arriving together share one pass. Keep
claiming eligible members during that window. When only a deferred pass
remains, schedule `collectAt` without creating a worker. Initial claims
start immediately. Resumed prompts carry current work, earlier outcomes
and unresolved findings. Only an accepted passing follow-up for the
same squad, task, attempt and finding clears an earlier finding.
Resource reservations apply to scheduling, never to the proposed plan
shown in the coordinator prompt.

Acknowledging a peer message stops delivery of that notice. Only a
successful coordinator pass marks delivered mail seen. Interrupted
passes return unanswered mail to the next prompt. Mail still pending
at the idle boundary belongs to a later pass. The Lead board shows
the three oldest unseen, unanswered incoming messages over ten minutes old.

Members that wait for a message or teammate keep their fenced session,
worker binding and reservations, but free both concurrency slots. A job
wait still occupies a slot. Only an explicit `parked` flag keeps an idle
member open, so a legacy job wait cannot become a message wait on restart.
Deliver the first finished or cancelled peer's result as a message with
an ID derived from the fence and update count. Acknowledge the exact
count sent so a new wait survives an in-flight delivery.

Reconcile after owner changes, reports, turn endings and reconnect. Member
questions go to the coordinator unless the lead reserved the task or its
check. Save a conclusion on its request before starting the next one.
`squad.result` by batch reads that snapshot. Older manual assignments without
a batch number belong to batch 1; summaries based only on verdicts carry
`source: "records"` so the board can distinguish them from an assessment.

```
ocsquad.apply(db: ocorchestrator.Db, scope: ocsquad.Scope, action: str,
    input: std.json.Value) -> ocsquad.Response
    needs { ocorchestrator.Native, ocsquad.Files } fails { ocorchestrator.Error }

let result = host.access(.Squad,mode) { db =>
    try ocsquad.apply(db,scope,action,input)
}?
let response = result ?? ocsquad.absent(scope,action)
```

`host` is the profile's `ocorchestrator.Host`. Use `.Create` for authorized
owner creation and `.Existing` otherwise. `.None` means no store, distinct
from an error. `apply` acquires `BEGIN IMMEDIATE` and reads authority,
attempts and reservations inside that transaction. Never wrap it in
another transaction. Response has `status: u16`, `body: std.json.Value`
and `changes: Vec<std.json.Value>` containing `{owner,summary}`. Deliver
changes and queue a later scheduler tick after commit. Return only `body`
to a control caller. A refusal has a string body. Fail closed on DB,
decoding and transport errors. Never retry an uncertain send.

`squad.create` needs `squad.approvedModels`. The server fills it in when all
the owner's squads share a single set of models. Otherwise it answers 400 and
asks for the field.

## Scope and actions

The host constructs every `Scope` field from trusted state:

* `enabled: bool` reflects current policy, CALL, worker tool restrictions
  and cancellation. `session: str`, `directory: str`, `fence: Option<str>`
  and `receipt: str` come from the verified invocation. Receipt is the
  original report tool call ID or the empty string.
* `scheduler: bool` is false for all caller actions. `pid: u64` identifies
  the scheduler process, `now: u64` is epoch milliseconds and `nonce: str`
  is a fresh cryptographically random UUID per invocation. `temp: str`
  is the private absolute staging root for local worker evidence.
* `machine: Option<ocplacement.Machine>` is a current local inventory,
  permissions and free slots snapshot for `next`. Hold policy and inventory
  stable through the call. Recheck both before admission.

The 17 `squad.*` actions and `report.send` accept `{squadId?,squad?}`.
Before create, enqueue, configure or answer, pass owner input through
`handoff(input,lead,configure)` with the live session's lead status. A lead
specifies `outcome` and `authority` for a new assignment. The stored task
keeps that outcome in `brief`, separate from the worker's later verdict.
A patch without a new assignment preserves omitted task fields.
The host routes only authenticated Squad worker reports here. A final
report closes worker access immediately except for a matching receipt
replay on the same live attempt. File names use the web SHA-256 fence
prefix. Blood validates quotas and metadata and stores bytes with the
report. The POSIX shim pins the opened file and checks owner, links and
type. Remove staged files only after commit. The canonical `pools` body
and summary are authoritative. Invalidate `pool_schedule` on writes so
web readers recompute their optional cache.

## Private scheduler

Only the scheduler uses `scheduler:true`. Never accept these actions,
receipts or claims from a public request.

* `next` with `{}` returns null or a ticket with `runId`, `agentKey`,
  `requestId`, `sessionId` or `createId`, nullable `afterIdleId`, `readOnly`,
  `admitted` and `stopping`. The ticket reserves resources. It grants no
  execution authority. The task's `attempt.prompt` holds the assignment for
  the worker, with the wording and limits of web `pools/queue.ts`. It is
  written once with the claim. Reuse it for the same `requestId` after a
  restart and never rebuild it. Pass the previous idle ID and read-only
  policy through follow-up and attach.
* `session` takes ticket fields plus `session` and returns a boolean. A
  ticket with `createId` has no recorded chat. Create the chat in OpenCode
  under that ID with the metadata of web `agent-session.ts`, then record it
  with `session`. Send the assignment only after that, under a message ID
  derived from `requestId`. After a crash `reconnect` returns the same
  `createId`, and OpenCode answers a repeated create with the existing chat
  and a repeated message ID without a second turn. A ticket with
  `sessionId` and `admitted:false` continues that chat. Never create a chat
  for it: a missing one was deleted, which ends the attempt with a failure.
  While stopping, record a created chat but send nothing.
* `admitted` takes ticket fields plus a verified `session`. `end` takes
  ticket fields plus `boundary:{session,fence,idle,jobs_clear,grace_elapsed}`,
  `idleId` and optional `failure`. Both return booleans. Require authenticated
  evidence of the matching turn. A final report can release an idle claim
  with live jobs, listed in `leftRunning`. Stopping still requires cleared
  jobs, as does releasing after the missing-report grace interval.
  Reconcile unknown receipts before another admission. The host
  cancels descendants and monitors jobs.
* `cut:true` on `end` means the turn left no idle record of its own: the
  chat is gone, or OpenCode restarted and no work was seen for the whole grace
  period. Only then may `idleId` be empty or equal to `afterIdleId`.
  After the turn ends, read the fenced session's cumulative `spend`
  (`tokens`, `cost`, `missing: false`) from Core for `end`. Store the
  reading as the next binding's baseline. Each attempt charges only the
  difference. A missing reading, a resumed chat without a baseline or
  a counter reset leaves the task total incomplete.
* `watch(ticket,turn,reported,seen,now)` chooses the next step for an
  admitted ticket with the rules, grace periods, wording and wake-up IDs of
  web `agent-session.ts`: wait, send the stored assignment again, cancel
  leftover work, wake the worker after a restart, or end the attempt. `turn`
  is a fresh reading: `working` (null when unknown), `jobs` with `lost` for a
  shell that no longer exists (null when unreadable) and `records`, newest
  first, back to `afterIdleId`. Keep one `Watched` per fence. It grants no
  authority, and losing it only restarts a grace period.
* `squad.resolve` with the current `attempt` ends a running attempt at any time.
  It only stores `attempt.resolution`, and the last decision before the end
  wins. The ticket then reads `stopping:true`, the worker can no longer report,
  and the claim keeps its slot, chat and resources until `end`. Interrupt the
  chat and cancel its jobs exactly as for `squad.stop`. `end` applies the
  decision once: `retry` queues the task again, `cancel` drops it with the work
  that depends on it, `finish` settles the report already sent, whatever
  `failure` says. A repeated decision for an ended attempt is refused, because
  its number no longer matches. If nothing was sent yet, pass `cut:true` with
  `idleId` equal to `afterIdleId`, so a named worker keeps its chat.
* `squad.resolve` with `decision:"close"` records the reason for taking
  a non-passing or blocked result as it stands. Its verdict stays intact.
  When work waits on the result, the owner must explicitly choose
  `dependents:"start"` or `dependents:"cancel"`. The first releases those
  dependencies, the second cancels their waiting branches transitively.
  An explicitly passing result requires `squad.accept` instead.
* `reconnect` with `{}` returns `{tickets,notes}`. Deliver each owner note
  with its original ID, then `ack` with `{runId,id}`. For admitted tickets
  use `notice` with ticket fields and `kind` of `message` or `knowledge`.
  Deliver a nonempty notice to its authenticated worker and pass the notice
  to `delivered` to advance its cursor. Keep pending deliveries on failure.
  Run these calls serially. Recheck authority before dispatch.
* `observe(seen,turn,now)` keeps the last sign of work: the newest `assistant`
  record or the optional `turn.activeAt`, the time of the last progress event
  of that chat. Without `activeAt` one answer longer than fifteen minutes
  looks silent.
* `reconnect` accepts `seen:[{fence,at}]` and then follows web
  `supervision.ts`: after fifteen minutes without progress the owner gets
  one `stall` note and the claim stays. Paused and waiting attempts suppress
  the alert. The minutes estimate never sets a deadline. New
  progress withdraws an undelivered note and allows another. The answer lists
  in `ready` the Squads with tasks that only a machine is missing for. Time each
  of them separately. `unplaced:[runId]` adds one note about such tasks, and
  `waiting:[runId]` withdraws it from every Squad that is not listed.
* New work can wait for a result that is already in. After `squad.enqueue`, an
  approved helper or a plan from a report, `ask_finished` asks the owner about
  each finished task that will not release it, as web `enqueue` does. Trial
  copies only run `enqueue`, so they create no notes.
  A message that adds a read-only reply asks in the same way.
* A message to a worker name goes to its running turn, or to a read-only reply
  from its latest finished task.
* For a peer message the caller keeps the authenticated source squad ID
  and puts the destination ID or exact title in `squad.peer`. Only a current
  coordinator can send to another coordinator of the same owner. Both
  ledgers commit together. The destination consumes the pending key with
  the saved prompt or an acknowledged notice. A finished or stopping
  destination routes one question to the lead through the sender's outbox.
  For remote peers, status 428 is private to the host. Probe the named
  machine for `node.squad.coordinator.v3` outside the database lock,
  then repeat the operation with the verified result in `Scope`. A
  failed probe leaves mail pending. An incompatible receiver at notice
  time redirects both ledgers in one transaction, advances their message
  revisions and leaves the request unanswered. A retry returns the saved
  receipt. Keep the lead notification independent of the sender's current
  question and result so neither can erase it.
* A coordinator can publish a team fact through `squad.knowledge` or a
  report. `pool_facts` stores the key under `team:<owner>`. Replacing a
  key moves it to the front of the next assignment's 12 most recent facts.
  Active workers receive no notification for team facts.
* A report may plan work that follows a finding of the same report. The finding
  is linked when the attempt is archived. A link to a missing finding ends the
  attempt with a question.
* `next` skips tasks whose model the machine does not offer. It returns 403
  when only such tasks are left.
* Call `shutdown` with `{}` after draining scheduler work, before consuming
  the database host. This drops this PID's leases, retaining attempts for
  recovery. The host closes the connection.

A worker's instructions are set before its prompt. A failed write repeats on
the next pass, then becomes a question to the owner: a worker must not start
under the authority of its previous task. The squad's authority comes first,
then the task's.

Any report clears `stallAt`. New progress also clears it for a coordinator,
because the board calls it silent for as long as the mark stays.
