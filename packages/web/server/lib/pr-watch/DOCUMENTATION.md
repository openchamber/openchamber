# Pull request watch

## Ownership

Owns an agent waiting on its pull request. The agent opens a pull request (or
a GitLab merge request), calls the `openchamber` tool's `wait.start` with
source `pr` and its address (`pr.watch` under the older name), and goes on with its work or ends its turn, whichever the task needs:
the call only subscribes. This module follows the pull request whether or not
any window is open and wakes the session with one synthetic message when
something the agent has to act on happens; a message that arrives while the
session runs waits for that turn to end. The agent never polls and never holds
a turn open to wait.

Wiring: created in `server/index.js` after `../dispatch-results`, handed to the
control service as `prWatch` (`../openchamber-control/service.js`, actions
`pr.watch` and `pr.unwatch`, always for the calling session), attached to the
tracked-items service, its readers and the source-control remote reader when
`server-frame/feature-routes-runtime.js` creates them, routes registered there,
stopped by `server-frame/shutdown-runtime.js`.

## Invariants

- Every awaited read whose result changes a watch is followed by an
  `isCurrent(watch)` check before that result is used: a stop, a session
  deletion or a new watch of the same pull request replaces or removes the
  record mid-await, and the old attempt must neither wake nor drop the newer
  one.
- A tracked-items answer is dropped if its read began before the watch's
  baseline read or the last accepted read. Even an answer that changes
  nothing advances the read order. If neither the snapshot nor the queue
  cursor moves and there is no event, there is no broadcast or disk write.
- `merged` and `closed` are events even with no baseline: nothing reads an
  ended pull request again, so its first known state is already the news.
- A watch's key joins the session ID and the tracked item with a space
  (`keyOf`); session IDs contain no spaces, so the pair stays unambiguous.
  Re-watching a pull request deletes its record before setting it again, so the
  session's list keeps the order the watches were started in.
- A wake stays out of delivery (`enriching`) from the moment it is recorded
  until its details read is over, so an idle event during that read cannot
  deliver it without its names. The details stay in memory when persisting
  them fails; only a restart loses them.

## Watch

`{ sessionID, directory, url, item, startedAt, last, queueRemoval?, wake }`, one per session
and pull request: a session waits on as many as it watches, and `pr.watch` on
one it already waits on starts that watch over. `pr.unwatch` with `url` stops
that one, without it every one of the session; a supplied `url` that names no
pull request (empty, null, not a string) is a 400 that stops nothing. `item` is the tracked item
the address names (`parsePullRequestUrl`): a GitHub pull request, on another
host a GitHub Enterprise one, or a GitLab merge request read on its own
origin. Other providers are refused. `last` is the last state seen (state,
head commit, check outcome, merge state, `activity` count, title); `wake` is a
pending wake with its events and the id of the message that carries it.
`queueRemoval` holds the latest known GitHub removal ID and timestamp, or
an explicit empty result. Older files without the field still load. Only
active watches pay for the removal timeline: the watch's own reads and its
tracked-items interest ask for it (`queueRemoval`, `queueRemovals`).

`pr.watch` reads the pull request before it answers, so what cannot be
followed fails at once with the reason: no account connected for that host,
a pull request that does not exist or the account cannot see, one already
merged or closed. A provider that is only unavailable (a rate limit) does not
refuse: the watch reads it later. The state read becomes the baseline.

Persisted in `<data-dir>/pr-watch.json`, written atomically, owner-readable
only. A malformed file is moved aside, one unreadable watch is dropped alone,
and a failed read keeps writes off until a load succeeds. At most 200 watches.

## What wakes the session

Watches register their items as the server interest `pr-watch` of the
tracked-items service (`../tracked-items`, `setServerInterest`), which
refreshes them on its own cadence (an open pull request every minute, every
30 seconds while checks run) whether or not a client is visible, with its
batching, backoff and rate-limit handling. Its `subscribe` listener hands
fresh reads here, including unchanged summaries. The watch names the events:

- `merged`, `closed`;
- `checks-failed`: the checks turned failing, or failed again on a new push;
- `checks-passed`: every check passed, or passed again on a new push;
- `conflict`: the merge state turned `dirty`;
- `behind`: it turned `behind` (GitHub reports it only where the base branch
  requires branches to be up to date; GitLab not at all);
