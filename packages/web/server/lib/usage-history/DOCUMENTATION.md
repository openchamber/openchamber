# Usage history

## Ownership

Keeps a daily rollup of OpenCode usage on the server's machine, in
`usage-history.json` in the data dir, and serves it to the Usage page. One row
per day, OpenCode project and model: sessions, subagents, prompts, steps,
tokens (with cache) and the cost OpenCode recorded. The module owns the file,
the collector that fills it from OpenCode's `session.stats` route, and the
routes `GET /api/usage-history` (the saved rows, optionally `from`/`to` day
keys) and `POST /api/usage-history/sync` (bring the file up to date, then
answer the status). Pricing estimates, grouping and charts are the UI's
(`packages/ui/src/components/views/usage`).

## Invariants

- Rows are stored per OpenCode project id with the project's canonical path
  and name. Which project a row belongs to on the page is decided when it is
  read, by `usageProjectKey` alone; OpenCode's `global` project (folders
  outside a repository) is `global`, and every OpenCode project inside an
  OpenChamber chats folder is `chats`, because each chat folder is its own
  OpenCode project and none is a project to the user. Any other project is
  keyed by its project identity (`storageIdOf`, `../project-identity`): the
  repository identity for a registered checkout with a remote, so two
  checkouts of one repository are one project in the history, existing days
  included, and the path-derived project id otherwise. The key is computed on
  every read, so an identity resolved or changed later regroups old days too,
  and the stored file needs no migration. Each key lists
  its OpenCode project ids, so the page can match a sidebar folder inside a
  repository to the repository's row through OpenCode's own project lookup.
- Every row has `unattributed` usage: the stats totals minus the sum of the
  models. OpenCode adds compaction usage only to the totals, so without it the
  history would undercount what was billed.
- The history has one time zone, the server's when the file was created, kept
  in the file. Day keys, day bounds and the zone sent to OpenCode all use it,
  so a server that changes zones never files the same hours under two dates.
- Day bounds are each calendar date's own start in the history's zone, so a
  zone that skips midnight never makes two days overlap.
- A day stays open for an hour after it ends. Each project keeps a `cursor`,
  the start of the first open day; a sync reads from the cursor, then moves it
  to the start of the day an hour before the sync began. OpenCode files a step
  under the day it started but records its usage when it ends, so a step that
  crosses midnight is still read into its day. Days before the cursor are never
  read again, so usage of sessions deleted later stays in the history.
- Open days accumulate growth. The last raw read of each open day is kept as
  its `baseline`; a new read adds, per figure and model, how much it grew over
  the baseline, then becomes the baseline. A read that shrank (a session was
  deleted or reverted) adds nothing and lowers the baseline, so usage spent
  afterwards is counted in full. The end of a turn
  (`session.execution.succeeded`, `failed`, `interrupted`), `session.deleted`,
  and `session.moved` trigger a sync three seconds later that lists and reads
  only the projects of the sessions named in those events; one that arrives
  during a sync runs once more after it. A finished turn is therefore saved
  before its session can be deleted, and only a turn still running at the
  deletion can be lost. An open day with a baseline and no activity is read as
  empty.
- The file keeps the OpenCode project that last held each session
  (`sessionProjects`). Each sync lists the sessions of every project that is
  not waiting and compares. A session listed twice, or missing where its owner
  was listed, is asked for by id: gone drops it, an answer places it, and
  anything else keeps the last owner and leaves the projects involved unread
  until the next sync.
- When a session changed projects (`session.move`, `git init`, a move while
  OpenChamber was off), its usage moves before either project is read again.
  The old project's rows and baselines lose only what they recorded of that
  session; the new project gets what the session holds, in the baselines too
  for every day it has yet to read (all of them without a cursor), so its next
  read adds only the rest. The debit, the credit and the new owner are saved in
  one write, so a stopped sync never repeats half of a move and a session
  deleted right after it keeps its usage.
- What a project recorded of a session follows from its last read, `read`:
  a prompt or step that started before the window's end (`to`), its tokens if
  they were there when OpenCode answered for that day (`answeredAt`, per open
  day, because the days are read one after another), and every day before the
  cursor. `sessionBounds` holds the exceptions: `from`, before which the rows
  are not known to hold the session, and `through`, up to which a move brought
  it, until a later read covers that.
