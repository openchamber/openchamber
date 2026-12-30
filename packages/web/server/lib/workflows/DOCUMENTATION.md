# Agent workflows

## Purpose

A workflow is a JavaScript or TypeScript script an agent writes to fan a large task out to
many agents: a review per file, an audit across many routes, a migration of
many files, research cross-checked across sources. OpenChamber runs the script
here, in its own server, so the agent that asked stays free. The user approves
each run's plan in the chat before anything starts, unless they let agents
start runs without approval, and when the run ends its report is delivered
into the session that proposed it.

The tool is off until the user turns it on (`agentWorkflowToolEnabled`, Settings
→ General → OpenChamber Tools). Off means no `openchamber_workflow` tool and no
session guidance, and the runtime refuses every action that proposes, runs or
saves one. Under it, `agentWorkflowAutoApprove` (off by default) lets
`workflow.run` start a run at once, and `agentWorkflowAutoApproveLeads` does
the same only for a run a lead proposes (`../session-lead/`); Settings shows
the pair as one choice: no, for leads, always. The administrator's policy file
can decide both: `workflows.enabled: false` turns the tool off and
`workflows.autoApprove` (`never`, `leads`, `always`) sets the pair, applied by
`withAgentPolicy` (`../enterprise-mode.ts`) in every reader, the settings
clients get included, so an edited `settings.json` changes nothing; a broken
policy turns the tool off. The app hides the Workflows panel, its rail entry and work-status
section, reads no runs, and a past run's card says workflows are off
(`packages/ui/src/lib/workflows/availability.ts`).

Workflow agents' sessions carry `metadata.openchamber.kind = 'workflow-agent'`
and `metadata.openchamber.parentID`, the session that ran them. The sidebar
leaves them out of its subagent rows (one run can start a hundred); the run's
card and the Workflows panel open them.

## Ownership

- `script.ts`: parses a script into `meta` (`name`, `description`, `phases`)
  and the body, and checks that the body compiles. Errors are written for the
  agent that wrote the script.
- `sandbox.ts`: runs a body on the psychoscript interpreter inside a worker
  thread. The script sees only `agent()`, `ask()`, `step()`, `parallel()`,
  `pipeline()`, `phase()`, `log()` and `args`; the workflow API is a prelude
  written in the script's own language, and the host functions behind it are
  psychoscript host functions. It can stop a waiting program and hand back its
  saved state, and start one from such a state.
- `engine/`: the parts of a run's lifecycle `runtime.ts` composes.
  `execution.ts` admits a run (a new attempt, or the same attempt continued
  after a park or a restart), wires the sandbox, parks and finishes it.
  `agent-runner.ts` is one `agent()` call: the key, the records of this
  attempt and of earlier ones, a fresh agent or one attached to again.
  `questions.ts` is one `ask()` call, the answer check, and the question's
  page in Needs you. `report.ts` is the summary, the light run and the report.
- `agent-session.ts`: one workflow agent is one session, either fresh or a
  native fork of another agent's session when the call names `forkFrom`.
  It is linked to the proposing session by metadata, prompted once and awaited
  until its turn ends. A schema correction is a follow-up prompt in the same
  session. A fresh agent copies what a child would inherit from the proposing
  session: its folder, its permission rules, and its model when the call
  names none; a fork takes them from its source instead. An agent asked for a
  schema answer also gets an allow for `openchamber_workflow_answer`. Also
  posts the report as a synthetic message.
- `machine-agents.ts`: the router in front of `agent-session.ts` that sends
  an agent placed on another machine there (*Agents on other machines*
  below), and the turn key both sides name a turn by.
- `json-schema.ts`: the small part of JSON Schema `agent({ schema })` checks.
- `args.ts`: `meta.args`, the arguments a saved workflow asks for before each
  run, and the check every run's args goes through (*Declared args* below).
- `saved.ts`: saved workflows, `.openchamber/workflows/<name>.js` in a folder:
  reading one by name, listing a folder's, and the approval fingerprint
  (`savedFingerprint`, a hash of the whole file).
- `triggers/`: saved workflows that start themselves (*Triggers* below).
  `meta.ts` reads `meta.triggers` and `meta.concurrency`, `store.ts` keeps
  this machine's approvals and last fires, `runtime.ts` arms and fires them.
- `webhooks/`: saved workflows started by an outside service's HTTP request
  (*Webhooks* below). `providers.ts` checks each service's signature and reads
  its delivery id and event name, `envelope.ts` opens an event the relay sealed
  to this machine, `relay-client.ts` is the signed mailbox calls (each signed
  timestamp is newer than the last, because the relay refuses a sync not newer
  than the last it took, so a captured one cannot be replayed; a clock set back
  by more than a second is followed, since a timestamp far ahead fails the
  signature), `store.ts`
  keeps this machine's webhooks, `runtime.ts` takes deliveries and collects
  the mailbox.
- `services.ts`: builds the run runtime, the triggers and the webhooks for the
  server and wires the triggers' event waits to `../extension-waits` and
  `../pr-watch`; the routes and the shutdown take the object it returns. It
  exposes `start()`, called from `server/runtime.ts` after guest host and PR
  watch wiring complete, which restores runs and then gates `triggers.start()`,
  `triggers.drainAll()`, and `webhooks.start()` on the OpenCode event hub first
  connecting (`openCodeConnected`): a run or PR trigger started before that
  fails with "OpenCode port is not available" or 503. Listing or approving a
  workflow while OpenCode is unavailable returns without arming or claiming a
  trigger. Retries and re-arms check readiness again after looking up the
  current wait. On connect, an already-armed fingerprint rechecks its event
  waits without restarting its cron timers or duplicating a pending wait.
  A webhook that arrives while
  OpenCode is unavailable gets a retryable failure. Shutdown releases a wake waiting on
  startup without acknowledging its delivery.
- `store.ts`: run files under `<data-dir>/workflow-runs/`, one per run, and
  beside a parked run its saved interpreter state, `<id>.state`. A
  settled run (finished, report delivered) stays in memory only as
  `lightenWorkflowRun(run)`: no script, prompts or full answers, enough for
  `summarizeRun` to give the same summary. `get` reads the whole run from its
  file. Kept whole, 35 real runs held 12 MB of the server's heap; light, 1.7 MB.
  `list()` therefore hands out light runs for settled ones: read a run's
  prompts or answers through `get`.
- `runtime.ts`: the run lifecycle, the limits, replay, the report, and the
  agent tool's `workflow.*` actions (`executeAction`).