- `queue-removed`: GitHub recorded a new removal from the merge queue.
  GitHub can report it with unchanged checks and head, even if no poll saw
  the pull request in the queue. `merged` and `closed` take precedence.
- `activity`: the `activity` count grew. On GitHub that is conversation
  comments plus reviews (a reply in a review thread is a review of its own),
  on GitLab the merge request's user notes.
- `unreadable`: no read of the pull request reached the watch for 30 minutes
  (`unreadable.ts`), counted from the watch's start, its last read, or
  this server's start, whichever is latest. One timer checks every watch each
  minute; a tick that finds more than two minutes of wall time since the
  previous one means the computer slept, and the count starts again from it
  without ending anything. The message tells the agent that nothing is known since and to check
  the pull request itself; the chat row says it could not be read.

The first known check, conflict, and activity states establish baselines.
A merge holds its wake for three minutes (`CLEANUP_GRACE_MS`, persisted as the
wake's `notBefore`) when the UI may archive the session with its worktree, and
then wakes the session unless it was archived meanwhile: an archived session is
never woken (see *Wake*). It holds when "Archive a worktree after its PR is merged"
(`mergedWorktreeCleanupEnabled`) is on, and the session's directory is in a
linked worktree of a repository with a project at its main checkout or in a
folder of it, that is no project itself and holds none, with the pull request's
head branch checked out, and with the repository that branch lives in behind
the remote the branch's pull requests are read through: the read context branch
status uses for the pull request's provider and instance
(`readProviderRemote`, from `source-control/change-request-worktree.ts`:
the binding's ready primary remote, or the first remote on that instance,
`origin` first, while the instance has no binding or only one whose account is
unavailable), with the instance's configured SSH address (the summary's `head`
and `headRepository`; `worktree.ts`). The remote is read the way branch status
reads it, on the same instance: GitHub's fetch URL, GitLab's push URL before
its fetch URL. Every other merge, also one whose summary lacks either field or
whose binding needs attention or cannot be read, wakes the session at once.

## Wake

A wake ends its watch: the item leaves the interest, and the agent calls
`wait.start` with source `pr` again when it needs to wait once more. The message is sent as
soon as the watch fires, also while the session's turn runs: OpenCode steers it
into that turn. An archived session is not woken, its watches end. A failed
read of the archive state counts as a failed attempt and is retried, so a
session the cleanup archived is not woken because OpenCode did not answer.

A session's wakes are admitted one at a time: an attempt that comes up while
another is in flight runs once that one is over, after the quiet delay
(`QUIET_MS`, 500 ms). A second pull request's wake is steered into the turn
the first one started; each message keeps its own id and is admitted once,
and the agent reads both, at worst in one turn. The message id is minted and saved before the first attempt. OpenCode answers
200 with the stored item on an idempotent retry of the same id and session, so
a crash or a lost response never wakes twice. An HTTP 409 is not treated as
delivered: `../opencode/synthetic-conflict.ts` retries the same id once to
reconcile OpenCode's concurrent promotion race (which then answers 200), and on
a second consecutive 409 persists at most one fresh message id and retries with
a metadata-only conflict warning. A 404 ends the watch; other failures (including
unresolved 409s) retry with backoff and are given up after eight attempts. When wired
to a hub that exposes `isConnected()`, wake delivery waits until OpenCode
connects; each hub `connect` clears `failures` and re-arms waking watches
immediately while still respecting `wake.notBefore`.

The message is a `synthetic` admitted with `delivery: steer` and `resume: true`:
an `<openchamber-pull-request url number>` envelope naming what changed and
telling the agent the watch ended, `description` `Pull request #N: …` and
`metadata` with `source: "openchamber-pr-watch"`, `url`, `events`,
`failedChecks`, `authors`, and `queueRemovalReason` when GitHub supplies one.
The removal reason is bounded, single-line text without angle brackets or
control characters. The chat builds its row from the metadata in the
user's language and never shows the envelope
(`packages/ui/src/lib/opencode/session-notices.ts`).

A failed check or new activity names what to start with: the failed checks
(`a check failed (lint, tests)`) and the authors of the new comments and
reviews, newest first, as many as the `activity` count grew
(`someone commented or reviewed (alice, coderabbitai[bot])`). They come from
one read with `details: true` when the wake is decided, saved on `wake`; the
wake is not delivered until that read is over, and a read that fails sends it
without names. At most eight names per event; check names are workflow
authors' text, so `<`, `>` and line breaks are dropped from them.

