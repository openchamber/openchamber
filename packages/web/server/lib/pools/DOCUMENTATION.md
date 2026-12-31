# Squad

### One assignment

`squad.create {outcome,authority}` starts a coordinator. The server can reuse
one unambiguous approved model list from the same owner's squads. Otherwise
it requires `approvedModels`. It never interprets chat text as approval.
The first model supplies inherited roles, including `coordinator`. Explicit
role models stay pinned. With `outcome` and `authority`, roles set the models
and instructions available to the coordinator. Only supplying tasks selects
manual scheduling. `goal` alone still starts legacy discovery.

The lead groups work by checkable result and reuses a squad for related
requests. The coordinator plans independent changes together. A check
can start as soon as the part it verifies is ready.
The lead manages machine load and arranges checks across squad results.
New squads run up to eight members at once by default. Squad and role limits
range from 1 to 32. Stored limits stay in effect. Coordinators and read-only
replies run outside both limits. A named worker still handles one task at a time.

The coordinator uses a named binding and the same fenced attempts
and machine routing as other workers. Its report can add tasks and decide pending
questions. The server checks the plan before accepting it. A dependency condition
also creates its edge. Member events accumulate while the coordinator is busy.
Before resuming, the scheduler collects changes for 250 ms. Ordinary passes
release dependents without resuming the coordinator while other work runs.
Failures and partial results without automatic correction, findings, exhausted
technical retries and proposed follow-ups resume it. Events during one turn
trigger a single follow-up turn. In a coordinated squad a member's final
`tasks` are proposals in `proposedTasks`. Only the coordinator can schedule them.
The next turn reads current task state, evidence and standing instructions.
An idle coordinator without a final report yields to squad reconciliation.
While members work, the prompt asks it to wait unless a decision is pending.
Once the last member finishes, even during the idle grace period, the next
turn asks for a conclusion. Empty turns still count toward the pass limit.
An impossible dependency wakes the coordinator to change or cancel the task.
The server refuses a wait until the coordinator repairs the plan.
`waitingOn` can name open member keys, qualified keys or current member
session IDs. These identify squad work even when the member runs elsewhere.
The coordinator never relies on its own background job list for member events.
An accepted member question wakes the coordinator before the worker reaches
idle. An early answer is saved on the active claim; the worker keeps its
claim until the previous turn settles. Helpers resume their requester through
the task dependency after approval.

`squad.resume` continues a paused squad or a fully stopped coordinated squad.
Stopping first drains active claims. Resuming keeps results and history,
restores unanswered questions and queues interrupted work. The lead gets a
fresh notice for each reserved question. Other member questions appear in
the coordinator's resumed turn. An answer accepted before the member went
idle survives the stop. Only older records without a stop snapshot use
history to recover questions. Explicitly cancelled tasks
and their dependent branches stay cancelled, even when stop interrupts the
cancellation. Repeating resume cannot create another attempt on a live claim.
For older records, resume recovers missing tasks from an interrupted
coordinator's accepted final plan.

Only the owner can configure the scope, limit and models. A coordinator asks
that owner one question with `needs-decision`; `squad.answer {squadId,answer}`
resumes it. `squad.configure` patches only supplied fields and sends changed
outcome and authority to active attempts.

An ordinary message leaves the coordinator's question open until the lead
answers or the coordinator replaces it. Coordinators address a peer under
the same owner by squad ID or exact, unique title. The hub checks the
sender's claim and saves both message rows together. The recipient gets
an event and can decline it. An unanswered outgoing message never holds
the sender's work open or changes which member events resume it.
For a finished squad the lead can enqueue another outcome. For a stopped
squad the lead can resume it and relay the request. The hub waits for
shutdown to finish before suggesting resume. A permanently closed squad
cannot reopen. The sender records the request addressed to the lead and
keeps the intended squad in the peer fields. A retry in the same attempt
returns the saved receipt. If the sender can ask, the request becomes its
question. The notice survives a new question or a final result, and never
replaces a question already open.

The hub checks `node.squad.coordinator.v3` on both remote endpoints before
accepting a peer message and again before notifying an active remote
recipient. If a coordinator needs an update, the lead gets the request
and can relay it as an owner message.

