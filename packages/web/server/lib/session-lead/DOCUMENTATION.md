# Session lead

The lead gives a squad an outcome and authority. Its coordinator assigns and
checks the work. The lead answers decisions outside that authority and judges
one squad result. Overview reads the result before the existing task list via
`lead.poolDetails`. The coordinator's attempts contribute to spend and stay
out of the member task count. Manual queues keep their task controls.

The lead gives each squad a checkable result and uses `squad.enqueue` for
follow-up work that needs the squad's prior knowledge. Coordinators handle
dependencies directly. The lead resolves disagreements, changes outcomes or
authority and delegates proof that the pieces work together.
The lead starts independent directions together and monitors disk and memory.
After starting several squads it sets one alarm to check their initial plans
on the board. A one-time correction goes to the coordinator with `squad.message`.
Standing rules belong in the squad's authority or the team rules file.
A request for the lead to stop leaves running work alone unless the user
also asks to stop that work. Local provider stalls trigger
automatic recovery; remote work keeps the silence notice when the server
cannot verify active commands.

`lead.publish({ text })` sends a complete Markdown reply on a background turn.
Calls run in arrival order per lead. The tool reads the invoking step and its
inputs back to the previous completed answer or idle boundary. A direct reply
is already visible. On a background turn the tool checks later user messages
in history, the OpenCode inbox and OpenChamber's composer queue. Scheduled
work and compact commands stay out. It returns unseen user input without publishing and
remembers those IDs for this turn in `lead_seen_input`, so a retry can proceed.
Each reply accepts up to 32,000 Unicode code points, including whitespace, to
bound the storage and live event for one reply without cutting Markdown.

`lead_chat_replies` stores a completed assistant message under the invoking
step and its own ordered ID. OpenCode session metadata keeps the boolean
`openchamber.leadPublished[id]` for older clients and the exact Markdown and
timestamp in `openchamber.leadReplies[id]` for direct readers such as VS Code.
These fields add no user or assistant input to the model's conversation.
The same transaction stages a `reply:<id>` row in `lead_publications` until
the metadata write succeeds. A new call, idle and reconnect share one queue
per lead. Each write includes outstanding replies in insertion order before
the new one. Only then does the server broadcast them in that same order.
The live stream and history proxy present the same assistant text to existing
clients. Each page includes replies next to their step, keeping the original
OpenCode cursors. The model's history stays unchanged. Overview reads the
stored reply by ID. If delivery is pending, idle defers classification and
notification until the write completes. After restart, recovery checks the
anchor against the latest execution before notifying. Notifications use the last publication of the execution
and keep the usual idle, error, interrupt and unread rules. Later steps,
queued inputs and execution outcomes cannot change the saved text.

For older leads, `lead.publish` without text stages the invoking assistant step in `lead_publications` under
the calling lead and its current mark. Code Mode nested call IDs differ from
the outer tool ID, so use the plugin's message ID. On idle or reconnect,
read through that step in descending history. Keep the next step across page
boundaries. Only the immediate completed final text answer qualifies. Steering
or another tool before the answer cancels it. OpenCode can process several
queued turns before writing one idle record. Once another input follows the
answer, that idle outcome belongs to a later turn. Even a failed or interrupted
later turn leaves the completed answer publishable.
Merge `openchamber.leadPublished[answerID] = true` before removing the request;
replay writes the same key.

`lead.digest` stages each question card it opens or changes in the same table,
with a `["card",messageID,revision]` anchor, so an older server drops the row
as an unknown step. When a background turn succeeds and nothing from it
reached Chat, `publish-reminder.ts` queues one reminder if the turn left an
open card or a cancelled legacy `lead.publish`. A turn the user started or joined, an
interrupted turn, a turn a reminder started, an answered card, and an archived
or reverted session get none. The rows go only after the reminder is sent, so
a failed send is retried on the next idle or reconnect. One reminder covers
every missed turn, under an ID taken from the newest one's idle record, so
OpenCode refuses a repeat it already admitted (409). A row staged during the
history read leaves the decision to the next pass, which sees that row too.

## Ownership

A lead is a session the user marked, or asked an agent to start, to own a direction of work
(`metadata.openchamber.lead = { at, digest?, dismissed?, answered?, avatar? }`): it hands work to the
sessions it creates with `ownWork`, checks what comes back against the
outcome it agreed with the user, and keeps a brief and a digest. This module
owns everything that only leads have on the server: the brief file and the
copy of it the lead's context holds, the `lead.brief` and `lead.digest`
actions of the `openchamber` tool, handing a session to a lead
(`lead.handover`), recording the user's answers (`lead.answer`) and the face they pick (`lead.avatar`), the `openchamber.lead` and `openchamber.lead-brief`
instruction texts, sleep compaction, the compaction callback route, and
whether a lead's workflow runs start without approval. The UI owns the mark,
the start points, the digest row with its answers and dismissals, and the
Hand to a lead menu (`packages/ui/src/lib/sessionLead.ts`,
`packages/ui/src/sync/session-lead.ts`). Session knowledge writes the
entries (`../session-knowledge/`), the control service routes the actions
(`../openchamber-control/`), `work.name` names a lead
(`../openchamber-sessions/work-naming.js`).

## Invariants

- A lead starts sessions and forks through OpenChamber so its assignments
  reach the board. The bundled server reads the current lead marker when
  selecting tools and evaluating permissions. It hides direct session creation
  and denies creation and forks through `opencode_api` by method and path.
  A session with a parent is never a lead, even before inherited metadata
  is cleared. These rules never enter the user's agent configuration or
  the session's stored permissions.
- Scripts cannot change `metadata.openchamber` on any session. Metadata
  updates replace the whole object, so callers must retain the current
  value when changing other keys. Creating a session with control data,
  inheriting it via `parentID` or copying it via fork is refused.
- Both rules cover agent tools and script calls. A shell command an agent
  runs inherits the server's credentials (see `opencode/DOCUMENTATION.md`)
  and can call the HTTP API directly; that path is open. Closing it means
  giving agent processes a separate, narrower credential.
- The external plugin checks `permission.evaluate` and filters direct
  request tools. It can compare a complete JSON preview with the target
  session and rejects unreadable or truncated create/update bodies. It
  cannot arbitrate concurrent writes at storage time, filter Code Mode's
  own catalog or replace the native error for a missing tool. Only the
  bundled server has those integration points.

### Decisions and Overview

