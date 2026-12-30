# Message search

Full-text search over this server's conversations. OpenCode 2 searches session
titles only, so the server keeps its own index.

## What is indexed

User messages and the text of settled agent replies, for root sessions. Tool
calls and their output, agent reasoning, attached context records and subagent
sessions stay out (maintainer decisions, 2026-10-01 and 2026-11-28). Schema 5
drops any `role = 'reasoning'` rows and `meta.reasoning` left by earlier
versions and runs `VACUUM` when reasoning was present.

### Why SQLite runs in a worker thread

`node:sqlite` operations are synchronous, and on a large trigram index (hundreds
of megabytes) backfill writes, schema migrations, `VACUUM`, and FTS queries can
stall Electron's main-process event loop. `worker-store.ts` spawns
`store-worker.ts` (compiled to `store-worker.js` in production builds) via
`node:worker_threads` and proxies every store call over `postMessage`. In
uncompiled Node test runners where `.ts` files import `.js` specifiers, it falls
back to the in-process store.

### Why the worker closes after ten quiet minutes

The desktop server keeps running after the app quits, often overnight with
nothing to index. The worker's isolate, its SQLite cache and the open file cost
about 10 MB. `createIdleClosingStore` closes the worker once no call ran for
ten minutes and opens it again for the next call; a call in flight always keeps
it open, and a reopen waits for the previous close. The first open still
happens when search starts, so a broken index is reported at once.

### Why the worker checks its input without zod

`store-worker.ts` is its own isolate for as long as search is on, and anything it imports is loaded a second time there. zod alone took that isolate's heap from about 4 MB to 7 MB, for one check that `indexPath` is a non-empty string; a plain type check does the same.

### Why user text drops a trailing terminal context

Older builds appended the user's terminal selection to a prompt inside
`<terminal_context>`. That text is source material, not what the user wrote,
so it is stripped before indexing, the same way `session-assist/context.js`
strips it.

Scale, measured 2026-10-01 on a synthetic 9072-session / 196k-message index:
a rare word answers in 1 ms, a very common one in 15 ms (max 25), a
single-session search in 12 ms, and the file is ~560 MB (the trigram index is
about five times the text; a word tokenizer would be ~200 MB but loses in-word
and CJK matching). A full backfill of 189 root sessions against a real
OpenCode took 13.7 s and 700 requests with no event-loop block over 50 ms;
blocking is bounded per page, not by session count. To bench against a
throwaway OpenCode: `env -i HOME PATH TMPDIR OPENCODE_SERVER_PASSWORD=<throwaway> opencode serve --port 4999`
(Basic auth user `opencode`).

## On by default

Search is on unless `messageSearchEnabled` (instance scope, `settings.json`)
is `false` (`isMessageSearchEnabled` in `settings/settings-helpers.js`). A
settings file that never mentions the key belongs to a user who never chose
and gets the default; an explicit `false` is a choice and stays. The settings
response always carries the resolved value, because the client keeps its own
copy of the switch and has to follow the server's: without that a client that
remembered the old default would show the switch off while the server indexed.
The client's own default stays off, so a runtime with no OpenChamber server
(VS Code) offers no message search. Off means no index file is opened, no
event is looked at, no backfill runs, the route answers 503, and the UI shows
no message search (no Cmd+P group, Cmd+F left alone).

### Why on by default and not opt-in

It was opt-in so that indexing cost nothing on weak hardware unless asked for
(maintainer decision, 2026-10-01). Since conversation search came to the
sidebar and Archive, message text is half of what a search finds, and a user
who never opened Settings got the weaker search without knowing why
(maintainer decision, 2026-11-12). The cost that worried us is bounded: the
backfill starts from the newest sessions, pauses between pages, and never
blocks the event loop for long; the index is about 90 KB per conversation and
its size shows under the switch, with Rebuild beside it. Reasoning stays
opt-in, since it can make the index several times bigger.

The runtime reads the setting at startup; `persistSettings` calls
`setEnabled` when the key changes. Switching off aborts the indexer's requests to
OpenCode, stops it, closes the file and keeps it. Switching on
opens it and walks the session list, which re-reads every session changed
while search was off and drops deleted ones. Start, stop and delete run one
after another in the order asked. The status endpoint waits for that queue,
so it answers with the state a switch or delete just asked for produced, not
the one before it. Shutdown aborts in-flight session reads too, since a
frozen OpenCode never answers them, and waits for lifecycle overlays before the
file closes under them.