Coordinator prompts include the other squads on first use and when that
list changes. Only coordinators publish team facts with `{team:true,key,text}`
in report knowledge or `squad.knowledge`. A key replaces its previous value
for this owner. The next worker prompt includes the twelve newest facts.
Publishing a fact does not resume anyone.

`requireAcceptance` reserves the decision for the lead, including changes
through a verifier or cancellation of an upstream task. The lead gets the
acceptance question with the task key. The coordinator can still answer
independent questions during that review. Other coordinator decisions record
the coordinator session as the actor. The coordinator must address pending
member questions in its next plan. Repeated acceptance and unchanged task
definitions make no progress.
Three rejected reports without progress escalate recorded verdicts. Six
consecutive turns for the same unresolved decision pause the coordinator
with its last words and the reason for resuming it, without producing a result.
Event turns and messages sent by the coordinator reset the counter. A message
delivered during a turn has been read and does not prevent a conclusion.
Planning a new task, starting a member attempt, finishing, cancelling or
accepting member work, or answering a question resets the empty pass count.
The count persists across restarts. A lead answer resumes the coordinator.

`squad.enqueue {squadId,outcome,authority}` queues another assignment on that
binding. Each assignment stores its own conclusion, summary, evidence (including
branches, commits and files), remaining work and decision. Agent calls to
`squad.result` read the current result, `batch` selects an earlier assignment,
`key` selects a worker and `all:true` requests records. Pages accept up to 200.
`squad.status` gives progress, spend and the reason the lead is needed.

The coordinator sees the current request's briefs, results and evidence,
standing instructions and unresolved findings. Each earlier request adds
one line with its batch, outcome, conclusion and remaining work. The active
coordinator and owner can read `squad.result` by batch or task key. The
200-task limit counts work, including completed work. The coordinator and
legacy standby replies do not consume it. Direct messages, broadcasts and
instructions use the message log or standing instructions.
`all:true` includes diagnostics. Older control clients retain the full view.
Manual results summarize task verdicts and explicitly leave integration unproven.
`squad.result {squadId,batch}` also reads a manual batch after subsequent
enqueues. Its evidence covers the tasks added by that call.

## Ownership

Squad runs only on an explicit `squad.create` by the owning session. Its queue
and knowledge belong to that run. The owner may be a session or a lead.
Watch owns external observations. Overview and lead summaries can read the
owner projection without running a scheduler or owning tasks.

- Web: the managed control tool calls the server.
- Desktop: the same server runs in the desktop process.
- Hosted mobile: the connected server runs the squad.
- Capacitor: the connected server runs the squad.
- VS Code without the server: no managed Squad tool.

## Invariants

A lead gives each task `outcome` (what must be true and why) and `authority`
(what the worker decides). This applies to `squad.create`, `squad.enqueue`,
replacements in `squad.configure` and helpers in `squad.answer`. A patch
without a new assignment keeps both. Other sessions can still use `brief`.
The control service maps the requested outcome to the stored `brief`, because
the queue already uses `outcome` for the worker's verdict. Stored tasks and
discovery reports without authority keep working. Each admission, including
a remote follow-up, replaces the session's authority before the prompt so a
reused worker cannot carry a previous task's grant into the next one. The
worker can reread it in `squad.result`. Team rules reach workers through
session instructions. Squad knowledge holds findings for the squad.

Coordinators and members supply a `title` of three to six words in the
language of the outcome. The server derives missing titles from the first
clause of the brief or squad goal, stopping near 60 characters. Blank
titles, the task key and numbered labels such as `Task 2` count as missing.
Older records get the same titles on read, including the indexed Overview
queue. The coordinator appears as `Squad coordinator` in detailed status
and result records. Overview, the board and progress totals list members
only.

The owner supplies approved models. The first is the explicit default for
discover, execute, verify, integrate and the coordinator. Only owner
configuration can change a model or target.
The prompt describes each remaining inherited role. For a role defined or
changed by the owner it gives the name, model and first instruction sentence.
Machine admission, permissions and placement use the workflow agent router.
Only the server claims work. An attempt keeps its claim until its
turn ends. A lost connection never authorizes a second writer.