- Workflow announcements keep their public summary. The server passes run
  identity separately so `roster` can compare the last committed remote
  members for that run. Apply changes in one transaction; only then publish
  invalidations and advance the comparison point. Disconnect discards it.
- Live sessions and background jobs track their path to a lead, including
  a missing ancestor. Revisit that branch on a tree change. A full rebuild
  reconciles all paths. A ready, empty lead index skips activity recovery;
  adding the first lead must recover jobs and sessions already running.
- Squad events carry one committed summary. Only a complete owner listing
  can remove a missing squad. Reconcile reservations and remote members per
  squad so one update cannot settle workers in its siblings.

- `lead.poolDetails` is a user read, never an agent action. Validate the
  lead before reading its squad. The overview carries only squad summaries
  and revisions. Each summary keeps the outcome separate from the completion
  count and carries follow-up references so a task can link to another squad
  without opening every queue. Request messages separately with `messages: true`. Request
  one attachment with both `key` and `artifactId`. Deleting the owner removes
  the stored bytes. See `../pools/DOCUMENTATION.md` for the detail levels.

- `journal.ts` owns the `lead_` tables in `<dataDir>/openchamber.sqlite`.
  `../orchestrator/` handles schema changes and imports the previous journal.
  Each row belongs to one session. Archive keeps it, deletion removes it.
  A fork or child gets no rows. The user-only control actions `lead.overview`, `lead.readBrief`,
  `lead.readReview`, `lead.refreshOverview`, `lead.strategy` and `lead.boardView`
  require a lead and reject agent calls.
- `lead.decisions` reads the caller's own history in descending sequence order,
  30 at a time. Pass `nextBefore` as `before` for the next page. A write needs
  `topic`, `decision` and `reason`. A replacement points at a current decision
  from this lead. The original stays readable. The lead cannot supersede a
  user's choice. At compaction `openchamber.lead-decisions` gets up to 2,000
  characters of current decisions. Editing the brief leaves that entry alone.
- `lead.answer` stages the card revision, question, pick and note under the
  synthetic message ID. Both inbox admission and the sender's acknowledgement
  confirm the same batch transactionally. After reconnect, pending batches
  are compared with the synthetic inbox item or stored message by session,
  message ID and reply contents. A missing or unreadable message cannot
  confirm a batch. Rollback checks admission first and clears only revisions
  staged under the message ID it reconciles.
  A lost response cannot reopen a confirmed card. Older clients can still
  send revision keys alone. A user note stays a note, since it can add a
  condition without giving a reason.
- `recordReport` receives the original report before Watch chooses delivery.
  Deduplication uses owner and original message ID on local and remote paths.
  Only quota events come back from Watch. Their cursor commits with each page.
  A Squad revision contributes its goal and counts. Its questions stay with the
  owner agent. A failed source marks the projection stale and keeps prior facts.
  New reports and changes to the Squad snapshot emit `openchamber:lead-overview-changed`
  with `properties.sessionId` after storage. Reading the panel never emits it.
- After a successful generation the server copies the saved text, generation
  time and session ID to `openchamber.lead.summary` through the session metadata
  writer. Recap can then paint the latest summary before its first read.
  `lead_recap_sync` records the generation copied to each session. On recovery
  the server copies any missing generations, including earlier summaries and
  interrupted writes, without invoking the model. Restoring an archived lead
  checks its own pending copy when it rejoins the index. A failed generation leaves
  the existing text and date intact.
- Reading or paging `lead.overview` costs no model call. Only a visible Overview
  page or expanded Recap requests `lead.refreshOverview`. Both use the same
  summary row and join the same generation. Changes to board state, decisions, published
  Chat replies, open question revisions and the UI locale permit a refresh
  after the 15-minute cooldown. Clients send
  the active locale on Overview reads and refreshes. Older clients omit it and
  use the saved server setting; an unrecognized tag falls back to English with a
  warning. A durable claim precedes catalog discovery. Clients
  share a pending generation and a failed attempt retains the previous summary.
  `configured-only` accepts the user's Small Model or OpenCode's configured
  title model. The default chat model and other providers are never substitutes.
  On `refresh.error: unavailable`, optional `refresh.reason` distinguishes a
  successful lookup with no choice (`not-configured`) from a selected model
  that could not supply text (`no-response`). A failed lookup stays `failed`.
  The journal stores these details in `lead_summary_failures`, joined by owner
  and attempt time. The summary row, error values and database version stay
  readable by older servers. Older `unavailable` records have no reason.

### The team as the lead reads it

`lead.board` (`../work-board/`) is what the lead reads, and `lead.boardView` is
the same board for its panel. `lead.team`
(`team-status.ts`) is the data under its sessions, for scripts. It answers only the calling lead, about itself. It
is a projection over injected reads: `inventory` and `held` requests, the live
roster, recorded reports and assignments, the dispatch entries and the open
Squads. It writes nothing and calls no model.

- A member is a direct child: a local, unarchived `operator-child` of the lead,
  or an open delegation. What runs below a member is summed into its `subtree`.
  Squad and workflow workers are no members.
- `totals` counts every session once, archived ones and Squad workers included,
  and leaves the lead's own usage in `totals.lead`. A Squad's `tokens` and
  `cost` are already in there: never add them.
- The first matching state wins: `blocked` (a held request, or its wait needs
  an answer), `working`, `waiting`, then the latest report (`done`, `failed`,
  `needs-decision`), `unknown`, `idle`. A failed turn without a status counts
  as `failed`. A report older than the newest assignment decides nothing, so a
  reused child does not look done. A member with an observed background job or
  a running descendant is `waiting`, since that work will wake it. A wait that
  check-ins could not end no longer counts as one.
- A member the roster has not observed is `unknown`, never `idle`.
  `complete: false` says the index or the roster snapshot is not ready.
- `wait` gives the start time, age, optional estimates and `on`, the work
  the child named. `lastOutputAt` is the newest known command output time
  in Unix milliseconds, or null. Each command can have its own time.
  For a local child this includes an open turn, which stays `working`.
  For a remote child the hub shows the last delivered facts. A live command
  can be silent for hours. The lead chooses when to look again.
- `lastProgressAt` is the last usage update this server saw. It is kept in
  memory, so after a restart it is the last report or idle time.
- A remote member's `model` is null: the hub holds no record of that session.
- Squads that are done or stopped are left out. `waiting` shows 20 tasks, and
  `waitingOmitted` counts the rest.

Freshness: usage and live state are current. What a wait is bound to is
refreshed by the wait poll, so a wait whose work just ended can still read
`waiting` for about a minute. A remote wait is as old as its last note.

