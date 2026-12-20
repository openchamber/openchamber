# Pool

## Ownership

Pool runs only on an explicit `pool.create` by the owning session. Its queue
and knowledge belong to that run. The owner may be a session or a lead.
Watch owns external observations. Overview and lead summaries can read the
owner projection without running a scheduler or owning tasks.

- Web: the managed control tool calls the server.
- Desktop: the same server runs in the desktop process.
- Hosted mobile: the connected server runs the team.
- Capacitor: the connected server runs the team.
- VS Code without the server: no managed Pool tool.

## Invariants

The owner supplies approved models. The first is the explicit default for
discover and execute. Only owner configuration can change a model or target.
Machine admission, permissions and placement use the workflow agent router.
Only the server claims work. An attempt owns all its reservations until its
turn ends. A lost connection never authorizes a second writer.

`pool.knowledge` accepts the owner or a session with a running claim. Workers
can read and publish during their turn without waking anyone. A local worker
must match a local session. A remote call must match the assigned machine,
session, task and claim fence. Once a result has arrived that claim is closed.
Only the owner can read a finished pool. The hub owns all stored facts.

The user-only `lead.poolDetails` action verifies the lead and reads one pool
by owner and ID. The queue response omits prompts, fences and knowledge.
Opening one task reads its full brief, dependencies and report. Store the
worker's machine with the session before releasing its claim; the current
attempt always takes precedence over a previous worker during retries.

`key` requests one task. `selectedKey` includes that task's details with the
queue at the same revision. A missing selection leaves the queue intact;
an explicit missing `key` returns 404. Legacy records without a known
placement do not offer a link to a potentially unrelated local session.

The scheduler reads compact plans under the writer lock. Reservations from
every active pool count, including other processes. Only pools that need
dispatch, recovery, stopping, ownership or delivery need a full record.
`pool_schedule` and the queue commit at the same revision as the body.
Older pools use their authoritative body until their first write or detail
read builds the projection.

A claim outlives the worker's turn while its own background command runs. A
completed turn without a valid report settles only once the session has had no
running job for 30 seconds, counted again for each turn. A valid report settles
at once, whatever still runs, unless the pool is stopping. A failed job read
keeps the claim. An OpenCode without the job list (before 2.2.6)
settles on the first turn, since its jobs can be neither seen nor stopped.

Stopping a pool, a failed turn and a turn stopped in the worker's chat all
cancel the running jobs of that worker and its subagents on the machine that
runs it, because OpenCode's interrupt does not reach them. A pool stop also
interrupts the worker's working descendants, so a subagent waiting for a
permission cannot keep the pool `stopping`.
The claim is released only once a later read shows no running job, whatever
the last turn returned. While a cancel or a job read fails, the claim and its
resources stay held, a stopped pool stays `stopping`, and the cancel is retried
on every poll.

`blockers` is the only rule for what may be claimed: `eligibleTasks` yields the
queued tasks without one, and `pool.status` shows the same list as `waitingFor`.
For a resource held by another pool it names that pool's id and task key, never
its goal.

Times and spend are optional in the stored body, so older pools still load.
`queuedAt` is the latest queueing, `startedAt` the first claim. Spend adds up
over attempts, because every retry is a new session. A usage read that failed
sets `missing`, so the sum reads as a lower bound, and never delays settlement
past 15 seconds. Live spend comes from the local session index; a worker on
another machine shows `missing` until its turn arrives. What `status.ts`
computes stays out of `projection()`, which is saved as the summary.
`openStatuses` gives the same view of an owner's unfinished pools to
`lead.team` (`../session-lead/`).

## Decisions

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

One SQLite writer claims the task and its named resources across pools.
`pools` and `pool_facts` live together in `<dataDir>/openchamber.sqlite`.
`../orchestrator/` owns the schema and imports previous stores.
The scheduler wakes on changes, reconnect and failed delivery, with no idle
scan. A pool holds at most 200 tasks and 8 concurrent workers. A completed
pool stays available for owner reads and is outside the active scheduling set.

### Why workers return a report

The final JSON travels over the same durable machine channel as a local turn.
Discovery, evidence, facts and the completion that releases dependents commit
together. A role question becomes a dependency; only questions for the owner
and the final result enter the owner's inbox.

### Why facts have their own table

The queue snapshot only stages new facts. Saving it also commits them to
`pool_facts`, unique by pool and trimmed text, keeping the first author's
task, session and attempt. Opening a pre-table store moves existing inline
facts in order in one transaction. A new claim includes only complete recent
entries within its prompt budget. The archive stays searchable by source or
text. `after` is the last returned id for that query, including when the
response budget ends the page before the requested limit.

### Why remote requests use the machine outbox

Only the hub has a route to the machine. The machine binds a mailbox while
it follows an admitted pool turn. Requests travel through the authenticated
outbox and replies use the existing workflow agent endpoint. A reply must
come from the bound hub. A timeout is a failed read; retrying a publication
is safe because duplicate text keeps its original id and provenance.