`squad.status`, `squad.result`, `squad.messages`, `squad.message` and
`squad.knowledge` accept the owner or a worker on this squad. A local worker
must match the session and attempt. A remote call also matches the assigned
machine and task. Only knowledge calls from older single-use sessions can
omit the plugin's fence. The worker loses access on its final report or
turn result. Only the owner can read a finished squad or change settings.
Workers can inspect every task's brief, criteria, summaries and evidence
without reading session transcripts. Coordinators see the team roster.
Workers can read their squad's exchanges and the team facts in their prompts.

The user-only `lead.poolDetails` action verifies the lead and reads one squad
by owner and ID. The queue response omits prompts, fences and knowledge.
Opening one task reads its full brief, dependencies and report. Store the
worker's machine with the session before releasing its claim; the current
attempt always takes precedence over a previous worker during retries.

`key` requests one task. `selectedKey` includes that task's details with the
queue at the same revision. A missing selection leaves the queue intact;
an explicit missing `key` returns 404. Legacy records without a known
placement do not offer a link to a potentially unrelated local session.

The scheduler reads compact plans under the writer lock. Reservations from
every active squad count, including other processes. Only squads that need
dispatch, recovery, stopping, ownership or delivery need a full record.
`pool_schedule` and the queue commit at the same revision as the body.
Older squads use their authoritative body until their first write or detail
read builds the projection.

A claim without a final report can outlive the worker's turn. After a running
job disappears, the worker has 30 seconds for the turn it wakes. Except for
a coordinator with a delivered, unanswered peer request, a final report skips
the grace period once the worker is idle. The closed report lists commands
left running and the scheduler can start dependents immediately. A failed
job read keeps an unfinished claim. An OpenCode without the job list (before 2.2.6)
settles on the first turn, since its jobs can be neither seen nor stopped.

Stopping a squad, a failed turn and a turn stopped in the worker's chat all
cancel the running jobs of that worker and its subagents on the machine that
runs it, because OpenCode's interrupt does not reach them. A squad stop also
interrupts the worker's working descendants, so a subagent waiting for a
permission cannot keep the squad `stopping`.
The claim is released only once a later read shows no running job, whatever
the last turn returned. While a cancel or a job read fails, the claim stays
active, the squad stays `stopping`, and the cancel is retried
on every poll.

A job OpenCode lists as running is not proof that its command runs. After an
OpenCode restart the list keeps the rows of commands that ended with it, and
`job.cancel` answers success for them and changes nothing. So a shell job counts
only while the shell route of its session's directory knows it as running, asked
at most once a minute. An unreadable route keeps the claim. Any other job counts
as ended once a cancel succeeded and the next read still lists it.
OpenCode has no liveness read for a video or Code Mode job, so one lost in a
restart holds its claim until the owner resolves the task.

`squad.resolve` with `attempt` ends a running task at any time. `retry` queues a
new attempt, `cancel` drops the task and the work that depends on it, `finish`
settles on the final report already accepted. The decision is stored on the
attempt and applied only when the worker is idle and its commands have ended, so
it never lets a second writer in. An unreachable machine therefore delays it.
`close` ends a finished partial or failed result, or a blocked task, as it is:
the outcome stays, the reason is kept in `closed`, and the task counts as
accepted. Closing a check also accepts the work it checked, unless that work has
`requireAcceptance`. When other work waits for the result the call is refused
with its keys until `dependents` says `start` or `cancel`. `start` covers the
work that waits at that moment, also a task that asked for a `pass`. A task
added later with that condition still waits. A blocked task closes with the
verdict of its last report, or `blocked` when it gave none. A check of closed
work changes nothing in it and holds nobody else.

Cancelling a check drops that requirement and asks the owner to accept the
checked work, and a new check may take its place.

`blockers` is the only rule for what may be claimed: `eligibleTasks` yields the
queued tasks without one, and `squad.status` shows the same list as `waitingFor`.
The owner's compact status includes `queue` with a title and a reason for
each queued task. The board and Overview use the same reasons. A task in a
different squad is named only when both squads have the same owner.
A dependency that is `done` and still blocks says what it `needs`: `acceptance`,
or a `pass` where only a passing result lets the task start. `question` is the
key of the task whose open question the owner resolves to move it on.