### Why an outdated summary stays visible

Overview reads the board as whole squads, sessions and runs. It sends up to
5,600 characters of complete lines with titles, states, blockers, outcomes and
remaining work. The tool's hints, counters and identifiers stay out.
The `basis` column stores a fingerprint of those work facts, the language, decision
sequence, open card revisions and the latest 4 published assistant IDs. The
previous hex fingerprint has no cursors, so its first refresh starts with the
current records. Crossing the 30-minute progress window changes the facts;
spend and clock ticks within the same window do not. Counts of finished
directions, unfinished work and blockers precede recent successes. When work
remains, a result on a finished direction cannot mask inactivity on the rest.
New current decisions (latest 8), newly published replies and all open
questions contribute excerpts. Together they get 4,800 characters
so a long transcript cannot make a short update expensive. Only a refresh reads
the marked assistant messages by ID. Activity and old news stay out. A valid
previous summary accompanies the changes. If the response contains an internal
ID, tool words, JSON brackets or a file path, the server names the problem on
one extra line and retries once within the same claim
and cooldown. An invalid old summary stays visible but triggers regeneration
from current records without using its old cursors. After two rejected replies
the `rejected:` prefix on the attempted basis prevents another repair for the
same facts. The previous text and date stay intact.
`summaryOutdated` marks the last success when inputs change or a source is stale.
`refresh.needed` requires something to summarize. Incomplete sources prevent a start.
Each success stores the start time, fingerprint and fact cursor of its input.
Changes during generation stay pending for the next visible Overview refresh,
at least 15 minutes after the attempt started. Failures keep the previous success.
If no generation request went out, the retry delay is 30 seconds. After a failed
attempt a different configured model or variant permits an immediate retry.
Writing a summary does not change its own inputs.

### Why the summary fingerprint includes the UI locale

During generation, the newest identifiable human prose in the lead chat
sets the language. Published lead replies are the next source. The UI locale
is the fallback and remains part of the fingerprint so reads do not need
to load chat messages. Tool output and cross-session reports have no vote.

### Why Overview keeps one summary across client locales

A lead has one shared summary row. Clients normally share the saved profile
locale. If two clients request different languages, each compares the stored
summary with its own locale, so the 15-minute cooldown bounds regeneration and
one client can still see the summary as outdated. Per-language summary storage
would require a journal migration and is outside this fix.

### Tracks of earlier versions

A lead no longer writes tracks and the panel does not show them: they went stale,
and the board lists the same work from its records. The agent tool ignores
obsolete identifiers alone. Writing or closing a track refuses the whole
call and points to the board. Stored tracks stay available to earlier clients
from `lead.overview` as directions.

`lead.overview` without selectors keeps the full response. Compact reads send
`evidence: []` for older clients. Report facts remain in the journal for
summaries, strategic review and full reads. `compact: true`
on Overview, refresh or strategy returns direction previews (including results,
stats, linked pool IDs and machine-qualified session labels). `directionId` reads one complete
direction or null. With `compact: true`, `before` returns just the decision
page. A brief file change emits `openchamber:lead-brief-changed` for that
session independently of statistics.

### Why activity changes reuse history

The projection belongs to one server instance and lead. Its bounded working
set holds indexed intervals and assignments, not a copy per client. Refresh
only the changed member's persisted tail, keeping the live interval separate
from minute checkpoints. Rebuild affected rows on transitions and advance
the union once while a matching live span remains open. A measured parent
does not inherit its next turn. A descendant's live state can still change
whether its own usage was contained in a measured window.

Structure, ownership, assignment changes, index replacement, external database
writes and reconnect invalidate historical inputs. Usage and idle changes use
a dedicated index listener, never the session-list notification channel.
Evidence pages deduplicate citations, assignments and Squad membership before
applying the per-direction limit. An older client can still request every
direction in one query batch. On restart SQLite supplies history and only
new live observations supply activity.

Keep up to four owners with a five-minute reuse window. Above 10,000 workers,
500 directions, 50,000 assignment and measurement rows or 100,000 intervals,
serve the complete result without retaining the projection. Retain only the
last detail page per owner, up to 500,000 serialized characters. Remote waits
also depend on background events that can change without a status transition,
so those pages are read fresh. An older decision page never asks for a tree.

### Why publication recovery walks once per owner

Several staged steps can belong to the same chat. A descending walk keeps
the nearest idle marker, the next step for a legacy request and whether a
reply reached Chat. A completed answer before another queued input separates
their reminder decisions even when they share an idle. Another idle during the walk
requests one follow-up, so a newly completed turn is not lost.

### Assignments

The hub records the prompt message ID a dispatch returned (`assignmentId`)
against the calling lead, machine and worker. Reading `lead.digest` also lists
recent report references.

A message from another worker of the same lead can arrive during an active
local assignment. Keep that assignment visible only for the uninterrupted
live interval. The durable supersession still excludes later runs and mixed
usage. A new assignment, user prompt, disconnect or idle ends the exception.

Only the latest open, unsuperseded assignment can expose a wait. Its start
time bounds the sidebar signals. Only descendants born in its window without
their own assignment inherit that scope. A waiting report alone is not a
signal. Remote jobs come from the machine's observed events, never from a
local session with the same ID. A wait adds no active agent.

Dispatch reads the existing newest-first result page through the target idle
record. Only a single identifiable user prompt can own a turn. A later
synthetic wake can extend the measurement for that prompt. The latest
cumulative measurement replaces previous ones; delivery retries never add
usage twice. Missing prompt boundaries, incomplete counters and older nodes
without measurements leave gaps. Descendants need a recorded parent and a
birth inside the measured window. Only a child fully contained in the window
can contribute its lifetime counters. Activity is the union of observed
intervals intersecting the assignment, never the wall time between messages.
The session index and owned remote records identify unique descendants,
including archived, idle and nested sessions. Only observed running sessions
count as active. A disconnected worker can make its live count uncertain;
unrelated machines have no bearing on coverage. Team usage and elapsed time
include the lead, agent counts exclude it. Direction time merges overlapping
intervals and stops at closure. No projection reads chat history.

`stats.gaps` counts missing observations separately for each metric. An
unobserved remote worker is not evidence of inactivity. An interval for a
background job covers its owner's time without counting another agent.
Usage sums each session's own OpenCode counters once, including repeated
cache reads and writes. `cacheReadTokens` is the known read portion, not
additional tokens. Recorded zero prices are distinct from missing prices;
the sum is not a provider invoice.