- A moved session is counted the way `session.stats` counts it: messages by
  the time they started, a fork only from its creation, and compactions from
  the `session.usage.recorded` events of the session's log, on the day they
  were billed, which can differ from the day of the compaction's message.
  Syncs without moves read no messages and no logs.
- A sync lists projects (archived included). A project behind on its history
  catches up in pieces: with no cursor, the first read reuses the listed
  sessions to find the day the oldest session was created, and reads everything
  before that day once (which OpenCode answers from its first message); then a
  week at a time up to the first open day. Each piece is one
  stats read to find its active days and one read per active day, and the
  cursor moves to the end of the piece, so a sync stopped midway keeps the
  weeks it finished. The open days are then read the same way, from the cursor
  to now; when the cursor is today, the first read already is today's row.
  Reads are sequential, `tools: none`, and each has a 4 minute deadline, the
  Stats page's for the same route; the project list has 30 seconds.
- One failed project does not stop the others: its cursor stays, the sync
  reports the failure, and the next sync retries it. Listing a project's
  sessions, and asking for the unclear ones, has 30 seconds; a project that
  runs out of it waits an hour and the sync goes on with the others. Projects
  a move touches are read last, after everything else is saved, and a moved
  session that runs out of the 4 minutes waits an hour with both its projects
  unread. A `session.moved` event during a sync ends it before the next write
  of a read, since the owners it started from no longer hold. A stats read that runs out its
  deadline ends the sync there. If that project is still catching up (no
  cursor yet, or a cursor more than two days old), syncs skip it for an hour
  while still reporting its failure; a caught-up project's read is small, so
  its timeout means OpenCode was busy elsewhere and the next sync reads it
  again. A server restart forgets the wait. A failed project list fails the
  sync and changes nothing.
- One server writes at a time: a sync holds `usage-history.lock`, created by
  hard-linking a file that already holds its process id, so the lock never
  exists without an owner. A server that finds a live holder skips its sync
  and reads the holder's file. A stale lock is taken over. Only a sync, under
  the lock, sets an unreadable file aside; a read of one answers empty. A sync starts from the
  file on disk unless this process finished the last sync and the file has not
  changed since, and a read reloads the file when its modification time changed.
- A sync writes the file only when a row, baseline, cursor, or session
  ownership changed, or when the file on disk needed normalization, at most
  every ten seconds during a long backfill and once at its end, atomically. A failed
  write drops the in-memory copy, so the next sync starts from what is on disk
  and reads the same days again. A missing file starts an empty history; any
  other read error fails. A file this version cannot parse is renamed to
  `usage-history.json.unreadable-<time>` and a new history starts; if it cannot
  be moved aside the sync fails. It is never overwritten, because deleted
  sessions cannot be read back. Negative or non-finite counters from
  `session.stats` (and negative finite counters in an existing history file)
  are clamped to `0` at the read/write boundary so anomalous upstream numbers
  do not invalidate the whole file or discard saved cursors and rows.
- The server syncs every project a minute after start, hourly, and after the
  event stream reconnects; a sync of caught-up projects is one session list and
  one stats read per project. An event sync does that only for the changed
  sessions' projects (the owner in the file, or `session.get` for a session the
  file does not know). A project any sync left unread (a failure, a wait, a move
  that ended the sync) joins the next event sync, and an event sync never counts
  as fresh for the page: `sync` called during one runs a full sync after it. The page asks for a
  sync on open and on refresh; a sync that finished less than a minute ago
  without errors is not repeated, and one already running is joined.

## Decisions

### Why a rollup from `session.stats` and not from the event stream

`session.stats` already aggregates prompts, steps, tokens and cost per model
for any window and project, the same numbers the live report shows. Counting
from events would duplicate OpenCode's accounting (forks, reverts, steps that
update many times) and miss everything that happened while OpenChamber was
not running. The rollup reads each finished day once more and then keeps it.

### Why days are stored per OpenCode project and keyed on read

OpenCode's project is what `session.stats` filters by, so it is the unit the
collector can read. Keying on read keeps the stored data true to what OpenCode
reported and moves the project identity decision into one function.