Times and spend are optional in the stored body, so older squads still load.
A stored task may keep fields of removed features (`area`, `budget`, `landing`):
reading drops unknown ones, while a call with one is refused. A stop at a token
budget, stored as `limit`, reads as a retry.
`queuedAt` is the latest queueing, `startedAt` the first claim. Spend adds up
over attempts. A reused session contributes the difference from the previous
idle reading. If either reading is missing, a delta is unknown. A failed read
sets `missing`, so the sum reads as a lower bound, and never delays settlement
past 15 seconds. Live spend comes from the local session index; a worker on
another machine shows `missing` until its turn arrives. What `status.ts`
computes stays out of `projection()`, which is saved as the summary.
`openStatuses` gives the same view of an owner's unfinished squads to
`lead.team` (`../session-lead/`), and `squads` adds the finished ones that are
not closed for the board (`../work-board/`).

## Decisions

### Why the code and the data still say pool

Squad was called Pool. A person or an agent reads only squad: the UI, the
`squad.*` actions, their fields (`squad`, `squadId`, `squadIds`), results,
prompts and errors. Everything stored or sent between programs keeps the old
name: the `pools` tables and their JSON, `pool_` ids, `poolId` in session
metadata, `poolIds` in a digest, `openchamber-pool` on messages,
`workflow-agent.pool-reply`, `lead.poolDetails` and the Overview fields.
Migrating them was rejected: a paired machine on an earlier version tells a
squad turn from a workflow by the `pool_` prefix, and an earlier mobile app
parses the Overview fields, so renamed data would break both and gain nothing
anyone sees. The files and types match the data they hold.

`names.ts` translates ids, results and undelivered notes. An id is stored as `pool_<uuid>` and shown
as `squad_<uuid>`, and either form is accepted. So data written before the
rename needs no migration, and an earlier version can still read what this one
writes. `squad-names.test.js` runs a store written before the rename.

Coordinators additionally require `node.squad.coordinator.v3` for decisions,
conclusions, waiting on members, peer messages and team facts. The hub checks compatibility at creation and admission.
New remote Squad turns require `node.squad.v1` for fenced reports, worker
permissions and read-only replies. Change an unsupported stored role target with `squad.configure`. A named
machine must be updated before the task can start there. The hub checks
again on retries and follow-ups and sends a versioned admission request,
so a downgrade after selection cannot start a less restricted worker.
Attaching to a previously admitted turn uses its original protocol. Only
attempts predating `reportRequired` may finish with a text report.

### Why old calls are renamed twice

A lead or worker in the middle of its work, and a script wait, still call
`pool.*` with `pool` and `poolId`, or send `poolIds` in `lead.digest`. They are
accepted silently and answered in the new names
(`../agent-tool/pool-call-names.ts`). OpenCode checks a call against
the action list before the tool runs, so the generated plugin renames it in
`execute.before`. The server renames it again for an attached OpenCode whose
plugin predates the rename. No text an agent reads mentions the old names.

### Turns without a report

A worker ends its turn while a long command runs, and OpenCode wakes it with the
result. Settling on that turn blocked the task with a parse error and ended
its claim while the command was running, so a second writer could
start. The wait lives in `../workflows/agent-session.ts`, which local and remote
workers share, and each machine reads its own jobs. The 30 seconds cover the gap
between the end of an observed command and the turn it wakes.

When a coordinated member ends a successful turn with text and no report,
question, wait or running job, the hub saves the final assistant text part
in attempt history and blocks the task for the coordinator. It trims the
text and limits it to 2,000 characters including a trailing ellipsis when cut.
Empty text, interruptions, errors and provider stalls keep their existing
paths. Manual squads and decisions reserved for the lead keep owner review.
The machine running the worker reads its transcript. A remote worker sends
the text in the existing turn outbox, keyed by session and idle boundary.