### Why index readiness and active status refresh Overview separately

A cold read can see the durable clock before the session list is available.
Publish the completed inventory to those readers even if every worker is idle.
Retry an unavailable live snapshot while connected and notify again when it
establishes activity. Neither an old session's creation and idle timestamps nor
its token usage reconstruct its active intervals. `missingTime` counts sessions
with nonzero or unknown usage and no observed interval, not missing minutes.

### Strategic review

- Team time is the union of active intervals from the lead, its descendants,
  delegated workers and running Squad tasks. A pending permission or form
  suspends that participant. A disconnect checkpoints elapsed time and clears
  live membership. Reconnect reconciles active sessions with outstanding
  requests and the current index. Stored history cannot start a clock.
- `lead.strategy` takes `sessionId`, boolean `enabled` and an optional `locale`
  for the returned Overview projection. Every lead starts
  opted out. Only enabled time advances its independent three-hour clock.
  Disabling pauses that clock and cancels outstanding work. A review starts
  with a fresh prompt, the lead's exact model and variant, the brief, current
  decisions and evidence. A fresh hidden `lead-review` session uses Dreaming's
  request client, creation and turn validation, interrupt and delete lifecycle.
  No parent, inherited history, default model or failover. The private agent
  is installed alongside the title agent and by the external bridge. Missing
  plugin support fails closed. The session denies every permission except
  provider access and `review_read` and `review_submit`. The context hook
  removes unrelated tools, instructions and injected user messages. Ordinary
  sessions do not see either private tool.
- The shared session index reports hidden private reviews, including those
  left by a crash. There is no second list walk. Before deleting an expired
  candidate, recheck its ID, agent, hidden mark, kind and expiry. Keep failed
  deletes for retry and cancel scheduled cleanup on disconnect.
- Only a live review ID can use the authenticated callback. Its server closure
  fixes the owner, upper sequence and interval. The first input fits in
  48,000 serialized characters. It includes the current brief (12,000),
  the first different objective (4,500), team rules (2,400), `lead.board`
  (6,000) with exact spend counters, up to 5 current decisions, 12 open
  user questions and the last 4 marked replies (600 each). The replies use
  the same lookup as Overview. Missing replies, unreadable rules and gaps
  on the board mark the sources partial. A long brief keeps both ends.
  The board, questions, decisions and published replies have IDs for citations.
  The review also gets interval counts, queue changes, up to 6 waiting
  episodes with their first reports, 3 recent facts and up to 12 open squads.
  Ready tasks include the outcome, authority and any verification target.
  When space runs out, drop ready task examples first, then squad details,
  the old objective and older decisions before reducing waits and reports.
  Status spans do not prove inactivity. The adviser may read up to 5 pages
  of 5 records each, limited to 6,500 characters per page. The session allows
  8 calls, 9 model steps, 60,000 characters for the prompt and page data
  together and a three-minute deadline. A typed submission is the
  only result. No `report.send`, dispatch follower or ordinary child wake.
- The existing OpenCode activity probe reconciles background jobs with
  `experimental.job.updated`. A shell, image, video or Code Mode job keeps
  its owner engaged after idle without adding a running agent. Subagent turns
  count through session status. Only observed execution advances time.
  Passive watches, estimates, timers and human requests alone add none.
  Remote jobs are event-only. A disconnect makes the affected owners'
  activity uncertain for that machine until reconnect, its next job event,
  or one refresh interval (60 seconds). Each machine clears its own gap
  and rechecks the affected leads. Without this limit a machine that never
  returns would prevent all later last-stop alerts, even for local work.
  A failed local job read is unknown. The separate
  dispatch wait watchdog uses wall time for registered waits even when the
  team clock is stopped. It does not judge whether a live dependency progressed.
- The journal retains review records. Recommendations must cite known evidence.
  Review compares the first recorded objective with current constraints and
  challenges methods and measurements. Each experiment needs a success check.
  Capacity advice requires a parallelism objective, a ready task and cited
  feasibility. The squad limit controls how many agents run at once, independently of machine load.
  Empty advice is valid. Reviews never request progress reports.
  New nonempty advice goes straight to the lead as one `openchamber-strategy`
  synthetic input with the review ID and recommendations. It queues behind a
  running turn and can wake an idle lead even if the team stopped during the
  review. It creates no board item or knowledge entry. The wake itself adds
  no time. Overview receives a change event at start and finish. Its date
  records the last stored review, including an empty one. A missing or blank
  brief leaves the interval due with `reason: brief`. A file change or the
  next active checkpoint checks again. If the team stops before model
  selection finishes the review remains due. The interval is charged when
  consultation begins, even if generation fails.
- The review transaction stages new advice in `lead_review_status`. Only
  admission by OpenCode replaces the previous delivered advice used for
  deduplication. OpenCode confirms an idempotent retry with HTTP 200.
  On HTTP 409, retry the same message ID once to resolve a concurrent
  inbox transfer. A second conflict persists one replacement message ID
  before sending again. The review ID and advice stay unchanged. Further
  failures keep that replacement pending across restarts. Retry on reconnect, the next
  activity or after a minute even if idle. Opt-out cancels pending delivery.
  On upgrade, old advice with an error retries under its original ID.
- `lead.readReview` reads the latest stored result for one lead. Its evidence
  includes snapshots of cited questions, replies and squad goals, and the
  board label. Resolve report and decision excerpts in the same owner's
  journal, including older reviews with only evidence IDs. Missing citations
  stay unavailable. Only session reports carry session links. A read never
  starts a review or delivers a message.

### Why the journal lives outside session metadata

Every metadata update reaches every client. History grows with each decision
and report. Keeping it in a local journal lets the open panel read a bounded
page and lets other clients pay only for the digest they already show.

- The user makes an existing session a lead (the session menu, or a draft
  opened with New lead). An agent can start a new lead with `session.create`
  and `lead: true` when the user asks for one; the control service refuses
  `lead` on any other action and beside `ownWork` (`400`,
  `../openchamber-control/dispatch-flags.ts`). The session is created with the
  mark in the same OpenCode create call, so the knowledge sync before its first
  prompt already writes the lead entries. An agent never marks itself, an
  existing session or an `ownWork` child: the lead actions refuse any session
  without the mark with `409`.
