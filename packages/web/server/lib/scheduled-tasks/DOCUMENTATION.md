# Scheduled Tasks module

Server-owned scheduled task runtime and routes for OpenChamber-only automation.

## Scope

- Per-project scheduled task persistence is owned by `packages/web/server/lib/projects/project-config.js`.
- Markdown loop discovery/parsing is owned by `packages/web/server/lib/scheduled-tasks/loops.ts`.
- Runtime orchestration and execution is owned by `packages/web/server/lib/scheduled-tasks/runtime.ts`.
- This module is OpenChamber feature logic; it is intentionally separate from OpenCode proxy/runtime internals.
- The chats scope is owned by `packages/web/server/lib/scheduled-tasks/chats-scope.ts`.

## Invariants

- `upsertScheduledTask` refuses a task with a name over 80 characters or a
  prompt over 20,000 characters, both counted after trimming. The error names
  the limit and the submitted fields are not stored. A refused update can still
  write task state or reconcile loop files through the scheduler's separate
  sync. A stored task over either limit still lists with its text cut to fit.
- Failed chat creation removes only an empty directory. Non-recursive removal
  preserves any files that appear before cleanup.
- A default variant belongs to the model selected from the same settings scope.
  A project model never inherits the global model's variant.
- Process identity reads return null when the process disappears, including
  between the existence check and native inspection. An unreadable live identity
  throws so cleanup cannot mistake an inspection failure for a dead owner.
- New sessions carry the `scheduled` kind so unattended runs stay out of In work.
- Session creation state is recorded before the running event so a client
  refreshing from that event can already find the session.
- Startup snapshots cleanup recovery records before project sync can dispatch
  newly due tasks, keeping recovery separate from new runs.
- Named-model validation accepts either the catalog's display `id` or upstream
  `modelID` within the selected provider, matching session-route selection.
- A task's `execution.check` runs before anything of the run exists: before the
  chat folder, the worktree and the session for a new-session task, and before
  the prompt is queued for an existing-session task. A skipped run leaves
  `lastStatus: 'skipped'` with the reason in `lastError` and no session.
- With `execution.checkOnChange`, a run whose check output equals the output of
  the last run that sent the prompt is skipped. `state.lastCheckDigest` holds
  that output as a hash, together with the check command and the target session.
  It is server-owned and never taken from a client's save. A check that finds
  nothing clears it, and so does a queued prompt that failed or was cancelled; a check
  that errors leaves it.
- A prompt sent to an existing session names its task. Its text starts with
  `Scheduled task "<name>":` and its metadata is
  `{ source: 'openchamber-schedule', schedule: { id, name } }`.

## The check before a run

`run-check.ts` runs `execution.check` with the shell and environment of the
app's other user commands (`../fs/routes.ts`): `$SHELL -c` (`cmd.exe /c` on
Windows), the login shell's `PATH` and the Environment settings of the folder,
for at most 60 seconds and 64 KB of output. A new-session task runs it in the
project folder (the Chats root for a chat task), an existing-session task in
the target session's folder. The exit code decides:

| Outcome | Run |
|---|---|
| Exit 0 with output | Goes ahead. The output, cut at 8,000 characters, is appended to the prompt after snippets are expanded, in a fence longer than any backtick run in it |
| Exit 0 with no output, or exit 1 | Skipped: no session, `lastStatus: 'skipped'`, the reason (with the command's last lines for exit 1) in `lastError`. Run now answers 200 with `skipped` |
| Any other exit, a timeout, a command that does not start | Failed: `lastStatus: 'error'` (`'failed'` for an existing-session task) with the reason |

A manual run checks too, so Run now shows what the next scheduled run would
do. The output goes after snippet expansion because a check's output is data:
an issue title with `#name` in it must reach the model as written. A
slash-command task uses the check only to decide: OpenCode substitutes command
arguments before it runs the template's shell interpolation, so output placed
there could run as a command, and text after `/review` in an existing session
stops the queue from recognising the command at all.

The check of a project-scope loop runs only while this machine's approval
matches the file's current fingerprint (`isLoopCheckApproved`, read from disk
at the run), Run now included: Run now ignores `enabled`, and a pulled file
must not get a shell command run before anyone approved it. A non-string
`check` (a YAML `true`, a number from the agent tool) is refused, so a
malformed condition never turns into an unconditional run. On Windows the line
goes to `%ComSpec% /d /s /c "<command>"` verbatim, the way Node launches a
shell, so quoted paths reach `cmd.exe` unescaped. The Environment settings are
read with `refresh`, like the exec route, so a project's Environment command
runs on a cold server too.

## Decisions

### Why task counts come from their own route and leave out what they cannot read

The Scheduled tasks page marks the projects that have tasks, and one task list
per project would sync every project, loop files included, each time the page
opens. `counts` reads only the stored project configs, which hold the loops of
the last sync too, so a project folder on an unreachable disk cannot hold the
answer up. A project whose config fails to read is missing from the answer: 0
would claim it has no tasks. Chats are counted under their public id.

### Why skipping an unchanged finding is opt-in

Many checks print the same text while there is still work: a list of open
issues the task handles one at a time, a counter, `echo ready`. Skipping those
by default would stop existing tasks after their first run. A standing duty
("keep my disk free") turns `checkOnChange` on, and the author makes the check
print only what should wake the session, without a timestamp or an exact byte
count. Run now follows the same rule, because it shows what the next scheduled
run would do.

The state keeps a hash, since the output can be 64 KB, can hold private data,
and the state goes to every client that lists tasks. The whole captured output
is hashed, not the 8,000 characters the prompt gets. The check command and the
target are part of the hash, so an edited check or another session starts
fresh. The digest is written when the prompt enters the queue and compared with
the stored task, so a second server does not repeat the finding.

### Why the schedule is named in the text and in metadata

OpenCode does not show prompt metadata to the model, so the first line of the
text tells the session that nobody typed the message; the person reading the
chat sees the same line. Metadata carries the `schedule: { id }` marker of
OpenCode's own scheduler, which lead chats and waiting pages already read as a
message the user did not write. A slash command has to start the text and its
endpoint takes no metadata, so a hidden note before the command names the task.

### Why exit 1 skips and every other failure is an error

`grep`, `jq -e` and `test` say "nothing found" with exit 1, so a one-liner
check reads naturally. Treating every non-zero exit as a skip would turn a
misspelled command, a CLI missing from `PATH` or an expired login (exit 127, 2,
4) into a task that quietly skips forever; those show up on the task as a
failed run instead.

### Why a shell command and not a Code Mode script

A Code Mode script runs in OpenCode on behalf of a session, which lends it
the agent and the tool permissions. A new-session task has no session before
the check, and the point of the check is not to create one. A shell command
needs nothing from OpenCode, reaches any CLI the user has (`gh`, `sentry-cli`,
`curl`), and runs with the same trust as the task's own sessions with
`permissionAutoAccept`.

### Why a refresh keeps a run that is about to start