The coordinator receives the words with the calls for accepting the result
or sending the member on. Acceptance applies the normal phase, check and
dependency rules. A direct message resumes the member with the saved session
binding. The first two consecutive endings without a report go to the
coordinator. On the third the claim stays active and the lead immediately
gets the silence alert with the last words. Any accepted member report,
including progress or waiting, resets this task's count. The existing six empty passes cover inaction
even when other tasks are queued. Saving the blocked task and scheduling
the coordinator share one transaction. Recovery reuses the prompt ID.

### Why a restart wakes the worker before the owner

The bundled OpenCode starts without its service lifecycle, so it neither
recovers background commands nor resumes a turn after a restart. A worker that
waited for such a command, or was cut off mid-turn, gets one wake that says so,
with an id derived from the cause, and keeps its claim. The mid-turn wake waits
two minutes because OpenChamber's own resume (`../opencode/session-runtime.ts`)
goes first when only OpenCode restarted. If the woken worker still does not
report, the task blocks with a question to the owner. Asking the owner right
away was rejected: it ends the claim, so the report of a worker that goes on by
itself is refused and its context is lost. A final report accepted before the
restart settles without a wake.

### Worker waits and silence

Without `waitingOn`, a member parks until a direct message arrives. A
teammate key also wakes the member on that task's result. Parked members
keep their session and claim, release their place in the limit, and resume
directly. Accepting the report records the wait even if no activity poll
sees the turn. A delivery clears only the wait it observed. Old claims
without a parking flag retain the implicit wait for jobs seen on attach.
The server rejects cycles through task dependencies and teammate waits.
When all open members park, the coordinator receives their needs and the
six-pass rule applies to unchanged needs regardless of elapsed time.
The board flags waits over ten minutes. Board and status count queued and parked members as waiting,
and active turns and members waiting on live jobs as working.

`waiting` suspends silence alerts until a progress or final report. Of 549
measured alerts, 69% arrived inside an estimate the worker had renewed.
The worker's machine already watches its jobs to hold the claim. It gives
the normal result 30 seconds to start a turn, then sends the worker one
check-in if the named job ended. `minutes`
never triggers a wake. `waitingFor`, `waitingOn`, `waitSince` and the newest
known `lastOutputAt` describe the wait. The machine sends activity changes,
command IDs and output timestamps through the claim's outbox. The hub checks the machine,
session, task and fence before updating the board.

For local claims, after ten minutes without output the server checks the
active session, latest assistant step, running tools, shells and jobs. A
named wait, running command or tool, or unavailable probe defers recovery.
A retry notification alone is not progress. A scheduled OpenCode retry
allows ten minutes from the latest retry time. An uninterrupted series
has a thirty-minute ceiling from the first failure. The server records
`stalled-on-provider` before interrupting. It waits for the old turn to end,
then asks the same worker to continue from its interrupted step. If the
rework budget permits a fresh worker, it receives the assignment, previous
session ID, bounded tool history and last text. It must check existing work
and avoid repeating documented external actions. A further stall reports
`model provider did not answer` with timestamps and the last available
provider error to the coordinator, or to the owner for manual work and
coordinator failures. Remote claims retain the silence notice when the hub
cannot confirm live commands on their machine.

Outside a reported wait, 15 minutes without activity can raise a silence
notice. A running local command or a paused squad defers that check. One
silence raises one notice. A worker that moves briefly and goes silent again
is reported after a doubled interval, up to 2 hours, until it has worked
longer than that interval. For leads, silence and ordinary completion stay
on the board. Questions and missing results wake them immediately. The owner can investigate
without interrupting a long command or ending a claim on a disconnected
machine. A technical failure blocks even an independent task and asks the
owner for a decision. A completed negative audit is a result.

Local and remote tool, output and usage events move only the matching
machine and session's activity time in memory. Repeated busy status and
other tasks do not. Deadline checks make no model calls.
The runtime saves observed progress on shutdown. The silence marker and
outbox note commit together under the attempt fence, so recovery retries
the same message ID. After a confirmed 409 the note gets one new ID
(`../opencode/synthetic-conflict.ts`), and both IDs stay reserved until that
attempt ends, so a wake meanwhile starts no second post. New progress allows
a later alert and cancels stale
delivery. A crash can lose events since the last durable progress record.