- A lead has no parent. OpenCode copies a parent's metadata into every child
  it creates (a subagent, for one), the lead mark and digest included, so the
  runtime's `session.created` handler clears what a new child copied from its
  parent (`inheritedFromParentPatch`, owned by `openchamber-sessions`) and the
  `openchamber_report` allow rule it copied (`dropInheritedReportRule`), and the
  UI never counts a session with a parent as a lead. The server checks
  `isLeadSession` before using a marker. Metadata-only readers get a view
  without an inherited lead, even before the first index event. Updates
  still read the original record so cleanup can remove the stored copy.
  A fork drops the
  mark through `sourceOwnedLinksPatch`.
- Only the lead edits `<data-dir>/leads/<id>.md` on its own machine, using
  ordinary file tools. The brief holds the goal, agreed outcomes, rules and
  corrections to how the lead works. `lead.board` holds work status.
  `lead.brief` takes no arguments. It returns `file` even before creation,
  `empty`, `length` in Unicode code points including whitespace, `limit`
  and `excess`. Above 12,000 characters the action and the instruction entry
  warn with the actual count and excess. The full text remains available.
- Older files retain their original work notes on disk. `brief-document.ts`
  hides generated blocks after the old marker from the panel, instructions
  and review. A heading outside the generated format ends the hidden section.
  The lead can read those blocks in the original file. A heading alone
  in an unmarked file has no special meaning.
- The agent-tool callback refuses unknown field names in `lead.brief` and
  `lead.digest`, including inside question cards,
  before the lead action can write. The call's own scope (`sessionId`,
  `directory`, `projectId`) and empty fillers for shared fields pass.
  Top-level refusals retain the hints for old digest fields. The control
  service checks those fields for calls outside the agent tool too.
- A refused `lead.brief` or `lead.digest` throws inside a Code Mode script
  (`agent-tool-plugin.ts`); a direct call gets the `ok: false` envelope. OpenCode
  also marks as a script call the one it recovers when a model calls a Code
  Mode tool directly; a refusal there is a failed call with the same message.
- `brief-store.ts` watches the directory so replacing a file keeps updates
  working. It groups events for the same file over 40 ms. A change updates
  `openchamber.lead-brief` and tells the panel to reread. A regular knowledge
  sync and the compaction hook also read the current file. A missing file
  clears the text but keeps both paths. A failed read preserves the previous
  instruction. Archiving keeps the files. Session deletion removes them and
  any obsolete `<id>.entry.md` snapshot.
- The digest is `{ questions, tracks, suggestions, updatedAt }` in
  session metadata, so every client gets it through the metadata broadcast. A
  question is `{ id, title, about, question, options: [{ label, effect? }],
  recommended?, sessionId?, at }`, a track `{ id, title, line, sessionId? }`.
  The UI reads this shape
  (`packages/ui/src/lib/sessionLead.ts`); the limits are `DIGEST_LIMITS`.
- `lead.digest` changes parts of the digest and keeps what the call leaves
  out: `questions` sets or replaces one by id or closes it with
  `{ id, close: true }`, `suggestions` replaces the list. The tool rejects
  obsolete writes such as `news` and `tracks` (including `close: true`)
  before applying any part. New questions can omit the id. The server
  derives one from the full question, including context, options and source.
  An identical retry keeps the open card. A generated id already in use
  by another card gets a suffix. Mark a choice with `recommended: true`;
  the stored recommendation is its label. Reading the digest
  omits news so the lead does not resume writing it after compaction.
  Without parameters the call returns the open digest and
  writes nothing. One call is one write: a question without `about` or with
  one under 40 characters, exactly one option (omit options for free text), a recommendation that is no
  option label, a field over its limit, an id named twice, more than 12 open
  questions refuses the whole call. Closing an id that is already gone is
  accepted.
  A lead without a brief file gets `409` and nothing is written, so the
  context a lead wakes up with never rests on the digest alone.
- The server sets a question's `at` when its id is first stored and keeps it
  when the lead sets the same card again unchanged. A changed card, or one set
  again after the user answered it, gets a new `at`: `id` and `at` together
  name the revision the user saw. Each write stamps `updatedAt`.
- `lead.answered` names the revisions the user answered as `<id>@<at>`. A
  question is answered only when its own `<id>@<at>` is listed, so an answer
  to an older revision never hides a card the lead asked again. Only the
  server writes it, through `lead.answer` (`{ sessionId, add?, remove? }`):
  the user's alone, like `lead.handover`, it refuses any call that comes from
  a session. Under the same metadata update the digest writes use, it merges
  into the stored list (removes, then adds only keys that name a stored
  question's current revision, keeping the newest 50). The UI adds the keys
  before it sends the answer that wakes the lead and removes them when that
  send fails. Every digest write drops the answered questions, names them in its answer,
  and prunes the entries that match no stored question. Closing an answered
  question is accepted. Reads (`openDigest`: the no-argument call, the sleep
  note) leave answered questions out. Suggestions the user declined
  (`lead.dismissed`) are left out, and the answer tells the lead which.
- A digest stored as lines (`needsYou`, `now`, `news` as strings) still
  reads: each `needsYou` item is a question with `id` `q-` plus an FNV-1a
  hash of its text in base 36, the text as `title`, empty `about` and
  `question` and the options as labels; each `now` line is a track
  `s-<n>` with an empty title; each news string takes `updatedAt` as `at`.
  The UI derives the same ids. The next write stores the new shape and
  removes the two old keys.
- The server never asks the lead to update the digest.
- `avatar` (`{ icon, color }`) is the face the user picked, written only by
  `lead.avatar`, which is the user's alone (it refuses a call from a session,
  `403`). It takes `sessionId`, `at` (the `lead.at` the user saw), `icon`
  (one of `LEAD_BOT_KEYS` or an `extensionId:packId:iconId` reference) and
  `color` (one of `LEAD_COLOR_KEYS`, a `#rrggbb` hex, or null) and refuses
  anything else (`400`). A reference must name an icon of an enabled, approved
  extension on the machine that holds the lead: `400` when it does not, `503`
  when the catalog cannot be read. Under the metadata lock it
  refuses with `409` when the session is no lead or its `at` differs, and
  otherwise writes the whole avatar, null as `none`. The key lists mirror
  `packages/ui/src/lib/leadAvatar.ts`; a test pins them equal. Digest and
  answer writes are merge patches of their own keys and leave it alone.
  Without it the UI derives the face from `at`.
- `lead.handover` is the user's alone: it refuses any call that comes from a
  session. It refuses a lead, a session another session runs, a subagent
  session, the lead itself and a lead with a staged undo (OpenCode would take
  the note without waking it). Hand-overs of one session run one at a time. It
  denies the session the question and secret tools, allows it the report tool, links it as the lead's
  `ownWork` child and wakes the lead with a note naming the session; when the
  link or the wake fails, the session gets its permissions and its place back.
  A session running at that moment returns its answer to the lead through
  dispatch results, counted from its last idle record.