## Ownership

- `sqlite.ts` also supplies connections to `../orchestrator/`. Only those
  writers opt into immediate transactions. Search owns its own file and
  keeps deferred transactions so rebuilding the index cannot reset history.
- `sqlite.ts` opens the builtin SQLite (`node:sqlite` on Node and Electron,
  `bun:sqlite` on Bun). No dependency; without either the runtime reports
  itself unavailable and the route answers 503.
- `store.ts` owns the file `<dataDir>/message-search.sqlite`: `sessions`,
  `messages`, and an external-content FTS5 index with the trigram tokenizer
  (any 3+ characters inside a word, any script, case-insensitive). The schema
  version lives in `meta`; schema 4 migrates schema 3 in one transaction to
  preserve indexed rows and cursors. Reopening also completes a schema 3 file
  that already has either lifecycle column from an interrupted development
  migration. Unknown older files rebuild because the file is derived. Session
  rows retain archive state and whether it is known. SQLite keeps its
  write-ahead log and shared-memory index in `-wal` and `-shm` files beside
  the index; deleting the index removes all three, and the reported size adds
  them. Settled message text is immutable, so a re-read writes a row only
  when its text changed.
  It also builds snippets: FTS5's `snippet()` counts trigrams and cuts a hit to
  a few characters, so the window is taken in JS on the returned hits.
- `indexer.ts` keeps the index in step with OpenCode.
- `runtime.ts` follows the setting, wires the indexer to the global event hub
  while on, answers queries, reports status (state, file size, progress) and
  deletes the file (while on, a fresh index starts at once: "rebuild").
- `routes.ts` serves `GET /api/openchamber/message-search`,
  `GET /api/openchamber/message-search/sessions`,
  `GET .../message-search/status` and `DELETE .../message-search/index`.

### Why prepared statements are cached per SQL string

A backfill runs the same few statements tens of thousands of times, so the
wrapper prepares each SQL string once and reuses the statement. Preparing per
call would put the parse cost inside that loop.

### Why SQLite exposes native rows

SQLite column affinities do not guarantee types in these tables. Reads preserve
the driver's column-value records, including blob cursors and text timestamps.
The grouped queries select `sessionId` explicitly and use its native value as
the grouping key and SQL binding. Cursor comparisons retain JavaScript's
numeric, lexical and bigint rules. Directory totals retain string key coercion
and the existing behavior of inherited keys. Only snippet construction needs a
string body, so it keeps the existing `TypeError` for other SQLite values.

The OpenCode client declares `message.list` cursors and `session.message.get`
message ids as strings. Its query encoder sends byte-array cursors as indexed
parameters, and its path encoder sends byte-array anchors as comma-separated
segments. Filtering them would change what the indexer sends.
The indexer declares the transport inputs locally and parses the SDK responses
with its own schemas before using them. The archive event timestamp falls back
to `null` for missing or invalid values, including non-finite numbers.

The server check includes Node types only. The Bun constructor contract here
describes the database and statement methods this adapter uses, including
nullable reads, without importing unavailable `bun:sqlite` declarations.
Runtime selection still probes Node first, then Bun, and caches `null` if
neither can open an in-memory database. Failed probes keep that cache at `null`.

### Why routes use a structural HTTP contract

This workspace has no Express declarations. The route registrar describes only
the request, response and registration methods it uses, following the server's
other typed route modules. Query types come from the existing Zod schema, and
result types remain inferred from the runtime rather than claiming validated
SQLite rows. `contracts.ts` names the route's search inputs, including string
exclusions: JavaScript inference otherwise treats the runtime's `exclude = []`
as `never[]`. Request parsing, defaults, cursor validation and own-property checks
remain at the route boundary.

Thrown values may carry a non-string `message`; the error guard checks only
property presence so the existing truthy-message fallback and JSON value survive.

## Keeping in step