### Why a transaction per transition

One SQLite writer claims each task.
`pools` and `pool_facts` live together in `<dataDir>/openchamber.sqlite`.
`../orchestrator/` owns the schema and imports previous stores.
The scheduler wakes on changes, reconnect and failed delivery, with no idle
scan. A squad holds at most 200 tasks and 8 concurrent workers. A completed
squad stays available for owner reads and is outside the active scheduling set.

### Why a worker keeps Code Mode

OpenCode offers every MCP and Code Mode tool directly, with its full schema,
to a session whose rules deny `execute`. With Linear connected such a denial
made a worker's first request about 267k tokens, where a session another
agent runs starts near 29k (measured 2026-12-24). So a worker gets `execute`
like any other session. What it must not do is refused per action: Code Mode
drops each denied tool from a script, and the server refuses every owner
action by session in `../openchamber-control/squad-worker.ts`. A
new tool that can start work or ask the user needs its own rule in
`worker-policy.ts`. An `execute` denial the owner's session carries still
applies. A read-only reply denies everything outside its short list, MCP
tools included, so it stays small without Code Mode.

A named worker's session outlives an update, so `workerPermissions` removes
the earlier block with the denial when the worker takes its next claim.
Appending an allow instead was rejected: it would also lift a denial the
owner's session set itself.

### Why a named worker has a binding inside the squad

Matching a reusable name reserves the worker for one claim, including the
gap before admission. A binding records session, placement, model, target,
last idle boundary and cumulative usage. A changed model or target needs a
new session. Unnamed phases continue within a task. A fresh attempt starts
without earlier context, and every verification round starts fresh.

The scheduler orders eligible claims across its squads by queue time and
rechecks each under the writer lock. A `ready` report requeues the next phase only at idle. A
measurement retry reenters the same phase at the back of the queue.

### Why workers return a report

The worker machine adds the context reading at idle, alongside the outcome
of that attempt. The owner sees it in notices and results. A named worker
can take several tasks, so each history entry retains its own reading.
Older machines omit the field. The worker's submitted report and evidence
stay unchanged.

The report tool stages updates and a final report against the current claim
fence. Repeating the same call ID returns its receipt. Each attempt accepts up
to 256 KiB of interim report JSON. A larger update rolls back with its attachments
and leaves the final report available. On completion the attempt history owns
its updates, each with its own evidence. Any report can include knowledge.
Interim updates publish facts when accepted. They can also include findings,
artifacts and timing details, but cannot decide, assign work or give a verdict.
Plans from the coordinator commit with the report. Reusing an unstarted
task key replaces its title, brief, role, dependencies and verification target
after validation. The coordinator cannot replace tasks or checks reserved
for the lead. Once an author starts, its check must keep the same target.
A started task needs a message or a decision instead.
Plain JSON can finish
only attempts admitted before the report tool existed. At idle the server
commits discovery, evidence, facts and the completion that releases dependents
together. A role question becomes a dependency.

`done` says the work completed. Findings alone do not change the verdict.
Technical failures can include findings and block the task without a verdict.
Status and full results omit empty task resource lists. Workers can only
read tasks from their own squad. A `result` dependency
can consume a negative audit, `pass` requires a positive verdict, and
`accepted` (the default) accepts passing work automatically. Explicit
checks and owner approval still gate integration under all three conditions.
Only `verifies` requests an independent check in new squads. Older squads
keep their special handling of the `verify` role.
`verifies` adds a gate to work depending on either the author or its verifier.
To insert a step, the coordinator re-sends the unstarted check under its key
with `verifies` naming the author and `dependsOn` naming the step. That step
can depend on the author's passing result before the check. Other dependents
still wait for verification.
A failure sends the findings to the author and queues a fresh check within
`maxRework` (default 2). Partial results and exhausted retries stay unaccepted.
`requireAcceptance` also requires a recorded owner decision. Each attempt
keeps its own report and evidence, so a follow-up links to a specific finding
even after a later correction. Only the owner can link across its squads.