### Why history is read a week at a time

OpenCode answers `session.stats` with synchronous SQLite work and keeps going
after the caller gives up, and while it runs OpenCode answers nothing else.
On a copy of a 10.7 GB database one read of the largest project's whole
history held OpenCode for 13.7 s cold and 2 s warm, and a read abandoned
after 0.3 s still held it for the full 2 s. Read a week at a time, the same
backfill held it at most 2.1 s cold and 0.2 s warm per piece, and sends and
health checks get through between pieces. Weeks and not days, because a long-idle project
would then cost one request per empty day.

OpenCode reports no project's first message cheaply, but a read without a
start finds it itself, and the read up to the day the project's oldest
session was created covers almost nothing: the few messages a moved session
holds from before its creation. The project's own creation time would be
cheaper to get and is wrong for this: OpenCode's 1.x import gives `global`
and other imported projects the time of the import, so the first read would
again be the whole history.

### Why a long read deadline and an hour's wait after a timeout

A short deadline never shortened a stall, since OpenCode finishes the read
anyway; it only threw the work away, so the read could never finish and every
page open and finished turn started it again. The wait keeps a project that
still times out from being read again on every trigger. Other failures, such
as OpenCode restarting, end fast and cost OpenCode nothing, so they are
retried on the next trigger: a caught-up project left waiting an hour could
lose the usage of a session deleted meanwhile. A timeout ends the whole sync
because the next project's read would wait on the same busy or stuck OpenCode.

### Why sessions are not summed across days

`session.stats` counts sessions with activity in the window. A session active
on three days is counted on each, so a sum over days counts session-days. The
page shows prompts and tokens for ranges, which do add up.

### Why growth since the last read and not the larger of two reads

Keeping the larger value of each figure loses new work done after a deletion
on the same day: $2 spent in a deleted session and $1 spent afterwards reads
as $1, and the larger value keeps $2. Adding growth over the last read keeps
$3, as long as a read happened between the two, which the deletion-triggered
sync provides. The aggregates cannot tell more than that apart without
per-session data, which `session.stats` does not return.

### Why a move carries one session's usage and does not rewind cursors

Rewinding a cursor to read closed days again would lose usage of sessions
deleted before the move, and `session.stats` cannot tell one session from the
rest of a project. Taking the session's whole usage from the old project would
take what it never recorded, and limiting that by the project's baseline still
takes it from other sessions on the same model. Keeping usage per session
would be exact without the bounds above, and would mean reading every message
of every session during the backfill.

### Why an event sync reads only the changed projects

With about 1,040 projects a full sync is about 2,090 requests. With 40 agents
working, a turn ends every few seconds, so full syncs ran back to back all day.
A turn changes the usage of one project, and that costs 3 requests.

### Why some moves leave the old rows alone

A history from before `sessionProjects` does not say when its projects were
read, so what they recorded of a session that had already moved cannot be
known. Those rows stay where they are, and the new project keeps missing the
closed days. A session first seen with a creation date before its project's
cursor may be such a case or an import, so a later move carries only its usage
from that cursor on, unless its log shows it was created in that project and
never left. OpenCode keeps that log only when started with `events.persist`,
which the bundled server does not set, so there the closed days of a session
recorded before `sessionProjects` stay with the old project. If a session
leaves such a project before its first read here succeeds, only days before
the cursor leave the old rows: what its open days hold is unknown, so those
can count twice.

A session imported with messages dated before a project's cursor lands on days
that are no longer read. Reading every day again on each sync would lose the
point of keeping days that OpenCode no longer has. Other cases accepted for the
same reason:

- Days are found by their steps, so a compaction or a prompt on a day with no
  step of that project is missed.
- A step still running more than an hour after midnight records its usage
  after its day was sealed, and a move leaves that usage in the old project if
  a late backfill did record it.
- `git init` reassigns sessions without an event, so one that lands between the
  session list and the stats read of the same sync can count an open day twice.
- A session deleted within the three seconds before the post-turn sync loses
  that turn, and a read that sees a deletion and new work at once keeps only
  the larger of the two.

Exact accounting for external imports would need per-session usage records, which
`session.stats` does not return.