A run starts up to two seconds after it is due, `computeNextRunAt` skips times
less than five seconds away, and every read of the task list syncs the project
and replaces its timers. A live sync in that gap keeps the run that was armed
and not claimed yet (`unstartedRunAt`); computing only the next future run moved
a recurring task to its next time and dropped a one-time task for good. When
there is no armed slot to keep, including on cold startup, the sync preserves
an unclaimed slot inside the five-second slack window only if it is strictly in
the future when the project task list is loaded. A slow owner check on another
task cannot make that slot count as downtime.

### Why a task timer wakes every minute

A Node timer counts time on a clock that stops while the machine sleeps, so a
single timer armed for 10:00 the evening before fires late by the whole night.
A task timer waits at most a minute, then measures the rest against the wall
clock again, so a task armed before a sleep runs at its time once the machine
is awake. Listening for a resume event was the alternative; Node has none.
Each armed task wakes once a minute until its time, then runs as before. A time
that passed while the machine was asleep runs once at the first check after
waking, as the late single timer also ran it, only later. Nothing runs for a
time missed while the server was down.

### Why a one-time task waits for an unreachable folder

A one-time task has one occurrence, so a project whose disk does not answer
(`../directory-reachability`) keeps it armed: `folder-wait.ts` stores the due
time in `state.waitingForFolder`, shows the task as queued with the reason, and
checks again every 15 seconds and after a restart. The occurrence is claimed only
once the folder answers, through the same conditional state write as every run,
so it runs once across restarts, two servers and a folder that comes and goes. A
manual run takes the waiting occurrence. Moving, pausing, deleting or making the
task recurring drops it, and the field is never taken from a client's save, so an
old copy cannot bring it back. A folder that drops after the claim but before a
session exists also returns to waiting. Any other failure uses a new-session
task up (an existing-session task tries again, see below), and recurring tasks
run at their next time.

### Why a one-time task into a session stays on until its prompt is sent

A one-time task with `targetSessionId` used to turn off after its first
admission attempt, failed or not. A task due while OpenCode was still starting
after a server restart then ended as failed and paused with nothing in the
session, and the person found out only by opening Scheduled tasks. Now it turns
off when the queue reports the prompt `sent`, `failed` or `cancelled`
(`once-delivery.ts`, `settle`), which is when its one occurrence is over.

Until the prompt is in the queue, a failed admission (the target does not
answer, is archived or missing, the check errors, the queue is full) keeps the
task on and tries again. `once-delivery.ts` counts each attempt in
`state.sendRetry` (`due`, `attempts`) when it claims the occurrence. A failure
releases the claim and sets `lastStatus: 'queued'`, the reason followed by
"Trying again." in `lastError`, and the time of the next attempt in
`nextRunAt`, which is what the task's card shows. Attempts come 5, 10, 20, 40
and then 60 seconds apart; the tenth failure, about six minutes after the due
time, records `failed` with the reason and turns the task off. A missing
target is retried like any other failure: the wait is short, and one rule for
every cause is simpler than deciding which refusals are final.

The wait survives a restart and a project sync, which re-arm it from
`nextRunAt`. Each attempt claims the occurrence again through the same
conditional write, so two servers do not both queue it. The claim is a lease:
while an attempt runs, `nextRunAt` holds a time two minutes ahead, longer than
an admission can take with its 60-second check. A server that finds the claim
still held at that time, because the attempt's server stopped mid-attempt,
counts the attempt as failed and goes on; without the lease that task stayed
on, claimed and never tried again. A sync during a running attempt arms the
same lease time, so reading the task list does not start a second attempt.
Run now takes the waiting occurrence. Pausing, deleting or retargeting the task ends the wait
through `cancelWaitingPrompt`; a retargeted task also turns off, since its time
has passed. A new time makes the stored wait stale and the next sync drops it.
`sendRetry` is never taken from a client's save.

Once the prompt is in the queue the scheduler does not admit it again, because
a send that failed may still have reached the session and a second admission
could send the prompt twice. The queue retries that one item up to its own
limit (`../message-queue/DOCUMENTATION.md`, *Scheduled items*) and then reports
`failed`. A prompt that Run now queued before the due time does not turn the
task off: only a claimed occurrence (`lastScheduledFor` equal to the due time)
does. A check that finds nothing to do still uses the task up at once.

### Why using up a one-time task rereads it

A run can outlast an edit or a delete of its task. Writing back the task the run
started with lost the edit and recreated the deleted task, so `consume` turns off
the stored task, and only while it still names the same time. A task moved to
another time keeps that time armed, and a deleted one stays deleted. The write's
`guard` refuses when the definition changed after the read, and `consume` reads
it again. Another save can land between consumption and the outcome write.
Each outcome attempt resolves the next time under the project write lock.
An unchanged schedule keeps the finish time as its reference so crossing a
cron boundary while waiting for the lock cannot drop a run. An edited schedule
uses the time of the write. A save can still carry the previous `nextRunAt`
until its scheduler syncs, so that value alone cannot establish a new occurrence.

### Why target discovery caches directory membership and not each session

Many candidate sessions share directories. Resolving ownership once per directory
avoids hundreds of Git processes while keeping discovery and save validation on
the same server-owned membership rule.

### Why loop names are rejected and not clamped

Storage clamps task names to 80 characters. Rejecting longer loop names keeps
discovery identity keys equal to the stored task names.

Loop sync still cuts a markdown body over 20,000 characters to the limit.
Rejecting the file would make its loop unpausable and give no feedback to the
person saving the file.

### Why loop approval excludes the enabled flag

The approval fingerprint covers the name, schedule and execution that the user
approves. The enabled flag is the value approval gates, so toggling it does not
change the approved definition.

### Why a loop takes over only a task this device owns

A takeover keeps the task's auto-accept, agent, variant and `runsOn`, and
loop approval covers only the file. A task synced from another device would
then run here, as that device's task, with settings nobody turned on here.
Loop tasks are not synced, so the next sync would also delete the task on the
device that owns it. The takeover checks ownership. A check in the scheduler
was the alternative, and it would stop too much: every task saved while signed
in carries this device's id, so the scheduler would skip all of them while
that id is unknown (at startup before account sync loads its keys, or signed
out). When account sync starts and supplies the id, it syncs every project,
so a task this device owns that the takeover skipped is taken over then.

### Why a loop task carries no `runsOn`

A takeover drops `runsOn` and `syncEnabled`, since loop tasks are not synced. A
stored loop task whose `runsOn` names another device was therefore bound by an
older build that did not check ownership. Reconciliation drops that row and
the loop gets a task with only the file's settings, or keeps the separate one
it already has. The older build overwrote the other device's definition, so
nothing here tries to rebuild it. While the file does not parse, the row stays
paused. While this device's id is unknown the row is left alone: it could be
this device's own, and pausing it would stop that loop for anyone signed out.

### Why repository scope wins when the project is also the user folder