After the correction limit a coordinator may grant up to three more
corrections per part, shared by its author and verifier across restarts.
It can close the part with a reason or plan replacement tasks with new keys.
The result records closures and their reasons. Reserved work and its checks
still go to the owner. For manual squads `squad.resolve` names the escalated attempt so a
replayed decision cannot grant another retry. Cancellation skips its blocked
dependents and preserves independent work. Completion releases the scheduler.
Adding a new key reopens the squad with its knowledge and retires pending
completion notices. `squad.close` permanently ends scheduling and clears
worker bindings while keeping results readable.

### Why a request for help ends the turn

`openchamber_report` with `state:"needs-decision"`, `summary` and
`help:{task,title,reason}` asks the owner for another worker. The title is
optional and carries over to the helper unless approval supplies another.
The request cannot
include tasks or target a role. The server saves the question in the existing
report format and marks the attempt and its history entry with `requestedHelp`.
At idle the worker stops counting toward the squad limit before the owner wakes.
Holding the claim while waiting would strand the helper in a squad limited to one agent at once.

`node.squad.v1` also covers machines whose strict report schema predates
`help`. When that field is absent, send `question:"[squad-help] <task>"`
with the justification in `summary` and the same `needs-decision` state.
The hub converts this reserved prefix to `help` and validates the same
constraints before saving the report. Ordinary questions use no prefix.

Only the owner can use `squad.answer` with `{key,decision,reason}`. It applies
to the pending help request. An explicit `attempt` must still match it.
`decline` resumes the worker with the reason. `approve` creates a fresh
helper from the saved request and generates its key.
On approval the owner can include `helper:{key,title,outcome,authority,role?,acceptance?}`.
The decision, fresh task and `result` dependency commit together. The usual
role and model checks apply. The requester gets the helper's
evidence even for a negative finding. A technical failure wakes the owner.
A repeated or late decision cannot add work after that attempt's question
closes. Ordinary questions keep `{key,answer}`.

### When a lead hears from a squad

In a coordinated squad, the assignment's saved result triggers one wake.
Questions, missing reports, stalls and failures on unreserved work go to the coordinator first.
Its own question, failure or silence goes to the lead under the squad ID.
The server checks a delayed silence alert against the current stall before
sending it. Activity, an accepted report or completion invalidates the alert.

In a manual squad each create or enqueue call gets one batch for the tasks it adds. An
idempotent repeat adds nothing. A create with no tasks starts discovery.
The first ending of each task is saved with the squad. A report, failure,
cancellation or a remote machine going silent counts. Silence leaves the
claim active. A blocking question leaves the task open. Later rework,
discovered tasks and automatic follow-ups never extend the original batch.

By default Watch wakes the lead once with the squad title and the first three
tasks from this call. Each shows its title
and its verdict. The wake counts the rest, gives reasons for up to three
problems and points to `squad.result`. Closing a question as final keeps
the worker's verdict and reason. `wakeOnDone:false` on the call skips it.
Task-level fields from older callers are ignored. `lead.board` shows the
batch id and setting. `lead.wake` changes the whole batch by id. A blocking
question or missing result still wakes the lead. A separate pace alarm can
check the whole squad once with `{squad:"squad_…",afterMinutes:60,endedBelow:10}`.
Watch checks running and
eligible tasks before declaring the team idle, so the gap between a worker
finishing and the next claim cannot end the run. Other owners keep the
squad's direct delivery.

### Why facts have their own table

The queue snapshot only stages new facts. Saving it also commits them to
`pool_facts`, unique by squad and trimmed text, keeping the first author's
task, session and attempt. Opening a pre-table store moves existing inline
facts in order in one transaction. A new claim includes up to 20 recent
entries within 5,000 characters, each cut at 800 with a pointer to the whole. The archive stays searchable by source or
text. `after` is the last returned id for that query, including when the
response budget ends the page before the requested limit.

### Why results have their own pages

`squad.status` lists all tasks with short previews, costs and blockers.
`squad.result` keeps the task array for older callers. It returns all keys
and complete records in queue order up to the page budget. `after` counts
tasks without a `key` and attempts with a `key`. A page always includes at
least one remaining record. Continue while `hasMore`, keeping the same key.
`{key,attempt}` reads a specific saved attempt even after a correction.