`session.deleted` ends the session's watches.

A watch may belong to a workflow trigger instead of a session
(`../workflows/DOCUMENTATION.md`, *Triggers*): its `sessionID` is the
trigger's own id. Before a wake is posted, `routeWake` (given by the server)
is asked; it takes a trigger's wake and the watch ends as if delivered, and a
throw is retried like a failed delivery. The routes live in `routes.ts`.

## Routes and events

| Route | Purpose |
|---|---|
| `GET /api/pr-watch` | `{ revision, watches[] }`: `sessionID`, `directory`, `url`, `number`, `title`, `status` (`unknown`, `pending`, `passed`, `failed`, `open`, `waking`), `startedAt` |
| `DELETE /api/pr-watch/sessions/:sessionID` | The user's stop, of the pull request at `?url=` or of every one: what it stops does not wake the session |

Every change broadcasts `openchamber:pr-watch.updated`
`{ revision, sessionID, watches[], watch | null }` on the control stream:
`watches` is the session's whole list, `watch` its newest entry for clients
that know only one. The UI projection is `packages/ui/src/sync/pr-watch.ts`.

## Runtime parity

Web, desktop and both mobile clients show the composer row and the working
mark for a session of the server they are connected to. VS Code has no
OpenChamber server, so no agent there has the tool. The server inside an
isolated space refuses `pr.watch`: it has no source-control accounts to read
with.

## Decisions

### Why failure fields stay opaque

Thrown failures can be errors, plain objects, functions or primitives. The
failure guards preserve arbitrary non-null messages and the existing
`Number.isInteger` status rule, without requiring positive or safe integers.
The object/function checks protect reads of unknown thrown values.

### Why the route contract names only the methods it uses

The server has no installed Express declarations. The local route contract
describes registration, request fields and JSON responses without adding a
dependency. Tracked-item readers retain their inferred JavaScript contract;
their summaries still pass through the existing snapshot and details schemas.

### Why a wake does not wait for the session to be idle

Delivery once waited for the session's turn to end, and before that for its
subagents and workflow agents too. Agents often wait on a timer or a pull
request precisely to check on work that runs under them or beside them, and
that work can run for an hour: a 20-minute timer arrived when the workflow
ended, with the row saying "waking the agent" all along. The wake is one more
message: steered into a running turn, the agent reads it at its next step;
into an idle session, it starts a turn. Holding it back only made it late.
`../extension-waits` follows the same rule.

### Why a source of `wait.*` and not a store merged into extension waits

The agent sees one way to wait (`../openchamber-control/DOCUMENTATION.md`),
so `waitSource` and `listWaits` describe watches the way `wait.list` names a
wait. The watches stay here: they ride the tracked-items refresh, a second
watch of the same pull request starts it over where a second timer is
another wait, and the composer row reads their check status. Merging the
stores would move all of that for no change the agent or the user sees.

### Why each pull request is its own watch

An agent often opens several pull requests in one task (a stack, one per
repository) and waits on all of them. One watch per session replaced the
earlier pull request without telling the agent, which went on believing
something would wake it. Each pull request keeps its own baseline and wakes
on its own; delivery stays one at a time per session, so wakes usually arrive
between turns, and a second one may share the first one's turn (see *Wake*).

### Why one wake ends the watch

After a wake the agent works: it reads the failure, pushes a fix, answers a
review. Changes arriving meanwhile would steer into that turn or pile up
behind it. Ending the watch keeps one message per wait, and the agent says
when it waits again, with a fresh baseline after its own push or comment.

### Why a merge the cleanup may archive waits, and the session's worktree decides that, not the setting alone

The UI's cleanup (`useMergedWorktreeCleanup`) archives a linked worktree listed
under a project (`partitionWorktreesByRegisteredProject`) only when the pull
request of that worktree's own branch merges. Holding the wake on the setting
alone would also delay it for a session in a project's own checkout, in a worktree
on another branch, in a worktree that is a project of its own, or in another
repository's worktree, none of which the cleanup archives. So the server
checks the facts the cleanup picks its worktrees by: a linked worktree of a
repository with a project at its main checkout or in a folder of it (the same
repository, not another one nested there) and that is no project itself, the pull request's
head branch checked out there, and the repository that branch lives in
behind the remote the cleanup's branch lookup reads pull requests through:
the binding's ready primary remote for that provider and instance, or the first
remote on that instance, `origin` first, when it has no binding. A binding that needs attention leaves the lookup no
remote at all, so its merges wake. The remote is resolved by the provider's own
branch-status resolver: a repository of the same `owner/repo` on another
instance is a different repository, and the side of a split fetch/push remote
that branch status does not read never matches. The branch name alone
is not enough: a task that opens a pull request in several repositories often
uses one branch name in all of them, and a contributor's fork, whose remote
stays after checking out their pull request, can push a branch named like one
of yours. The remote matters too: the cleanup finds no pull request for a
branch pushed to any other remote than the primary one.