- Live: `session.idle` and a settled assistant step (`message.updated` with
  `time.completed`) queue that session, debounced; a sync reads each message
  type (`user`, `assistant`) from its stored `cursor.next` onward. OpenCode
  returns a cursor with every non-empty page, so no cursor format is assumed.
- An assistant record without `time.completed` is still being written: it is
  not indexed and the cursor does not move past it, so the next sync reads it.
- Each cursor is stored with the id of the message it points after. OpenCode
  answers a cursor whose message is gone (a revert followed by a new prompt
  deletes the tail) with an empty page, the same as "nothing new". So an empty
  page checks that message: when it is gone, or OpenCode rejects the cursor,
  the session is reset and read again from the start, once per sync. Before
  schema 3 an empty page was taken at its word and such a session was never
  read past that point again.
- A revert hides the conversation's tail and the next prompt deletes it: a
  changed revert boundary resets the session, and while one is set nothing at or
  after the reverted message is indexed and no cursor is kept. When the
  reverted message itself cannot be read the boundary is unknown, and nothing
  is indexed for the session rather than text the user took back.
- Background: on every (re)connect the session list is walked and sessions
  changed since they were read (`time.updated`) are queued behind live work,
  one at a time with a short pause. Sessions the index holds that the list no
  longer has are dropped, but only when the whole list arrived; a failed page
  is not an empty list.
- `session.updated` (rename, move) and `session.deleted` apply directly.
- A completed session-list walk records archive state for every root session,
  including rows without indexed messages. A failed page writes no lifecycle
  state and retains the prior state. Each walk and individual session read
  captures the lifecycle revision before it starts; archive or restore events
  received while that asynchronous read runs win when the snapshot commits.
  The latest committed mutation stays per session so a later full walk cannot
  reopen a stale, older individual read. Deleted sessions release that entry
  after every older lifecycle reader finishes.
- The legacy archive store is folded over OpenCode's records before walks,
  individual reads, and live lifecycle events record them. A live event keeps
  the prior effective state visible until that asynchronous overlay succeeds;
  an overlay read failure publishes nothing. Explicit legacy `null` entries
  restore a session, while missing entries preserve OpenCode's state.
- The indexer reads raw `session.archived` events from the hub envelope's
  `payload` to take OpenCode's own archive time from `created`: the server
  translator (`event-stream/translate-v2.js`) keeps only the session id and
  replaces a missing `created` with the time it received the event. Translated
  `session.unarchived` events are read normally. This is the only exception
  here to the translated-event boundary. The wire payload has `data.sessionID`
  and `created` (`node_modules/@opencode/schema/dist/event.js:27-35`); the UI
  translator confirms the archive pair at
  `packages/ui/src/lib/opencode/events.ts:367-371`.

### Why the OpenCode client is built per call

The client is created at each use instead of once at startup, so a restarted
or re-pointed OpenCode is picked up as soon as it exists. The directory goes
into `x-opencode-directory` URI-encoded because OpenCode 2 scopes requests by
that header and rejects non-ASCII header values.

### Why an unusable record is skipped instead of failing the session

Each record is parsed for the fields the index uses; anything else on it is
ignored. A record this reader does not understand carries nothing it can
index, so it is passed over and the rest of the session stays searchable.

### Why a location-less event has no directory

The hub envelope names the event's directory, and uses `'global'` when the
event has no location; the indexer reads that as the empty directory. When
the envelope has none and the translated payload carries
`properties.directory`, the payload's directory is used.

## Queries

Hits carry the message id; pages are cut by row id, since a reply and its
reasoning share a message. Every word of the query must occur; words shorter than three characters cannot
be looked up and are left out, and a query made only of them answers
`query-too-short` rather than everything. Newest first by default; `before`
pages by creation time with the message id breaking ties, so pages never
repeat or skip. Snippets mark matches with U+E000 / U+E001 and are plain text.
The markers are private-use characters, which ordinary text cannot contain,
and they are not markup, so a snippet is never rendered as HTML. A snippet is
cut in JS rather than by FTS5's `snippet()`, because that counts trigrams and
cuts a hit to a few characters. Where lowercasing changes a string's length
(rare scripts), offsets would drift, so that text is returned unmarked.
The grouped endpoint filters lifecycle, directory and role before grouping. It
uses the newest matching row per session as its representative and counts
distinct message ids, so a reply and its reasoning produce one match count.
Archive state that is still unknown appears only in the `all` lifecycle. Its
repeatable `exclude` parameter accepts at most 200 session ids. Excluded
sessions remain hits but leave the first page's totals and directory counts.
The grouped page walks the chronological message index, chooses each session's
globally newest filtered match, and applies the cursor to those representatives.
It stops after `limit + 1` distinct sessions. A separate indexed lookup counts
matching messages only for the selected sessions. Totals inspect at most 20,000
matching rows and return `null` when they reach that cap.

