# Squad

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

The owner supplies approved models. The first is the explicit default for
discover and execute. Only owner configuration can change a model or target.
Machine admission, permissions and placement use the workflow agent router.
Only the server claims work. An attempt owns all its reservations until its
turn ends. A lost connection never authorizes a second writer.

`squad.knowledge` accepts the owner or a session with a running claim. Workers
can read and publish during their turn without waking anyone. A local worker
must match a local session. A remote call must match the assigned machine,
session, task and claim fence. Once a result has arrived that claim is closed.
Only the owner can read a finished squad. The hub owns all stored facts.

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

A claim outlives the worker's turn while its own background command runs. A
completed turn without a valid report settles only once the session has had no
running job for 30 seconds, counted again for each turn. A valid report settles
at once, whatever still runs, unless the squad is stopping. A failed job read
keeps the claim. An OpenCode without the job list (before 2.2.6)
settles on the first turn, since its jobs can be neither seen nor stopped.

Stopping a squad, a failed turn and a turn stopped in the worker's chat all
cancel the running jobs of that worker and its subagents on the machine that
runs it, because OpenCode's interrupt does not reach them. A squad stop also
interrupts the worker's working descendants, so a subagent waiting for a
permission cannot keep the squad `stopping`.
The claim is released only once a later read shows no running job, whatever
the last turn returned. While a cancel or a job read fails, the claim and its
resources stay held, a stopped squad stays `stopping`, and the cancel is retried
on every poll.

`blockers` is the only rule for what may be claimed: `eligibleTasks` yields the
queued tasks without one, and `squad.status` shows the same list as `waitingFor`.
For a resource held by another squad it names that squad's id and task key, never
its goal.

Times and spend are optional in the stored body, so older squads still load.
`queuedAt` is the latest queueing, `startedAt` the first claim. Spend adds up
over attempts, because every retry is a new session. A usage read that failed
sets `missing`, so the sum reads as a lower bound, and never delays settlement
past 15 seconds. Live spend comes from the local session index; a worker on
another machine shows `missing` until its turn arrives. What `status.ts`
computes stays out of `projection()`, which is saved as the summary.
`openStatuses` gives the same view of an owner's unfinished squads to
`lead.team` (`../session-lead/`).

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

A worker placed on a machine that still runs an earlier version cannot use
`squad.knowledge`: that machine's tool knows neither the action nor the shown
id. Its turn and final report, with the facts in it, work as before.

### Why old calls are renamed twice

A lead or worker in the middle of its work, and a script wait, still call
`pool.*` with `pool` and `poolId`, or send `poolIds` in `lead.digest`. They are
accepted silently and answered in the new names
(`../agent-tool/pool-call-names.ts`). OpenCode checks a call against
the action list before the tool runs, so the generated plugin renames it in
`execute.before`. The server renames it again for an attached OpenCode whose
plugin predates the rename. No text an agent reads mentions the old names.

### Why a turn without a report holds the claim

A worker ends its turn while a long command runs, and OpenCode wakes it with the
result. Settling on that turn blocked the task with a parse error and freed its
resources under a command that was still using them, so a second writer could
start. The wait lives in `../workflows/agent-session.ts`, which local and remote
workers share, and each machine reads its own jobs. The 30 seconds cover the gap
between the end of a command and the turn it wakes. They also delay the question
to the owner when a worker simply answers in plain text: the job list does not
say when a job ended, so the two cases look the same.

### Why a transaction per transition

One SQLite writer claims the task and its named resources across squads.
`pools` and `pool_facts` live together in `<dataDir>/openchamber.sqlite`.
`../orchestrator/` owns the schema and imports previous stores.
The scheduler wakes on changes, reconnect and failed delivery, with no idle
scan. A squad holds at most 200 tasks and 8 concurrent workers. A completed
squad stays available for owner reads and is outside the active scheduling set.

### Why workers return a report

The final JSON travels over the same durable machine channel as a local turn.
Discovery, evidence, facts and the completion that releases dependents commit
together. A role question becomes a dependency; only questions for the owner
and the final result enter the owner's inbox.

### Why facts have their own table

The queue snapshot only stages new facts. Saving it also commits them to
`pool_facts`, unique by squad and trimmed text, keeping the first author's
task, session and attempt. Opening a pre-table store moves existing inline
facts in order in one transaction. A new claim includes only complete recent
entries within its prompt budget. The archive stays searchable by source or
text. `after` is the last returned id for that query, including when the
response budget ends the page before the requested limit.

### Why remote requests use the machine outbox

Only the hub has a route to the machine. The machine binds a mailbox while
it follows an admitted squad turn. Requests travel through the authenticated
outbox and replies use the existing workflow agent endpoint. A reply must
come from the bound hub. A timeout is a failed read; retrying a publication
is safe because duplicate text keeps its original id and provenance.