- A lead whose agent has the `openchamber` tool gets two instruction entries:
  the lead rules (`leadGuidance`) and its brief. A session that is no
  lead, or whose agent has no tool, has both removed. Unknown metadata leaves
  both as they are.
- `work.name` on a lead renames the session itself, unless the user named it
  (`workTitle.by === 'user'`). Every other session keeps the rule that
  `work.name` never renames a session.
- Sleep compaction runs only for an idle lead whose context is at least
  300,000 tokens, or three quarters of a smaller window, once its provider cache
  has run out (the model's cache lifetime plus 30 seconds; when the lifetime is
  unknown, 5 minutes for a Claude model and an hour for any other). The global
  `leadsAutoCompact` setting (Settings → Chat → Leads) turns off this sleep
  compaction. A working lead is compacted only by OpenCode, when its window
  fills: a fixed 160k limit was tried (2026-12) and compacted a lead on a
  large window every few hours, down to 28 minutes after a model switch.
  It is read from `settings.json` on every sleep,
  before any other read or request, so turning it off stops a lead already
  waiting. A missing file or key means on; a read that fails skips that sleep
  instead of compacting, and the next readable read decides. The wait
  follows the model of the last turn, the threshold the one selected when it ends. A turn that starts
  cancels the timer; a session the user keeps warm, one that is running again,
  one that is archived and one that is no lead any more are left alone.
  Sleep requires a confirmed empty OpenCode inbox just before the request.
  Compaction drains queued input, including quiet `waiting` reports sent with
  `resume: false`, and can start an assistant turn. Leave that input for the
  next turn, whose idle event schedules sleep again. Overflow compaction during
  a turn stays with the model. A sleep compaction is a quiet turn
  (`../event-stream/quiet-compaction.ts`): the lead shows no activity, no
  notification goes out, and a lead that was read stays read.
- The timer lives in memory, so on every connect of the global event hub
  (`resumeSleep`) every unarchived lead gets its timer set again, counted from
  the later of the idle this runtime saw and the end of its last answer in the
  context (with or without tokens), or from now when neither is known or the
  context cannot be read. A timer is replaced only once its replacement is
  ready, so a failed read keeps the one a lead has. A turn
  that ran while the stream was down therefore moves the deadline, and a lead
  asleep past its cache gets a timer of zero. It goes through the same timer
  and the same checks as a lead that just went idle.
- When the timer fires, the runtime reads the model and the history again and
  counts from the newest message of any kind. When that and the lifetime it
  reads now say the cache is still warm, it sets the timer for the rest and
  compacts nothing. A second
  server on the same data folder, such as `bun run dev` beside the desktop app,
  sees none of the other server's turns as events and reads no busy state from
  its OpenCode, so this read of the shared history is what keeps it from
  compacting a lead the user is talking to. It also covers a lifetime read while
  OpenCode's model list was still loading, which falls back to 5 minutes for
  `claude-agent`.
- Restore reads the [session index](../session-index/) and falls back to
  OpenCode's paged root list if the index cannot answer. An incomplete
  inventory leaves existing timers alone and retries with backoff while the
  stream is connected. A disconnect drops the retry and invalidates any
  restore still in flight; the next connect starts a fresh read.
- The compaction hook in our OpenCode plugin asks
  `POST /api/openchamber/agent-tool/lead-compaction` on every compaction. Only a
  compaction this runtime started within the last 2 minutes, for a lead that
  has a brief, gets a note, and only when the session's running compaction
  carries the input id the runtime sent with its request; every other one, a
  context that cannot be read, and any failure to ask fall back to the
  model's summary.
- Workflow runs start without approval when `agentWorkflowAutoApprove` is on
  (every session), or when `agentWorkflowAutoApproveLeads` is on and the
  proposing session is a lead.

## Decisions

### Why an agent may start a lead but not make one of an existing session

Users ask their agent to start a lead for a direction. A new session carries
no history that the mark would re-frame, and the user asked for it. Marking an existing session
would hand an agent the choice of who directs work, so that stays in the
session menu.

### Why the lead reads its board and not only its reports

A report says what an agent claims at the end of its turn. An agent that
stands idle, a wait that outgrew its estimate and spend without a result
produce no report of their own, so they show only from outside. Reports still
carry the results and the proof.

### Why the digest is metadata and not part of the brief entry

OpenCode resends an instruction entry's whole value whenever it changes. A
digest inside the brief entry would resend the whole brief each time
the lead changes a question. The digest is what the user reads, so it
lives where the UI already gets live session state.

### Why sleep compaction writes its own note and not a model summary

A lead often sleeps for hours with hundreds of thousands of tokens of
context. Waking it reads them all cold, which spends subscription quota as
well as money, and a model summary costs one more full read. What a lead
needs after sleeping is already written down: the brief (an entry, kept
through compaction), the digest, and its children's states. The note says
where the full history is (`session.messages`); OpenCode keeps the recent
tail verbatim beside it. A lead with no brief still sleeps, with the model's
summary: the digest is written for the user and cannot stand in for the
conversation, and one summary read now saves the same cold read at waking.

### Why an unknown cache counts as an hour and not as 5 minutes

Most providers keep a prompt cache past 5 minutes and do not say how long:
OpenAI still answered most requests from it after 30 to 60 idle minutes. A wait that is too
long costs one cold read; one that is too short throws away a conversation that
was still cheap to continue. Claude is the exception with a documented 5-minute
default. Session warming keeps its own 4-minute guess, because there a ping
that comes too late is the costly mistake.

### Why the small-window threshold is three quarters and not a lower share

A lead wakes from a compaction with 70,000 to 90,000 tokens when its rules,
tools and kept messages are large. A lower share would compact a 128k model
again after every turn; OpenCode's own automatic compaction starts at 85%.

### Why the last checks and the request share the lead's archive queue

An archived lead keeps its mark, and a prompt that does not come from the
user, such as a queued send, runs a turn without restoring it, so its next
idle arms a timer again. So the archive is decided when the timer fires, in
the session's archive queue (`runForSession`,
`../openchamber-sessions/session-archive.ts`): the quiet mark, the session
record, the running sessions (once the mark is set, the quiet filter hides a
turn that starts from the event stream), the legacy archive file laid over
the record (`archivedWithOverlay`, as in the session index), then the
compaction request. An archive, restore or legacy migration made by this
server lands before these steps or after the request, never during the
folder-trust wait inside the guarded fetch, and the mark, which the quiet
filter keeps for 30 seconds, is set only once the queue lets the attempt in.
A record or archive file that cannot be read skips the compaction.