### Why grouped search reads message bodies after paging

The chronological scan visits earlier pages and repeated matches in a session.
Only the selected row keys need full text. A single batch fetch uses the same
read transaction so a concurrent rebuild cannot change what a key refers to.
The scan supplies the final order, avoiding a second sort with full bodies.

### Why a snippet centres on the longest term

In "git rebase" the rare term says more than a short one that also matches
inside "github", so the window is centred on the longest query term. The cut
is then extended to whole words at both edges.

## HTTP

`GET /api/openchamber/message-search` takes `q` (every word must occur, each
three characters or more), `session` (only this session), repeatable
`directory`, `role` (`user`, `assistant` or `reasoning`), `lifecycle`
(`active`, `archived` or `all`), `reasoning=0` (leave reasoning hits out while
the reader hides them), `order` (`desc`, newest first, or `asc`), `before`
(a previous answer's `next`, `<createdAt>:<id>`) and `limit` (1..200, default
20). It answers `{ status: 'ok', hits, next, index }` or
`{ status: 'query-too-short', hits: [] }`, and 503 when no index runs: search
is off, or this server has no SQLite. Each hit carries `matchCount`, how many
times the query's words occur in its text (each word counted on its own, in
any case, without overlap), which the chat's search bar counts and steps
through.

`GET .../message-search/sessions` groups hits by session. It requires `q` and
takes the same `directory`, `role`, `reasoning`, `lifecycle` and `before`,
plus `exclude` (up to 200 session ids left out of the first page's totals and
directory counts) and `limit` (1..100, default 20). Its `next` is
`<createdAt>:<sessionId>`, and it answers `{ status, hits, next, totals, index }`.

`GET .../message-search/status` answers
`{ state: 'unsupported' | 'off' | 'on' | 'failed', sizeBytes, index }`.
`DELETE .../message-search/index` deletes the file and answers the status
afterwards; while search is on a new one starts at once.

Repeated query keys arrive as arrays, so every field accepts the shape it may
take.

## Storage hygiene

When backfill in `indexer.ts` deletes dropped sessions, it calls `optimizeFts()` (`INSERT INTO messages_fts(messages_fts) VALUES('optimize')`) once after the deletion pass. When `store.ts` closes, it checkpoints WAL (`PRAGMA wal_checkpoint(TRUNCATE)`) and runs `PRAGMA optimize` unless `skipMaintenance` is set (used by `deleteIndex()` right before unlinking the database).

Freed pages go back to the disk only on the idle close (`close({ reclaimSpace: true })` from `createIdleClosingStore`), when at least 1024 pages are free. A new index file is created with `auto_vacuum = INCREMENTAL`, and the idle close gives back at most 8192 pages (32 MB at the default page size) with `PRAGMA incremental_vacuum`. An older file without that mode is rewritten once with `VACUUM` into it, and only when a quarter of it is free; the schema 5 migration's `VACUUM` converts it as well.

### Why space comes back incrementally on the idle close and not with VACUUM on every close

`store.close()` also runs on server shutdown and when search is toggled off, where a user waits for it, so those closes never reclaim. A full `VACUUM` rewrites the whole file: 0.3 s on a 116 MB index on an M-series Mac (measured 2026-12-09), seconds on a 560 MB index or a slow disk, and a call arriving meanwhile waits for it. An incremental step frees 32 MB in about 80 ms without the rewrite, and the next idle close continues. In practice the waste stays small, since new messages reuse freed pages (a long-lived real index measured 0.2% free), so the one-time rewrite of an older file waits until deletions leave a quarter of it unused. Settings had no compaction button added: it would sit beside Rebuild for a problem users rarely have.
