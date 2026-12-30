# Work board

The `lead.board` action: one text about all work a session started, for its
lead. `lead.boardView` gives the same board as data to the lead panel. Both are a
projection over what other modules store. The only thing it owns is the
`board_marks` table in `<dataDir>/openchamber.sqlite` (`../orchestrator/`).

## Invariants

- When members queue, the first lines show working and queued counts for the
  team and each squad, plus the most common blocker and its known holder.
  Overview uses the same member counts and excludes coordinators and replies.
- The lead sees one row per squad. `item:"squad_…"` opens the result,
  obstacles, decisions and spend. A coordinated result appears once in
  To judge. `judged` marks that result through its timestamp and leaves
  task acceptance unchanged. Bulk judgment reports recent results it spared.
  The panel and individual reads still use the underlying tasks.
- An item is a squad (`<squadId>`), a task (`<squadId>/<key>`), an `ownWork` session (its
  session ID) or a workflow run (its run ID). IDs are stable, agents keep them
  between calls.
- States: `planned` (a dependency is unmet), `ready` (waits only for the concurrency limit, a
  lock or a pause), `working` (also while it waits on its own build or timer),
  `submitted`, `needs decision`, `stopped` (ended without a result or failed),
  `landed`, `dropped`. Ordinary silence leaves a claim `working` with
  `stuck: true`. A confirmed provider stall appears as `stopped` with
  `stuck: true` and `stalled-on-provider` during recovery, including on
  the coordinator's squad row. A session waiting on live work stays `working`
  regardless of its estimate. The lead chooses when to check a long wait
  through `wait.start` with `source:"alarm"`. Child and squad worker rows
  reserve space for the wait start and latest command output time when
  known. Opening the item shows the individual wait targets and any
  per-command output times available from the session.
- Sessions come from `lead.team`'s projection
  (`../session-lead/team-status.ts`). A session that is not a lead has no
  roster or recorded reports, so `observe.ts` feeds the same projection from
  `session.list { mine: true }`. That list has no report for a session on
  another machine, so one that is not running shows as finished, with a pointer
  to its transcript.
- A squad task is judged when the squad accepted it, which happens by itself
  for a pass without `requireAcceptance` or a check. Rework, new work and
  archive take an item out of `submitted` because its source changes, without
  a mark. `judged` marks the rest. A blocked task and a pass that waits for
  acceptance cannot be marked (`settledBy`): only the squad call releases the
  work behind them.
- `submitted` splits by `owed`. Work that is not finished (`partial`, a pass that
  waits for acceptance) and then negative verdicts are listed
  first. The rest is finished: a few rows and a count. `item: "unfinished"` and
  `item: "finished"` give a whole list, up to 24,000 characters. `judged:
  ["finished"]` marks that list except results of the last 5 minutes, which the
  owner may not have received yet. It is refused while a source cannot be read:
  the list would miss what is still open.
- A mark holds through the time of the result it saw (`through`). A newer
  result puts the item back.
- A follow-up task takes over only the attempt it names, also from a closed
  squad.
- Tasks of a closed squad are only counted. `item` still opens one by its ID.
- The board text stays within 6,000 characters. Each section leaves room for
  the ones after it and ends with how many it left out. A lead reads this
  text on request. Wakes carry no board summary.
- A missing result leaves the item stopped. Its detail quotes up to 2,000
  characters of the last assistant message as untrusted data. That is a
  quarter of the space for a final report, enough for a short explanation
  while leaving the transcript for longer answers. JSON quoting keeps line
  breaks, delimiters and status-like text inside a single value. This text
  never supplies a state or a report, and the alert points to the item.
  Dispatch carries the reply separately from earlier turns and notices,
  including through the remote outbox. A squad saves it on the attempt.
  A session excerpt needs a matching assignment ID. Delivery time cannot
  identify the assignment. A local detail can recover text from the latest
  100 records only if the user prompt matches the assignment. Missing or
  ambiguous text and older remote deliveries show as unavailable.
- `lead.boardView` (`user-board.ts`) is a user action: refused for an agent and
  absent from its tool. `stuck` covers failures, stalls, silent machines and
  correction limits. Lead decisions alone leave sessions in `agents` alongside
  planned and running work. `lists.runs` splits finished runs out of `finished`
  for clients that count agents separately. `squadTokens` sums known task
  usage before paging and filtering. `lists.waiting` removes sessions
  with user questions before paging; `waitingTasks` links them to squads. A squad task
  appears only when stuck, and `stuckTasks` counts those per squad; the panel
  shows squads themselves from `lead.overview`. Each list is bounded, more
  through `lists`. A waiting run with a decision is left out because the panel
  shows its card. A session that waits for a permission or an answer to its own
  form, a squad worker included, is left out too and named in `asks`: only the
  user can answer it. The lead's text still lists it. Causes are codes with
  their data; the UI words them.
- A source that cannot be read is named in the answer. The other sources still
  show. `complete: false` from the team is said too.

## Decisions

### Why the board is text and not data

A lead read full JSON from several actions and opened transcripts to put it
together. The board answers what to do next in one read. Scripts that need
fields use `lead.team` and `squad.status`. The panel needs rows it can open and
translate, so it has its own shape over the same items (`lead.boardView`).

### Why a mark stores a time and not a flag

A reused session and a retried task keep their ID. A flag would hide their
next result.