### Why dispatch, acknowledgement and completion are told apart

The queue waits for OpenCode to acknowledge the request, which it does once
it has admitted the compaction; the compaction completes later, as a quiet
turn whose hook asks for the note. Each request gives up after 10 seconds.
Before dispatch, the moment the guarded fetch hands the request on after
folder trust (`noticeWhenSent`), a passed deadline means nothing was
sent: the note and the mark are cleared, and the aborted signal stops the
request if folder trust answers later. After dispatch, a passed deadline
leaves admission unknown, so the note and the mark stay for a compaction
OpenCode may still run and expire on their own, after 2 minutes and 30
seconds. Either way the queue is released and Archive goes ahead. Because a
kept note may outlive a request OpenCode never admitted, the runtime sends
its own input id with the request and the hook's callback hands the note only
to the running compaction with that id, so a user's `/compact` or an overflow
compaction in that time gets the model's summary.

### Why an archive stops only an attempt under way

Cancelling the timer on `session.archived` would drop the sleep of a lead the
user restores before its cache runs out, and so would moving the generation,
which `arm()` checks too: a reconnect that sets a replacement timer meanwhile
would lose it. So the event stops only attempts whose timer already fired,
every one whose request has not gone out, also an older one a reconnect
replaced: their last check before the request reads that, and a request
still waiting on folder trust is aborted, so it never goes out. Once the request is
dispatched, the archive is left to OpenCode. An archive made outside
this server, straight against OpenCode or by another server on the same data
folder, whose event arrives only after the request went out, can still race
the compaction; closing that needs OpenCode to refuse to compact an archived
session.

### Why the lead's own acts are named and not judged by cost

An earlier rule sent every piece of work to an agent, whatever its size,
because a lead allowed "small" work judged a whole task small and rewrote
seven files. That made a lead with a small standing duty hire a worker to
move two files. A rule that let the lead weigh "would a brief cost more
than the act" failed the other way in live runs: a lead read it, called a
whole site build quick and spent twelve minutes building it, with nobody
checking the result. So the rule names what a lead does itself: a quick
check, the one routine act a duty it designed calls for, and its answers
to the user. Producing or changing what the goal asks for goes to an
agent, however short. That costs more on a tiny job (a worker and a check
took about four times the tokens of the lead sorting twelve notes itself),
and it bought a second pair of eyes: in the same runs the lead's check
caught a mistake its worker had reported as clean. The user can still say
"do it yourself". Refusals are a rule in the text and never a ceiling on
what a child's agent may do: users give their subagents permissions on
purpose.

### Why leads ask about models by default

When `leadModelApprovalEnabled` is false, the next context sync omits the
whole "Models and spend" section and the authority rule that autonomy agrees
no models. Users with their own delegation rules can then rely on those rules
without a second policy. Limits the user set on models bind in either mode.
The brief stays intact.

A lead left to pick "a strong one" and "a cheaper one" chose differently from
one child to the next, a cheap model where the user wanted their strong one,
and the user saw the mix only in the sidebar. Which model spends whose money
is the user's call, so the lead settles it once per lead session, on one
card with a proposal built from the user's default and favorites and from
remaining quota, and keeps the agreement in the brief, so it survives
compaction. Later tasks reuse it. The agreement is due before the first
agent starts, not before anything happens: a duty that needs no agent, and
the design itself, go on without it, so a user with a small duty is not
asked to choose models for work that uses none; models the user already
named need no card, and hold for every later task. Within the set the lead
chooses by the kind of work and remaining quota, not price: on a
subscription the cheapest model means little. In live trials a lead that was only told to agree on
models dispatched immediately, so the rule says no agent starts before the
answer. A plan approval such as "execute", autonomy, urgency, a default
model, a request to delegate, a workflow approval or a dispatch with
`model` omitted is not an answer to the card. A subagent for a quick lookup
may start before the answer, so the lead can size the work meanwhile. The
`model` parameter description is shared by both modes, so it names the
user's models and limits and no approval. Nothing here is enforced in code: a Squad checks its roles
against a list the lead itself writes.

### Why authority comes first and constraints carry their scope

With the lead's mandate described as "routine matters" far below the
procedures, a lead took an unfamiliar technical choice for the user's, passed
its children's questions on, and applied a limit kept for other work as a ban.
So what it decides stands before the procedures, an earlier constraint is
checked at its source before it is carried over, and the brief keeps whose it
is and what it covers. Leave to work autonomously was not made a blanket
approval: a prohibition that does cover the work, a refusal and a limit the
user set on models stay the user's to lift.

### Why the rules start from designing the organization

Rules ordered by what woke the lead ("a report: do this; a wait: do that")
produced a dispatcher: it reacted to each message and never asked how the
work should be organized, proved or supervised, so a team of twelve met the
same broken build path one by one. The rules now state the role (own the
goal, organize, judge), have the lead design the organization before
anything starts, in proportion to the goal, and supervise that organization
from `lead.board`. Particular lessons (time the proof path, one owner per
shared part, hand out chores) are left out on purpose: they follow from
"design how results are proved and who owns what is shared", and a list of
them would fit one kind of work only. What to do when something arrives is
one short section after that. A duty with no end and work that is not code
are named in the role, because rules that spoke of branches and pull
requests read as if a lead were only for repositories; the code-specific
part is its own section.

### Why questions are patched by id and not replaced whole

A lead after a compaction does not remember its queue. While a call replaced
the whole digest, such a lead wrote the one question it had in mind and the
others, still unanswered, were gone. A patch touches only the ids it names,
and the no-argument call gives the queue back to a lead that lost it.

### Why an answer names a card revision and not its id

A lead asks the same id again after reading the answer. An answer recorded by
id hid that new card too. With the revision in the record, the old entry names
a card that is gone and hides nothing. That needs a card set again to be a new
revision when it changed or when its current revision is answered, so its
`at` moves; an unchanged, unanswered card keeps its age.

### Why the face is written by an action and not by a UI metadata patch

A merge patch from the UI deletes a key it sets to null, is computed against
what the UI shows, and lands on whatever `lead` is stored when it arrives, so
no color was lost, a lone color could be stored, and a pick could land on a
mark made again. The action writes the whole avatar under the metadata lock,
only for the mark the user saw, as `lead.answer` does for answers.