Where the rule and the cleanup part, the rule wakes, since an extra message
costs a short turn and a missed one strands the agent. That happens for a
GitLab merge request from a fork whose source project cannot be read (a merged
one's summary names it after one extra project read). It happens for a project
in another worktree, or around a bare repository, which the path match misses. It
happens for a pull request whose head lives in the primary remote's fork
parent, or that the cleanup ties to a contributor checkout through its
provenance remote.

Even a matching worktree is not a promise of an archive. The cleanup holds a
worktree back while a window shows it or a session there runs, runs only while
a desktop or web window is open (never on the phone or in VS Code), which the
server cannot see, and can fail or follow another pull request from the same
branch. So the server never ends the wait on the match alone: it holds the wake
long enough for one cleanup pass and its first retry, and then asks whether the
session was archived. Archived, the watch ends quietly; still active, the agent
gets its one message. A deferred archive after that wakes the agent for nothing
more than a short turn.

### Why queue removals use a timeline cursor

An enqueue and removal can both happen between polls, so a transition out
of the queue can be invisible. The watch baselines the latest removal when
it starts or starts again. Creation time orders removals across timestamps,
and fresh read order resolves distinct IDs in the same second. An omitted
or malformed removal field leaves the cursor intact and does not block other
events. A successful empty read establishes a baseline without erasing a
known ID. A wait started again keeps the earlier wait's cursor, including a
confirmed empty timeline, even when its own baseline read was unavailable.
If the baseline read was unavailable and no cursor exists, the time that read began
filters out historical removals; the first successful read after it sets the
cursor, and from then on any newer ID is new, except one stamped in a second
that ended before the watch started, which is history however late GitHub
shows it. GitHub stamps removals to the
second, so one stamped in the same second as that start cannot be ordered by
time alone: the watch takes it as history, does not wake, and logs the
degraded baseline. The watch saves the new removal cursor and the pending wake
in the same write, so a restart cannot retain one without the other.

### Why the quiet delay, and not delivery on each event

Idle events arrive in bursts around a turn boundary: a wake on each one asks
OpenCode several times about the same boundary, and the first asks can still
see the session busy. One 500 ms quiet timer per session (`QUIET_MS`) collapses
the burst into a single confirmation. The delay after a delivered wake has the
same job: OpenCode reports the turn it started as running only a moment later.

### Why the tracked-items service and not a poller of its own

It already reads pull requests in batches per host and account, honours
GitHub's rate limits and backs off a failing provider. A second poller would
spend the same budget twice.

### Why a wait that cannot read ends after 30 minutes, and the connection pool is left alone

The tracked-items service publishes only delivered reads, so a watch whose
reads all failed kept its arm-time state, showed checks as pending, and
never woke its agent: the failures reached only the server log. The watch
now counts time since its last delivered read and ends with the
`unreadable` event, as an extension wait ends after its checks kept failing
(`../extension-waits`). It counts missing reads, not failures, so a refused
token, a rate limit or a provider that answers without the pull request all
end the same way. Thirty minutes is past the service's backoff steps up to
its 15 minute cap, so a short outage heals through the next read without a
message. The clock starts again at a restart, because a restored watch has
not had a read from this server yet.

Resetting undici's global dispatcher was weighed and rejected: in the lab,
Node 22 and Electron's Node 24 each lost one read per socket stuck on a dead
network path, then opened a fresh connection and read normally once the
network was back, with no restart.

### Why the details are read at the wake and not carried in every summary

The sidebar refreshes the same live summaries for every linked pull request.
On GitHub the newest comments only widen the one GraphQL document, but on
GitLab the failed jobs and the newest notes are two more calls per merge
request. Asking for them once, for the one pull request that wakes someone,
keeps the sidebar's cost where it was on both providers.