Dependency prompts include every input key. The server fits complete
records or marked previews into the prompt before encoding the JSON.
Completion notices reserve space for the key list first and count omitted
summaries. Both tell the reader how to fetch the complete reports.

### Why messages are separate from facts

A message has recipients. A fact is for everyone. `squad.message` resolves a
task, named worker, role or `related` group at send time.
`to:{tasks:["pin","pill"]}` selects specific parallel tasks without
requiring a dependency. Unknown keys reject the send. The message
and its pending deliveries commit together. Active recipients get a steer
with a repeatable ID. A queued recipient gets the message in its prompt.
An idle worker with an open claim resumes on delivery. A finished task
returns its outcome and summary to the sender without saving the message.
Sending a message never creates a worker. In a coordinated squad an unaddressed owner message
goes to the coordinator once. The coordinator can forward instructions to
individual running or queued tasks with `squad.message {squadId,to:{task:"key"},text}`.
The prompt supplies the public squad ID. With a peer's ID or exact title
and no `to`, the message goes to that squad's coordinator. Both squads
list the exchange in `squad.status`. After ten minutes without a reply,
`lead.board` shows up to three such messages. If a
coordinator ends the turn that received a request without replying, its
last words go to the asking coordinator with the first 300 characters of
the request. The receiver waits for its own background jobs and subagents
to finish before handing over text. For both members and coordinators only
assistant text after the last incoming message counts. Without such text
the request stays open on the board. The hub marks both copies answered and queues the notice in
one transaction. A pending request stays pending. The notice is an answer
and cannot trigger another automatic reply. Once delivered, it lets the
asker repeat even the same request in the same turn. Earlier unaddressed
instructions remain visible only to the coordinator. Manual squads still
apply unaddressed instructions to current and future attempts. A sender cannot wake
itself, and repeating a message to the same address in one attempt returns
its first receipt. `squad.messages` pages through the history; Overview
reads the same public fields on demand. If a machine loses support before
delivery, the hub redirects both rows to the lead without marking them
answered. The queue includes the message count and the revision of the
last redirect so an open list refreshes when the recipient changes. Older schedules
omit the count and clients refresh on every queue revision.

Each attempt starts at the knowledge cursor in its prompt. New squad-local publications
trigger a batched notice after two seconds, skipping the worker's own facts.
The cursor advances after delivery. These notices never resume an idle
session. The next assignment includes recent facts and a cursor for more.

### Why remote requests use the machine outbox

Only the hub has a route to the machine. The machine binds a mailbox while
it follows an admitted squad turn. Requests travel through the authenticated
outbox and replies use the existing workflow agent endpoint. A reply must
come from the bound hub. Large results travel in ordered chunks to fit the
agent route. A timeout is a failed read; retrying a publication is safe
because duplicate text keeps its original id and provenance. Reports and
messages stay in the outbox until the hub acknowledges them. A remote
notice must match the current mailbox on the receiving machine as well.

### Why a worker stages an attachment on its own machine

A worker can give `report.send` inline text or a flat name in the OS temp
directory with the prefix from its claim. A fresh prefix per claim prevents
a reused session from publishing an earlier file by accident. The worker
removes its staging files after acceptance. The server checks a single
regular file by its opened descriptor, rejecting links and special files.
Only the worker machine reads it. The hub validates the captured bytes and
generates the attachment ID. It never opens a path supplied by a machine.

Each report allows 8 attachments, 4 MiB each and 5 MiB together before
base64 encoding. The whole outbox record still has to fit its page. Each
squad can keep 128 MiB until its removal or the owner's deletion. Exceeding
the quota rejects the report so the worker can retry with less evidence.
Only metadata goes into queue history. `lead.poolDetails` reads one file
for the verified lead, squad, task and attachment ID, including a previous
attempt still present in history. Only raster screenshots get image types.
Test and measurement data are plain text. Other files are downloads.
Both machines check `remoteMachineFiles` on remote submission and again
on each cross-machine read, including files saved before a policy change.
The user can still open the queue and task details without fetching bytes.