An extension's icon key stays in metadata while the extension is missing or
paused, so the same choice can render when the pack returns. The catalog is
needed only when the user saves an extension icon. A remote lead's request
goes to its own machine and checks that machine's catalog.

### Why the server records answers, before the lead is woken

The UI used to send the answer first and then write the whole `answered` list
into metadata. A lead that set the same card again in that gap found it
unanswered, kept its revision, and the late write hid it; two clients
answering different cards at once overwrote each other's list. `lead.answer`
merges each change into what is stored under the digest's own update, and the
UI calls it before the wake, so the lead always sets a card again against a
list that already holds the answer. A failed send takes the keys back out, so
the cards stay in the queue.

### Why a question requires about

Leads wrote one-line questions about a subject the user had never seen, in
labels that meant something only inside the lead's conversation. The user
reads a card hours later with none of that context, so a card that does not
say which part of the product it is about is refused where it is written,
with the reason, while the lead still knows the answer.

### Why the rule names the wake instead of stamping messages

The lead rules are sent once, and an unchanged entry is never sent again, so a wake turn has to recognize itself from the message that started it. Naming those messages in the rule is one edit. Stamping each wake as a background turn would touch every producer, and OpenCode builds the `<background-result>` and `<subagent>` reports itself, where OpenChamber cannot add the stamp. The list lives in the rules alone: a copy in the `lead.publish` description left out Squad wakes and read as the full definition.

### Why the lead decides on every background turn whether to publish

A reply to a turn the user did not start stays in Activity, which the user
rarely opens. Told only to publish replies "for the user" and keep
"intermediate progress" out, a lead counted almost everything as progress:
a question to the user, the answer to one of theirs and a blocker all sat in
Activity for hours. So the rules ask one question at the end of each background
turn and name the replies that always go out through `lead.publish`. A decision
is published along with its card: the card holds the open question, Chat tells
the user it is there. Publishing every turn was rejected, because it turns Chat
into a feed the user stops reading.

The rules alone depend on the model, so the server also reminds the lead about
the two cases it can tell for certain: an open card and a cancelled
legacy publication. A question mark in an unpublished reply was left out as a guess.
The server does not publish the reply itself, because the lead wrote it for
Activity and it may hold what the user should not have to read.

### When a lead returns to its work

Every report used to start a lead turn, so the lead's attention followed its
agents' turn ends. Blocking questions and missing results reach the lead
between turns. The last work stopping wakes an idle lead only when nothing
else wakes it (`../watch/`). OpenCode already wakes the lead for its own
background commands. By default, one delegated prompt or one squad call
brings the lead back once. A squad reports its goal, counts, problems and
hand-off together. `wakeOnDone:false` skips the completion wake. On
`lead.board` a running session or squad batch shows its finish wake.
`lead.wake {item:"squad_…#1",wakeOnDone:false}` clears it; `true` sets it.
The result stays on the board. For separate calls, `wait.start` with
`source:"alarm"` and `when:{all:["ses_…","squad_…/key"]}` waits for all
listed work. `{squad:"squad_…",afterMinutes:60,endedBelow:10}` checks the
whole squad once and wakes the lead only if it is behind.
A script wait remains for a condition only
the lead can name. For a duty with no end the rules name a scheduled task with a check
command (`../scheduled-tasks/`): it costs no model call while the check
finds nothing, which a wait that the lead re-arms each time would.

### Why Squad is one of the lead's own means

Three texts said a Squad was only for an explicit request, so a lead with
many similar tasks never weighed one and ran a dozen
separate children instead. Choosing how to organize the work is the lead's
technical call, like choosing between an owner and a subagent, so the rules
list its means side by side with what each fits.

### Why a lead gets no general dispatch, wake and workflow guidance

Those texts tell an ordinary session to do small work itself, to repeat what
waits on the user in every reply after a wake, and to ask through forms and
pages that hold the turn. A lead's rules differ: work goes out, the digest
holds what waits, and questions go on its cards.
Both in one context, models followed whichever they read last, so a lead
gets its own rules only (`buildKnowledgeEntries` in `../session-knowledge/`).

The memory rules split the same way. "Save user corrections" made a lead store
a correction to its own reporting as a global memory, where it would steer
every other session. A lead is told to keep those in its brief, which survives
compaction and ends with the lead.

### Why changes go to child sessions and not to subagents

OpenCode's default depth limit lets a subagent start none of its own, so its
work needs the lead to carry it to a reviewer and back. A child session has no
OpenCode parent, so the limit counts from zero and it returns finished work.

### Why a compaction during a turn gets no state from us

The model that writes that summary reads the whole conversation, where the
lead's `lead.digest` calls and its children's reports already are, and
OpenCode's summary template asks for work state, including uncommitted
changes. A state block added to the request would be summarized again with
the rest. What the summary drops on purpose is environment such as the
session id, which the lead gets again from the environment; the way back to
the full history is one of the lead rules (`leadGuidance`), so it holds after
any compaction. The history read starts from the last turns, because a lead
lives for weeks and reading all of it into the context would refill it.

### Why a brief edit updates instructions immediately

Waiting for compaction left the lead with outdated user corrections. Before
the board took over status, 88% of brief writes tracked work. Keeping status
on the board and decisions in their own entry cuts repeated copies. OpenCode
adds the whole changed value to history. A 1,000-byte ASCII brief measured
1,423 bytes with both example paths and the instructions. Path lengths vary.
Comparing the entry before writing means an unchanged sync adds zero bytes.

### Why only the lead actions throw inside a script

A script that did not parse the returned string went on after a refused
write. Throwing for every action would break scripts that read `ok: false`
answers today, among them saved script waits, and partial failures whose
`data` says which session was created. A lead write has no such reader.

### Why handing over goes through the control route and not its own route

The agent-tool routes are registered before the UI's authentication, so a UI
route there would skip it, and the server's wiring files may not grow. The
control route is already authenticated for the UI and the CLI; the action
refuses calls that come from an agent's session.

### Why a lead's name is its session title and not a separate field

A separate direction name would show only where the code reads it, and the
tabs, Cmd+P, search and notifications would keep the old title. The session
title is shown everywhere already, and the user's own rename is already
recorded as `workTitle.by === 'user'`.

### Why auto-approval for leads is a second switch and not a third value

`agentWorkflowAutoApprove` is a boolean that older clients read and write.
A three-valued field would be dropped or overwritten by them; a second
boolean keeps both working, and the Settings control shows the pair as one
choice of three.