- `routes.ts`: the user's side for the chat card, the work-status panel and
  the Workflows panel: `GET /api/openchamber/workflows?sessionId=` or
  `?directory=` (run summaries of a session or of every session in a
  directory; `directory` repeats for a project's folder and its worktrees), `GET /api/openchamber/workflows/saved?directory=` (the project's
  saved workflows, each with its triggers, `approval` and `lastFire`),
  `POST /api/openchamber/workflows/saved/triggers` (`{ directory, name,
  enabled }`: the Workflows panel's switch, the only way to approve a
  workflow's triggers), `POST /api/openchamber/workflows/start` (the user runs a
  saved workflow: in the given session, or a new one made for it, started at
  once since the click is the approval, reported back and waking that session
  like a run its agent proposed; `scriptDirectory` names the project folder a
  saved workflow is read from when the session is in a worktree; `args`
  must fit the workflow's `meta.args`), `GET /api/openchamber/workflows/:runId` (the last 200 log lines, the
  script, args and result, and with `?scriptDirectory=` whether the saved file
  the run came from is the `same`, `changed` or `missing`),
  `POST /api/openchamber/workflows/:runId/rerun` (`{ scriptDirectory?, args? }`:
  run a finished run again, *Run again* below; registered before the action
  route), `GET /api/openchamber/workflows/:runId/agents/:key`
  (one agent's prompt and full answer),
  `POST /api/openchamber/workflows/:runId/{approve,decline,stop,resume}`,
  `POST /api/openchamber/workflows/:runId/answer` (`{ key, choice, note }`,
  the user's answer to a question; registered before the action route) and
  `DELETE /api/openchamber/workflows/:runId`. Delete takes only a finished
  run (a running or waiting one is stopped or declined first), removes its
  file and an undelivered report with it, and broadcasts
  `openchamber:workflow-run-removed`; the agents' sessions stay. The agent tool
  has no delete action: removing a run is the user's call.
- Each agent's model and spend (`modelUsed`, `usage`: cost and tokens) are read
  from its session once its call settles and kept on the run, so the panel
  shows them after the sessions are gone; a failed read leaves them out.

The tool declaration (description, parameters) lives with the other managed
tools in `../agent-tool/runtime.js`, the scripting guide on `script` in
`../agent-tool/workflow-guide.ts`;
the action list in `../openchamber-control/actions.js`; when to offer a
workflow in `../session-knowledge/runtime.js` (`WORKFLOW_GUIDANCE`).

## Lifecycle

1. `workflow.run` parses the script (or reads a saved one by name), stores a
   run in `awaiting-approval` and answers at once with its id. Nothing runs.
   With `agentWorkflowAutoApprove` on, or `agentWorkflowAutoApproveLeads` on
   and the proposing session a lead, the run is admitted as if approved
   instead: its first save is already `running`, its first log line says it
   started without approval, and the answer says so. A failed first save
   publishes no run.
2. The chat draws the run as a card in place of the call, with Run and Don't
   run; the work-status panel offers the same. Approve starts it; decline ends
   it as `declined`.
3. Running: the sandbox calls `agent()`, each call waits for a permit on its
   target (`MAX_CONCURRENT_AGENTS`), creates its child session and waits for its turn.
   Every change is broadcast as `openchamber:workflow-run` (throttled per run)
   with the run's summary. The file is saved at each state change, when an
   agent starts, gets its session, sends its prompt and ends, when a step ends
   and when a question is asked or answered.
3a. `ask()` puts the question on the run and in the proposing session's
   pending pages (Needs you, the badge, a push). Once the run waits on
   questions alone for a second, it parks: the program saves its state to
   `<id>.state`, the worker ends, the run is `waiting` and leaves `active`.
   The answer route writes the answer to the run file first, then wakes the
   run from the saved state, which the wake takes and deletes.
3b. A shutdown parks every active run the same way but leaves it `running`:
   its agents keep working in OpenCode. The next server continues each
   `running` run whose owner is gone once the OpenCode event hub connects
   (`resumeInterrupted`): from the saved state, or by replaying the script
   when there is none, and an agent still at work is attached to again by its
   session and the idle record before its prompt (`afterIdleId`).
4. The script returns (`completed`), throws (`failed`), or is stopped
   (`stopped`). Agents still running are interrupted and counted as stopped.
5. The report, a synthetic message `<openchamber-workflow …>` with metadata
   `{ source: 'openchamber-workflow', runId, name, state }`, goes into the
   proposing session. A completed or failed run wakes it (`resume: true`); a
   declined or stopped one does not, because the user is the one who acted,
   and neither does a triggered run (*Triggers*). For a lead, run results
   stay on the board. A run ending checks the same one-time last-stop alarm
   as a child finishing. A round that needs a decision still asks directly.

`workflow.status` and `workflow.result` read a run's progress and any agent's
full answer by key or session id; the agent can only reach runs its own
session proposed. `workflow.save` writes a script to
`.openchamber/workflows/<name>.js` in the session's directory, and
`workflow.run` with `name` runs it.

## Agents on other machines

Squad uses the same agent sessions and machine admission protocol. Its
`pool_` run ids route results to the squad runtime, never to script replay.
Local squad workers inherit permissions from the owner but keep the squad's
original checkout if the owner moves. Both local and machine workers carry
`metadata.openchamber.poolId` so model failover respects the approved model.
An assigned worker has a session allow rule for `openchamber_report` and a
`poolFence` equal to its current request id. Reuse changes the fence before
prompting and follows the new turn from the previous idle cursor. A completed
turn carries its own `idleId` through the machine outbox so the hub can save
the next cursor. An accepted final tool record only shortens the wait for a
wake. The queue owns the durable report and commits its effects at idle.

Squad workers use direct tools. Denying `execute` closes its separate API and
agent calls. OpenCode applies its direct tool policy, so ordinary workers keep
their permitted code, web, skill and MCP tools. A standby reply runs in a new
read-only session with read, grep, glob, Squad actions and reporting. Reuse
repairs older workers' permissions before a prompt. Only the owner arranges
independent review when required by the repository.

`agent(prompt, { target })` takes the target the agent tool's `session.create`
takes, parsed by the same `parseWorkTarget` (`../nodes/delegation.ts`):
`{ kind: 'node', node: '<id or name>' }`, `{ kind: 'auto' }`, or
`{ kind: 'local' }`, which is the default. The router
(`createWorkflowAgentRouter`) resolves it when the agent starts, through the
hub's port (`../nodes/workflow-agents.ts`): the folder is the machine's
project with the run folder's repository identity, and auto machine selection tries the same
candidates as `session.create` does, this computer included. The placement is
saved in the agent record as `node: { nodeId, name, directory }`, where
`directory` is the machine's directory key; every later call for that agent
(`followUp`, `attach`, `interrupt`, `readUsage`, `sessionGone`) is routed by
that key, and a local agent's calls never leave this server. An agent that
names `forkFrom` runs where the agent it forks ran, and refuses a `target`.
The run records whether auto machine selection chose the placement separately
from the machine key, so the agent's status can also report automatic placement
on this computer.

On the machine, `../node-self/workflow-agents.ts` runs the machine's own
`createWorkflowAgentSessions` with the hub as remote owner
(`metadata.openchamber.remoteOwner`, beside the run link). A start or a
follow-up answers as soon as the prompt is admitted, with the session id and
the idle record it follows; the machine then follows the turn by itself and
writes its outcome, the schema answer its own `openchamber_workflow_answer`
took and the usage included, as an outbox entry with
`recipient: { kind: 'workflow-agent', runId, agentKey }`. The entry id is a
hash of the hub and the turn key (`<sessionId>:<afterIdleId>`), so following a
turn again writes nothing new.

Before its first prompt, a machine agent or fork gets a note naming the
directory from its OpenCode session, with the machine's requested directory
as a fallback. Directory keys in the hub's run file are for routing.

The hub checkpoints the machine placement before dispatch. The prompt
request id derives from the saved run, run attempt, agent key and turn
number, so a schema correction resent after a hub restart carries the same
id and text. A lost admission response repeats the same request on that
machine, including when a response ends before the receipt can be read.
When the run stops while a start or follow-up is still being admitted, the
router sends `workflow-agent.cancel-admission` with that request id once;
the machine aborts the admission and interrupts the session it made.
A machine with Workflows off refuses new schema agents before
starting a session, since its OpenCode would not have the answer tool.

The hub's outbox reader hands such an entry to `receiveAgentTurn`, which saves
it in the agent record (`delivered`) and only then answers; a failed write
leaves the record as it was and the entry unacknowledged. A late redelivery of a previous turn cannot replace the
turn the run is awaiting. An agent attached again after a restart takes a
saved turn that matches its session and idle record. If that result arrived
before the start response, repeating the admission recovers the receipt it
needs to match. While it
waits, the router asks the machine to follow the turn again and collects the
outbox every minute, including machines with only workflow placements. The hub
leaves a declined entry in the outbox and retries it after recovering the
admission receipt. On reattach, a machine that confirms the session is gone,
or whose owner turned off this hub's agents, writes a failed turn under the
same outbox ID. An already saved result wins; a disconnected machine stays
pending.

Every machine agent starts with `requireSlot`. A machine with no free slot
answers `no_free_slot`; the router then tries the next Auto candidate, and
when none is free waits ten seconds and asks again, until the run stops.
Before falling back to this computer, the router clears the saved machine
placement so later calls still go to the local session.
The run's concurrency limit applies separately to each machine and to this
computer. A refused start releases its permit before waiting for a machine
slot, so a full machine cannot stall agents placed elsewhere.
A machine agent stays queued while it waits for a slot and charges the
run-wide start budget when the machine answers with its session; a local
agent charges it when it begins making its session.

Known residuals (double faults this code does not cover):

- Stop while the machine is unreachable or the hub restarts before the
  machine got `cancel-admission`: the cancellation is not retried, so an
  agent admitted in that window runs its turn to the end.
- A cancellation that reaches the machine before the start it cancels
  (reordered requests) does not prevent that start.
- A machine crash in the moment between OpenCode forking a session and the
  machine saving the fork's id leaves an unused fork; the retry forks again.
- Parallel machine agents check the run's start budget before placement, so
  near the cap they can pass it by the number admitted at once.

## Declared args

A saved workflow that needs input on each run declares it in `meta.args`: a
map of argument names (letters, digits, underscores, at most 20) to
`{ type, description?, required?, default?, enum?, items? }`, `type` one of
`string`, `text`, `number`, `integer`, `boolean`, `array` (`items` `string`,
`number` or `integer`). `parseWorkflowScript` refuses a declaration it cannot
draw as a form field, an `enum` or `items` on a type that has none, and a
default that does not fit its own type, so `workflow.check` and
`workflow.save` catch them. The saved list reports `args` and `phases`, and
the Workflows panel draws the form from them.

Every run of a script with `meta.args` goes through `applyWorkflowArgs`
before it is stored: a key the declaration does not name, a missing required
argument and a wrong type are refused with the argument's name, and each
missing argument gets its default, so the script reads the args the run
records. A run that carries a trigger (and a triggered run started again)
only gets the defaults beside `args.trigger`, since no person filled the
form.

## Run again

`rerun` starts a finished run (not running, waiting or awaiting approval)
again at once; the click is the approval, as with a saved workflow. The script
is the saved file as it is now when the run came from one (`savedName`, set
when a run is started by name or by a trigger; a run from an older server
counts as saved when a file of its name exists), else the run's own script, and
the same when the file is gone. Its args are the run's own unless the request
brings new ones, checked against the current declaration. The new run keeps
the old run's owner: the session it reported to, or no session for a run that
started on its own, in which case it is an ownerless run (`ownerless`), not a
triggered one, so it neither counts against `meta.concurrency` nor drains the
trigger's queue. It keeps `readOnly` from a webhook run, or takes it when the
policy forces read-only webhooks and the run came from one, and the args limit
of the run it copies.

## Triggers

A saved workflow can start itself. `meta.triggers` lists up to 10 of
`{ cron, timezone? }` (five fields; `timezone` an IANA zone, the server's when
absent) and `{ event, args? }`, `event` being `pr` (`args: { url }`) or an
extension wait source as `wait.list` names it (`<extension>/<wait>`, `args` as
its params say). `meta.concurrency` (1 to 10, default 1) caps the open runs
its triggers started.

- **Approval.** Nothing fires until the user turns the workflow's switch on in
  the Workflows panel on this machine. That stores the file's fingerprint in
  `<data-dir>/workflow-triggers.json` (owner-readable only), the model of
  project-scope loop files (`../scheduled-tasks`, *Local approval*). Every
  fire reads the file again and runs only that exact text when its
  fingerprint still matches; a changed file shows `approval: 'outdated'`,
  its triggers disarm, and the fire is recorded as skipped. Turning it on sends
  the fingerprint the panel listed; a file that changed since is refused (409),
  so the click never approves text the user did not see. The approval file is
  read from disk on every fire, again right before the run starts, and every
  write changes only its own fields there, so a switch turned off (also from
  another server on the same data folder) stops a fire still in flight and a
  fire's record never writes an old approval back. Neither the agent
  tool nor `workflow.save` can approve: an agent saves a workflow and tells the
  user to turn it on.
- **Arming.** A cron trigger is a timer to `computeNextRunAt`
  (`../scheduled-tasks/next-run.ts`); a time missed while the server was down
  is not caught up. The timer waits at most a minute and checks the wall clock
  again, as scheduled tasks do, because a Node timer stops counting while the
  machine sleeps and one long timer would fire late by the time asleep. An event trigger keeps one wait in `../extension-waits` or
  `../pr-watch` under a session id of its own, `wftrigger_<hash>`
  (`isWorkflowTriggerOwner`), hashed from the workflow, the trigger's index and
  the approved fingerprint, so a wait of an earlier version that outlives its
  stop wakes no trigger and is dropped. At startup a changed or missing file
  still has its approved fingerprint, so the server can reconstruct the old
  owner IDs and stop their persisted waits in both stores. A read error
  other than a missing file leaves those waits in place for the retry, and a
  wake that arrives meanwhile is held until the file can be read. It is held
  instead of refused because each refusal counts toward the wait's eight
  delivery attempts, which run out before the five-minute retry. The same holds
  for a workflow that is already running its triggers: a read error when a
  fire is admitted keeps the triggers armed, gives the event's claim back and
  holds the wake, and a queued event stays queued until the file is readable.
  A schedule time that meets the error is recorded as failed and not repeated.
  Those runtimes hand a wake for such an id to
  `routeWake` instead of posting it to a session; the trigger fires and starts
  the wait again a second later, since one wake ends a wait. When the
  service answers `complete`, the wait runtime tells the trigger only after
  saving the removal. The trigger re-arms the same approved owner without
  launching or queueing a run or changing its last fire. The next event can
  start a run even if the Workflows panel stays closed. A wait that cannot
  be started (an extension paused, a pull request already merged) shows its
  error on the trigger and is tried again every 5 minutes. A wake that ends
  without firing is a failed fire with the reason. The server arms approved
  triggers at start and when the panel lists the folder, and only receives
  wakes once that first arming is done. A file that cannot be read while
  arming is tried again every 5 minutes.
- **A fire.** One occurrence starts at most one run, also with two servers on
  one data folder: each fire first creates a claim file with `wx` in
  `<data-dir>/workflow-trigger-claims/`, kept for a day so a server that was
  paused cannot claim an old occurrence again. Fires of one workflow run one at a
  time. A fire is skipped while workflows are off in settings or while
  `meta.concurrency` runs of its triggers are open; a skip is not queued. A
  cron slot that falls during an OpenCode outage stays unclaimed, and the
  schedule continues at its next slot. The wait or PR watch keeps an event
  wake that the trigger cannot take during the outage.
- **Over the limit.** A cron fire is skipped with the reason. An event fire
  waits in the workflow's queue on disk (`queue` in the trigger file, so it
  survives a restart) and starts when a triggered run of that workflow ends
  (`onTriggeredRunEnded`), the server starts, or OpenCode reconnects. At most 5 wait; a sixth drops
  the oldest, with the reason on the last fire. Turning the switch off empties
  the queue, in turn with fires. Each waiting event carries the fingerprint
  that admitted it, so after the file changed and was allowed again it is
  dropped with a reason instead of running under the new text. Taking one
  claims it by its own id first and removes it by that id after, so two
  servers never start it twice and a crash in between does not lose it.
  A manual resume of a stopped triggered run is the user's act and does not
  count against `meta.concurrency`. A crash between the claim and the run's
  first save drops that one event: the claim is in, the run is not.
- **The run.** It starts at once (the switch is the approval) with
  `args: { trigger }`: `kind: 'cron'` with `cron`, `timezone`,
  `scheduledFor`, or `kind: 'event'` with `source`, `args` and the wake's
  metadata (`summary`, `outcome`, a pull request's `url` and `events`). The
  run carries `trigger: { key, index, kind }`, `origin: 'panel'` and
  `parentSessionId: null`: it belongs to no session, creates none, has no
  report message (its result and log are read in the Workflows panel) and
  sends no notification when it ends. Its agents start as plain sessions in
  the workflow's folder, linked to the run itself: `kind: 'workflow-agent'`,
  `parentID: <run id>`, `parentKind: 'run'`. `sessionParentId` then reads
  them as sub-sessions, while `sessionWalkParentId` (used where code walks up
  to a parent session: activity of children, permission auto-accept) stops
  there, so In work, assists and notifications treat them as
  they treat any workflow agent (a subtask's "ready" push follows
  `notifyOnSubtasks` the same way); the app leaves them out of the sidebar and
  opens them from the run in the Workflows panel: the project's default model,
  variant and agent from OpenChamber settings (`resolveSessionDefaults`, the
  same choice a new session in that folder gets; an Auto default leaves the
  model to OpenCode, since Auto routing needs a session OpenChamber sends
  through), OpenCode's permission rules
  for the folder, and `agent()`'s own `model` or `agent` when given. Its
  `ask()` reaches no session's pending pages. The question goes to the push
  pipeline as a page of the pseudo session `workflow-run:<run id>`
  (`services.ts`; the notifications runtime treats that prefix like a
  location-scoped form, with no session behind it), so each run has its own
  debounce and tag and it is pushed like a panel-started run's question, and its link is `/?workflowRun=<id>&workflowDir=<folder>`
  (`buildQuestionDeepLinkUrl`), which opens the Workflows panel on the run; on
  a phone, the Workflows tab of the right drawer. A notification the open app shows itself carries `workflowRunId` with
  the folder: a browser tab's click follows the same link. The desktop app's
  notifications (in-app, macOS helper, detached service) carry
  `openchamber://workflow-run/<id>?dir=&host=`; the main process holds that
  target until the main window takes it (`notification-workflow-run.mjs`),
  so a missing or reloading window still opens it, and a run of another host
  opens in that host's window. A native phone push carries the same link
  sealed and opens the Workflows tab of the right drawer. The run's questions also travel on its `openchamber:workflow-run` events, and the app lists them in Needs you
  (*Overview*) as a row of the run that opens the Workflows panel on it. A
  phone shows no such row; its push and the drawer's Workflows tab reach the
  question.

## Webhooks

A saved workflow with `{ webhook, events?, readOnly?, deliveryHeader? }` in
`meta.triggers` (at most one) is started by an HTTP request from an outside
service. `webhook` is `github`, `gitlab`, `linear`, `sentry`, `stripe`,
`standard` (Standard Webhooks) or `generic`; `events` lists event names or
`event.action` as the service names them; `deliveryHeader` names the
delivery-id header of a `generic` sender.

- **Address and secret.** Turning the workflow on in the Workflows panel gives
  it, once, a 128-bit address id and, for GitHub and GitLab, a secret
  OpenChamber makes. Linear, Sentry, Stripe and Standard Webhooks make their own
  secret, which the user pastes into the panel; until then every delivery is
  refused. Both live in `<data-dir>/workflow-webhooks.json` (owner-readable
  only), never in the workflow file, the run's args or its log. The address
  stays when the file changes or the switch goes off, so nothing is pasted
  again. "New address and secret" replaces both at once and points a webhook
  this machine registered on GitHub at them.
- **Two ways in.** The relay mailbox: `<relay>/h/<serverId>/<id>`, where the
  relay encrypts each event to this machine's relay encryption key on arrival
  and keeps it until this server collects it (the relay's `src/hooks/`). The
  server syncs its hooks (each with whether it accepts now), collects and
  acknowledges once a minute while it has a webhook, at start, when the
  relay nudges its live control socket (`hook-event`), and, on a signed-in
  machine that keeps its relay closed while idle, when the account channel
  says the mailbox holds an event (`{ t: 'hook' }`, `../openchamber-account`). Directly:
  `POST /api/hooks/<id>` on this server, for a tunnel or a public address. That
  route is outside UI and tunnel auth (`isRouteGatedApiRequest`); the id and the
  service's signature are its authentication.
- **A delivery** is checked in this order: enterprise policy (403
  `enterprise_mode`), the address (404), 1 MB (413), 60 a minute per webhook
  (429), the approved file (503 when off or changed, nothing queued), the
  signature and, where the service signs a timestamp, 5 minutes of skew
  against when the event arrived (the relay's receipt time for a mailbox event,
  so a machine that slept still takes it) (401),
  GitHub's `ping` (200, no run), the delivery id seen in the last 7 days (200,
  dropped), `events` (202, no run). Then the body goes to a file of its own
  (`workflow-webhook-events/`) and the trigger fires: a run (202 once its first
  save is on disk), the queue (202 once the queued event is on disk), or 429
  when 20 webhook events already wait. A delivery id, and for a mailbox event
  the relay's event id, is recorded only after the run or the queue took it,
  so a refused one can be delivered again and an event the relay offers again
  after a lost acknowledgement runs once. The fire carries the approval the
  signature was checked under and is refused (503) when another approval took
  its place meanwhile. A queued webhook event is dropped, not started, when
  enterprise policy stops allowing webhooks before its slot frees.
  Deliveries of one webhook are taken one at a time.
- **Over the relay** the answer the service saw was the relay's 202; the
  outcome is in the panel's log. An event the queue cannot take, or one that
  failed, stays on the relay for the next collect; a collect asks for at most
  as many events as the queue has room for. Events older than 48 hours are
  dropped by the relay, which also never hands one out past that age, and
  their count appears in the log. A relay that answers
  404 to the sync has no mailbox (an older self-hosted relay): the panel then
  shows no relay address and says events can only come straight to this
  server. The panel shows a relay address only once a sync with that relay
  listed that webhook. Replacing the address runs under the webhook's delivery
  lock, so a delivery checked under the old secret cannot start after it, and
  waits for the relay to take the new address before pointing a registered
  GitHub webhook at it. A queued event whose run cannot be saved stays queued
  for the next try, and failing to record a delivery as seen does not fail the
  delivery.
- **The run** gets `args.trigger = { kind: 'webhook', provider, event, action,
  deliveryId, receivedAt, via, headers, body }`: the body parsed as JSON when it
  is (a form delivery's `payload` field, as GitHub sends with its form content
  type, counts as the body), else text; headers without any whose name says signature, token, secret,
  authorization, cookie, api key or password. Its args may be up to 3 000 000
  characters as JSON (a script's own call keeps 50 000).
- **Reply.** `reply(text)` (1 to 60 000 characters, trimmed, checked in the
  sandbox like `ask()`'s question) posts the text as a comment where the event
  came from and resolves to `{ url }` (`webhooks/reply.ts`). GitHub: the
  issue or pull request of the body (`repository.full_name`, `issue.number`
  or `pull_request.number`, the host from `repository.html_url`, so GitHub
  Enterprise works), posted with the machine's connected account for that
  host. Linear: `data.issueId` of a `Comment` event, `data.id` of an `Issue`
  event, posted with the connection of the body's `organizationId`. It works
  only in a run a trigger started (`fromTrigger`, which no `workflow.run` can
  set, so made-up `args.trigger` aims nowhere) whose `args.trigger` is a
  `github` or `linear` webhook; anything else, an event with no issue, a
  missing connection, a failed post and forced read-only reject in the script,
  and the script may catch them. Forced read-only refuses it because the
  agents of such a run read whatever the event pointed at and a public comment
  would carry it out; a trigger's own `readOnly: true` still allows replies,
  since the user chose it. The log names the comment's url, never the text.
  A posted reply is recorded as a completed step named `reply`, keyed by its
  text and occurrence, and saved at once: a run resumed from its saved state
  gets the url from psychoscript's durable call, and a replayed script or a
  later attempt (through the carried steps) finds the step and returns its url
  without posting. A refused or failed reply is not recorded, so a later
  attempt tries again. A reply in flight keeps the run from parking. A process
  that dies after the service took the comment and before the step is saved
  posts it again on the next attempt.
- **Own replies.** A reply is a comment by the machine's own account, so a
  workflow on comment events would hear its reply and answer it again, without
  end. A GitHub reply ends with an HTML comment marker GitHub does not show,
  and the machine remembers each reply's url for an hour (Linear's markdown is
  not known to hide a marker); a delivery about such a comment is `filtered`
  and starts nothing (`webhooks/own-replies.ts`).
- **Read-only agents.** `readOnly: true` stores `readOnly` on the run, and
  every agent it starts, fork or fresh, is created with the session rules
  `* deny`, then `read`, `grep`, `glob` (and the answer tool when asked for a
  schema) allowed. Session rules come after the agent's own and the last match
  wins, so neither the agent's config nor OpenCode's lets it edit, run a shell,
  fetch or call an MCP tool; OpenCode does not even offer the denied tools.
  After the allows come the agent's own rules for any action pattern that
  matches `read`, `grep` or `glob`, in their order and narrowed to those
  three, with `ask` turned into `deny` since nobody answers a question in a
  triggered run: the default agents' `*.env` question stays closed and their
  `*.env.example` exception stays open (`readOnlyAgentRules`). A session
  created without an agent takes the rules of the agent OpenCode lists first,
  its default (`default_agent`, else `build`). Reading them failing fails the
  agent before its prompt.
- **Forced read-only.** With `workflows.webhooksReadOnly: true` in the policy
  file (or a broken policy), every webhook start is read-only whatever the
  trigger says, checked when the run starts and when a webhook run resumes or
  runs again, and the panel shows the webhook as read-only. A copy of a copy
  keeps only what the copy stored.
- **Register on GitHub** creates (or updates) a repository webhook through the
  connected GitHub account's token (`repo` covers repository webhooks) for the
  folder's `origin`, with the relay address, the secret, `content_type: json`
  and the event names of `events` (`*` without them).
- **Enterprise mode.** Off unless the policy file sets `allowWebhooks: true`
  (`OPENCHAMBER_ALLOW_WEBHOOKS=1` where the environment turns the mode on); a
  broken policy allows nothing. The refusal is in `accept` (both ways in) and
  in the relay base (no mailbox calls), and the mailbox further needs the
  pinned relay.

## Invariants

- No run starts for the first time without the user's approval: their click
  through the route, the workflow's trigger switch for a triggered run, or `agentWorkflowAutoApprove` (or, for a lead's run,
  `agentWorkflowAutoApproveLeads`), which the server reads from the settings
  file under the administrator's policy and the proposing session's metadata on every `workflow.run`. The agent tool has no approve
  action and no input that skips approval, so no client can start a run
  without one of the two. `workflow.resume` restarts a
  `failed` or `stopped` run without asking again: it is the plan the user
  already approved, the same script and args, and the agent limit below still
  counts the agents of every attempt.
- An agent of a running workflow cannot propose another workflow: one level of
  fan-out only.
- A machine agent's turn is saved in the run file before its outbox entry is
  acknowledged, and a turn already saved is never saved again; an agent
  attached again after a restart takes the saved turn when it is the one it
  waits for.
- Every call for an agent goes where its record says it runs: the directory
  key in `node` for a machine agent, the run's directory otherwise.
- A run starts at most `MAX_AGENTS_PER_RUN` agents across all its attempts
  (`agentsStarted`; replayed answers do not count); further `agent()` calls
  resolve to null, show as failed and leave a log line. At most `MAX_CONCURRENT_AGENTS` work at once.
- `agent()` resolves to the answer text, the parsed JSON when a schema was
  given, or null when the agent failed, was stopped, or gave no answer matching
  the schema in three tries. A prompt that is not a non-empty string rejects
  in the script, a bug in the script itself; invalid `id`/`forkFrom`
  references fail the run.
- `id` uniquely names a call within its run; `forkFrom` names a successfully
  completed call of the same run. Both are non-empty strings of at most 120
  characters: a malformed name, a duplicate `id`, or a `forkFrom` that names
  an unknown, unfinished or failed call rejects the host call and fails the
  run before any prompt goes out, inside `parallel()` too. The sandbox checks
  the name's type before the options cross to the host as JSON, where a
  function would vanish and a BigInt would drop every option. The names live
  only in the running script: an agent record stores neither, and a resume
  learns them again as the script replays.
- A fork goes through OpenCode's native `session.fork`, so the new session
  starts from the source's history. The server then writes the same
  `workflowAgentMetadata` link onto the fork as on a fresh agent — pointing at
  the run's proposing session, not the source — sets the source's permission
  rules with `openchamber_workflow_answer` re-scoped to this call (allowed
  when it asks for a schema, denied otherwise, since a copied allow would let
  a branch answer a schema it was never asked). The fork inherits the
  source's agent and model; the server switches either only when the call
  names a different one or the fork came back without it, since a switch to
  the same value still writes a switch record. The source must read and
  parse before the fork is made: an unreadable or unrecognized source fails
  the call with no fork and no prompt, and a run stopped during the read
  never forks. Everything after that — answers, schema follow-ups, stop,
  resume — works as for a fresh agent.
- `parallel(tasks)` starts every task at once (the agent slots do the
  queueing) and waits for all of them, takes at most 4096, and turns a task
  that throws into null with a log line. `pipeline(items, ...stages)` runs each
  item through the stages on its own, each stage called as
  `(previous, item, index)`, with no wait between stages; a stage that throws
  or gives null (a failed agent) ends that item as null and the others go on.
- An agent with a phase moves `currentPhase` there when it starts, and a phase
  not in `meta.phases` joins `phases`, so a pipeline that files agents under
  phases shows its progress like a script that calls `phase()`.
- The agent limit counts agents when they start (after their slot), so calls
  still queued when a run stopped do not use up the limit for its resume.
- An answer the answer tool accepted stands even if the agent's turn then
  ends in an error; only a stop of the run discards it.
- An agent's phase is the `phase` option of its `agent()` call, else the last
  `phase()`: inside parallel branches the global one may belong to another
  branch. The phase is presentation only and not part of the replay key.
- A schema answer is the last value `openchamber_workflow_answer` accepted
  during the agent's turn; only without one is the final text parsed, with up
  to two follow-ups asking for the tool or bare JSON. The tool answers only the
  session of an agent whose call asked for a schema, and only while that call
  runs.
- The schema check covers `type`, `properties`, `required`,
  `additionalProperties: false`, `items` and `enum`; other keywords pass
  unchecked (`json-schema.ts`).
- A script is at most 100 000 characters and its `args` at most 50 000 as JSON;
  a run without `args` reads `{}`.
- A report is minted with its message id before the first delivery attempt
  and saved, so an idempotent retry receives HTTP 200 from OpenCode without
  delivering twice; HTTP 409 reconciles once on the same id and persists at most
  one fresh id on a confirmed conflict (`../opencode/synthetic-conflict.ts`).
- `save()` captures an isolated snapshot at call time and rejects its own caller
  on failure. Later queued writes still run in order. A failed first write never
  publishes a run; a failed replacement retains the previous working object.
  `get()` and `list()` return mutable working references, including unsaved
  changes. Only a successful save establishes the snapshot read after restart.
- Approval and resume reserve the run before awaiting their checkpoint, so
  overlapping admissions start one execution. A failed checkpoint rejects before
  starting the worker and restores the prior fields, logs and shared references.
  A saved-workflow start uses the same checkpoint; failure leaves its proposed
  run waiting and retains any new, empty parent session.
- An agent-start checkpoint precedes child creation. The child-ID checkpoint
  precedes its first prompt. Failure sends no prompt and leaves any already-created
  empty child available. A failure before child creation refunds its agent count;
  existing interruption accounting stays unchanged. Agent checkpoint failures resolve `agent()` to null;
  final-save failures cannot replace an answer with a rejected promise.
- A terminal state and its report ID must commit before delivery, including
  `deliverPending()`. If the worker ended but the terminal save fails, its ended
  working state stays visible, its report is withheld, and the execution releases
  resources. The same undelivered report stays in memory to protect the last
  durable snapshot from retention. Existing logs and server warnings expose the
  failure. Restart reads
  the last successful disk snapshot and never reruns agents automatically.
- A failed delivered-marker save retains the delivered flag and the same report
  ID in memory. Restart reconciles that ID through OpenCode's idempotent 200 response; it
  neither rolls back the posted report nor reruns its agents. Recovery failure of
  one stale run withholds that report without blocking other runs.
- A run that was `running` when the server stopped continues on the next
  start once the OpenCode event hub connects, without a new attempt, and
  starts no agent its records show as completed or still at work. A version 1
  run (made by the vm engine) is marked `stopped` with "OpenChamber
  restarted…" instead, its report goes out once the hub connects
  (`deliverPending`), and `resume` refuses it: run the workflow again. The run records the server
  process that runs it (`ownerPid`, optional `ownerStartedAt`); a start in
  another process leaves the run alone while its PID is alive and its process
  start identity matches. A reused PID with a different identity is recovered
  as stopped. Every skipped run is logged in the server console, without
  writing to the other owner's run file.
- A run is in the runtime's `active` map from admission until its worker ends
  and its terminal checkpoint settles, including failure. A stop before the worker
  exists is honoured once it does. The report goes out after the run left `active`, so a
  slow delivery never holds a finished run as running.
- Only a `failed` or `stopped` run resumes. Completed answers, steps and
  answered questions an attempt did not ask for again stay on the run for the
  next attempt. While an attempt runs they wait in `carried`, on the run
  file, so an attempt the server continues after a restart still reuses them.
- A `waiting` run holds no worker and is not in `active`, so `hasLiveRun()`
  is false and a desktop update is not held; its questions do not hold one
  either (`desktop-update-idle.ts` skips pages whose id starts with
  `workflow:`). Stopping it settles it at once and interrupts nothing that is
  not running.
- An answer is saved before it wakes the run, with `wakePending` on a parked
  run until an admission commits, so a crash or a failed wake in between
  continues the run on the next start. An answer that arrives while the run is
  parking, or an agent the program started in that window, wakes it again as
  soon as it has parked. A stop of a parked run closes its questions before
  its first await, so an answer cannot wake what is being stopped.
- A park aborts the agents' polling with the reason `workflow-parked`, which
  never interrupts their turns; their records stay as they are. A schema answer
  an agent handed over is saved on its record (`submitted`), so an agent
  attached to again after a restart keeps it.
- A new attempt runs on the current engine and is written as version 2, a
  version 1 proposal approved after an update included.
- Open questions are shown again whenever the OpenCode event hub connects,
  because a restart of OpenCode alone empties the pending pages.
- A question shown again after a restart goes back into Needs you without a
  new push.
- `step(fn)` runs plain synchronous code: `agent()`, `ask()`, `step()` and
  `phase()` throw inside it, and a value that is a promise fails the step.
  Its result is JSON. A completed step of this or an earlier attempt returns
  its stored result without running `fn`; a failed step runs again.
- `Math.random()`, `Date.now()`, `crypto.randomUUID()` and
  `crypto.getRandomValues()` throw outside a step. psychoscript has no way to
  guard `new Date()`; a script that builds a prompt from it asks for a new
  agent on replay instead of reusing the old answer.
- A prompt is never sent once the run stopped; one in flight when it stopped
  interrupts the turn it started.
- The tool is never behind Code Mode: the chat draws the run's card from the
  tool's own call, which an `execute` script would hide.
- The run files are owner-readable only; a file that does not parse is moved
  aside and the rest load. Each workflow keeps at most 500 finished runs: a
  saved workflow's runs count by `savedName`, and each unsaved script's runs
  by its own name. When a save pushes a workflow past that, its oldest finished
  runs are dropped, by end time; another workflow's runs, a running, waiting or
  awaiting run, the one just saved, and one whose report has not gone out are
  never dropped. Retention uses the same removal event as explicit deletion,
  with the pruned run's parent session so its live list updates.
- An agent waits for its session's idle event and falls back to a poll when an
  event is missed, such as across a reconnect of the event hub. An unknown
  status is never taken as the turn being over. Every squad worker waits for
  running background jobs (`../pools/DOCUMENTATION.md`), even after reporting.
  The worker's own machine follows `waitingOn` or the jobs seen at idle.
  If a job ends without a new turn, it gives the worker one check-in after
  30 seconds. The job snapshot and message ID use the idle record of the
  turn that submitted `waiting`. A reconnect retries the same check-in.
  A later turn without a report cannot renew it. Once the jobs end, that
  turn goes to the squad as a missing result. A failed job read leaves
  the wait undecided.
  A wait without a run id reads `poolId` from the
  session's metadata.
- An agent whose parent session cannot be read does not start, so it never runs
  on permission rules looser than the parent's. Its allow rules are appended
  after the parent's rules, so they win.
- Interrupting an agent that is already gone is logged and ignored: the run is
  being stopped either way.
- A schema with a `required` key that `additionalProperties: false` rules out
  fails before an agent runs.
- A PID whose liveness check answers `EPERM` is alive: the process exists and
  belongs to another user.
- A run the user deleted stays deleted. A report delivery or an agent still
  settling holds its object, and a later save must not write its file back.
  Deleting also cancels the run's throttled broadcast, which would otherwise
  put the run back on screen.
- Report delivery re-checks the report object at every attempt. A resume that
  replaced the report is never delivered or marked by an older attempt. HTTP 404
  marks the report delivered; HTTP 409 reconciles once and rotates at most one
  fresh id before failing into normal retries when unresolved.
- An agent's session id is saved and announced immediately, before the agent
  works: the chat leaves workflow agents out of its subagent rows by that id,
  and a restart needs it to attach to the agent. The idle record before each
  prompt (`afterIdleId`) is saved before the prompt goes out; an agent without
  it after a restart runs again in a new session. A stop that arrives during
  that save creates no session.
- A stop of the run ends every agent at once, so only an agent's own end leaves
  a log line.
- A worker that cannot start fails the run; the run never stays running.
- A run stores only the agent options the script gave, because the replay key
  hashes that object. JSON drops undefined fields, so an absent `args`, model
  or schema reads as absent rather than null.
- A submitted answer is checked as JSON text first and as it came last, so
  `"42"` still answers a schema that wants a string.
- A light run keeps one character past the preview limit, so `truncate` adds
  its ellipsis exactly when the full text would have.
- Older run files can lack `agentsStarted` and the owner fields; the schema
  accepts them and a missing agent count reads as 0. A version 1 file loads
  with empty `steps` and `questions` and keeps version 1 when saved again;
  new runs are version 2. A file is never upgraded in place.
- Pruning runs after a committed save. If a run file cannot be removed, the
  run stays listed and the failure is logged without failing the save.
- A settled run read through `get()` is held whole until the next save makes it
  light again, so a resume, a delete and retention see the same working object.
  Concurrent first reads share one read, and the full record is published only
  over the light form it was read for.
- A deletion removes the run again after its file is gone, because a queued
  save may have republished it meanwhile.
- Delivering pending reports waits for recovery to finish, so the reports of
  runs it just marked go too. It can be called again while it runs.
- Messages the worker queued before the run ended belong to no run and are
  dropped.
- `args` can arrive as a JSON string because a tool call argument may be
  stringified, so a string that looks like an object or array is parsed.

## Decisions

### Why a machine agent's turn comes back through the outbox and not the start call

A turn runs for minutes to hours, and the hub or the machine may restart in
between. An open control call would tie the answer to one connection; the
outbox outlives both processes, and a turn keyed by session and idle record
is written and stored once however often it is followed again. The rejected
alternative, a long-polling `workflow-agent.wait`, loses the answer when the
hub restarts while the machine finishes.

### Why a machine agent uses the machine's default model and not the hub's

A local agent of a run without a model inherits the project's or the
proposing session's model. That model may not exist on the machine, so the
hub sends only a model the script names, and the machine picks its own
default otherwise.

### Why args are declared in meta and checked on the server

The panel needs to know what to ask before a run, and an agent calling
`workflow.run` by name needs the same check, so the declaration lives in the
script and the server applies it to every run. The form only shapes input; a
client that skips it still gets refused with the argument's name. JSON Schema
was the alternative: it describes more than a form can draw, and the
declaration needs only flat fields.

### Why retention is per workflow

A single cap over all runs let a busy workflow (a webhook on every pull
request) push a rarely run one out of history entirely. Counting per workflow
keeps every workflow's recent history, and 500 finished runs of one workflow
is far past what the panel's history shows at once. Light runs cost about 50 KB
of the server's heap each.

### Why Run again reads the current file

A saved workflow is edited in place, and a run of the old text is rarely what
the user wants after a fix. The run keeps its own script for its Script view,
and the panel says before the click whether the file changed since.

### Why the mailbox and not a tunnel by default

A laptop behind NAT has no address an outside service can reach, and a
tunnel needs to be on, publishes the whole app behind a password, and a quick
tunnel's address changes on every start, which breaks the webhook. The mailbox
needs nothing turned on and holds events while the lid is shut. TLS ends at the
relay, so the relay process and Cloudflare see a body in transit; the relay
encrypts it to this machine's key before it is stored and never logs it.
Avoiding even that would need TLS passed through to an online machine, which
loses the mailbox. The direct route stays for tunnels and public servers.

### Why the host checks the signature and not the relay

The relay would need every service's secret, and a stolen relay store would
then forge deliveries. The relay only enforces size, rate and the address; the
host checks the signature after it opens the event.

### Why a stale approval answers 503 instead of queueing

The approval covers one text of the file. Queueing an event under a text the
user has not seen would run it the moment they approve, possibly days later, on
a body they never looked at.

### Why read-only is permission rules and not a prompt

A prompt is text the event's sender can argue with. Session rules are enforced
by OpenCode on every tool call, and fully denied tools are not offered at all.

### What triggers do not cover yet

- One wake ends a wait, so an event trigger starts a new one after each fire.
  A pull request change in the second before that, or one the new watch reads
  as its baseline, starts no run; a merge right after a fired check makes the
  new watch fail as "already merged".
- Two servers on one data folder share the approvals and the claim per
  occurrence, but each keeps its own event waits and counts open runs from its
  own memory: an event can start a run on each, and `meta.concurrency` is
  counted per server.

### Why a trigger arms its own timer and not a scheduled task

A trigger reuses the scheduled tasks' schedule format and `computeNextRunAt`,
and arms a timer per trigger here. Making each cron trigger a scheduled task
would put workflows into the Scheduled tasks dialog, into project config and
through a dispatch path built around a prompt in a session, and would still
need the event triggers here. The one thing that runtime adds, one run per
occurrence across two servers, is the claim file.

### Why a cron fire over the limit is skipped and an event fire waits

The next schedule tick comes anyway, and a backlog of ticks would run back to
back after a slow run. An event (a merged pull request, a failed check) does
not come again, so it waits. The queue keeps the 5 newest: an event that
waited longest is the most likely to describe a state that has moved on.

### Why stored values retain their schema-inferred types

`WorkflowRun` and `WorkflowAgent` come from the store's Zod schemas. Their
`args`, `schema` and `result` fields remain unchecked values. Reading a run
does not establish a JSON Schema contract for its result, and saving preserves
the existing mutable-reference and snapshot behavior without adding validation.
`WorkflowRunStore.version` retains the literal file version accepted by that
schema.

### Why runtime contracts keep unchecked fields

`contracts.ts` names the runtime's injected services and execution state.
Its schema view exposes only an unchecked `type` field; accepting a plain
object does not validate JSON Schema keywords or the eventual answer.
Agent options, submitted answers, arguments and stored results retain their
producer's checked types until the existing checks narrow them.

String arguments keep native string coercion before the JSON-looking test and
JSON parsing, including boxed strings. Refunding an agent uses numeric
conversion, preserving subtraction's behavior if the optional count is absent.
Rollback removes newly added own fields from the store's mutable plain objects.

### Why script text uses a structural contract

The shared `isString` check accepts boxed strings as well as primitive strings.
`WorkflowText` describes the text operations the parser uses, so typing the
parser preserves that acceptance rule.

### Why the worker message types follow the embedded producer

The worker source stays JavaScript inside its evaluated string. `WorkerMessage`
describes only messages that source emits to its private parent port. Agent
options and results remain unchecked, while prompts, phase titles and log lines
follow the worker's existing checks and string conversions. Checks inside the
embedded source remain necessary because the interpreter erases types without checking them.

### Why scripts try JavaScript first

Saved workflows keep the same `.js` path, name and approval fingerprint. JavaScript
parses first so a valid expression keeps its meaning even if TypeScript could read
it as a type argument. When JavaScript parsing fails, the parser and worker both
use erasable TypeScript. The submitted text stays intact for approval and reports.

Before saving or proposing a run, the compiler checks free names against the
interpreter built-ins, `args` and the globals of the workflow prelude. The check
does not run the script. Previously admitted runs can still resume without this
check. Error locations account for the replaced metadata and the worker wrapper
so the agent and the Result panel see the same line from the submitted script.

`Host.observe` logs elapsed milliseconds for `agent`, `ask`, `reply` and `nextJob`
in the Script panel. The durable call saves its start time, so waiting for a
person counts even across a restart. A suspend produces no timing until the call
ends. Only the operation, call number and optional agent id or label go into
the timing entry. Prompts, replies and answers stay out.

### Why the workflow client accepts an explicitly undefined variant

`agent-session.ts` passes the schema-inferred parent model directly to
`@opencode/client`. The schema permits `variant: undefined`. The SDK's
`SessionCreateInput.model.variant` declaration excludes explicit undefined,
but its implementation passes the model into `JSON.stringify`, which omits
that property without validating or transforming the model first.
`opencode-client.d.ts` declares that dependency boundary locally and keeps the
SDK's remaining request fields and response types. A mutable mapped type
permits the existing incremental request construction without changing the
SDK's readonly contract elsewhere. The parent model is never rewritten to
satisfy the declaration.

### Why schema keys still use native coercion

Entries in `type` and `required` are unchecked. `Object.fromEntries` supplies
native property-key coercion for entries that are not already keys. Type
lookups still see inherited members and bind the dictionary as the receiver.
A missing entry does not match; a non-callable entry such as `__proto__`
still throws a `TypeError`.

`../opencode/session-activity.d.ts` supplies the activity probe's optional
signal and leaves active-status values unchecked. `agent-session.ts` keeps its
existing omitted-signal call.

### Why route inputs retain their parsed optional fields

`routes.ts` uses the application contract from `../shared/http-contracts.js`
and the runtime's inferred methods. Required path parameters follow the matched
Express paths; body and query fields pass through the existing Zod schemas.
The action guard keeps the existing set-membership check before indexing the
runtime. `startSaved` accepts explicit undefined for `scriptDirectory` and
`sessionId`, because its route schema permits those values and passes them
through unchanged.

### Why working references and call-time snapshots have separate contracts

Execution closures, replay and report cancellation share run and report object
identity. Keeping those working objects preserves their coordination, while each
queued write owns a separate immutable snapshot. Admission replaces only the
fields it changes and copies logs before appending, so rollback preserves nested
history and references without keeping a second standing copy of every run.

### Why terminal-save failure keeps the ended working state

The worker has ended, so restoring `running` would claim activity with no worker.
The ended state remains visible with a diagnostic and a withheld report. Newly minted
reports are ineligible during their checkpoint as well as after failure; reading
working objects from the store cannot establish permission to deliver them.
The failed report object stays undelivered in memory because removing it would
make the ended run eligible for pruning and delete its last durable snapshot.

### Why recovery compares process start identity

A PID can be reused after a crash or reboot. `ownerStartedAt` identifies the
process instance using Linux boot ID and process start ticks, macOS `ps`
start time in UTC with a fixed locale, or Windows UTC process start ticks
through PowerShell. The macOS timestamp has one-second resolution. Probes
have a 5-second command timeout and do not require a server heartbeat.

The store remains version 1 and accepts records with only `ownerPid`, or no
owner fields. Legacy PID-only records keep their liveness check. When process
metadata is unavailable, recovery preserves a live PID's run and logs the
unverified identity; a dead PID is still recovered. This conservative fallback
can leave a legacy or unverifiable reused PID marked running, but avoids
stopping another server's live work. A record owned by the current PID on
startup is recovered because this runtime has no worker for it.

### Why the server runs the script and not OpenCode's Code Mode

Code Mode runs a script inside the agent's own tool call, so the agent's turn
stays busy for the whole run, and OpenCode's subagent tool is not callable
from Code Mode (`codemode: false`). Running here, the tool call answers at
once, the run survives the agent's turn, and the report arrives the way a
dispatched session's result does.

### Why psychoscript, in a worker evaluated from a string

psychoscript can stop a program where it waits, save it to bytes and continue
it later in another process, which a vm context cannot; that is what lets a
run wait days for an answer and survive a restart. It also gives the script
no ambient access at all: only the host functions passed in. It slices its
own work, so even in-process a loop would not freeze the server, but the
worker stays: it caps the heap and can be terminated whatever the script
does. The worker source is a string (`eval: true`) and imports psychoscript by
the absolute URL the server resolves, so it runs the same from the source
tree under Bun, from `node_modules` under Node, and from inside the desktop
app's asar archive, where a worker file path would not load (checked in
Electron 45's main process with the package inside an asar). `parallel()`,
`pipeline()` and `step()` are written in the script's own language, so the
promises and arrays they return belong to the script.

psychoscript reads `Float16Array` while it sets up. Node 22 has it only behind
`--js-float16array`, so the sandbox turns that flag on before it starts a
worker. This is the same gap as in the bundled OpenCode server
(`../opencode/DOCUMENTATION.md`), but a worker refuses V8 flags in `execArgv`,
so the flag has to be set on the server process.

No psychoscript `timeoutMs` is set: it counts wall-clock time, waits on host
calls included, so a run of long agents would time out while it does nothing.
A runaway loop is stopped as before, by the user's stop.

### Why desktop sleep follows the interpreter and its local work

An admitted workflow can work before, between, and after its agent sessions. The desktop feed follows the live engine through admission and cleanup and uses the pinned psychoscript driver's `parking.onPark` hook to distinguish an interpreter with runnable code from one waiting on its host calls. The worker reports runnable again when a call's reply reaches it. A dependency update needs to preserve this signal; a host call can be pending while a parallel branch is still executing code.

When the interpreter is waiting, the host's call state decides whether the run can still advance here. Local admission, runnable local turns, and result handling count. A local turn with a pending permission, form, or page does not count on its own. Questions and machine-agent results contribute only once they can be handled here. A stored run state never keeps the computer awake. A trigger starts contributing when the engine admits its run.

### Why a run parks only while it waits on the user

Parking on every wait would end and restart the worker each time an agent
finishes. While agents work the run needs its worker anyway, and the user
is not part of the wait. A run that waits on questions alone has nothing to
do until a person answers, possibly days later, so it gives its memory and
its place in `active` back. A shutdown is the other park, so a restart picks
up where the run was.

### Why the saved state is a cache and the run file the source of truth

The saved state belongs to one psychoscript build and one set of host
functions: after an update it fails with `SnapshotError`. Every agent answer,
step result and answer to a question is on the run file, so the sandbox then
replays the script from the top and gets each of them back by its key, and a
crash that left no state replays the same way. The state is deleted when a
run resumes from it, so a crash after that replays rather than continuing
from an older point.

### Why agents are linked by metadata and not OpenCode's `parentID`

OpenCode 2.3 reports every busy period of a child session into its parent as a
`<background-result kind="subagent">` message and wakes the parent for a model turn, with no opt-out
(`subagent.notify` was removed in #63413). As OpenCode children, a run of 60
agents woke the proposing session 60 times, each for an empty "completed
without a text response" notice, while the run already reports once at its
end. So an agent has no OpenCode `parentID`, and OpenChamber reads the
metadata link as its parent everywhere it asks "is this a subsession, and of
what": `sessionParentId` in `../session-lineage.js` on the server (auto-accept
inheritance, notifications, In work, assists, the agent tool's session list,
search) and the projection in the UI (`packages/ui/src/lib/sessionWorkflowMetadata.ts`),
so they nest, archive and roll up cost as before. `hasWorkingChildren` in
`../opencode/session-activity.js` counts a running agent, and a running
subagent of an idle one, for its parent, so a goal audit or a turn-end
notification still waits for the run. A send that restores an archived
session finds its archived agents by the same link
(`../openchamber-sessions/routes.js`). A forked agent carries the same link,
so it nests, cascades and notifies like a fresh agent, and a session the
user forks by hand from a workflow agent copies its metadata and nests
under the same proposer, as a hand fork of any workflow agent does; agents
of a deleted or pruned run stay linked to their proposer like any other
sessions. Usage statistics are OpenCode's own
aggregate, which classifies sessions by `parentID` alone, so there an agent
counts as a top-level session and its prompts as user prompts. An agent
lives at the proposing session's directory: there is no isolated copy per
agent yet, and a script that edits files gives each agent files of its own.

### Why replay keys on what the call asked and not on its position

`resume`, a restart without saved state and a saved state from another build
all run the script again from the top. Each `agent()` call is keyed by a hash
of its prompt and options as the script wrote them plus how many identical
calls came before it; `ask()` by its question and choices, `step()` by its
name, counted the same way. The script counts the occurrences itself, in the
prelude, so the count is part of the saved state and a resumed program and a
replayed one give a call the same key. psychoscript's own call key
(`<runId>:<callId>`) was weighed and dropped: call ids follow program order,
and in a `pipeline()` that order follows which agent finished first, so a
replay or a new attempt would give a finished agent's answer to another call
and fail runs that did nothing wrong. Content keys are what the replay
already used. Their limit is the same as before: identical calls in parallel
branches (the same question in every pipeline item) are matched in the order
they are made, so a replay that reaches them in another order can swap their
answers. Such calls name what they are about, the item in the question.

A fork call's key includes the source session id, so a source that ran again
in a later attempt cannot hand its older branch's session to a new fork call.
A named call whose saved session OpenCode reports as not found runs again
instead of replaying, because every fork of it would fail on each resume; a
read that fails any other way keeps the replay.

### Why a reply is kept as a step and not in a list of its own

A posted `reply()` must survive the same replays as a step: within an attempt,
across a saved state from another build, and into a later attempt. Steps
already are saved, carried forward and shown in the panel, so a reply is a
completed step named `reply` with `{ url }` as its result, under a `reply-`
key no `step()` can produce. A list of its own was weighed and dropped: it
would need the store schema, carrying and the panel to learn a fifth kind of
record for what a step already holds. A refusal comes back from the host as
`{ error }` rather than a thrown error, since a host call that throws fails
the whole run, and a refused reply should be something the script can catch.

### Why a schema answer goes through a tool and not the final text

Asking for "only JSON" and parsing the last reply depends on the model
complying; each miss costs a whole extra turn, and a model that wraps its
answer in prose misses often. A tool checks the value when it is called and
returns the mismatch as an error, so the agent fixes it in the same turn.
OpenCode 2 has no per-prompt structured output (1.x's `format: json_schema` is
gone), and no per-prompt tool switch either, so the tool is denied in every
session by the managed config and allowed in the agent's session through
its session `permissions`. Putting it behind Code Mode instead was
weighed: every session would still list it in the catalog, and an agent would
need an `execute` round trip to answer. The text path stays as the fallback
for an OpenCode the managed config does not reach.

### Why approval is a stored state and not a held tool call

`render.page` with `awaitAnswer` holds its call open until the user answers.
A workflow run instead is stored as `awaiting-approval` and the call answers
at once: the card reads the run from this server, so it survives a reload,
shows on every device, and the agent's turn is not held while the user reads
the plan.

A session an agent runs for its own work (`session.create` with `ownWork`)
can propose a run too, and nobody reads that session's chat. Its card also
shows in the chat of the session the user does read, the top of the chain
of such workers, named after the worker that proposed it
(`packages/ui/src/components/chat/workflows/OperatorChildWorkflowApprovals.tsx`).
The run is still the worker's, and its agents nest under the worker.

### Why approval can be switched off, and why enterprise mode does not gate it

The approval click is what stops an agent from spending many agents unasked,
and it also stops agreed work at night: a user who asks for a pilot and then
the full run on the best model is away when the agent is ready. The setting
removes only the click; the session guidance still has the agent agree the
plan and models in the chat, and the agent limits stay. A run started this way
stays inside the enterprise boundary: its agents are OpenCode sessions on this
machine using the providers the session already uses, so the setting crosses
nothing enterprise mode guards and has no policy key.

### Why the setting is read on the server at each run

The client only writes the setting. `workflow.run` reads it from the settings
file when the agent calls it, so a cleared checkbox holds whatever a client
sends, and a change applies to the next run without an OpenCode restart.

### Why the client gets the origin and the directory travels as a header

Every v2 route lives under `/api` and the client appends that itself, so the
client is built from the origin alone. The directory is a request header, so
one client can be built per session directory without rebuilding route paths.

### Why `/workflows/saved` is registered before `/:runId`

Express matches routes in registration order. After `/:runId`, `saved` would be
read as a run id.

### Why delete checks the run state and not the active set

An execution leaves `active` only once its end save resolves, so for a moment
after the run's end is saved the run is finished yet still listed there. The
run's state is the rule: a running or awaiting run is stopped or declined
first. Deleting in that overlap is safe, because the deletion drops an
undelivered report and the removed-run guard keeps the run from coming back.

### Why the preview is copied through JSON

A slice of a long string keeps the whole string alive in V8, so the preview is
copied out to let the full answer go. The copy keeps one character past the
preview limit so `truncate` still adds its ellipsis exactly when the full text
would have.

### Why a run caps its agents

A script with a loop must not be able to spend a subscription in a minute, so
an ordinary run works at most 8 agents at once and starts at most 200 across
its attempts.

An inline, local, session-owned proposal may supply `roundPlan` with one to
eight groups of at most 200 globally unique job IDs each. A group is one
assignment or `{ parts: [...] }` with up to four assignments sharing the
same 200-ID limit. Each assignment pins its own role, lane and model. The stored script,
arguments and group assignments (agent, model and light/edit lane) belong to
the same approval. The sum of the group sizes is the run budget. A round
cannot fork, target another machine, rerun from the panel or change models on
quota exhaustion. A saved script or a trigger cannot grant itself this budget.

`engine/round.ts` owns a durable ordered release log. Only the originating
session and directory can `workflow.advance` with `args.release`, `args.read`
or `args.close`. `args.needs` takes only released job IDs and a sequence
number. It sends a decision notice to the owner while other work continues,
at most once a minute. The message ID survives a lost acknowledgement.
Release is idempotent and only wakes `nextJob()` after the
save. At most six light and two edit calls can remain outstanding. The
coordinator reads completed results without waiting for unrelated agents.
The sandbox restores its cursor on restart or replays the log and reuses
agent records. Close can persist `outcomes` as one `[number, status]` per
approved PR, validated against the roster, in the same write that ends
the queue. The report lists unfinished PRs separately from agent failures.
Close makes remaining cursors return null. The script returns
once and the usual report reaches the parent. The coordinator owns its own
checkpoint and any separate authority for external writes.

### Why the Linux process start ticks are read after the last `)`

`/proc/<pid>/stat` keeps the command in parentheses, and that command can
contain spaces and closing parentheses. The start time is the 20th
space-separated field after the final `)`, so splitting anywhere earlier reads
the wrong field.

### Why the server reads meta from the syntax tree

Listing a folder reads repository files before anyone approves a run. Evaluating
`meta` in a VM would run repository code at that point. The parser accepts only
static values and fixed keys, including in fields the server ignores. The end
of the object node marks where the workflow body can start.

### Why a question waits as a page and not as an OpenCode question

The run's question belongs to no turn: the proposing session may be idle or
busy with other work. OpenCode's questions live inside a turn, while the pages
an agent shows already reach Needs you, the session's badge, the tray, a push
and extensions through one server pipeline (`announceWaitingPage` in
`../../runtime.js`). A question joins that pipeline under the id
`workflow:<runId>:<key>`, or `workflow:panel:<runId>:<key>` for a run the user
started from the Workflows panel (`origin: 'panel'`): such a run has no card
in the chat, so the client opens the panel on it, and its push links to
`/?session=<id>&workflowRun=<runId>` (`buildQuestionDeepLinkUrl`). Surfaces that hold a session's turn for a waiting
page (the composer sending at once, held synthetic messages) skip that prefix,
and so does the desktop update check, because nothing is lost when the server
restarts under a parked run.

### Why a version 1 run is not resumed

Version 1 runs were made by the vm engine, which ran any JavaScript a vm
context accepts; psychoscript refuses some of it (private fields, `Proxy`,
`new` on plain functions). A resume that fails halfway on such a script is
worse than a clear refusal, and a finished version 1 run still loads and
shows unchanged.

## Runtime parity

Web and desktop with a managed OpenCode: available when the build flag is set
(the agent tool exists only there). VS Code and an external OpenCode: the
agent tool is not injected, so no run is ever proposed. Mobile clients see the
card, approve, answer and stop runs, and get the report through the server
they are connected to; on a phone the Workflows panel is a tab of the right
drawer.
Webhooks live in the server: the desktop app's background server keeps
collecting the mailbox and starting runs after its window closes, and no
client needs to be connected. VS Code has no OpenChamber server, so no
webhook. On a phone the drawer's Workflows tab shows the same webhook row.

### Why an agent wait follows OpenCode to its new address

OpenCode comes back from a restart on another port. A wait keeps one client for
the whole turn, and it swallows failed reads because OpenCode may be busy. With
the old address every read failed, so squad workers that had already reported
stayed held until OpenChamber itself restarted, some for a day. Requests of
these clients go to the current address with the current credentials.