A loop under the project's own `.agents/loops` remains repository content even
when the same path is discovered in user scope. Keeping that classification
preserves the local approval requirement.

### Why isolation refuses runs before Git route registration

The scheduler starts before Git routes register the worktree bridge. The initial
bridge rejects isolation until registration supplies creation and removal, so an
early isolated run cannot silently write into the checkout. Removal releases the
run's OpenCode instance by worktree path, as ordinary worktree deletion does.

### Why knowledge and permission enrollment failures allow dispatch

Missing project background is a smaller loss than skipping the task, so knowledge
sync is non-throwing. Permission auto-accept enrollment precedes dispatch to cover
the first request; an enrollment failure leaves requests waiting for the user and
allows the task to execute.

### Why Auto selection waits for a session

The Auto sentinel never reaches OpenCode as a model. The session starts with its
default model, then Jev switches it to the prompt's selection using the session id
so the routing decision appears on that session. Goal metadata records the chosen
model. A missing routing dependency refuses an Auto run before session creation.

### Why model checks reuse target validation and tolerate paused stale targets

An enabled targeted save reuses its validated directory so the guard and catalog
check read the session once. A paused task with an unresolved target stays
editable; without a target directory, its catalog check stands down. Loop enabling
checks the model before rewriting the file so rejection leaves the loop off.

### Why an unchanged enable request leaves the loop file alone

A loop file can be tracked in Git. A request matching the task's enabled state
preserves both that file and its local approval without rewriting either.

### Why a hub's save compares the task it read and not loop names

Discovery adopts a plain task by name and keeps its UI-only fields,
`permissionAutoAccept` among them (*Loop reconciliation rules*). A hub that
names its task after a loop that shows up later puts its settings on that loop,
which gives it nothing it lacks already: under the same switches its plain task
runs any prompt with auto-accept, and its own `check` with no approval, since
only a loop's check needs one. A name check at save time cannot close that
window, because a loop file can arrive by a pull any time after the save, and
it refused saves it had no reason to: a loop folder on a volume it could not
read, a malformed loop, a loop bound to another task.

### Why browser capability and follow identity belong to the SSE connection

A desktop shell and a browser tab can share one server while having different
browser capabilities. Each connection records its own capability and identity so
follow requests live exactly as long as the connection receiving their changes.

## Chats scope

Chats (sessions outside any project) can have scheduled tasks too. They are
scheduled like one more project, with three differences:

- **Identity.** The UI and the routes address the scope as `openchamber:chats`
  (the UI's `CHAT_DRAFT_PROJECT_ID`). A colon is not a valid Windows file name,
  so tasks are stored under the chats root's path id
  (`createProjectIdFromPath(<chats root>)`, the same id agent memory uses for
  chats). The service maps the public id to the storage id on the way in, and
  `openchamber:scheduled-task-ran` events map it back on the way out.
- **One new chat per run.** A project run works in the project path. A chats run
  creates `<chats root>/<yyyy-mm-dd>/session-<uuid>`, the layout the UI uses for
  a new chat, and starts the session there, so each run lands in the sidebar's
  chats section as its own chat. If the session cannot be created, the empty
  directory is removed. The run result carries the directory, so "Run now" can
  open the new chat.
- **No loop files.** The chats root is not a repository. User-scope loops
  already run once per project, so the chats scope never discovers loops.
- **Directory resolution.** `resolveProjectID({ directory })` maps any
  directory inside the chats root to the chats scope, after checking registered
  projects, so an agent working in a chat schedules into chats. Any directory
  inside a registered checkout resolves to that project — a linked Git
  worktree via `resolvePrimaryWorktreeRoot`, and a plain subdirectory because
  git reports the checkout as its primary root — so a worktree or
  subdirectory session schedules for the project it belongs to; anything
  still unmatched fails as not-found.

The chats root is `OPENCHAMBER_CHATS_DIR` (default `<config root>/chats`). The
VS Code extension has no chats, so its UI does not offer the scope.

## Cross-instance occurrence claiming

Multiple OpenChamber server processes can share the same on-disk project config
(for example CLI `serve` on port 3000 and the Electron desktop server on port
57123). Each process keeps its own timers, so without coordination a daily (or
weekly / cron / once) slot would dispatch twice.

Before a **scheduled** run creates a session, the runtime claims the occurrence
in shared project config under the project write lock:

- Writes `state.lastScheduledFor` to the armed `nextRunAt` timestamp and advances
  `state.nextRunAt` to the following occurrence.
- Each timer keeps the schedule and time that armed it across minute checks and
  queueing. A session record can refresh the cached task without changing that
  timer. Both execution paths check the schedule and target under the lock.
  After an edit the losing server follows the new schedule. A delivery retry
  or a folder wait has its own timer and cannot serve as a regular occurrence.
- Recovery of a timed-out admission requires the stored retry for the same due
  time and attempt. A successful admission clears it but keeps `lastScheduledFor`.
  A failed admission releases `lastScheduledFor` before retrying, so a second
  server must also check that its attempt follows the stored attempt. Otherwise
  both servers can spend the same attempt and start separate retry loops.
- Project config writes also take a cross-process `.json.lock` file so the
  read-modify-write is serialized across processes, not only within one process.
- `syncAllProjects` (startup and every full resync) syncs each registered
  project on its own: a project whose config cannot be read or written (a
  broken file, a lock timeout) is logged with its id and skipped, and every
  other project's tasks are still scheduled. Only `listProjects` failing
  aborts the sync as a whole. `syncProject` for one project still throws, so
  a route for that project reports the failure.
- The sharing processes may run different OpenChamber versions. Normalization
  keeps only the fields a build knows, so every writer persists tasks it did
  not change verbatim from disk and swaps only `state` onto a task whose state
  it updated; a task goes out normalized only when it was deliberately
  replaced (upsert, loop adoption). An older server touching the file after a
  run therefore cannot strip fields a newer build added, such as a task's goal
  or auto-accept settings.
- Lock timeout / filesystem errors on claim, manual-start, or completion state
  writes always release the in-process running slot (via `finally`) and best-effort
  re-arm the **next future** occurrence; they must not leave the task permanently
  "running" or reject unhandled from the queue pump.
- Project write locks release the in-process promise chain even when
  `acquireProjectFileLock` times out, so a later write for the same project can
  proceed after the on-disk lock is cleared (a hung chain would permanently wedge
  every mutating API and strand `runTask` before its `finally`).
- Re-arm helpers only schedule a persisted `nextRunAt` when it is still in the
  future. A past slot (common for `once` after claim, which cannot advance
  `nextRunAt`) falls back to `computeNextRunAt` — which returns null for a
  consumed/past once occurrence — so a losing instance stops instead of
  spinning delay-0 timers against the project lock.
- On claim lock/fs failure, best-effort persist `lastStatus: error` + `lastError`
  when nobody else claimed the occurrence, so a past `once` task is not left
  enabled-but-inert with only a warn log. Recurring schedules still re-arm the
  next slot.
- On completion-write failure after a session already ran, in-memory status is
  set to a terminal value and a single persist retry is attempted so
  `lastStatus` does not stay `running`. Manual `runNow` still returns the
  `sessionID` as a successful dispatch (`ok` follows run status, with
  `persistError` set) rather than a hard 500; the run API and Scheduled Tasks
  UI surface `persistError` as a warning toast.
- The claim predicate rejects a duplicate solely via `lastScheduledFor` within
  slack of this occurrence. It does not consult advanced on-disk `nextRunAt`
  (that field is routinely overwritten by a second instance syncing inside
  `TASK_DUE_SLACK_MS`, including on later days when `lastScheduledFor` is already
  set from a prior claim).
- Claiming always writes `nextRunAt` (including `undefined`) so a past once-slot
  is cleared when there is no following occurrence.
- New-session runs record `state.runningOwner` (`pid` and native `instance`
  fingerprint from `process-instance.ts`) while `lastStatus` is `'running'`. The
  field is server-owned (ignored on client saves and cleared whenever
  `lastStatus` leaves `'running'`). During project sync, a task left in
  `lastStatus: 'running'` outside `runningTaskKeys` is reconciled to `'error'`
  when its owning process is dead or its PID was reused, leaving live peer
  owners untouched and failing closed if process inspection throws. An owner
  whose fingerprint could not be recorded must have an absent PID. Legacy runs
  with no owner need a recorded start older than `maxRunDurationMs`.
  The recorded owner still identifies the run after a task is retargeted. A
  claimed `once` occurrence is disabled in the same conditional write that
  records the error, if the current schedule still names that occurrence. The
  task's synced enablement intent is preserved.
  Recurring tasks and interrupted manual runs of future `once` tasks keep their
  next slot.

Manual `runNow` does not claim a schedule occurrence. It also runs paused
(`enabled: false`) tasks — that is the point of the button — while scheduled
dispatches still skip disabled tasks, and completion never re-arms a paused task.

## Existing-session tasks

`targetSessionId` sends to an existing session instead of creating one.
`existing-session.ts` validates changed or enabled targets on save, and all
targets on admission and send. Admission waits for OpenCode to publish its
port and pass its readiness check before validating the target, so a task due
during boot can still reach its session. Pausing invalidates a pending admission
and cancels queued prompts. Run now can still admit a new prompt on a paused task.
A paused task can keep a stale target. The
target must be active and belong to the task project or its linked worktree.
Another registered project owns its exact checkout. Chats targets must remain
inside the chats scope. Missing targets return 404; foreign targets return 409.
An archived target returns 409 on save, on a timer attempt, before a queued
prompt is sent, and for `schedule.run` from an agent or the CLI.

Only the app's **Run now** button brings an archived target back. Its POST route
passes `restoreArchived`, which defaults to off everywhere else, so a new caller
of the task service cannot revive a session the user put away. The flag also
follows the button into a one-time task already waiting for its folder or a
retry. That click still claims, retries and consumes the scheduled occurrence,
and the timer attempts after it do not restore.

The restore is the last step before the prompt is queued: after the target's
ownership and trust, the caller's permission and the task's own check. A run the
check skips leaves the session archived. The target, the task and the permission
are read again right before the write, inside the archive's per-session queue
(`unarchiveIf`), so a task deleted while an earlier archive operation runs leaves
the session archived. The target is validated as active after the write. A subsession comes back only while its parent (`sessionParentId`)
exists and is active, the rule the Archive page follows; `archiveState` decides
that because it honors the legacy archive entry and reports an unreadable state
instead of calling it active. A refused or failed restore returns 409 and queues
nothing. If OpenCode restored the session but its legacy archive entry could not
be removed, the session still counts as archived here and the next click tries
again.

`resolveExecutionDirectory` on the task service returns the project checkout
or Chats root after scope ID normalization. For a target task it reuses
`existing-session.ts` target validation and returns the session's own directory.
The task service uses this directory for named-model catalog checks, so a
target in a linked worktree uses that worktree's configuration.

Target discovery asks the same rule rather than reproducing it:
`POST /api/projects/:projectId/scheduled-tasks/targets/eligible` takes the
candidate sessions the editor already holds (at most 500 per request; the
editor sends larger lists in batches), each with its directory, and returns the
ones whose directory belongs to the task project by `validateTarget`'s rule,
resolving worktree ownership through Git once per directory. Discovery does not
check that a session still exists; that stays with `validateTarget`. The picker filters on that answer, so the renderer's current
worktree topology never decides eligibility, and `validateTarget` stays the
final authority on save, admission and send.

The prompt enters the ordinary server message queue with `scheduledTask`
provenance. One project and task can have at most one waiting prompt. Run now
on an already queued prompt records `skipped` and returns 409 with
`busy: queued`. Admission sets `lastSessionId` to the target. Disable, delete
and retarget cancel waiting prompts, but cannot recall a send already in flight.
Saving an already-paused task with the same target keeps a prompt admitted by
Run now. Cancellation on disable applies only to an enabled-to-disabled change.
A scheduled once task stays enabled until the queue reports its prompt sent,
failed or cancelled, and tries a failed admission again a limited number of
times (*Why a one-time task into a session stays on until its prompt is
sent*). Run now can still admit a paused task.

An overlapping admission attempt records `skipped` before the active admission
records `queued`. A later duplicate enqueue records `skipped` while the earlier
prompt remains waiting. The card shows the last attempt's status in that case.

Reuse status ends at queue send: `queued` becomes `sent`, `failed` or
`cancelled`. While the queue retries a send it reports `queued` again with the
reason, which the card shows. The existing task state fields hold the result. There is no
per-run history or assistant-completion tracking. `execution.useDefaults`
leaves the target model and agent unchanged. A pinned selection switches the
requested model and agent before sending. Tasks without a target keep the
new-session execution path below.

Reuse preserves the target's goal and permission auto-accept policy. Task
creation options for these policies are hidden in Existing mode and ignored
by the reuse runtime. Transient queue send failures use the queue's retry
backoff up to its limit for scheduled items. Definitive before-send target or
task 404 or 409 refusals are terminal at once, including removed or retargeted
tasks and moved targets.

## Slash-command prompts

Slash-command prompts share one parser with the session routes. After trimming
the whole prompt, the first token after `/` names the command. Arguments retain
interior spaces, tabs, blank lines, indentation and CRLF. Only spaces or tabs
after the command token and at most one following line break are removed.

### Why arguments are sliced from the prompt

Slicing preserves instructions and formatting in later paragraphs. Splitting
and rejoining tokens would discard line breaks and collapse argument spacing.

### How a parsed command is dispatched

The runtime sends a parsed slash command through `session.command` directly.
It does not read `/api/command` first: on a cold project that catalog is an
intentionally non-blocking snapshot, so it can be empty while plugins are
still loading, and an empty snapshot is not evidence that the command is
missing. `session.command` waits for the project's plugins to finish
activating on the server, then runs the command. The command route has awaited
`Plugin.awaitActivation` since OpenCode 2.2.4, the oldest version this app
supports; catalog reads are the routes that answer before plugins load.

If the command is still missing after activation, the run keeps the old
behavior: it writes a synthetic note to the session saying the command did not
run, then sends the expanded task prompt (snippets and the check context
included) as plain text. This path covers new-session tasks; tasks that reuse
an existing session go through the message queue's own slash-command handling.
The dispatch has no separate timeout. The run's existing watchdog bounds it,
and aborting the HTTP request would not stop a plugin command that has already
started executing.

## New-session selection

A task either pins them (`execution.providerID`, `modelID`, `variant`, `agent`)
or sets `execution.useDefaults: true`. Such a task reads the session defaults
when each run starts (`session-defaults.js`: the project's `defaultModel` /
`defaultVariant` / `defaultAgent`, then the global ones; a Chats-scope task
reads the Chats defaults from `readChatsDefaults` in `chats-scope.js` in the
project's place; `createReadSessionDefaults` matches the Chats storage id, the
one runs carry, not `CHATS_SCOPE_PUBLIC_ID`), so changing a default
reaches it on its next run without editing it. Each such run reads the run
directory's model list first: a default model that list lacks or disables is
skipped for the next one, and a thinking level the chosen model doesn't offer
is dropped. A failed or empty read keeps the configured model, because only a
catalog that was read proves a model gone. Auto is OpenChamber's routing
choice and never in that list, so it passes the check and the run routes. An empty project or Chats level on
the global model takes the global level. With nothing set, the session is
created without a model or agent and OpenCode applies its own. A pinned value
stored next to `useDefaults` is kept only for when the task is pinned again.

## Dispatch outcome

A new-session run persists `lastStatus: 'sent'` after dispatch. Task status does
not track the session's later outcome. Worktree cleanup waits for execution
settlement separately.
A failed or timed-out dispatch records `'error'`. The task-run event preserves
`sent` through the shared client translator. Stored `success` values from older
runs remain unchanged.

### Why a run checks its agent before sending

OpenCode creates a session, or switches one, to an agent its location lacks and
only fails the turn (`Agent not found`), so the task would record `sent`.
`assertAgentAvailable` in `session-defaults.ts` looks the agent up in the run
folder's agent list where the agent to send is final: for a new session before
the session is created (pinned or from the session defaults), or on Auto after
routing and before the session switches model or agent, because routing can
replace a missing pinned agent; for an existing session in
`beforeSend`, right before the queue sends the prompt, so admission never waits
on OpenCode and an agent removed while the prompt waited is still caught
(pinned only: `useDefaults` keeps the target's agent). `beforeSend` checks the
target and its trust first, so a revoked folder stays a retryable 403, then the
agent, then the target again, whose 403 outranks the agent's 422, then the task
again, so a retarget or pause that lands while the agent lookup waits refuses
the send. A pause followed by a resume leaves no trace in the task, so the queue
marks the attempt itself as cancelled (message queue documentation, *Scheduled
items*). The queue drops a scheduled item refused with 422 as `failed` instead of retrying
it. A cold
location answers that list empty before it has loaded, so an empty list or one
without the agent waits for the location with `waitForLocationPlugins`, the
readiness the control API's session selection waits on, and reads the list
again. The run fails, `error` (Run now answers 422) for a new session and
`failed` for an existing one, only when the location is ready and a non-empty
list lacks the agent. A location that is not ready, a plugin list that can't be
read, or an agent list that can't be read or holds entries without an id, lets
the run through: a false failure loses a
scheduled run, and a false `sent` is what happened before this check. An
existing-session task on Auto gets its agent from routing inside the queue's
send, so the queue's first `beforeSend` leaves the pinned agent out. Routing
runs it with the agent it is about to send, a category agent, the one Auto
keeps or none, before it changes its record of the agent to go back to; chat sends
through the same routing skip it. Saving a task
does not check its agent: that would need a live OpenCode call on every save,
and the run-time check also covers a task moved to another project with its old
agent.

## Worktree isolation

Project tasks with `runInWorktree: true` create a fresh worktree for each run
through the New worktree dialog's creation pipeline. `baseBranch` selects its
source ref; an absent branch uses the project checkout's `HEAD` at run time.
The editor reuses multi-run's `BranchSelector`, including remote branches, and
hides it while isolation is off. Chats and existing-session dispatches do not
use isolation. Setup commands are outside this implementation.
The agent tool sets the same choices through `schedule.create` and
`schedule.update` (`runInWorktree`, `baseBranch`, `cleanupWorktree`); it refuses
any of them together with `targetSessionId`, because that session's own
directory wins.

- Project config stores `runInWorktree: true`, a nonempty `baseBranch`, and
  `cleanupWorktree: false`. Omitted fields preserve stored choices. The source
  branch and cleanup choice survive saving with isolation off and reloading.
  Whitespace or more than 200 characters in a source branch rejects the write;
  the stored ref is never truncated.
- A confirmed non-repository runs in the project directory. An operational Git
  probe error, an unregistered bridge, or failed worktree creation fails the
  run before session creation. The strict Git probe preserves the existing
  unsupported-home/disk-root rule.
- Cleanup defaults on. After the prompt/command is accepted, background cleanup
  uses OpenCode's `experimental.session.wait` to wait for execution settlement
  and checks that no descendant session or Goal Mode goal remains active. It
  also waits for background commands started during this run by the session or
  its descendants. Shells from earlier rounds and unrelated sessions do not
  hold cleanup. Failed metadata, activity, ownership or shell reads keep the
  worktree. The dispatch response
  returns immediately with `sent`. Cleanup removes the worktree without deleting
  its current branch, then explicitly deletes only the branch captured at
  creation. An agent switching to another branch never makes that branch
  eligible for deletion. A failed session creation
  also rolls back both, even with cleanup off. Removal failures are logged
  without replacing the dispatch result. The session record remains readable;
  continuing it in a deleted directory returns 404.
- With cleanup off, the worktree and branch remain available for review. The
  card names the generated branch only for this choice; cleaned-up runs show
  just "own worktree". Kept worktrees accumulate across runs.
- `state.lastRunIsolated` records isolation, and `state.lastRunBranch` records
  the generated branch when cleanup is off. The session-creation callback
  captures these before dispatch so timeout state retains them. Successful dispatch still records `sent` as described above.

### Why cleanup follows execution separately

OpenCode accepts a prompt before its agent finishes, so settling the dispatch
request cannot authorize deleting its files. Cleanup has a separate
`maxRunDurationMs` wait budget after dispatch settles. Goal Mode may continue a
session after its first idle, and background commands may still write its files.
These conditions are rechecked every 5 seconds only while cleanup is pending.
A failed check or an expired budget retains the journal and logs the path.
The cleanup signal reaches the idle wait, activity and shell probes, and the
metadata store's SDK request. Cancelling a metadata reader also releases its
wait on shared legacy initialization without cancelling other readers. An
expired budget logs `cleanup-wait-budget-exceeded`; stop cancels quietly and
leaves the record recoverable.

On dispatch watchdog timeout the request may still be in flight; cleanup starts
waiting for execution only once that request settles. If it never settles, the
worktree remains journaled for recovery.

### Why cleanup has a per-run journal

Before sending the prompt, project config stores a `scheduledWorktreeCleanups`
record with the session id, project and worktree directories, directory identity,
created branch, start time and owning process. Runs of the same task keep
separate records. Deleting a task or removing a project from the registry does
not discard its cleanup records.

Startup scans the project config files and resumes these waits without sending
the prompt again. Another live server's records are left to that server. Stop
aborts local waits while preserving the journal. Failed or timed-out cleanup is
retried on the next start.

Successful removal clears the record. If the user already removed or replaced
the worktree directory, a waiting record is discarded without touching the
replacement or deleting a branch. A short project-locked claim marks physical
removal as `removing`; slow Git operations run outside the config lock.
The finalizer checks the cleanup signal after acquiring the lock and after the
last directory identity read, before physical removal. Cancellation retains the
record and releases any claimed owner for recovery; releasing that claim is not
itself cancelled. Journal clearing also checks cancellation under the lock.

A crash between directory and branch deletion resumes that phase and deletes only the
captured branch, tolerating a branch already gone. It never removes a replacement
directory at the old path.

### Why owners include a process instance

`ownerPID` is paired with `ownerInstance`, a native creation fingerprint from
`process-instance.ts`. Linux uses the boot UUID and `/proc/<pid>/stat` start
ticks; macOS uses the boot-session UUID and the process creation time from `ps`
in UTC; Windows uses the process's UTC creation ticks through hidden PowerShell.
Native commands have a 2-second deadline. No heartbeat or periodic owner writes
are needed.

A matching live instance is skipped with an info log. A dead process or a
different creation fingerprint resumes recovery even when the PID exists.
Unreadable identities retain the record and log a warning. Records without
`ownerInstance` remain recoverable; their PID alone cannot establish ownership.
Startup reads each distinct owner PID once. Only this process's immutable
identity and boot identity are retained beyond that scan; other PIDs are read
fresh before a removal claim.

Linux start ticks are field 22 of `/proc/<pid>/stat`. The process name in
parentheses can contain spaces and parentheses, so parsing starts after the
last closing parenthesis before selecting the start-time field.

### TypeScript boundaries

`loops.ts` imports `parseMdFile`, `writeMdFile`, `getAncestors` and
`findWorktreeRoot` from `../opencode/markdown-files.js` and
`../opencode/config-files.js`. Those owners' declarations expose
these helpers, with unvalidated YAML frontmatter and a parsed string body.
The frontmatter guard preserves the original acceptance of any non-null object,
including arrays, and leaves every field unknown until its individual check.
Enabling a loop reads the file again after validation. That second read remains
unchecked and its enumerable fields are spread as before, including scalar
string indices if the file changes between reads. Nullish frontmatter contributes
no properties.

`existing-session.ts` consumes the normalized task and state-write contracts
exported by `../projects/contracts.ts`. The project-config normalizers check
schedule, execution and state fields before returning tasks. State patches
remain unchecked until that normalizer reads each field, including a queue
error's unvalidated `message`. Admission returns `message`, `status` and
`statusCode` as unknown values. The error guard establishes only that property
access is possible; inherited fields and non-string messages retain their
original behavior. Nullish thrown values still fail on the required message
read, and the admission slot is released.

Target validation uses the successful string schema result without transforming
it. Candidate discovery retains its array check and checks individual candidate
fields; a candidate may be a primitive, an array or an object. The membership
cache contains promises of directory ownership, not session records.

`service.ts` checks the task container before project-config normalizes it.
Model validation reads the raw execution fields with the same nullish fallback
as optional chaining. Target validation accepts the raw session id and parses
it with Zod. Cancellation compares the raw task id against stored string ids
without coercion. Public operations still reject missing ids through the
existing string parser.

`ScheduledTaskRunResult.error` and `statusCode` remain unknown because
existing-session admission forwards unchecked thrown fields. The control error
lets `Error` coerce the message and stores the status unchanged. Guest service
callbacks use the specific session actions' result contracts; general control
execution can still return unchecked results from other actions.

The worktree resolver normally reports the input
directory when Git cannot resolve a checkout. A resolver that throws also
falls through to the directory-not-found response.

### Which thrown status values a route forwards

`routes.ts` reads thrown fields through `controlErrorFields`, preserving inherited
properties, primitive property reads and nullish fallbacks. A thrown `statusCode`
is used only when it is an integer; anything else is answered as the route's
generic failure, as it was when Express rejected the value.
Task body object checks still accept arrays. Candidate and enabled reads retain
primitive property access. SSE connection metadata is attached to the original
response object, which remains the client set's identity until close or a failed
heartbeat removes it.

### Why the runtime uses the project owner's task contracts

`ScheduledTaskStore`, `ScheduledTaskInput` and `ScheduledWorktreeCleanup` live
in `../projects/contracts.ts`. Project-config normalizes stored tasks and
parses cleanup records before returning them. Its lock wrapper still infers
unchecked callback results; the injected contract records those actual
normalized results without copying storage types into the scheduler.
Cleanup records preserve the schema's optional owner instance and nullable
branch. State writes retain their nullable task result.

### Why public scheduling helpers retain input checks

The exported schedule and title helpers also serve JavaScript callers with
partial definitions. A missing timezone uses the server zone, and daily or
weekly schedules may use the legacy single `time` field. Primitive string,
object and array checks retain their existing acceptance and fallbacks.
Only private, already typed time values, Luxon weekdays and injected function
dependencies lose redundant `typeof` checks.

### Why metadata fields remain unchecked

The metadata store returns its loose schema result. Cleanup reads
`openchamber.goal.status` through non-null property-access guards, including
inherited fields and primitive property reads, without asserting a validated
goal interface. Native errors use the control owner's unchecked field reader,
which preserves inherited error properties and nullish fallback behavior.

### Why the runtime has local dependency declarations

`dependencies.d.ts` declares only the Luxon methods used here because the
installed package supplies no declarations. It adds no dependency and replaces
no server implementation. Empty catch bodies use a no-op expression so their
existing ignored failures need no product-code comments. Cleanup failures
retain the journal when absence cannot be confirmed.

## Files

- `packages/web/server/lib/scheduled-tasks/runtime.ts`
  - Next-run computation (daily/weekly/cron compatibility)
  - Timer scheduling and queueing
  - Concurrency controls: a queued run holds its slot from the moment it leaves the queue, since a one-time task checks its folder before it starts and several due together would otherwise all see the same free slot
  - Session create + prompt_async execution
  - Emits OpenChamber task-run events

- `packages/web/server/lib/scheduled-tasks/loops.ts`
  - Discovery of `.agents/loops/*.md` (project scope, ancestors up to the worktree root) and `~/.agents/loops/*.md` (user scope)
  - Frontmatter parsing into scheduled-task definitions
  - `syncProject` reconciles discovered loops with the persisted task list on every project sync (startup, task list load, task save/delete)
  - A loop that takes over a plain task records that task's deletion for account sync before the write, as deleting it through the API does. Account sync never infers a task delete from a task missing on disk (`../account-sync/DOCUMENTATION.md`, *tasks*)

- `packages/web/server/lib/scheduled-tasks/routes.ts`
  - Scheduled task CRUD endpoints
  - Listing tasks reconciles loop files first, so opening the Scheduled Tasks UI discovers file additions, edits, and removals without a server restart
  - Loop-file endpoints toggle `enabled` in frontmatter or delete the authoritative markdown file, then reconcile the project
  - Manual run endpoint
  - OpenChamber events SSE stream endpoint

## Loop file format

Portable, git-commit-able scheduled-task definitions:

```markdown
---
name: daily-digest
schedule: "0 9 * * *"
enabled: true
model: opencode/big-pickle
agent: plan
timezone: Europe/Kyiv
---
Summarize repository changes since yesterday.
```

Field mapping (model: `packages/ui/src/lib/scheduledTasksApi.ts`):

| Frontmatter | Task field |
|---|---|
| `name` | `name` (required, max 80 characters — longer names are rejected as malformed) |
| `schedule` | `schedule.kind: "cron"` + `schedule.cron` (required, cron-only in the portable format) |
| `enabled` | `enabled` (default `false` — a loop only runs when the file explicitly enables it; add `enabled: true` to activate). For a project-scope loop the file's word is not enough: it runs only once the user enabled it on this machine, see *Local approval* |
| `model` | split on the first `/` into `execution.providerID` / `execution.modelID` (required) |
| `agent` | `execution.agent` (optional) |
| `timezone` | `schedule.timezone` (optional, IANA; defaults to the server zone) |
| `check` | `execution.check` (optional shell command, max 4,000 characters; see *The check before a run*). It is part of the approval fingerprint, so a pulled change to it needs a new local approval, and removing it from the file removes it from the task |
| body | `execution.prompt` (required) |

A stored `model` is checked against the model catalog when it is written. The
agent tool and the Scheduled tasks editor both save through
`scheduledTaskService.upsert`, so both reject a `provider/model` the catalog
does not serve, with `unknown model: provider/model`. The check follows the
directory the run will happen in — a target-session task against that session's
worktree, everything else against the project — and stands down when there is
nothing to compare against: a catalog that is empty because OpenCode has not
started in that location yet, or because the runtime cannot be reached at all.
A folder the user has not trusted is the exception to standing down — the save
is refused with the same 403 the control layer gives, since the user can act on
it. Only a model the call changes is checked: a task whose stored model has
since disappeared stays editable, retimeable and deletable. A task that follows
session defaults is not checked at all, because the pair it stores is whatever
the editor prefilled and the fire path ignores it — the check lands on the save
that turns defaults off, where that stored pair starts to run. A loop file's
model is checked when the
loop is enabled from the app, since that is the point a person is present to be
told.

`thinking_level` and `goalEnabled`/`goalTokenBudget` are not part of the portable
format (UI/JSON-only today); `daily`/`weekly`/`once` schedules remain UI/JSON-only.
Runtime state (`lastRunAt`, `nextRunAt`, `lastStatus`, `lastError`, `lastSessionId`,
`lastDurationMs`, `lastRunIsolated`, `lastRunBranch`) is never written to the markdown file —
it continues to live in the project config state store.

## Loop reconciliation rules

Account sync imports personal loop markdown through `importFile`. The
import checks the file revision under the same lock used by panel edits,
then atomically replaces the file. The receiving machine puts a local hold
on the file before publishing imported bytes; discovery leaves it disabled
and checks cannot run until someone enables it here. The hold and
repository loop approvals stay on the machine.

`projectConfigRuntime.reconcileLoopTasks(projectID, loops)` runs inside the
project write lock on every `syncProject` when the project path is known:

- **Identity.** For loop-owned tasks (carrying the `loopFile` marker) identity
  is the loop file path: a loop takes its task over regardless of the task's
  current name, so renaming the loop (the `name` field, or a UI rename) renames
  the task in place instead of leaving a stale duplicate behind. A loop whose
  name matches a JSON task (no `loopFile`) takes that task over instead: its
  schedule/execution/enabled are overwritten from the file while the task's
  `id` and runtime `state` are preserved (markdown wins on conflict). It takes
  over only a task this device owns (`ownsScheduledTask`: no `runsOn`, a
  `runsOn` naming this device now or under an earlier id, or a task that is
  enabled here). A same-named task another device owns stays as it is and the
  loop gets its own task beside it, as an account-imported loop does. So does a
  synced task marked `takenOver` (`../projects/DOCUMENTATION.md`): it is left
  alone and the loop gets its own row. While the loop's own task is running or
  queued, a same-named task waits for the next reconciliation, so the run keeps
  the task it records into. While account sync has not given the
  store this device's id yet, a paused task with a `runsOn` counts as another
  device's. Only reconciliation sets `loopFile`: a save keeps the stored value
  and ignores the one a client sends, so a save cannot bind a task to a loop
  file past this check.
- **UI-only fields survive adoption.** Execution fields the file format does
  not define (`goalEnabled`, `goalTokenBudget`, `permissionAutoAccept`,
  `variant`) are preserved from the task when a loop adopts it; only fields the
  file defines are re-applied.
- **Deletion.** A task carrying the `loopFile` marker whose loop file is no
  longer discovered (removed or renamed) is unscheduled (removed from the
  config). The marker is persisted in the config file, so removal is detected
  across restarts. JSON-configured tasks without the marker are never removed.
  A task whose loop file still exists but is currently unparseable is KEPT with
  its last good definition — a transiently malformed file (mid-edit, bad merge)
  never deletes a task or its runtime state.
- **Creation.** Loops without a matching task are created under a deterministic
  `loop:<scope>:<name>` id so runtime state survives restarts. When another
  task already holds that id (one created or synced with it, or a renamed loop
  whose old name another file now uses), the loop gets a fresh id: two rows
  with one id collapse into one at the next write. When account sync brings a
  task whose id a loop here already holds, the synced task keeps the id and
  the loop's task moves to a fresh one with its state. The import waits while
  the loop's run is `running` or `queued`, because that run reports back by
  id. Run now on a loop claims `running` only while the id still belongs to
  that loop file, so a move that got there first stops the run instead of
  starting the synced task. At most one task is driven per loop file; orphan
  duplicates of the same file are unscheduled.
  A takeover, by path or by name, claims the file in the same round, so a task
  already on the file is dropped right away. A loop renamed to the name of a
  task listed before its own, or a same-named task that has just become this
  device's, never leaves two enabled tasks on one file.
- **Scope precedence.** Project-scope loops shadow user-scope loops with the
  same name; among project files the nearest ancestor wins. When the project is
  the home folder, a file in `~/.agents/loops` is found in both scopes and
  counts once, in project scope, under the project's path. Folders are compared
  by their real path, so a home reached through a symlink counts as the same
  folder. An account-imported file there (one with an import marker in
  `~/.agents/loops`) runs only with both its import approval and the repository
  one. It keeps its own task beside a same-named local loop, as in any other
  project, and one that waits for approval and does not parse still holds its
  task back.
- **Malformed files** (missing `name`/`schedule`/`model`/body, invalid cron,
  unreadable) are reported to the scheduler as `definition: null` entries and
  warned about; they never block valid loops in the same or other scopes.
- **Local approval.** A project-scope loop arrives with the repository, so
  `enabled: true` in its file is the author's suggestion. `reconcileLoopTasks`
  keeps it disabled unless the per-machine project config holds an approval
  (`loopApprovals`: file path -> `loopFingerprint`) matching the file's current
  name, schedule and execution. Enabling a loop in the UI (the loop-file
  endpoint) records that approval; disabling withdraws it. A pull that changes
  what a loop runs or when changes its fingerprint, and the loop waits for a
  new approval. User-scope loops (`~/.agents/loops`) need none. A task the
  gate holds back is returned with `loopApproval`: `required` (never enabled
  here) or `outdated` (enabled, then the file changed); the UI explains the
  pause from it. The field is never stored.
- **Agent tool and CLI.** `setEnabled` (behind `schedule.toggle` and
  `openchamber schedule enable|disable`) changes a loop task the way the
  Scheduled tasks checkbox does, through the loop file. It refuses (409) to
  enable a paused project-scope loop: the approval is the user's decision in
  Scheduled tasks, never an agent's or a script's. Disabling works for every
  loop.
- **Paired hub.** A hub's `schedule.toggle` reaches `setEnabled` with
  `fromHub`. Then it also refuses (409, `approve_on_machine`) to enable a
  personal loop that account sync holds (`.account-sync/<file>` is not
  `approved`), because enabling it writes that approval and lets its `check`
  run. Every refusal to enable runs again inside the loop file's write lock,
  which account sync's import also takes: a sync or a checkout can replace the
  file between the first check and the write. The model check runs before the
  lock, so nothing awaits between that recheck and the approval write: another
  server on the same home takes over a lock older than a minute. Under the
  lock the file must still match what the model check read, or the enable is
  refused (409) and nothing is written. This server advertises
  `node.schedule-approval.v1` so a hub knows it refuses; a hub sends no enable
  to a machine without it (`../nodes/DOCUMENTATION.md`, *Delegation*).
- **Agent saves.** An agent's `schedule.update`, and `schedule.toggle` of a
  plain task, save only the task the agent read. `upsert` checks the target and
  model before the project write lock, since both wait on OpenCode, and the task
  can change meanwhile. Under the lock (`ScheduledTaskWriteOptions.guard`) the
  stored task is compared with the one the call read (`basedOn`), leaving out
  run state and loop approval, which the scheduler writes. A deleted task
  answers 404 instead of being written back. Any other change answers 409 and
  the agent reads the task again: a person's edit, a loop taking the task over,
  account sync giving it to another device, a once task its run turned off. A
  toggle sends no run state, so the write keeps the stored run instead of the
  one it read. For a paired hub (`fromHub`) the same place refuses (409) a task
  that belongs to another device, since account sync can move it after the
  hub's access check and before the read, and an enable would take it back. It
  also checks again that this machine's agent scheduler tool is on and that the
  hub's own credential still authenticates with its agents on (`recheck`, from
  the control service), on `schedule.create` too, and for a loop task inside
  the loop file's write lock. A hub's `schedule.delete` runs both checks under
  the project write lock (`deleteScheduledTask`'s `guard`). Its `schedule.run`
  runs them before dispatch and again inside the run (`MayStart`,
  `start-guard.ts`), because the run itself still waits: on the second session
  lookup, OpenCode's readiness, a new worktree, the task's own check, and the
  model that shortens a long goal. They run before the check, before a session
  is created, before its goal is, and right before each prompt or command goes
  out. A task deleted in between answers 404. A refused session-bound run
  leaves the task's run history alone; a refused new-session run has already
  been recorded as started, so it ends as an error. Run now on a one-time task
  that is already due and waiting (for its folder, or for a retry) is checked
  only before dispatch: that occurrence belongs to the task's schedule and goes
  out without the hub too.
- **Loop-file mutations.** The loop file remains authoritative. The scheduled-
  tasks UI opens it in the built-in file editor, updates its `enabled`
  frontmatter through the loop-file endpoint, and deletes the file through the
  loop-file endpoint after confirmation. Each mutation reconciles the project.
  The general task deletion API still rejects loop-sourced tasks while their
  file exists; once the file is gone, deleting an orphan task is allowed. The
  check runs again on the stored task under the project write lock, because
  discovery can adopt the task while the delete waits for that lock.

## Public exports (runtime.js)

- `createScheduledTasksRuntime(dependencies)`
- Returned API:
  - `start()`
  - `stop()`
  - `syncAllProjects()`
  - `syncProject(projectId)`
  - `runNow(projectId, taskId, mayStart?, restoreArchived?)`

## Public exports (routes.js)

- `registerScheduledTaskRoutes(app, dependencies)`
- Registers:
  - `GET /api/projects/:projectId/scheduled-tasks`
  - `PUT /api/projects/:projectId/scheduled-tasks`
  - `POST /api/projects/:projectId/scheduled-tasks/targets/eligible`
  - `DELETE /api/projects/:projectId/scheduled-tasks/:taskId`
  - `PATCH /api/projects/:projectId/scheduled-tasks/:taskId/loop-file`
  - `DELETE /api/projects/:projectId/scheduled-tasks/:taskId/loop-file`
  - `POST /api/projects/:projectId/scheduled-tasks/:taskId/run`
  - `GET /api/openchamber/scheduled-tasks/counts`
  - `GET /api/openchamber/scheduled-tasks/status`
  - `GET /api/openchamber/events`

An idle `/api/openchamber/events` stream carries one `openchamber:heartbeat`
per interval. The client asks for the interval in the `heartbeat` query parameter
(milliseconds), held between 15 s and 30 s; the UI asks for 25 s and a phone for
30 s, two idle frames a minute instead of 2.4. A client that sends no
parameter, an older build or a space's reader in `space-events.ts`, keeps 25 s.
The 30 s cap keeps a reverse proxy that closes idle connections at 60 s safe
even when one heartbeat is late.

The shared `/api/openchamber/events` stream also carries web notifications.
Its connection ownership and browser capability flag stay unchanged. Delivery
and duplicate handling are documented in `../notifications/DOCUMENTATION.md`.
