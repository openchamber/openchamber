# Sync architecture, event handling & store update rules

## Scope

Managed restart notifications use `opencode-restart-resuming` only when every interrupted chat has an automatic continuation scheduled. `opencode-restart-interrupted` keeps manual guidance, including after a turn's recovery budget is spent. Both show the same persistent toast; the server owns eligibility and the client chooses the matching localized description.

This document covers the current client-side session/data architecture in `packages/ui/src/sync` and the rules for updating stores safely.

`sync-context.tsx` owns the provider's shared recovery refs, lifecycle effects and public exports. Its module-lifetime observers run in the module body after dependency evaluation. Runtime contexts keep their global identity in `sync-runtime-context.ts`. Event dispatch, routing, snapshots, and reactive readers own their mechanics outside the provider. `viewed-sessions.ts` keeps mutable view tracking private and exposes reads through accessors.

`session-reconnect-recovery.ts` owns the upstream-stream callback, including owner-scoped status-poll retirement, activity reconciliation, transcript invalidation and directory resync after a gap.

### Why provider effects keep their shared refs together

Bootstrap disposal, stream reconnect and the watchdog share recovery state for the provider's lifetime. Keeping those effects with their refs preserves the original dependency arrays and effect order without threading mutable refs through unrelated lifecycle hooks.

## Invariants

- The event pipeline translates and coalesces wire events without consulting store state. The reducer owns decisions about whether a snapshot already contains a delta, because it sees the state produced by all preceding events.
- A turn start or end (`session.execution.started|succeeded|failed|interrupted`) reaches the store only when its `durable.seq` is newer than every durable event the pipeline has received for that session. A copy or an earlier turn's end never settles, fails or restarts the current turn, and never shows its error under it.
- A full part snapshot separates the deltas queued before it from those queued after it. Merging across that boundary lets the snapshot overwrite text received later. A text snapshot that extends or repeats streamed text marks the next delta for overlap removal.
- A revert commit separates the session patches queued before it from those queued after it. Merging across it clears the staged marker before the commit reads it, so a commit to a boundary the window has not loaded leaves the reverted messages on screen.
- An ended text or reasoning snapshot retains the start time already streamed. Its own `start` value names the ending timestamp and cannot replace the real start.
- A repeated session-create event preserves title and usage learned since creation. An inbox delivery alone may move a synthetic message's creation time.
- Session-list trimming preserves sessions with pending requests or a transcript held in the store (`message[sessionID]` set) and excludes them from the limit. The composer follows a request's parent links to find subagent requests, and an open session reads its record from this list: the lead digest row, which lives in the record's metadata, vanished whenever a new session in the directory pushed the long-lived lead out as the oldest, and every later metadata event for it was dropped as unknown until a reload. Eviction uses creation time; ID-sorted array position can identify the newest session as the oldest.
- List records retain only the revert marker and omit revert file diffs, snapshots and session permission rules. These detail-only fields add storage and memory without contributing to list rendering.
- A fetched part snapshot cannot erase progress metadata received live after that snapshot was taken. OpenCode publishes some progress fields only when they change, so losing them can hide a subagent link until the call settles.
- A fork patch received while its initial record is being fetched requires another read. The global router cannot apply the patch before it knows the fork, so the first response alone can miss its metadata.
- Selection cleanup never reuses a revision captured before that session was removed. A recreated session cannot let an old send settle its new pick.
- A submitted-draft transition identity is published before closing the draft. Observers must not see a closed draft paired with the preceding transition.
- Viewport-anchor saving waits until the current synchronous selection finishes, but runs before the next session's restore effect. A newer selection invalidates that pending save.
- Reply-command continuation survives a block scrolling away or its session closing. The block and stream share a run-bound continuation identity so another client cannot wake the agent twice; a lost shell response after start leaves the events responsible for completion.
- Excel format-code length is bounded because scanning a crafted long code is quadratic. Unrecognized scientific, fraction and other rich number patterns keep the stored number, since applying an unrelated rounding pattern changes its value.
- Spreadsheet parsing keeps self-closing cells separate and matches full tag names, so an empty styled cell cannot consume the next cell and a row cannot match a row-group. ODF repeat runs expand only when they contain values and only within bounds, because spreadsheets pad unused space with repeated rows and cells.
- Excel serial dates account for the fictitious leap day in 1900. Values before serial 60 use the earlier offset; serial 25569 identifies 1970-01-01.
- File and selection chips receive a new identity when reattached after removal, so the composer recognizes them as new. Attachment names remain unique within a draft so each citation identifies one file.

## Decisions

### Why the composer reads pending requests across directories

The composer and transcript share one request reader for their session. Live directory stores supply the replyable payloads. The reader follows parent links from sessions with requests, using global session records when an ancestor's directory has no store. Request updates reuse those ancestry answers. Local requests keep their order, and location-scoped forms come only from the composer's directory.

A pending index entry for a descendant can ask for a targeted request read when its `sessionReadDirectory` is admitted and that directory's `requestCoverage` does not include the session. A child whose own directory is outside the projects resolves to its nearest admitted ancestor's directory: the requests are listed from the child's directory and stored with that ancestor, so the child's directory gets no store. Checking the child's own directory for admission instead left its request invisible in the parent's composer. Directory bootstrap status alone cannot tell whether it covered a child. VS Code's status endpoint cannot seed pending requests. On attach there, a global `session.active` read finds candidates without starting any locations. A failed discovery is retried when the connection recovers. Only uncovered active descendants with an admitted read directory get a request read. Coverage is added only for the sessions that read listed, so a skipped or failed read adds none.

Send follows the same parent links when it dismisses a native subagent's requests, even if the requesting store holds just the request and no session record. It still excludes operator and workflow branches and location-scoped forms. Optimistic removal targets the asking session and request ID together, including when another session shares the request ID.

### Why archived sessions resolve through the global store

Directory sync stores hold only active sessions, while archived sessions remain in the global sessions store for the Archive page. Opening an archived session by link cannot use the directory store alone: hooks, tool result loading, and session actions fall back to the global record and its resolved directory. Live directory state keeps precedence while a session is active; the fallback applies only when the live record is absent. A cold link publishes the fetched archived record into the global index, never into the live list, unless that session changed there while the read was in flight. Archived subsessions are listed and counted only under an archived parent (`viewedChildIdsOf`); an active parent keeps listing and counting its active ones.

### Why transcript order follows server sequence

OpenCode pages are ordered by insertion sequence, while message timestamps can contain clock skew and sortable ID prefixes can roll over. The loader reverses descending pages into transcript order, merges overlapping windows by identity, and decides which held records survive a replacing window from the read itself, never from their clocks. Live messages append in event order, above any record still waiting in the inbox: OpenCode admits a waiting record after everything already in the transcript, so appended below it a reply's next step sat under a prompt it did not answer and jumped over it at delivery, which moved the chat by a row. A history page with no record in common with the transcript goes above the waiting records for the same reason, and a delivery is placed again even when its creation time did not change, so a record admitted ahead of an older waiting one does not stay below it. A delivery moves a pending record to its admission position, and same-millisecond synthetic context is inserted before an already optimistic prompt. A prompt this client sends while a record already waits or a turn runs counts as waiting too until the server echoes it, and it goes last: the inbox is first in, first out, so a report already waiting there is admitted ahead of it, and a running turn admits it after the current step at the earliest. Placed above the report as a live message, the prompt showed over it and dropped under it at delivery. A prompt sent to an idle session with nothing waiting stays a live message: counted as waiting, it let a reply that arrived before its echo, or after an echo lost in a stream gap, go above the prompt it answers.

### Why inbox replay follows the held record's state

A send inserts its context before the user record. The server echoes them separately with new timestamps. While the next local record still awaits its echo, keep the context ahead of it. Appending the first enqueue after the user record detached the quote for one event and removed a comment-only prompt from the chat until the next echo.

A server clock correction can give a replayed enqueue a later timestamp than the delivered row. The reducer ignores the enqueue and its parts once that row is settled. An enqueue or a delivery for a prompt this client sent without queueing it, when its answer is already on screen, puts the prompt directly above that answer: the echo came after the reply, and moving the prompt to its admission position put it under that reply. An inbox read that caught the prompt pending and lands after the reply holds it there the same way, so its delivery keeps it above the reply; any other pending row moves on delivery. The answer is the first assistant record or automatic compaction after the prompt. The search passes only the records a send puts before its prompt: the switch notices of its model and agent choice, the synthetic records it admits first, local row or not (Magic Prompt instructions, the skill fallback instruction; `noteSentMessage` in `lib/opencode/prompt-resend.ts` keeps their IDs), and what OpenCode writes before it admits a prompt (instruction updates, skill activations). Those end up above the prompt. Any other record on the way, such as another client's prompt, has an answer of its own, so the echo still moves the prompt under it. Local rows keep their identity through directory moves, so their first enqueue still lands. The startup cache skips transcripts with a local row that the server has not echoed, since that identity does not survive a reload. Delivery marks a row settled even if a history page still needs to fill in its contents. History replaces a moved local row in place when it is not pending, because it can be the only overlap between the page and replies received during the read. The history merge still decides where a pending row's delivery belongs.

### Why turn boundaries follow OpenCode's sequence and not the client clock

A failure can reach the client again long after its turn: a replay after a reconnect, an upstream reconnect that resends, a second stream. Its `session.error` sets the session idle, closes the open assistant message and stops its tools, and its notice is stamped on arrival, so a late copy failed the turn running now and showed an old error under it (#6837). OpenCode numbers every durable event of a session in one sequence it stores, so `createTurnBoundaryOrder` (`lib/opencode/wire-admission.ts`, one per event pipeline) drops a turn boundary that is not newer than the newest event seen for its session, before any consumer runs. Comparing times was rejected: the error notice and message times come from different clocks, and an event time cannot tell a copy from the original. Every durable event advances the record, so a client that joined mid-turn and missed its start still refuses an older failure. Only boundaries are dropped; other durable copies stay idempotent in the reducer. The record lives as long as the pipeline, so it survives reconnects and transport switches and resets with the runtime; `session.deleted` drops a session's entry, since OpenCode drops its sequence then and an import can bring the id back with lower numbers. An event moves only the count of the session its `data.sessionID` names, so an isolated space cannot move a host session's count. The server's global hub applies the same rule at its entrance, because it derives its own status frames from each upstream event (`packages/web/server/lib/event-stream/DOCUMENTATION.md`).

### Why live aggregates share immutable arrays and not serialized signatures

Directory session arrays are replaced on change and aggregate readers leave the shared result untouched, so all hooks can reuse the same aggregation for identical array inputs. Field comparisons first check object identity and compare metadata by reference, because metadata writes can leave `time.updated` unchanged and joined-string signatures allocate for every live session.

### Why reading the project list again keeps the old array

OpenCode sends `project.updated` whenever a turn starts in a project, and the app answers with a read of the list. Only `time.active` moved, which nothing in the app reads, yet the new array rebuilt the sidebar's whole session list: half of all such rebuilds with forty agents working. `projectProject` leaves `active` out, both readers go through `usableProjects` so the order never depends on which one ran last, and the store keeps its array when the content is the same.

### Why session snapshots are written one per task

Each snapshot walks and serializes a whole session list. Writing every waiting folder in one timer made a single task of over 200 ms, so the timer writes one key and hands the rest to the next task. A page that is closing still writes them all at once (`flushPendingSessionWrites`).

The global snapshot goes over its size limit with long session metadata and tries smaller cuts until one fits. It picks the newest sessions once for all cuts, keeps each session's JSON for as long as that record lives, and adds up lengths before it joins anything. A stored record is therefore never edited in place: the snapshot would keep writing the old one.

### Why the sidebar's child demand runs in its own task

Every new sidebar row model names the children it shows, and children nobody needs are then released. In the microtask after the render this added 3 to 10 ms to the frame that drew the rows, so it runs in the next task. The release looks only at the parents of the children the window loaded itself, because a status change runs it too and the sidebar lists thousands of parents.

### Why running times are written without React

Every working session shows a time that changes each second, several at once in the sidebar, the tabs and Work status. `SessionActivityDuration` writes the digits straight into its text node on the shared tick; React renders it only when the turn starts or ends.

### Why the live aggregate moves replaced records and not re-sorts every list

OpenCode reports usage after every agent step, and each report replaces one record in place in one directory's list. Re-sorting thousands of sessions for that was the largest single cost of an event flush with four agents streaming. When every changed list keeps its ids at the same positions, the ids and the order they first appear in are unchanged, so `aggregateLiveSessions` takes each replaced record out and puts its winner back by binary search, ordering ties by first appearance exactly as the stable sort did. A list that gained, lost or reordered ids, or more than 64 replaced records, rebuilds the whole aggregate.

### Why cost alerts compare each live batch and not the stored total

`session-cost-alerts.ts` runs after `applySessionEventsToGlobalSessions` has applied its batch. A root session alerts when the cost patches in that batch move its subtree total from under a threshold to over it. The subtree is the one Work status sums (`readSessionCostTree`): the global list's active children (an archived parent also counts its archived ones, so the archive shows the whole tree) and each record with its still-deferred spend, walked from the root without scanning other sessions, so a grandchild in a folder no directory store holds counts in the card and in the notice alike; and the children only a mounted directory store holds while the global list lacks them (`session-cost-tree.ts`, indexed per folder and reused across usage updates). A cost patch for such a directory-only session takes its before value from the directory store, which publishes the batch after the global list, and the batch's new cost overrides that record in the tree the alert walks. Both totals walk the same tree, the one with this batch's new subagents in it, and the before total swaps in each patched session's cost from before the batch; subtracting the batch's spend from a total over an older tree raised false alerts and missed real ones when a subagent was created and spent in the same flush. Cost patches carry the session's running total (`session.usage.updated`), the same value the card shows; the before value includes any usage update still deferred for that session.

A record from the persisted seed has no cost (`parseCachedSessions` drops it, also from snapshots an older build wrote with it), and a missing before value crosses nothing, so a seeded session's first patch only sets the baseline and reopening the app never replays old alerts. A stream gap resets nothing. Spend the server replays on reconnect arrives as live patches and is announced when the client catches up. A list refresh after a gap the server could not replay updates costs without announcing them, so a crossing seen only through that refresh stays quiet, and one no refresh covered is announced at the session's next patch. Each root remembers the highest amount it announced until the runtime changes: a later batch that dips and climbs again stays quiet, and raising a threshold allows one alert at the new amount. Every window that runs the sync shows the notice, as it shows the server's notices, so desktop Mini Chat open beside the main window, or the VS Code Settings panel beside the chat, shows it as well. The VS Code Settings editor has no chat, so its Open session asks the extension (`openchamber.internal.openSession`) to reveal the sidebar chat on that session. Leaving it to one window would hide it whenever that window is the hidden one, such as a main window closed to the tray behind Mini Chat or a VS Code sidebar collapsed behind Settings, and no window knows whether another is on screen.

### Why eviction waits for render pins and not the count limit alone

Rows obtain their stores during render and pin them after commit. One coalesced eviction microtask and a recent-access grace let those pins settle; enforcing the count immediately can repeatedly dispose a store that is still rendering and restart its bootstrap.

### Why wire dispatch validates one discriminator and not every schema

The authenticated stream carries the server's generated contract. Dispatch checks its discriminator and location, then validates only the matching bridge schema; trying every schema costs multiple failing parses for each streamed delta.

### Why reconnect pacing depends on reachability and not one fixed delay

Hidden or offline clients use the long retry cap to avoid repeated probes of an unavailable network. A server on this machine is never offline (`lib/server-offline.ts`): without a network the browser reports offline, yet the local server answers, and waiting left the page without live updates for up to a minute after a server restart. Permanent HTTP 4xx failures also use that cap, except timeouts and rate limits; online, visible and usable-auth signals interrupt the wait so a corrected endpoint can recover promptly.

### Why WebSocket authentication waits for a token and not an open failure

A browser WebSocket cannot send an Authorization header, so its query token must be valid before opening. An unminted or expiring token opens an unauthenticated socket and causes repeated rejected upgrades; a close before open invalidates the cached token for the next attempt. VS Code uses HTTP/SSE because its webview bridge supplies no WebSocket transport.

### Why archive batches exclude linked sessions and not every bulk selection

Ordinary sessions archive together per directory with one request and one reconciliation per store, avoiding a round trip and subscriber publication for every session. Review and BTW links require changes to a second session, so they retain the individual path; unknown records do too. An unsupported or unreadable batch answer falls back to individual requests without claiming empty success.

### Why metadata writes send operations and not whole stale records

Metadata updates send a recursive merge patch, including explicit nulls for deleted keys, so another feature's nested siblings survive. Link changes send the operation to the server's write queue, where a fresh read determines the list; a display-only record read happens before the write so its failure cannot report a link that already landed.

Pin edits, fork pin repair and goal edits are the only conditional metadata writes: they send the record the edit was computed from and retry against the current record after a conflict. A pin list is replaced whole, and a goal edit applies only to the goal the dialog showed, so a goal that completed or was replaced meanwhile refuses the edit at the write. A goal edit takes the conditional route only when the server confirmed the goal on the objective write, because the same server version makes that route tell the goal loop about the goal it wrote, as the plain merge route does. After an unconfirmed write (an older server, a failed objective write, VS Code without the objective route) the edit decides on its read and takes the plain merge. Every other edit stays on the plain merge route. When an older server lacks the conditional route, a pin edit falls back to the plain merge; fork repair does not, because its replacement list could erase a concurrent pin. Pin edits carry the runtime they started on and stop, without retry or fallback, once the user switches servers. Goal Save and Resume carry the runtime instance they started on through every read, write and local update, so a switch away and back stops them too. A UI fork is selected only after inheritance, including pin repair, has finished.

### Why workbook decompression uses a Bun-specific path and not Blob workers everywhere

Bun's browser-style Blob workers do not reliably run fflate's asynchronous decoder. Browser production runtimes keep worker-backed extraction while Bun uses the alternate path.

### Why transient runtime memory expires on writes and not reads alone

Reads prune only their own key. Pruning expired entries on writes also releases keys that nobody reads again, bounding memory during repeated navigation.

### Why startup health diagnostics bypass readiness and not the failing SDK calls

When every global bootstrap request fails, the OpenChamber health endpoint can report the underlying startup failure outside the SDK readiness gate. Failure of that endpoint preserves the original error.

### Why a shown session's record is read again instead of waiting for events

The session record is written by three paths: live `session.patched` events, the directory list bootstrap, and `getSession`. An event can be missed (a stream gap, or a patch routed to a store that does not hold the session, which is dropped), and a store recreated from the persisted snapshot paints whatever the last successful write held, which may be weeks old. Until this read existed, a warm switch never read the record at all — `syncSession` returns once messages are cached — so a stale record stayed visible until a full reload cleared the message cache.

The read follows what is on screen. Context sources in Work Status (the desktop panel or overlay, and the mobile Status pane) register demand for their session (`useSessionRecordDemand`) while the panel is visible and the section is enabled in the layout, and so does a lead's digest row while its chat is visible: a digest written while neither the directory store nor the global index held the lead was dropped, and the row would otherwise keep the persisted one. The main chat column (`useSessionRecordRefresh` in `ChatContainer`) reads its session's record once per visit: a visit starts when the column is active, shows that session and the session has demand, and ends when any of those stops, so A → draft → A or hiding and showing the section starts a new one. Pinned columns have neither and never read; mini chat reads for a lead's digest only. A visit that starts without a renderable snapshot is a cold open: the `syncSession` it triggers already fetches the record, so the visit records itself and does not read, even once the snapshot becomes renderable.

A visit costs one `getSession` (retried up to three attempts on a transient failure, as every sync read is), plus one unscoped `getSessionUnscoped` lookup in `session-read-directory.ts` for a hub session whose directory the global index does not know yet. A machine selection stays on that machine. The visit never reads the history. A read already in flight for the same session joins it, and a running `syncSession` for it skips the read. A failed read changes nothing.

The server's copy wins over both a partial event history and a persisted snapshot, but not over a write that landed while the read was in flight. The read keeps the row it saw when it started and reconciles field by field: a top-level field the shown row still holds unchanged takes the server's value, and a field something else changed meanwhile keeps that write. That covers live `session.patched` events (a usage patch keeps its cost and tokens while the fetched metadata still lands) and a local write that landed while the read was in flight, whatever it recorded in `sessionEventRevision`. A session with no row in the store (one still being created from a draft) is not read; the chat column also skips the visit while the draft send is pending, since the create response brings the record. A fetched record that is archived is not written: leaving the active list belongs to the archive event in `event-reducer.ts`, which runs the cache cleanup only on the unarchived → archived transition. This repairs the next showing of a session; a session that stays on screen through a missed event is not re-read, and no off-screen resync exists.

Rejected: polling the record on a timer (requests while the reader is idle, and an unbounded window before the repair), reading on every selection change regardless of what is shown (reads for columns and sessions whose record nobody looks at), and firing the refresh regardless of the snapshot (two concurrent reads on the most common open path).

### Why a persisted row stays provisional until something writes it

A metadata patch leaves `time.updated` alone, so a row seeded from `localStorage` can be behind the global index at the same timestamp. `seedDirectorySessions` (`session-records.ts`) settles it when the store is created: an index record at least as new replaces the cached row, an archived one drops it, and so does a move to a directory that is neither the opened one nor the one the row names. A detached child names its own directory and stays; a windowed child the index does not know stays as cached. The index decides nothing before its first load unless an event touched that session. The seeded record objects are remembered, and `useLeadSessionSelector` (digest row, rail badge, lead view, spoken questions) lets a newer index record win only over such an object, or over a row the store lacks and did not delete.

Rejected: deciding by `sessionListSource`, because a live write to any other session turns the whole list `live` and makes the lead's old row look current; and the same fallback in `useSession` and `useSessionSelector`, whose readers take an absent record as an answer. The manager gets the rule at construction instead of importing it: `child-store.ts` loads early, and a static import of the global sessions store there changes the module start order.

### Why a launch paints the transcript from the window's own copy

Session lists, VCS and project meta already paint from localStorage before the server answers; the transcript did not, so a reload or a cold open waited for the full message read (about 1.6 s at 150 ms RTT). `transcript-cache.ts` keeps the last ten turns of each session a chat column showed, in IndexedDB keyed by runtime and session id, at most 30 sessions (oldest `savedAt` evicted) and 1.5 M serialized characters each (fewer turns, then nothing: an older copy of an oversized transcript is deleted). `transcript-cache-sync.ts` writes it at most once a second while the column shows the session and once when it stops, and only a window the loader confirmed (`coversHistory`), at rest: idle status, the last conversation record a completed answer, no running shell or compaction, no pending inbox record. A launch therefore never paints a turn as running; live activity comes only from status. Both open paths, a click or link (`fetchMessagesForSession` through `openSessionMessages`) and the column's own `syncSession`, start the cache read beside the first request without waiting for it; the read is dropped once the store holds any record for the session or the loader holds a confirmed window. A write also follows the session's status, so a turn that settles through a status change alone is written, and a confirmed empty history (everything reverted) deletes the copy. The writer watches only this session's last 300 records, since another session streaming in the same directory replaces `part` on every delta.

### Why recency lives separately from the transcript

On a return to an unchanged chat, rewriting the whole transcript just to refresh `savedAt` clones up to 1.5 M characters. Database version 2 copies the old index keys into `recency` during upgrade. That store owns eviction order. Each full write commits the transcript and its revision together. A watcher remembers a revision only after commit, keyed by the immutable message array, with weak references to the watched parts. It checks the runtime, session, page size, settlement and part identities before reusing the size decision. Inside the write transaction a matching revision needs only a recency update. A deletion, eviction or replacement in another tab forces a full write. Deletes and pruning remove both rows together.

The size check rejects a candidate as soon as its attachment URLs alone exceed the character budget. Candidates that pass still use their exact JSON size, including escaping and all record fields. Serializing a candidate with many inline screenshots just to reject it allocates another copy of every screenshot.
Inline raster attachments are structured-cloned as Blobs; their byte size counts toward the same cache limit. Older cached inline data URLs are compacted when read. Object URLs belong to mounted images and never go into IndexedDB.

### How a cached session recovers after a failed read

After each open path's read, `settleSessionRead` decides what the failure means. A 404 that is not a missing folder means the session is gone: it goes through `reconcileExternallyDeletedSession`, which opens a new-session draft and deletes the cached copy. Any other failure while the cached copy is on screen is retried quietly with a forced initial read after 1, 2, 4, 8, 16 and 30 s, and stops once the copy is replaced or the runtime changes; nothing on screen marks the copy or offers a button. Without a cached copy the column's error card with Retry stays. A read already in flight when the open path looks (a background revalidation) is waited for through the loader's subscription.

Cached messages and each cached part are marked by identity; a part is marked on its own because a live update copies a message's part list with its untouched siblings in it. Every authoritative page except an older-history one (`materializeFetchedSessionPage`) first removes what still carries the mark, so a record the server no longer has (a revert or a delete on another device) disappears in the same commit that brings the server's tail; a record a live event replaced is a new object and stays. A cached part equal to the server's keeps its object and loses the mark, so an unchanged row does not re-render its content; every cached message is replaced by the server's object, which is what tells a memoized row it is confirmed. When the first page lands on a cached window, the loader starts the page at the first cached message (`fitPageToCachedWindow`) with a history cursor before it, as `trimHistory` would: inserting the page's older rows above the reader in one frame made the list draw an empty frame. A cached slice always begins at a user prompt (or its preceding synthetic context); a transcript whose last 300 records hold no user prompt is not cached, and `readCachedTranscript` and `fitPageToCachedWindow` reject any stored slice that does not start at a prompt so pre-existing turn-less entries self-heal on open. While a revert is staged the page stays whole, so its boundary stays in the window. Until then a cached row offers no Revert, Fork or context pin (`ChatMessage`), and a failed send's revert rollback never puts cached rows back. A switch holds the previous session on screen until the next one is renderable (`useChatColumnSelection`); a session that has cached rows ends that hold at once, otherwise a click would wait out the very request the copy covers. The window is the first page's ten turns, so the swap keeps the transcript's height. While only cached records are held the session is not renderable: the column shows them, a failed read leaves them on screen without an error (a session showing no cached row keeps its own load error and Retry) (a server that does not answer is reported once, by `components/connection`), and nothing treats them as loaded history. Cached content carries no marker. The copy is removed with the session's other persisted state on deletion. Web, desktop, hosted mobile and Capacitor use the page's IndexedDB (per origin; the desktop origin is shared by every build, so records are schema-checked on read); VS Code uses the webview's, and a runtime without IndexedDB reads and writes nothing.

Rejected: localStorage (read whole into renderer memory, about 10 MB per origin, and a transcript is hundreds of KB); waiting for the cache before requesting (it would add the read to every open where the network is faster); keeping cached records whose content equals the server's (one re-render of the rows is cheaper than a second reconciliation path).

## Session data scopes

There are **two distinct session data scopes** in the UI:

1. **Directory-scoped sync stores**
    - Owned by the sync layer child stores created in `sync-context.tsx`
   - Source for per-directory live session/message/part/permission/form state
   - Backed by SSE / directory-scoped polling
   - Read via hooks like `useSessions()`, `useDirectorySync()`, `getSyncSessions()`, `getDirectoryState()`

2. **Global sessions cache**
   - Owned by `packages/ui/src/stores/useGlobalSessionsStore.ts`
   - Shared source of truth for the Sessions sidebar global lists and Session Retention cleanup
   - Holds:
     - global active sessions
     - global archived sessions
    - active and archived entities indexed by ID
    - active root, parent/child, and directory indexes

These two scopes are intentionally different, but they are no longer equal peers for live UI truth.

### Why both exist

The directory-scoped sync stores are **not** a complete global view.

- They are created lazily per directory
- They only contain data for directories initialized in the current app session
- They are optimized for live per-directory domain data
- They do not maintain the complete global active+archived session view needed by the sidebar and retention settings

So:

- Use the **directory sync stores** for per-directory live session/message state
- Use the **global sessions store** for cold/global session coverage (especially archived pages and unopened directories)
- Use **aggregated child-store sessions and the global live status index** for live truth across initialized directories

Directory bootstrap publishes session pages incrementally. A partial page only
adds or updates records and leaves `sessionListSource` unchanged. Live mutations
newer than the load's baseline revision take precedence on every page. The final
complete list alone sets authoritative coverage, reconciles missing sessions,
and updates the root total. A later-page failure preserves the pages already
published without claiming a complete snapshot.

### Why a live session write records a mutation revision

Directory bootstrap keeps a local row only when it carries a revision newer than
the load's baseline, so a list fetched before a write cannot undo that write.
The live-write helpers (`updateLiveSession`, `insertLiveSession`), the fork row
insert in `openForkedSession`, and the staged, reverted and rolled-back rows in
`stageRevertToMessage` record the session in `sessionEventRevision`. Without
that record, a `/btw` fork inserted while a large directory's list read was
still running was dropped by the read's final page, and the parent's `btwSessionID`
link was replaced by the copy fetched before the link landed. The panel then had
neither the link nor the fork to show, while both stayed on the server until a
reload or a fresh read found them again.

Rejected: reading the link and the fork from the global sessions store in the
panel. The store still receives the same stale link, and the panel needs the
fork's live status and messages from the directory store anyway.

## Later pages

The host reads `answerLater` pages at startup and on `event-stream-ready`. A viewed machine session reads its own pages on connection and on each ready event, with a 15 second timeout. Only the newest read for that source may apply a snapshot. A failed read leaves the existing pages intact.

## Cleanup after a runtime switch

Only an unsubmitted draft folder is private to the operation that prepared it.
For draft-owned creation, dispatch ends that guarantee. A missing local record,
a lost reply or a runtime change cannot establish that another client has
never used the session. Stop stale selection and follow-on work, and leave the
session and its folder intact. An empty session or folder may remain.

`lib/runtime-cleanup.ts` keeps permitted direct HTTP cleanup on its owner's URL
and credentials, bypassing the active runtime's fetch bridge. Chat cleanup
accepts only descendants of the roots captured from that owner and never a
shared root. Session cleanup uses the SDK with the captured transport and
directory header.

Relay and same-origin cleanup waits until the owner returns. Failed cleanup
stays in an in-memory queue and retries on that owner's endpoint-change event
with fresh credentials. The queue does not survive a page reload.

### Why cleanup captures transport separately from the SDK client

A cached SDK client still resolves authentication and transport at request
time. Keeping the client alone can send a rollback to the newly selected
server, or omit the old server's credentials. Only rollback captures transport;
ordinary feature requests continue to resolve the active runtime at call time.

### Why compaction checks runtime ownership after switching the model

`compact-session.ts` owns manual and queued compaction model reconciliation;
`session-actions.ts` re-exports its stable action entrypoint.

Manual compaction captures the runtime instance before reconciling the composer's
model pick. If that instance changes while the model switch is pending, the action
rejects before compacting. The shared client resolves the active server at call
time, so continuing could compact an unrelated session with the same ID. Returning
to the original runtime does not resume the cancelled operation.

## OpenCode compatibility before bootstrap

The desktop/web/VS Code App entry and MobileApp entry wrap the application in
`OpenCodeCompatibilityGate`. The application mounts at once and starts while the
check runs; the web/desktop entry (`main.tsx`) starts the check at page load,
alongside authentication, and the gate asks again when that early read failed
(a server that still wanted a sign-in).
Electron first asks the native host for the embedded managed CLI preflight.
It shares the lifecycle's pending or successful version check, so the gate starts
the app without another version request and without waiting for server health.
The verdict is scoped to the current API endpoint and is never persisted.
All other cases use the OpenChamber-owned `/api/opencode/compatibility` endpoint;
it does not depend on a healthy OpenCode server or successful session bootstrap.
Native mobile keeps the gate disabled (`enabled={false}`) until a server is
selected. The gate stays in the tree either way: switching it on or off never
remounts the application, because a remount on every connect re-runs the
mobile cold-launch re-probe.

A confirmed incompatible version unmounts the application, removes the HTML
splash, and shows recovery. There is no session/event polling behind that
screen. Unknown versions and failed compatibility reads hand control
to the existing connection recovery instead of claiming the CLI is v1.
Runtime changes invalidate pending results and require a fresh check.

Recovery offers the host's `canInstall` capability as Update to OpenCode v2.
The install action uses `/api/opencode/install-v2` and waits for installation,
version verification, and restart before reloading the UI. Check again refreshes
a confirmed incompatible version without reporting an operation failure or restarting.
Failed or unavailable checks preserve the known incompatible state and show an error.
When v2 is confirmed, Check again invokes the existing `/api/config/reload`
runtime operation before reloading the UI.
Failures keep the recovery screen visible with retry and the installation guide.
Bundled OpenCode points to an OpenChamber update; external runtimes and Windows
use manual installation. Host-side rules enforce the capability independently
of button visibility.

## Ownership map

The VS Code queue gate and its live inputs are documented in
`../stores/DOCUMENTATION.md`.

| Layer / Store | Owns | Scope |
|---|---|---|
| `ChildStoreManager` and child directory stores | Priority-scheduled directory bootstrap plus `session`, `message`, `part`, `permission`, `form`, etc. | One runtime and one store per directory |
| `SessionMessageLoader` | Initial message loading, pagination, prefetch, retries, load state, and optimistic reconciliation | One runtime, directory, and session ID |
| `global-session-status.ts` | Incremental non-idle session status index reconciled from events and authoritative directory snapshots, plus a reference-stable active-ID membership collection maintained from the same mutations | All known directories in the active runtime |
| `session-ordering.ts` | Ephemeral lifecycle rank used by every user-visible session list | All known sessions in the active runtime |
| `session-activity-timing.ts` | Elapsed time of the running turn and of the turn that just finished, plus the persisted starts that survive a reload | All known sessions in the active runtime |
| `session-ui-store.ts` | Session selection, draft lifecycle, one-shot draft-materialization transition identity, abort prompts, worktree metadata, SDK-facing action entrypoints | App UI state |
| `useGlobalSessionsStore.ts` | Global active/archived entities plus root, parent/child, and directory indexes | All opened project/worktree session lists |
| `viewport-store.ts` | Scroll anchors, session memory, loading indicators | App UI state |
| `attachment-files.ts` | Attachment picker allowlists, MIME/content validation, structured-text sanitization, and HEIC conversion | Local chat attachments across shared UI runtimes |
| `document-attachments.ts` | Bounded Office/OpenDocument extraction, document text serialization, embedded-image extraction, and positional citations | DOCX, PPTX, XLSX, ODT, ODP, and ODS chat attachments |
| `input-store.ts` | Draft input state, attached files, synthetic parts, pending guest attach, destination-scoped fork replay handoff, the address the composer publishes (inline drafts and attachments), and what a native share or the Dictate quick action left for one new-session draft | Attachments and fork replay target runtime + directory + session; the published address is the composer's own session or `/btw` fork; share content and a dictation request are bound to the draft id they were requested for and are taken only by the composer rendering that draft; other pending input is app UI state |
| `selection-store.ts` | Model/agent/variant selections of sessions and unsent drafts | App UI state, drafts by runtime + `workDraftId` |
| `voice-store.ts` | Voice state | App UI state |

Pending text keeps column insertions and session-keyed restores in separate
mailboxes, so a quote or plugin insertion cannot overwrite a waiting revert.
A pinned
column and its expanded BTW share the column address; only the composer showing
the restored session may consume session-addressed text. Attachment appends to
named slots preserve other in-flight appends; replacement, clearing and owner
switches retain their read-cancellation behavior.

### Why restores have a session-keyed mailbox

A parent revert can wait while BTW owns the composer and receives more text.
A single pending-text slot lost the restore on the next insertion. Each session
keeps its latest restore until its composer consumes it; a failed revert rolls
back only that session's entry. An annotation captures the published inline and
attachment address together at attach time and keeps both through screenshot
preparation, including when the callback was saved before a BTW transition.

Local chat attachments are normalized by `attachment-files.ts` before entering `input-store.ts`. PNG, JPEG, GIF, WebP, and PDF retain their media type; HEIC/HEIF is converted to JPEG; recognized text/code formats and unknown files whose first 4 KB are text are sent as `text/plain`; other binary files (an archive, an unknown format) attach with their own bytes and type and stay in the draft until Send; malformed HAR and notebook files and Office files that yield no text are refused. Jupyter notebooks become readable markdown with non-text outputs omitted. HAR credentials, cookies, and sensitive URL parameters are redacted, while request/response body text is omitted. SVG and Draw.io files are attached as source text, not executable/rendered content. Browser and VS Code file pickers accept any file type, including formats the model cannot read. Existing file size limits still apply. Large plain-text clipboard pastes can become in-memory `text/plain` attachments named `pasted-context-N.txt` through the composer paste path; they use the same normalization and send pipeline as manually attached `.txt` files.

### Why desktop attachments keep their original path

A local desktop drop or picker resolves the original file's on-disk path through `pathForDroppedFile` and stores it as `agentPath`. `attachmentWireName` sends that path as OpenCode's prompt-file name, falling back to `filename` when unavailable or when the composer renamed the file for its citation (brackets, a repeated name). A renamed `File` has no native path, so the composer resolves it from the original and passes `nativePath`. This lets the model locate files outside the session directory without searching by basename. Web, VS Code, hosted mobile, Capacitor, and remote desktop hosts do not resolve a native path.

HAR and IPYNB never carry `agentPath`, because reopening the original bypasses credential redaction or output omission, and past the inline limit they are refused. A document's first prepared entry, its extracted text, carries the original path; extracted images do not. Converted HEIC/HEIF carries the original path with JPEG bytes. Attachments carrying a path keep the original basename as `filename`, including converted HEIC/HEIF, so composer citations match the transcript's `attachmentBasename`. Queue serialization preserves `agentPath` for automatic delivery and manual take.

Sent-message citation lookup uses the same `attachmentBasename` rule as display. Restoring a sent attachment for editing or forking splits its wire name back into the UI basename and `agentPath`, preserving the original name on resend without breaking `[basename]` citations.

Office and OpenDocument packages are metadata-validated before asynchronous extraction, with limits of 20 MB compressed input, 5,000 archive entries, 25 MB per entry, 8 MB per XML part, and 100 MB total uncompressed content. Unsafe or non-canonical archive paths reject the whole attachment, and only XML, relationship, and supported image entries are decompressed and retained. Extracted text, including its explicit truncation notice, is bounded to 500,000 characters so compact but dense Office files cannot consume an entire model context window. XLSX dense rows are serialized as quoted TSV under a single source range instead of repeating every cell address; highly sparse rows retain explicit cell coordinates so distant cells do not generate vast empty TSV spans. Confirmed Office/OpenDocument `@file` mentions are loaded through the runtime filesystem route before submit and use this same extraction pipeline instead of being forwarded as `text/plain` `file://` parts that OpenCode rejects as binary. Confirmed PNG, JPEG, GIF, WebP, and HEIC/HEIF mentions load through the same route and attach like a picked file, with their real type and a data URL, so the message shows the image and the model receives its bytes (`isReadOnSendMentionFilename`). PDF mentions stay `file://` references: OpenCode reads them itself, and a model without PDF input can still extract the text with tools. A failed mention load or extraction leaves the composer intact, and a runtime switch discards preparation from the previous runtime. At most 50 signature-validated PNG, JPEG, GIF, or WebP images and 40 MB of image bytes are retained, with a 20 MB per-image limit; unsupported, invalid, omitted, and truncated content remains explicit in the extracted text. Images whose citations fall beyond text truncation are not attached. Extracted document content remains a `text/plain` file attachment with the original document filename, rather than becoming visible user-message text. Supported embedded images become separate image file parts; the extracted text contains `[filename]` citations at the source paragraph, slide object, spreadsheet cell anchor, or OpenDocument text position. Generated image filenames are re-evaluated if the composer changes during asynchronous preparation, avoiding collisions. The store publishes all generated parts atomically only after every data URL is ready.

The composer compares normalized attachment MIME types with the selected model's declared input modalities. It informs the user when a newly attached file or an attachment after a model change requires an unsupported modality. On send, those attachments become path notes after being saved in OpenCode's temp folder. Missing modality metadata leaves ordinary image, PDF and text parts unchanged. Video needs affirmative support and a known size.

Attachment drafts stay in memory for the page's lifetime, including composer remounts, independently of text persistence. `selectAttachmentDraft` saves the outgoing list and restores the rendered composer's runtime, directory, and session before paint. Switching cancels unfinished attachment reads. Send and queue recovery pass their captured draft identity so a late failure restores files to the source rather than the currently open session. Clearing or deleting a draft releases only its files. Opening a new-session draft leaves the outgoing session's files available for a return visit. With a chat pinned in the side panel two composers are on screen; each shows its own draft's files (`useDraftAttachedFiles`) and the selected slot follows the composer the user works in (composer documentation, *Pinned composer*).

### Why unknown binary files stay local until Send

OpenCode cannot pass arbitrary binary formats such as archives to the model, and a web or hosted-mobile picker has no path on OpenCode's filesystem. Saving the bytes at attach time would upload files the user may still remove, to whichever instance was open then. So such a file stays a local attachment, and at Send `model-attachment-paths.ts` saves it in OpenCode's temp folder and sends a path note, whatever the model's metadata says. On the desktop it has its own path and attaches as a note at once, as before. Office and OpenDocument files keep their `documentAttachBehavior` choice; "convert" that yields no text keeps refusing the file.

### Why a large desktop file goes as a note and not as a `file://` URL

OpenCode reads every `file://` attachment whole, detects its type from the bytes, and hands all of it to the model: a 15 MB PDF becomes a 21 MB request, a 15 MB log overflows the context, and a type it has no use for, such as EPUB or a ZIP, is stored and left out of the request with no error. Over 20 MB it refuses the send.

Desktop and VS Code use a path note for disk references above the inline limit, 20 MiB for video and 10 MiB otherwise. Desktop keeps the original path in `agentPath`. Smaller desktop media retain their bytes until Send. VS Code supplies the size of a disk reference alongside its `file://` URL because the webview lacks the original bytes. An unknown size rules out direct video.

Without a desktop path, files over 10 MiB through 100 MiB stay in the draft as a browser `File` with `saveOnSend` and an empty `dataUrl`. Audio, video and other binary files that attach with their own bytes are held for Send within the inline limit too, so their upload has progress and Cancel, but they keep their bytes in `dataUrl`, so a synced draft opens with them on another client and Edit of a queued message restores them. Text whose browser type claims audio or video, such as a `.ts` file (`video/mp2t`), still attaches as text. HAR and notebook files up to 100 MiB are redacted or converted before attachment. Only the prepared text is attached, inline when it fits and otherwise held for Send; a HAR that does not parse is refused. Draft sync sends a `too-large` note with the name and size, never the bytes. A composer without the file shows the missing-file warning, and removing the file in the window that holds it clears the note. Send streams the `File` to OpenCode. A model that lists audio or video still gets that media inline when it fits. Other files become path notes. A queued path note carries no `original` for an empty `dataUrl`. Cancel or a failed upload keeps the original files together in the draft.

Reopening a project draft in the same window merges held files with the server snapshot. Recalling a VS Code attachment from history applies the same size rule as the picker. A BTW send uses the BTW model's capabilities. Parallel runs share one upload: models that support the media receive it alongside the saved copy's path, and the other models receive just that path.

A HEIC the bundled decoder cannot read (`HeicConversionError`, Apple's HDR gain-map photos) goes as the same note in every runtime. On desktop it names the file's path. Elsewhere Send or Queue writes the original into OpenCode's temp folder. An unreadable image inside a document still fails conversion of the document. The `shared` option lets a file from another app land in the draft it names even when the user switched drafts while it was read, which an ordinary read treats as stale.

`addAttachedFile`'s `saveOnSend: 'reference'` holds the original for Send, including on desktop where OpenCode might run on another machine. `copy` prepares an image as usual and marks it `saveCopyOnSend`. Above the inline limit it becomes a reference. The store refuses held files over 100 MiB by name before reading them. `saveAttachmentsHeldForSend` writes only cited files, in the folder scope of the session or draft, when Send, Queue or a parallel launch starts. The write stays bound to the runtime instance captured at the start. Concurrent saves for a draft share one result. The writer replaces characters a Windows filesystem cannot hold (`<>:"|?*`).

A reference becomes a path note. If the original was inline, Edit can restore it from the queued `original` marked `saveOnSend`. A `copy` sends the image and its path note under one citation. Edit gets both back, so a resend writes nothing. The enqueue request carries originals only while it stays under 40 MiB, below the server's 50 MB JSON parser limit. Past that, Edit gets the path note.

An attachment whose input type the selected model does not support goes as a path note (`model-attachment-paths.ts`). This includes images sent to text-only models and PDFs sent to models without PDF input. `routeMessage` converts files for prompts and commands, and the composer converts queued files before handing them to the server queue, which bypasses `routeMessage`. The note keeps the attachment's filename and links to its location so the agent can open it with tools. A data URL is written into a fresh folder under OpenCode's temp directory for each attachment, avoiding collisions even when names repeat. Each write is bound to the runtime instance captured when the send or queue began: after a switch it writes nothing to the new instance, and the send stops with the draft kept for its own instance. A `file://` reference already on OpenCode's machine supplies its own path; VS Code file references can carry `text/plain` MIME, so image and PDF extensions also identify them. A write failure aborts the send with `AttachmentPathSaveError`; the composer restores its attachments and text and shows a localized toast. A failed queue conversion leaves the draft intact. A converted queued attachment keeps the picked bytes as `original`, which the server queue stores but never delivers; Edit puts the original back in the composer, so a later model that reads it gets the file itself. Every path note, this conversion's and the desktop and Send-time references `input-store.ts` makes, carries `PATH_NOTE_MEDIA_TYPE` in its data URL, and the conversion passes such a note through unchanged: it is `text/plain`, so for a model whose metadata lists no text input it would otherwise be saved again under the original file's name and give the agent a second path to the note itself. The parameter rides the data URL rather than a field because sends, the server queue and a queued item's own Send only carry `mime`, `url` and `filename`; OpenCode decodes any `data:<type>;base64,` URL and reads the type from the part's `mime`. A reference an older build stored in the queue has a plain `text/plain` data URL; `toAttachedFile` recognizes it by the path fields every reference carries (a local `text/plain` attachment whose `agentPath` equals its `serverPath`) and gives it the marker when the queue hands it back. A note restored from a sent message by Edit or fork (`addRestoredAttachment`) also comes back as plain `text/plain`, because OpenCode stores the file part without the parameter, and a #7309 note keeps the original file's name rather than a path; `withRestoredPathNoteMarker` recognizes it by the opening every note OpenChamber writes starts with (`File on disk: ` or `File saved on disk: `, built in `attachment-files.ts`) and gives it the marker back. A text file of the user's own that starts with the same words would be taken for a note; the cost is that a model without text input gets its text unconverted. Images other than PNG, JPEG, GIF and WebP go as a path note even when the model lists image input, because OpenCode's runner does not hand them to the model. Audio and video whose input type the model lists go as the file followed by a note to a saved copy ("The same file is attached to this message.", as the composer writes for an image saved as a file); the queue gets the note as an attachment of its own, `<id>-saved-copy`, beside the unchanged file. The message shows the file once: display normalization drops the note (`normalizeUserDisplayParts`). A copy that cannot be saved stops the send with `AttachmentPathSaveError` like any other failed write, keeping the draft for Send and Queue, because the file alone would reach a refusing route with no path; a queued message's row counts the file once (`countShownAttachments`). A file whose note already travels in the same message (an edit or a resend) is not copied again. Links and folder references have no input type and pass through. Unknown metadata, `openchamber/auto` included, keeps sending original file parts, except binary bytes no input type covers, which always go as a path.

### Why saved copies use the outgoing attachment

With `attachmentSaveMode` set to `all`, Send and Queue give tools a path alongside
each readable upload, even when the model's input types are unknown. Saving
the prepared bytes keeps HAR redaction and document conversion intact. A
`file://` reference already names a file. An image or a resend that already
carries a path note needs no second copy. The preference starts off and leaves
the separate image preference in place when switched off again.

### Why unsupported attachments convert at send and not at attach

The attachment retains its original type while composing, so the composer previews it and a switch to a model that supports the input sends the original bytes. One conversion in `routeMessage` covers the composer, `/btw`, multi-run and other sends; the composer handles its queue before enqueueing. Converting on intake would miss screenshots added outside the file picker and would bind a draft to the model selected when the file was added.

### Why direct video needs the API package and byte count

Browsers can label TypeScript files as `video/mp2t`. Intake checks for text before applying the larger video limit. Text above 10 MiB stays on disk or waits for Send.

Edit and Fork can restore a clip and its saved copy with independent IDs. The composer recognizes an adjacent copy by its note and filename so the warning lists the clip once. Disk clips with the same filename use their full paths to match saved sizes.

OpenCode accepts video through `generate-content` and `interactions`. Copilot and OpenRouter can list video for Gemini while using another protocol. The live model package overrides its provider package, including on Zen and Go. Without package information the fallback is limited to Google, Vertex, Zen and Go. The model must list video and the clip must fit OpenCode's 20 MiB limit. Audio keeps its own modality check.

Send and Queue filter the inputs before encoding held media. Parallel runs prepare the bytes once if any target can use them. Final conversion checks each target and keeps the saved path and metadata when dropping a direct part. The note names the exact byte count because OpenCode strips URL parameters and a rounded display size cannot reconstruct it for Edit, Fork or a sent tile. Older notes without that count have unknown size.

### Why an unreadable HEIC goes as a saved file and not as an image part

Providers accept PNG, JPEG, GIF and WebP image parts. A raw HEIC image part makes the provider refuse the request, and the whole send fails with it, so the bytes go where the agent's tools can read them and the message carries only the path. A newer decoder would read the gain-map photos in the browser, but it is a new dependency for one class of file that the agent's tools already convert.

### Why sends read the server's selection

`resolveSendSelection` reads the session through the runtime-aware SDK before comparing the requested model and agent, on every send it resolves. A directory sync record can miss a switch and already match the picker while the server still runs another model or agent, and the composer then shows the cached model while the turn runs on the server's (#6035, #6501). The server read makes that send recover and skips switch records when the server already matches. The model must also match the current sync record after the read, so a switch event received during it remains visible; a directory store without the record falls through to every store, so an unchanged model held elsewhere adds no switch record. A runtime instance change discards the response, including a switch away and back.

A send from the composer, `/compact` and a form reply carry the model the composer shows, and that is not always a choice: a restored selection, or one this tab kept while another client switched the session, differs from the server's model without anyone picking it (#7456). These sends ask for a switch only when the model is the session's unsent pick (`isSessionModelChosen`), comes with an unsent agent pick, or is Auto; otherwise `keepSessionModel` makes `resolveSendSelection` switch only a session that has no model, and the message runs on the session's own model. The composer decides at Send and hands `sendMessage` the answer, so a pick made while attachments are still being prepared stays for the next message. A queued message records the same answer at queue time (`sendConfig.keepSessionModel`, and `keepSessionAgent` for an agent that was no unsent pick), so delivery does not undo a model or agent switch made after it was queued (#7550), and a recovered form answer always keeps the session's model, because the turn that asked the question may have run on a model the session has since left. A send that keeps the session's model leaves the followed-model baseline alone, so the composer still sees a later switch as new. Resuming a goal (`setSessionGoalStatus(..., 'active')`, or saving an edit to a paused/blocked/budget-limited goal) flushes an unsent composer model/effort pick via `applyModelPickToRetry` before writing the edited objective or the goal metadata, so a failed switch leaves the goal as it was and the server's continuation prompt runs on the newly picked model while an untouched session keeps its stored model. Plans, todos, `/btw`, multi-run, reviews and extensions name their model as part of the gesture and keep switching to it.

A direct composer Send (`shownModelFallback`) runs on the model the composer shows when the session's recorded model is gone (#7826). That takes current evidence: when the directory's held catalog does not list the recorded model, the send reads the catalog fresh for the session's server-confirmed directory, and switches only when that read's chat models lack the recorded model and list the shown one, and a second session read shows the session still on the recorded model (another client's switch during the catalog read stays); an effort the shown model does not list falls back to Default. A failed read keeps the recorded model and the send still goes out. A listing with only built-in `opencode` models can be OpenCode reloading its providers, so it retires an external recorded model only when the user disabled that provider (`/api/provider/disabled`). Queue delivery, Send now on a queued item, a Send with an empty composer that only drains the queue, `/compact` and form replies keep the recorded model as described above. The fallback is an ordinary model switch, so it takes an Auto session off Auto.

The read is a check, never a gate for a model-only selection. When it fails for a send without an agent, such as `/compact` or a form reply with only a model pick, the action still goes out with the picked model stated explicitly: at worst OpenCode records one switch to the model it already runs. With an agent the agent cannot be compared, so a failed read is a definite pre-send failure and rolls the send back without prompt-confirmation reads, as before.

## Catalog changes apply live

The config store holds one selection per directory, so a chat opened in the
same folder overwrites what an unsent draft had picked. `draft-selection.ts`
saves the draft's picked model, agent and effort when the draft is left, the
page hides or the app switches servers, and opening it again restores them in
place of the defaults. A draft without a pick saves nothing and keeps following
the defaults. The save is skipped when another directory's configuration is
already active, because that selection is no longer the draft's. A draft aimed
at a worktree switches the directory before it applies defaults, so a manual
selection found once a worktree's start folder resolves was picked in this
draft and is carried into that folder.

Worktree drafts keep their checkout root as target identity and expose a separate
pending or resolved start folder to composer discovery. A start folder belongs
to one project and checkout root. Retargeting the same draft clears it in the
same store update when either changes or the user chooses No project. A late
lookup cannot restore that folder or activate its catalog. Runtime switches retire
the outgoing resolution. Restoring a pending draft resolves its folder again,
preserving its model and agent picks; runtime, draft and revision guards reject
obsolete completions. Confirmed session directories outrank worktree metadata
when resolving composer configuration and file search.

OpenCode v2 watches its own config files and rebuilds agents, commands, skills,
MCP servers and plugins by itself, announcing each rebuilt slice
(`config.updated`, `agent.updated`, `command.updated`, `skill.updated`,
`plugin.updated`, `credential.*`, `integration.updated`). `events.ts` translates all of them into one
`catalog.updated` sync event carrying a `kind`, and `reloadCatalog` re-reads
that slice. The event carries the location OpenCode rebuilt, so for the project
being worked in it arrives through that directory's reducer (`onCatalogUpdated`)
rather than the global branch; both schedule the same reload. Nothing in the UI asks the user to apply or restart anything: the
only setting OpenCode cannot pick up on its own is which binary runs, and
Settings → OpenChamber → OpenCode CLI owns that restart.

One saved file produces a burst of events, so the kinds are collected and
their resource tasks are unioned once the burst settles (250 ms). Config and
its derived agent/provider/model events share one refresh per resource and
directory. Concurrent batches share in-flight work in `catalogRefresh.ts`.
A `config` rebuild first clears the
client's config cache, otherwise the refresh would be answered from the copy
cached seconds earlier. A re-read that returns an identical list keeps the
objects already in the stores, so nothing re-renders.

Catalog events retain the locations that raised them while the burst settles. Global events and directory-store callbacks schedule the same refresh, including when the event's location already has an open child store. The Settings agent store refreshes those locations together with the ambient project. A location this app never opened in the current runtime is left out: no request scoped to it went out (`lib/directoryRequests.ts`, recorded in `runtimeFetch` from the `x-opencode-directory` header, which is what starts a location; a `directory` query such as the sidebar's Git probes does not count), so it has nothing cached, and its next reader reads it fresh. Every location the app did open re-reads as before. Every running location announces a config change, so without this one edit read every location some other client keeps running, and a location that stopped before its read arrived was started again with its MCP servers (#7628). Tracking which locations are in use right now and skipping the rest was tried and rejected: each reader that came back later raced the skipped refresh and showed a stale list. An isolated space counts as opened when its host project was, because a stopped space's model picker reads the host's catalog and caches it under the space. The set belongs to the runtime and starts empty after a server switch; switching back keeps the earlier marks, which only means a re-read as before. The batch belongs to the runtime and SDK that received it, and obsolete batches and responses cannot publish after a switch or reconnect.

Providers Settings subscribes to config catalog invalidation for its selected
project. The notification is independent of child store membership, so it
also reaches Settings when no chat has opened that directory. A batch with a
location refreshes readers for that location. A global config event refreshes
the mounted readers.

**The model list.** OpenCode 2.0.8 removed the `catalog.updated` storm and
replaced it with `provider.updated` and `model.updated`, which it publishes
only when the list they name actually changed; `events.ts` translates them into
the `provider` and `model` catalog kinds. The config change that declares a
provider in `opencode.json` and a credential change (a login or logout) still
trigger a re-read as well, because OpenCode recomputes those two snapshots from
integration and credential events only: a provider plugin that fetches its
models from the provider after a login (Copilot, LM Studio) lands later and
announces nothing. That is why the Settings and composer stores read the list a
second time `PROVIDER_REREAD_AFTER_CREDENTIAL_MS` after a credential change.

| Kind | Sync child stores | Settings/composer stores (`stores/catalogRefresh.ts`) |
|---|---|---|
| `agent` | — | agents store + config-store agents |
| `command` | — | commands store |
| `skill` | — | skills store + skills catalog |
| `plugin` | — | plugins store + plugin policy readers |
| `config` | `config` per named directory (plus `emitSyncConfigChanged`) | agents, commands, skills, MCP config, plugins + plugin policy readers, config-store providers |
| `provider` / `model` / `credential` | — | config-store providers (metadata retained; the current list stays until the new one lands; `credential` reads twice) |
| `integration` | — | mounted integration readers |
| `project` | global project list | — |

### Why integration.updated refreshes only the integration readers

A connection status change can publish `integration.updated` alone, so dropping it leaves open provider pages stale. Mapping it to `credential` would also trigger provider reads, a delayed provider read, web search and usage refreshes even when only the status changed. Integration and credential events in one batch share the reader notification.
In a batch containing `config`, the config invalidation reaches only readers subscribed to the directories it names (all of them for a global config event). `emitConfigCatalogInvalidated` returns the readers it called, and the batch's integration or credential notification skips exactly those: a config event for project B still lets an open Providers page on project A refresh, and no reader refreshes twice for one batch.
After an unreplayed stream gap, and after an OpenCode restart (`server.connected` outside the boot window, `notifyServerRestart`), mounted integration readers re-read for their runtime without waiting for a later event; a signal for another runtime, or one that arrives after the runtime switched, is ignored, and older reads cannot replace the newer result. The restart signal is a reader notification only, not another reconnect recovery.

## Compaction records

A compaction is one `compaction` message. `session.compaction.started` inserts
it as `running`; `session.compaction.delta` appends to its `summary` while
OpenCode writes it (the event names only the session, so the reducer finds the
newest running compaction itself); `session.compaction.ended` / `failed`
settle it. The settled event carries no input id, so the reducer keeps the
running record's id and creation time instead of adding a second record, the
way OpenCode's own message store does. History and the ended event converge
on that one record whichever arrives first: a history page settles a running
copy under its own id; an ended event delayed or replayed past such a page
folds into the completed compaction that carries its exact settlement
(reason, summary, model, cost, tokens), which OpenCode copies onto the record
it settles, so an empty native summary matches and two compactions with the
same summary do not; a page's record takes the place of an event-derived copy
left when the started event was missed; and a running compaction that started
after the ended event was emitted is never the one it settles. A failed event
converges the same way, with one more condition. A failure has no summary, and
two attempts can fail with the same reason, error, cost and tokens, so a failed
event or copy also has to belong to that attempt: the record started no later
than the failure, and the transcript holds no record created between the two.
A failure this client never saw start, after other records, keeps its own card
until a page returns its record. An older page never folds a failed compaction
the transcript already holds: there that compaction can be a stored record,
whose time is the attempt's start, so nothing lies between it and an identical
attempt that ran right before it, and folding would drop a real card. A delta replaces the session's message
array, so it clones the `message` slice like `message.updated` does. The
timeline notice shows the summary as it grows (open while it streams only when
"Expand reasoning while it streams" is on) and collapses it behind a toggle
once settled.

## A location's services going away

OpenCode caches the service graph that serves a directory and drops it after
an hour of inactivity, or when something asks it to reload. It announces that
as `location.shutdown` for the directory. Session records and messages live in
OpenCode's database and stay valid; the live state read from that graph does
not, so `handleEvent` bootstraps the *selected* directory again (reason
`location-shutdown`, forced) instead of patching it. Background directories are
deliberately left alone: re-reading them would recreate the services OpenCode
just evicted and turn every idle directory into an hourly refresh loop. They
are re-read when selected or on the next `server.connected`. Their held MCP
status is forgotten (`useMcpStore.forgetDirectory`): OpenCode announces an
`mcp.status.changed` for each server it stops, and re-reading a held status
then started the directory again within a second of every release. The pending
permissions and forms OpenCode rejected on the way out and the turns it
interrupted arrive as their own events.

The selected directory is bootstrapped at once only while the window is visible
and focused. With the window hidden or unfocused it goes into
`dormantLocations` instead: no bootstrap and no MCP status re-read until the
window is focused again, which bootstraps it and refreshes its held status. If
the user moved to another directory meanwhile, its status is forgotten like a
background directory's.

### Why the selected directory waits for the user and not for nothing

Bootstrapping on every shutdown kept an app left open overnight in an hourly
loop: OpenCode evicted the idle location, the bootstrap read it within
milliseconds, and the location started again with every MCP server, each remote
one going through OAuth with an expired token. Waiting for the window to be
focused costs only a few seconds of MCP startup when the user returns. A
hidden-only check was rejected because a desktop window behind other windows
stays visible all night.

Every managed chat, worktree and project has its own directory, so each one
opened would keep its own set of MCP servers for that hour.
`location-release.ts` releases a directory's location
(`DELETE /api/debug/location`, the route the worktree removal paths already
use) after the selected directory moves away from it: 30 s for a chat, 5 min
for a worktree and 15 min for anything else, a project above all. The user
comes back to worktrees through the day and to projects most, and a return
after a release waits for the MCP servers to start again. A worktree is
a path listed in `availableWorktreesByProject` that is not a project root. It
checks again at that moment and keeps the location while the directory is
selected again, shown in a side panel, has a busy or retrying session, a
pending permission or form, a recap and suggestion the server is still to
write, or a running background command; a busy directory is re-checked at its
own delay until it settles or is selected. The server writes a session's recap
a minute after its turn ends and reads the session's directory to do it, so a
chat left right after an answer would be started again by that read. The
server announces both ends of that wait (`openchamber.session-assist`,
`pending-session-assists.ts`), whether the assist was written, skipped, failed
or dropped by a new turn; the end re-checks the waiting directory at once. A
wait whose end this client never hears stops holding the directory after five
minutes. With the recap and the suggestion off nothing waits. A directory
without a store is left to OpenCode's own sweep. When the window finds nothing,
it asks OpenCode before releasing (`lib/opencode/location-work.ts`): a session
in a turn or a running background job there (a subagent counts for its parent
and its child) holds the directory the same way, re-checked at its delay, and
the window's own checks run once more on the answer. The reads are global
routes (`session.active`, `experimental.job.list`, `session.get`), sent without
a directory outside isolated spaces, so they start no location and skip the
folder trust check. A job list OpenCode does not have (before 2.3) counts as no
jobs, and a session deleted meanwhile is skipped; any other failed read
releases nothing. The directory the user is in
is never released, and the server's reads without a directory of their own go
to that same directory (`noteCurrentDirectory` in the server lifecycle), so a
left project is not started again by them. Another client still showing the directory gets
`location.shutdown` and bootstraps it again, which restarts its MCP servers. A
failed release is ignored: OpenCode's own sweep still applies. The rule is the
same on every surface; VS Code includes managed Chats in windows without a
workspace folder.

### Why the release asks OpenCode and not only the window

A release disposes the location for every client, and OpenCode cancels what
still runs there: a waiting question or permission ends as "Interaction
cancelled because the location shut down". The window's stores hold only what
it has seen, so work another client started, or work whose events this window
missed, looked idle. OpenCode's own sweep keeps a location for exactly the
active executions and running background jobs, and the release now reads the
same two lists before it evicts. Leaving the release to OpenCode's hour-long
sweep alone was rejected: every chat, worktree and project opened would keep
its MCP servers for that hour. The window's checks stay first, because they
also hold for OpenChamber's own waits OpenCode does not know about, and they
skip the server reads while the window already sees work.

## Committing a revert

A staged revert is a marker (`session.revert.messageID`); the transcript
keeps the reverted messages and hides them. Reverting or forking from a user
message cuts at the first of the synthetic context carriers right before it,
so the marker can name a carrier: the carriers leave with their message
instead of riding along with the next prompt, and the reverted user message is
the first user message at or after the marker. Sending or compacting past the
marker commits it: OpenCode deletes the boundary message and everything after
it in one `session.revert.committed` event, with no `message.removed` per
record. A UI block answer, a command run from a reply and a `!` command commit
it first (`commitStagedRevert`): OpenCode admits them past the boundary without
committing, so the next prompt's commit would delete them, and a block answer
would not even start a turn. Committing makes the revert final the way a send
does; refusing that input while a revert is staged would leave the user a block
they cannot answer and no hint why. `events.ts` translates OpenCode's event
into a `session.revert.committed` sync event, which the reducer applies by
trimming messages and parts from the boundary and dropping the marker in one
step, followed by the plain
`revert: null` patch the global session list needs. The loaded window is
always the transcript's tail, so a boundary the window does not hold is
older than everything loaded: the reducer empties the window when the store's
own marker names the same boundary and leaves it alone otherwise. A local send
past a revert has already trimmed optimistically, so the event is a no-op for
it; a commit from another client is applied by the event alone. Every commit
also invalidates the session message loader, including a commit that changes
no visible records. This retires in-flight reads, clears deleted optimistic
shadows and prefetch coverage, and prevents an older response or the next empty
fetch from restoring deleted messages. The remaining visible records stay in place
while the loader establishes fresh coverage. Their optimistic shadows remain
until an authoritative snapshot confirms them.

Revert actions are serialized per runtime and session from the history refresh
through the authoritative session read. Descendant input also waits for an
ancestor's in-flight revert, including when the descendant appears during the
refresh. Prompts, slash commands and inputs that commit a revert wait before
reading the marker. A failed revert rejects waiting input. An issued stage stays
in the wait across a runtime round trip. Until the stage's response and the
session read that follows it both arrive, the server's marker is unknown: a stage
request can reach the server and still reject when its response is lost, so the
next input re-reads the session before it can use the marker, whether or not the
runtime changed. A failed read keeps that reconciliation pending. Stale revert completions do not restore composer drafts.

OpenCode restores the files a reverted turn changed only from the snapshot that
turn recorded when it started, and a turn records none in a folder outside Git or
before Git was initialized there. `revertToMessage` returns OpenCode's staged
revert. `revert-outcome.ts` warns that the files stayed as they were when that
answer lists no restored file and a reverted turn has no snapshot; a revert that
restored files, or whose turns all have snapshots and edited nothing, stays silent
about files.

Before the first stage in a cascade, the client checks the parent and all
scheduled descendants for restore collisions. OpenCode may replace a directory
with a snapshot file or recursively remove it when the snapshot has no entry at
that path. Unshelled history gives the paths after the exact stage boundary,
in transcript sequence; the current staged revert may also restore paths from
its original snapshot. Compare the checked paths across sessions on the same
upstream: restoring an ancestor can introduce a symlink before a later path
is restored. Snapshot entry types are unavailable, so an ancestor/descendant
pair blocks the cascade. A collision or failed check leaves the workspace and
staged marker as they were. Restore of an already staged revert checks its
original snapshot paths as well. File writers outside the revert are not locked
by this read-only check.

After each stage, `revert-stage.ts` sends the `deleted` paths and each reverted
turn's span to `POST /api/fs/reverted-folders/remove`. It removes only eligible
empty directory trees below the project. A failed cleanup request is logged and
the revert stands.

### Why the reverted turns are read again from OpenCode

The loaded messages come from pages the OpenChamber server strips of snapshots
(`message-shells.ts`), so the store cannot tell a turn without a snapshot from a
shelled one. The check reads OpenCode's own pages, newest first, down to the cut,
and only when the staged revert lists no restored file. The staged revert's own
`snapshot` decides alone only when the cut is no longer listed or that read
fails: a revert without one cannot have restored anything. It does not decide
otherwise, because a snapshot that failed at revert time still restores every
turn that has one.

### Why input waits for a revert to finish

The optimistic marker appears before descendant reverts and the server's stage
request finish. Sending against that marker early can commit nothing on the
server, then a late stage hides the new prompt and answer. Waiting for the full
operation keeps the server and client on the same branch.

### Why a send with context commits the revert first and a plain prompt does not

OpenCode's commit also deletes every inbox item admitted after the boundary. Context goes in as synthetic messages before the prompt, so context admitted while the revert is staged lies past the boundary, and the prompt's own commit deletes it while the prompt survives. When a send admits any synthetic message, the prompt and command routes commit the revert themselves (`session.revert.commit`) right before the first one; the server-owned message queue and auto-review do the same for what they deliver. A plain prompt leaves the commit to OpenCode, which makes it only after the prompt's preparation succeeds, so a prompt that fails there keeps the revert staged. Once the send has committed the revert, a failed send no longer restores the marker or the reverted tail: the server has deleted both. When the commit's response was lost, the session record, read once the connection is back, says whether the revert is still staged; a failed read restores it, and the next send's commit of an already committed revert does nothing.

## Forking after an answer

`/fork` and the fork action on an answer keep the answer in the fork. OpenCode's fork `before` leaves out the record it names, so `transcriptCutAfterMessage` in `transcript-cut.ts` names the next turn boundary, the first record after the answer that starts something new, such as a prompt, a compaction, a background command's result or a workflow report. An idle transcript without a later boundary is copied whole. A locally visible cut may not be persisted yet. Both paths retry a 404 once with the same cut and captured runtime, then propagate the error so the user can try again.

`/btw` forks at HEAD (`lib/btw.ts`), so a side question asked mid-turn sees the work in progress. OpenCode copies only settled records into any fork: a step still running, a running shell and a running compaction stay in the parent. A step settles only after all its tool calls returned, so the copy never holds a call without a result. The running step left out reaches the fork's first question as a synthetic text snapshot (its text so far and its tool calls with their status), read from the server right before the fork.

### Why `/btw` forks at HEAD and not after the last finished answer

The cut after the last answer dropped the whole running turn, so `/btw` could not answer "what is it doing now", and on a first turn it failed with no answer to cut after. It was there to keep an unanswered tool call away from the provider, which OpenCode's fork has done itself since 2.0 (#43994, #44001). OpenCode's own `/btw` (`session.generate`) cuts its context at the same place, the first running step. The snapshot covers the step OpenCode leaves out as plain text, which no provider rejects. It is read from the server and not from this window's store, because the store trails the server by up to a second and a step that had just settled would then appear twice.

A failed read of the parent and a failed fork (an empty parent: OpenCode refuses to fork it) fail before creating a fork and clear the creating flag so the user can retry. No parent messages are changed.

### Why the next turn boundary and not the next record

The records between an answer and that boundary belong to the answer's turn. One of them is the `idle` record that OpenCode writes when a turn ends. The store gets that record only from a transcript read, never from a live event. A cut at the next record would leave it out of a fork made after a reload and keep it in a fork made from the live transcript.

### Why `/fork` reads older pages without loading them into the chat

Trimming can remove the last finished answer, and a previously evicted session may hold only the tool steps that arrived live. If the loaded window cannot establish a cut, `/fork` walks the server's newest-first pages with the existing message lookup. While the turn runs, it skips tool steps and verifies length-limited steps with no visible `idle` against the server. A length-limited step counts as finished only on structural evidence that its turn ended: an `idle` record after it, or a prompt right after it with no tool it ran locally. OpenCode continues such a step after a synthetic note, after a compaction, or straight after a locally executed tool, so the check never reads the note's wording. Older replies that end on the length limit right before the next prompt stay eligible, even if their OpenCode version or migration did not record `idle`. The local idle status is captured before the read, so it cannot vouch for the pages: another client may have started a turn since. With an idle status the walk still takes a step as the answer only when the history shows its turn ended: an `idle` record or a turn-opening boundary after it, or a finish that is neither tool calls nor the length limit. The walk carries only the cut across pages, the oldest boundary it saw moved back over the synthetic context directly before a prompt, and drops every other record as it goes. The lookup does not grow the loaded window or move the reader.

The walk reads a snapshot, and a fork without `before` copies what the parent holds when OpenCode gets the request. When the snapshot cut copies everything (an idle session), `/fork` reads the head again and cuts before the first record written after the snapshot, so a prompt another client sent meanwhile stays in the parent; when the snapshot's newest record is gone (a revert), it reports a fork failure instead. The command carries the runtime instance captured at the start through the read, the fork request, its 404 retry and the opening: switching away and back cancels it quietly. Only reaching the start with no eligible answer shows the no-reply toast. A missing or unreadable page in the current runtime leaves the session unchanged and reports a fork failure.

## Stop before the model answers takes the prompt back

The composer's Stop and Esc go through `stopCurrentOperation` (`prompt-take-back.ts`). When the latest prompt has no answer yet (no answer text and no tool call after it; reasoning does not count, and no shell, compaction, synthetic or skill record ran since, `unanswered-prompt.ts`), the stop interrupts, waits up to 5 seconds for the live status to go idle (no take-back when it does not), rereads the tail, checks that the same prompt is still the unanswered one, then stages and at once commits a revert at that prompt's transcript cut with `files: false` and puts its text, files and context chips back into the composer. Every other stop (a subagent, a goal, an operator, the read-only banner, a revert's own abort) keeps `abortCurrentOperation`. The take-back is skipped for a subagent session, a session with a staged revert, a non-empty follow-up queue, a prompt still waiting in OpenCode's inbox, or a composer that already holds text, files or comments, so it never overwrites what the user is typing.

Both of its interrupts, the take-back's and the plain stop's, pass `resume`, as OpenCode's own app and TUI do: every steered item still waiting for the stopped step to end (the user's message, a child session's report, a pull request or extension wake, an answer-later reply, a steered `/compact`) goes to the model right after the stop, and with nothing steered the run just stops. A plain interrupt left such a message in OpenCode's inbox until the next send, while the chat showed it as sent and no reply came. A user message waiting in the inbox already skips the take-back, and a resumed background item adds a record after the prompt, so the take-back's reread finds the prompt answered and leaves it. OpenChamber's own follow-up queue never reaches OpenCode's inbox before the turn ends, so Queue mode behaves the same either way. The other stops listed above interrupt without `resume`, because they end the work for good.

### Why Stop resumes every steered item and not only the user's own message

Stop passes `resume` without looking at the inbox, so a waiting background item (a child's report, a wake) also starts the next turn. Resuming only when the user's own steered message waits would keep Stop a full stop in that case, at the cost of an inbox read before every Stop and a rule OpenCode's own app does not have. The maintainer chose OpenCode's behavior: a steered item was meant to reach the agent at the next step, and Stop ends the step, not the work the item asks for.

### Why a withdrawn steer is confirmed by reading the message and not by the cancel's answer

A steered message still in OpenCode's inbox can be taken back from its bubble (`pending-steer-actions.ts`): Edit puts it back in the composer, Send after the current reply moves it to OpenChamber's own follow-up queue, Delete drops it. Each cancels the inbox item first. OpenCode answers that cancel with success also when the agent already took the item, so the module reads the message afterwards: not found means withdrawn, found means delivered and nothing is restored or queued (a toast says the agent has it). A refused cancel restores nothing: the message is still in the inbox. When the cancel went through but the read fails twice (the network dropped), the outcome is unknown: Edit and Send after the current reply put the text back in the composer (never into the queue) with a warning to check the chat before sending, because the row disappears once the cancel's event arrives and keeping nothing would lose the text. Trusting the cancel would put a delivered message back in the composer or send it twice. Restored context gets ids (`withContextIds`) so a draft switch moves it with its draft and it never rides along with another session's prompt. The synthetic context items sent with the message are separate inbox items right before it; they are cancelled after the message is withdrawn and travel with it as synthetic context. Edit appends to what the composer holds rather than replacing it, because the user may have typed since. A message the prompt request has not echoed yet is not in the inbox, so the bubble does not offer the actions. Moving to the queue rather than switching OpenCode's own delivery to `queue` keeps a deferred message visible and editable in the queue strip.

### Why the Reverted bar stays hidden for a take-back

The prompt is already back in the composer, so a bar offering to restore it would undo the take-back. Staging emits `session.revert.staged` before the commit clears it, so the bar would flash; `revert-bar-visibility.ts` hides it for that one session and cut. The cut's message is deleted by the commit, so the entry never matches again; a failed commit shows the bar again and clears the staged revert.

## An interruption whose reason is `shutdown`

`session.execution.interrupted` carries a reason. `user`, `inactivity` and
`superseded` end the turn: the session records an `interrupted` outcome and
settles idle, which also runs the local interrupted-turn marking below.
`shutdown` is OpenCode itself going away mid-turn; it keeps the execution
claim and resumes the drain after restart, records no outcome and leaves the
assistant message open. The translator emits nothing for it, so the session
stays as it was until the reconnect status snapshot or the watchdog poll
reports the authoritative state.

## Session list rules

### Session admission

`session-admission.ts` owns admission of host sessions whose folder is outside
the registered project and worktree topology. The raw global cache stays
complete for cleanup and lineage. Managed chats, isolated spaces and other
machines retain their own directory ownership: a folder of another server
(`upstreamKeyOf` is not the host) is always admitted, because that server
decides what it lists and trusts, and this computer can neither register nor
trust a `/nodes/` key as a project of its own. Before this, opening a machine
session went the trust-and-register way, which never admits a key, and the chat
fell back to a new-session draft.

A folder is registered in two cases only: the user opens a session there
(`setCurrentSession`), or this client sees OpenCode move
a session out of an admitted folder into it (`subscribeGlobalSessionMoves` in
`session-moves.ts`, which `session-event-router.ts` feeds from `session.patched`
events that change the directory). Sessions that already sit in unknown folders, from OpenCode's whole
history or from a project the user removed, stay hidden and are never
registered or prompted for in the background. A move between two unknown
folders registers nothing. VS Code registers only on a deliberate open.

The folder first goes through the existing OpenCode fingerprint trust check.
Empty configurations and previously trusted fingerprints register without a
prompt. Other configurations show `OpenCodeTrustDialog` immediately. Declining
keeps the folder unregistered and suppresses repeated background prompts for
that fingerprint. A deliberate open can ask again, also when it joins a
registration a move already started, for as long as that open stays current.
The registration passes that live intent to the trust check as `wantsPrompt`,
because its own `deliberate` only tells how it started. Escape and the close
button cancel the same way but never mark the folder as paused; background
prompts stay suppressed because catalog loads retry a refused read and would
reopen the dialog at once. A click outside the dialog leaves it open. Failed checks and
registrations after a move preserve the raw session and retry at 1, 2 and 4
seconds. Declines do not retry. Disposal, a vanished destination or a runtime
switch invalidates retries. A failed trust read stays distinct from a user's
answer even when a refused SDK request shares the same pending check. Trust
reads and registration writes share the background network budget; waiting for
a trust answer holds no network slot.

Launch restore (`last-session-restore.ts`) and runtime-memory restoration do
not reopen a session outside every project, because opening it would register
its folder without the user choosing it.

`setCurrentSession` gates unknown destinations before fetching messages,
publishing selection or changing directories. When a link or notification names
an unlisted session without a directory, `getSessionUnscoped` lets the hub find
the session by ID without starting an OpenCode location. Sending the current
directory would route the lookup to the machine the user is leaving. The hub
searches only the first ten pages per machine and cannot find a space by ID.
Only on `SessionNotFoundError` does `admitUnlistedSession` try the
active machine or space directly. Its answer must name the same session and
stay on that machine or space. A newer navigation or runtime switch cancels
the open.

A link read refused while OpenCode is starting asks once more when OpenCode
connects (`openCodeStartupSignal`), as a transcript load does. The server
holds a request for at most 6 seconds during startup, then answers 503, and a
single read left the launch on the automatic draft. A session that does not
exist is not asked for again.

The sidebar can show a synced pin before the global list has its session.
Opening it can unmount the row and cancel its detail read. After admission,
the open keeps the list fields for pins and reported rows so the title and
pin remain visible. Other links fill gaps only once the global list has loaded.
Publishing ordinary session details before that first list gives the opening
chat an unread baseline of zero and lands it on the first reply.
Both reads keep a newer record. An archive or deletion marks the session's
revision even when it is missing, so neither read can add it back as active.

When the viewed session's folder stops being admitted (a move, a removed
project), `subscribeSessionAdmission` clears
the selection and keeps the session aside; it reopens the session only once
the folder is admitted, never through a deliberate open that would register
it. Sidebar projections, the switcher and tray never use pins or work state as
admission. Pinned chat columns gate their rendered session identity and
directory and never admit: pins persist across launches, so admitting from a
column would register folders nobody opened.

A root in a linked checkout of a repository strictly inside a registered folder
(a plain folder or a Git project with a submodule), or in a subfolder of that
checkout, can be opened through its session association. Selection checks the checkout's
own configuration trust and keeps the session's recorded directory. This does
not register the checkout or grant directory-wide admission. If a session URL
opens before discovery finishes, Git can identify the linked checkout; the open
waits for its association instead of adopting a third project. Declining the
checkout's trust removes the association, so the session leaves the lists as a
declined folder's sessions do.

A subsession in a folder that is not admitted (an agent's worker in a worktree
that was removed, or in a folder outside every project) is read through its
nearest admitted ancestor's folder (`resolveAdmittedLineageDirectory` in
`session-admission-rule.ts`): the sidebar lists it under that parent, opening
it from the sidebar or Work Status selects it with the ancestor's folder,
`gateSelection` keeps it, a pinned column reads it there, and `useSync` reads
its transcript there. `handleEvent` writes its live state (status, messages,
requests) to that folder's store as well, whichever folder the event names, so a
reader of that state resolves the folder with `sessionReadDirectory`. The global
status and request indexes keep it under its own folder: a snapshot of the
ancestor's folder settles the entries indexed under that folder, and it does not
cover the child. OpenCode lists pending requests per folder, so a refresh of the
ancestor's store asks the child's own folder for the child's requests, and only
while the child runs or waits: listing a folder starts OpenCode in it. Reading
through the ancestor is not a move, so `useSync` adopts no folder from it. Its
own folder is never registered and no OpenCode
location starts in it, so its chat takes no prompts whatever the subagent
setting says (`resolveChatPromptReadOnly`): a prompt runs in the session's own
folder. Its banner names the folder and says whether it no longer exists
(`useProjectFolderMissing`, a server confirmation) or lies outside the
projects, and its Work Status and Subagents rows are dimmed (`detached`); OpenCode serves a session's messages by id from any
folder. A root session in such a folder stays hidden, with one exception
(maintainer decision 2026-11-24, revising the one of 2026-11-17): a root in a
linked checkout that Git confirms belongs to a repository inside a registered
folder, described above. A separate clone of that repository stays
hidden, and so does a checkout whose folder trust the user declined.
Archive rows filter admission without changing the raw archived cache. A session
of a worktree that is gone stays listed: its folder matches no project, but
OpenCode's project still places it in one and the server confirms the folder is
missing. OpenCode's project alone admits nothing, since an untrusted clone of a
registered repository shares it.

Web, Electron, hosted mobile and Capacitor register through the active server's
`POST /api/projects/session-directory`. The server rechecks the fingerprint at
the settings write boundary and serializes an append without changing navigation.
VS Code uses its existing `addWorkspaceFolder` bridge; the extension host checks
trust again before changing the workspace. Workspace list synchronization leaves
the active directory alone when the active project has not changed.

A linked worktree lives outside its repository's folder, and a session can move
into one before this client lists it. The server route matches the destination's
repository against the registered projects; a worktree of a registered project
returns that project, appends nothing, and sends `worktree-changed` so clients
list the worktree, which then admits the session. Admission waits up to 10
seconds for that listing and answers with the admitted folder, or with none. An open
continues only on that answer, so a lost event ends the attempt instead of
repeating registration; a later listing still admits the session, and a parked
viewed session comes back then. The sidebar stays the only owner of the
worktree list: admission never publishes topology itself.

OpenCode keeps a session's folder as its mover spelled it, so an agent's
`session_move` to `/tmp/x` records `/tmp/x` while git, projects and the
worktree list name `/private/tmp/x`. The server route moves such a session to
the canonical folder and answers with it; admission then waits, up to the same
10 seconds, for the global record to follow before it answers for the
canonical folder. A running session takes the move at its next step
boundary, so an open that outlasts the wait ends there, and the record's later
move still admits the session. An open continues with the folder admission
answered: a session the global store has not listed has no record to carry the
canonical folder, and reopening it under the old spelling would register and
move it again. The server checks the session's folder again right before the
move, so a move made during registration is never undone.

### Why the server moves a symlinked session instead of the client aliasing it

Every view, child store, event route and queue key in this client matches
folders by string. An alias from the recorded spelling to the canonical one
would have to reach each of them, and the session's own events keep arriving
under the recorded spelling. Moving the session makes OpenCode name one
folder everywhere; it is the same folder on disk, so nothing else changes.

### Following a move

`adoptSessionMove` in `session-actions.ts` owns a directory change that the
client did not initiate: an agent's `session_move`, another client, or this
client's move whose event beat the response. It moves the transcript, live
state and pending requests to the destination store, registers the routing
directory, and updates the selected directory. It also updates the two
sidebar-facing copies in the same step: the worktree attachment becomes the
worktree holding the destination (or clears when none does), and the moved
record is upserted into the global sessions store with its new directory. The
sidebar and the session switcher read the global store and the attachment, so
neither may wait for the next poll; the attachment outranks the session record
in grouping, so leaving it behind keeps a session under the worktree it left.
The global upsert also protects the correct directory from a poll response
that predates the move. The header tab and the sidebar folders follow in the
same step (`followSessionTabMove`, the folders store's `followSessionMove`):
both are kept per project root, worktree or space, and the place the session
left would keep listing it. A session no loaded store lists (a folder this
client never opened) is still followed: `handleEvent` reads its global record's
directory before the event patches it, and when no store gave the move, that
directory is the source (`globalSessionMove`). `adoptSessionMove` then works
on the global record, which the event already moved. Without it the
attachment, routing, open chat, queue, tab and folders all stayed at the
source. A record that already holds the destination, as after this client's
own move, gives no second move.

Opening a hub session (`syncSession`) and pending-form recovery
(`recoverPendingQuestions`) resolve their directory through
`resolveSessionReadDirectory` (`session-read-directory.ts`) before they read.
It takes the directory from the global session record, which follows a move;
a session that record has not listed yet is read by ID through the unscoped
client. When that directory differs from the one the caller selected, it
adopts the session before reading, so the directory it left is never
repopulated. The caller captures its runtime instance before resolving: a
read that finishes after a runtime switch, including a round trip back to the
same runtime, adopts nothing and the caller stops before it touches or
creates a store.

A machine row can open from a cached session only when the row and the record
name the same machine. A missing record or a same-ID record elsewhere needs
a lookup on the clicked machine. Once its directory is selected, the chat
reads the transcript there while the session detail read goes to that
machine's root. A different directory in the detail response follows the
ordinary move path.

`loadMore` and `prefetchSession` do not resolve: they take the directory the
caller passes, which is the directory an open chat already reads from. A move
invalidates the session's message loads in both the source and the
destination (`relocateSession`), so an older-page or prefetch request still
in flight for the source is discarded rather than committed, and the next
request goes to the destination the chat now follows.

A move of a session on another server (a space or a machine) names the
session's current folder as its source (`moveSession`'s `fromDirectory`, sent
as the directory scope), so the hub routes the move to the server that holds
the session instead of guessing from the id; a move on this computer stays
unscoped.

The local (VS Code) message queue is keyed by directory as well, and
`relocateSession` moves the session's queued messages and their in-flight
marks to the destination key (`followSessionMove`). The server-owned queue is
rekeyed by the server and arrives as a broadcast.

### Why the app's directory follows a moved session

When the open session moves to an admitted folder, `setSessionDirectory`
switches the app's directory to the destination and activates its catalog with
the composer's model, effort and agent carried over (`keepSelection`). A
destination not admitted yet is opened through admission instead; one that
waits for nested-repository trust is followed only while no model list has
loaded, as before. Leaving the app in the
source folder whenever its model list had loaded was the earlier rule, chosen
so the session kept its model: the app then kept reading a folder no session
used, saved it as the directory to restore, and the next launch started
OpenCode and its local MCP servers there (#7951). Switching the directory
without carrying the selection was rejected: a destination last used with
another model showed that model for the moved session. Checking the stored
directory at launch was tried in #7958 and dropped, because the app reads from
the stored folder before any answer arrives.

### Why admission reacts to moves and not to the session list

The first version scanned the whole global session list and registered every
unknown folder with a safe configuration. The global list holds every OpenCode
session on the machine, so a launch added the home folder, `/tmp` and every
other folder ever used, re-added projects the user had removed, and in VS Code
filled the workspace with folders. Registering stays tied to an event that is
about the user's own work: a move out of an admitted folder, or an open.

### Why admission leaves the global cache complete

Hidden sessions still exist in OpenCode. Removing them from the raw cache would
turn an admission decision into a deletion signal for authoritative cleanup.
Admission filters navigation projections and selection while the runtime trust
guard continues to authorize every location-starting request.

Opening a new draft applies its configured model identifier immediately, then
reconciles after project config activation. That continuation belongs to the
same runtime and draft object and yields to a manual choice made while loading.
The config store owns default selection and discovery-gap behavior, documented
in `packages/ui/src/stores/DOCUMENTATION.md`.

Changing a draft's project or switching between Project and Chat applies the
target's agent, model, and effort defaults immediately; a Chat target's are the
Chats defaults from Settings > Sessions, resolved against the managed Chats
root's catalog. Worktree refinement
within the same project preserves manual choices. Activation continuations
check the runtime, draft identity, target revision, and manual-selection state
before applying defaults again.

The runtime/session-keyed `sessionPickedModels` map in `selection-store.ts`
tracks explicit model picks until a matching successful send, accepted queue
item, or manual compaction carries them. Each operation captures settlement
before waiting, including review-flow sends. Success settles the captured
runtime/session pick even after a runtime switch; a newer pick, including a
repeat of the same model, survives the older operation. Failure retains the pick.
History restores never create that intent. This map is
memory-only; session deletion clears it, and runtime keys isolate server picks.
An agent switch that brings another model drops the pick: the picked model
stays saved for the agent it was picked for.

`selection-store.ts` persists runtime/session-keyed effort overrides alongside model and
agent choices. Both a named effort and explicit `Default` survive reload, with
the same 150-session persistence bound as the existing selections. Old payloads
without effort entries remain valid; malformed effort entries grant no authority.
Session deletion clears these entries. A send saves the effort it carried for
its session; only a send from the main chat reads the main composer's live
selection, to tell an explicit Default from no choice, so a `/btw` fork or a
pinned chat on the main chat's agent and model keeps its own effort. A saved effort choice precedes older
message history so a reload cannot undo a saved picker change. While a live model
pick is pending, it and its effort win over external switches. Otherwise the
session record can switch to another model and effort. The store also
persists, per session, the session-record agent and model the composer last
followed; a different record value is a newer switch and replaces the saved selection
(Auto excepted), while an unchanged one keeps an unsent pick
(`packages/ui/src/stores/DOCUMENTATION.md`).

Extension prompts sent into an existing session use its current composer selection
when it is active, including an unsent agent pick. For another target they use
its saved selection and follow newer switches on the loaded session record,
then fall back to loaded message history and app send defaults. The same memory-only
pending model tracker used by the composer gives an unsent pick priority over
external record switches and per-agent models, with its saved effort. Successful
extension sends settle that pick through the shared `sendMessage` settlement;
failed sends retain it. Once consumed, later external switches apply again.
Background captures reconcile the observed record through `selection-store.ts`.
Successful sends also advance its followed model and agent baseline to the sent
selection when its memory-only per-session follow revision has not advanced
since the send left. Agent and model revisions advance independently on changed
followed values, so even an external switch away and back supersedes a pending
send. This still detects a later switch back to the original
value without reopening the chat. Failed sends leave that sent baseline unchanged.
Picker changes make no session API writes. Explicit Default
effort remains `null` when sent so the saved choice is not erased. An extension
starting a new session still captures the app defaults before creating it.

A picker change records the chosen level for that model in the profile
(`lastUsedEfforts`, `lib/modelEfforts.ts`) immediately, including an explicit
Default and the left/right keys inside the model picker. A successful user
composer send also records the level it carried, unless a newer choice for
that model was recorded after submit started, including during attachment
preparation. The composer captures that revision with the message selection;
completion can record it only in the same runtime instance, so switching away
and back also supersedes the send's write. A session's own saved pick
stays above the remembered value; without one, a level configured for the
model, then the remembered level, then Default applies. A BTW fork reads the
map but never writes it; queued delivery, scheduled tasks and other background
sends never write it either. A level is only ever read back for the same
`provider/model`. The server's tool-facing session routes and the new-session
send dialogs read the same profile map; they never write it.
Agent and model switch events stamp the session's `time.updated`, as OpenCode's
own record does.

### Layout-mounted session-list lifecycle

`MainLayout` and `VSCodeLayout` each call `useSessionListSync({ isVSCode })` directly and unconditionally, outside Sidebar visibility, responsive, editor, settings, and compact-view branches. The hook selects the real topology inputs, publishes complete directory bootstrap demand through `ChildStoreManager`, refreshes topology additions (including all VS Code directories on its first mount; elsewhere a local folder is skipped when a complete global load finished in the last minute, because that list holds every folder's sessions and events cover what came after), coalesces OpenChamber control events for 500ms, and supplies a memoized complete global active+archived input to authoritative cleanup. The root-level global poller owns the initial global refresh. MainLayout includes available worktrees; VS Code intentionally excludes them. Sidebar-local `session-created` worktree discovery is separate and full-app-only.

### Directory bootstrap scheduling

`ChildStoreManager` is the single owner of directory bootstrap scheduling. Consumers publish demand; they must not start bootstrap from row mount effects.

- The scheduler runs at most two directory bootstraps concurrently.
- Selected session/current directory demand outranks active-project, expanded, visible, and background demand.
- Demand is deduplicated by normalized directory and can be promoted while queued.
- `useSessionListSync` publishes the current directory and the selected session's directory. The only other owner is a chat column pinned in the side panel, which publishes its own session's directory with selected priority while it is mounted (see *Pinned chat columns*). Known projects and worktrees are never bootstrapped for being known, shown, expanded, or restored as expanded: their rows and sessions come from the global session list, their live activity comes from the global status index, and their pending requests come from the cross-directory blocking-request index. On v2 every directory-scoped read makes OpenCode create and initialize a location, so publishing the whole topology created one location per project at startup. Sidebar notices still request bootstrap manually with `force`.
- A directory that was never bootstrapped relies on the global list for sidebar readiness. Until a complete global snapshot arrives, its group shows loading or a retryable global failure. A directory bootstrap can establish active-list coverage for its own scope; it cannot establish archived coverage. Directory access and initialization failures remain scoped to directories the user selects.
- A system-resume signal, including Capacitor foreground resume, refreshes pending forms and permissions only for the active materialized directory. The refresh is deduplicated while in flight, preserves existing state on fetch failure, and leaves unopened directories untouched; normal stream reconnect recovery remains the broader catch-up path. A form this client settled or deferred before the read answered is dropped from the answer. Each confirmed reply or cancel records the live removal by runtime, session and form, apart from the bounded recovery history, and keeps it until every read that started before it has answered. The read applies its answer to the store synchronously while it is still registered, so a removal confirmed just after the list resolved cannot slip in before the stale list lands. Removals are matched by runtime, session and form only; the recovery history never filters a live list. A deferral records only the live removal, not a close outcome, so the recovered card remains answerable.
- When a materialized current turn contains a pending/running form tool but that session's pending form record is missing, the mounted chat performs a form-only recovery scoped to that session. It tries at most three times with delays of 0, 500, and 1,500 ms, stops when the chat unmounts or changes sessions, and guards every attempt against runtime changes. This closes cold-start races without adding requests to ordinary session opens or scanning unrelated sessions and directories.
- A bootstrap holds its scheduler slot only through the authoritative directory session-list fetch. `bootstrapDirectory` returns separate `sessions` and `environment` completions. `getBootstrapState` describes list loading; `getInitializationState` describes configuration and recovery. A complete empty list stops its spinner even while initialization is running. Initialization failure keeps the list and exposes its own retryable notice, including native directory access when the filesystem confirms a permission failure.
- Directory initialization uses v2's global active-session snapshot and directory-scoped form, permission, config and location reads. The snapshot is read after the directory's session list settles and keeps only sessions the store then holds (see *Why a directory's status snapshot waits for its session list*). Form and permission reads ask only the directory's own list, one HTTP request each. v2 has no global pending list: a read without a directory answers for OpenCode's working directory (the user's home for a managed OpenCode) and starts that location, MCP servers included, so pending-request lists are never read without one. Live recovery starts independently of configuration and optional enrichment. Each successful read publishes its own fields; a failed read preserves prior data. Optional enrichment failure is logged without failing the workspace's core initialization. MCP status and the command list are deliberately not read during bootstrap: reading MCP state initializes that directory's entire stdio server fleet as an OpenCode side effect, and listing commands enumerates MCP prompts, which touches the same state. The MCP and command surfaces fetch on demand through `useMcpStore` and `useCommandsStore` instead, and slash-command dispatch falls back to one live lookup before treating an unmatched name as a plain prompt. OpenCode connects a location's MCP servers asynchronously, so a status read just after the location started says `pending`; each `mcp.status.changed` it announces re-reads that directory's status (debounced per directory), and only for a directory whose status is already held. A background directory's status stops being held when its location shuts down (see *A location's services going away*).
- Session pages and background reads share a three-request budget, with at most two running in either lane. Background work cannot consume the third slot, leaving capacity for lists even when two background reads stall. Queued lists take precedence over background work; active-session status recovery, and the first quota load of a visible Work status Usage panel, outrank queued metadata within the background lane. Retry backoff holds no network slot. Independent background reads can still progress concurrently.
- Session pagination retries each failed page at most three times. The directory loader does not replay the whole list after those attempts, so one unavailable page cannot multiply retries or redownload earlier pages while holding its scheduler slot. The VS Code empty-success recovery remains separate.
- A session-list page with a continuation cursor must add previously unseen session IDs and must not revisit a cursor. A stalled page or cursor cycle fails the load, preserving prior global and directory snapshots without granting completeness or running disappearance cleanup. An empty page without a continuation cursor remains authoritative success.
- A mounted directory-store consumer pins that store for its lifetime. Eviction may dispose only unmounted directories, so optimistic actions and realtime events cannot move to a replacement store while visible React consumers remain subscribed to an older identity.
- Selected, active-project, expanded, and visible bootstrap demand also protects a store from eviction. This keeps virtualized off-screen directories alive while their owner still needs them; background demand remains evictable so the complete known topology does not make the cache unbounded.
- Reconfiguration and runtime switching invalidate stale generations. A stale completion must not publish state into the new runtime.
- A `server.connected` outside the boot window means OpenCode's stream restarted and events were lost. `ChildStoreManager.refreshAfterStreamRestart` marks every bootstrapped store stale and forces a bootstrap now only for the current directory, stores with foreground demand, and stores showing live state the gap may have made wrong (a non-idle status or a pending permission or form); the last group runs at background priority, one at a time. Every other store re-reads on its next foreground demand (selected, active project, expanded, or visible), once. That judgment uses what each store showed before the gap, so one more pass catches a store that looked idle while its session started a turn or asked a permission or form during the gap: one global `session.active` read (it starts no location; a session waiting on a request is still running its turn) and `refreshStaleDirectoriesWithActiveSessions` queues, at background priority, every still-deferred store that lists or holds a status for one of those sessions. A failed read leaves them deferred. The same read (`reconcileActivityAfterGap`) also runs after every client stream gap (`resyncAfterStreamGap`) and reconciles the cross-directory status index, described under *Live cross-directory session/status view*. Isolated-space sessions are not in the host's list and keep the on-demand re-read. Background-shell lists are refreshed for directories with running commands that this pass did not queue.
- Failure is recorded as `failed`; it is not converted into a successful empty snapshot. Forced demand can retry failed or completed work.
- A bootstrap that ran while OpenCode was still starting fails, and the boot window ignores `server.connected` as a stream restart. The first `server.connected` per sync owner and runtime (`first-server-connect.ts`), inside the boot window or not, therefore calls `ChildStoreManager.retryFailedBootstraps`: every `failed` directory with foreground demand re-reads now with force; every other `failed` directory joins the stale set and re-reads on its next foreground demand. `complete` directories are not touched, since a read starts that directory's location. A retry that fails again stays `failed` until forced demand. The same first event lets the global session polling run a failed initial load at once (see Global session list).
- A failed bootstrap is classified as `os-permission` only when the owning runtime filesystem API independently confirms `EPERM`/`EACCES` for that exact directory. OpenCode/proxy error text is never used as permission evidence. The scheduler retains the directory-scoped reason so local Desktop can offer native folder selection before a forced retry.

Bootstrap remains stale-while-revalidate: a directory store may paint persisted sessions immediately, but only a successful authoritative fetch may replace that cached list. The replacement is silent: sessions deleted elsewhere disappear, and a record equal to the one held keeps its reference (the whole list keeps its reference when nothing changed). A persisted record is slimmer than the authoritative one, so the first bootstrap swaps each seeded record once; sidebar rows compare what they render, not references, so unchanged rows still do not re-render.

`directory-recovery-snapshots.ts` overlays status and blocking-request events received during initialization reads, including repeated busy events that do not change store references. Replies and session deletion/archive prevent stale responses from resurrecting pending requests or activity. Direct local mutations also survive the merge. Reconnect and wake recovery reads its pending permission and form lists through the same watchers, so a request asked while a list was in flight survives the list's arrival. These observers exist only for in-flight reads and belong to the exact directory-store identity. Initialization commits retain the bootstrap generation and attempt guard after the list scheduler releases its slot; retry, disposal, and runtime changes reject old completions.

Only archive events accepted by the reducer affect recovery snapshots. A rejected stale archive cannot erase current pending requests. Status snapshots pass through the shared schema in `lib/opencode/session-status.ts`; null, arrays, and malformed entries cannot grant idle authority. The scheduler's scope guard includes the runtime key and SDK identity, so invalidation takes effect before React replaces the provider. Reconfiguration reschedules initialization that outlived an already-complete list rather than leaving it stranded.

### Why a directory's status snapshot waits for its session list

`session.active` answers for the whole host and names no directories. Committing it whole gave every store a busy status for every running session on the host. When such a session finished, recovery read its record and inserted it into the wrong store, so a project session could be sent against a chat's folder and fail the agent check. A busy status held for another directory's session also kept this directory's location from being released. Filtering as soon as the snapshot arrives was rejected because the list may not have landed yet, which would drop this directory's own running sessions with nothing to restore them. The wait holds no network slot, and the read then runs at active-session priority. A failed list skips the read: prior statuses stay and `sessionStatusReady` stays unset, because the list cannot say which sessions are here. An authoritative resync passes the global index the same filtered statuses, so a store never relabels or settles another directory's session there. Sidebar activity for other directories comes from the host status seed and from events, and is not affected.

Global status reconciliation takes known session IDs only from records owned by the queried directory. A project store may contain worktree sessions; a parent-directory snapshot must not settle those sessions in the global activity index.

Directory session lists record whether their current snapshot is empty, persisted, live-event-derived, or authoritative. Bootstrap captures a mutation revision before starting its requests. Its completion replaces persisted data, including with a successful empty response, then overlays only session events and direct move/archive/delete mutations newer than that revision. It must not preserve the entire cached list as a race fallback because that would retain stale persisted sessions.

The roots request is authoritative for root completeness. The broader child-session request has independent completeness: a successful empty response clears stale children, while a failed request preserves known children and their required ancestors without turning the failure into an empty snapshot.

The persisted session snapshot keeps up to 50 sessions selected by `time.updated`/`time.created`, not ID ordering. Each record is persisted without `cost`, `tokens`, `permissions` and `metadata.openchamber.assist` (`PersistedSession`): a row paints without them, and they were most of a record's size (about 6 KB down to about 0.4 KB per session in the unit fixture). Seeded records are replaced by the first authoritative copy, which never compares equal to a stripped one. Records an older build wrote with every field still read through the same schema, which drops their `cost`, `tokens` and `permissions`, and are rewritten slim on the next write. Writes are throttled to at most one per key every 2 s (trailing, a newer value replaces the pending one without postponing it), skip `setItem` when storage already holds the identical serialized value, and flush on `pagehide`, `beforeunload`, document hidden, and `freeze`. Chromium commits localStorage at a byte-rate limit, and a session list changes with every streamed step. On read, every cached record is parsed for the fields the stores dereference before bootstrap (`id`, `directory`, `projectID`, `title`, `time.created`/`updated`) and records that fail are dropped: localStorage on `openchamber-ui://app` is shared by every OpenChamber build, so a record another version wrote is untrusted input, not a `Session`. Non-empty updates coalesce to the latest runtime-directory snapshot and flush on lifecycle suspension; runtime switches reject stale pending writes. Successful empty results persist an empty v2 tombstone synchronously so legacy data cannot reappear on restart. If localStorage quota prevents the full snapshot, persistence retries with progressively smaller recent snapshots and removes stale current/legacy values rather than leaving an old list indefinitely.

### Directory-scoped session list

Use the directory-scoped sync store when the UI needs the live session list for the **current directory**.

Examples:

- current chat/session switching
- per-directory session/message bootstrap
- session/message/part SSE updates

Directory bootstrap must publish a closed session hierarchy: when a child is
returned before the roots query catches up during cold startup, retain or
recover its referenced parent instead of exposing an orphan-only snapshot.

Session message loads use runtime, normalized directory, session ID, SDK epoch, and loader generation as commit authority. Eviction, archive, delete, move, directory disposal, and runtime switching invalidate the applicable loader generation before stale in-flight work can publish. A move invalidates both source and destination loader targets.

### Why auto-read keeps older-page reply provenance

`SessionMessageLoadState.olderCompletedReplyIds` remembers completed answers returned by successful older-history batches for that loader entry. Auto-read combines it with the opening baseline and already-read replies, so trimming to an answer loaded after opening cannot start playback. Scanning all current messages after each load would also suppress answers completed live during the request. Failed and stale batches publish no IDs; surviving revert windows keep them, while entry resets and eviction clear them. This metadata is not persisted or inferred from message ordering, and live updates do not rescan history.

An authoritative `session.deleted` event also clears persisted UI state before routing metadata can be removed. Confirmed local deletion and accepted `404` deletion do the same directly instead of depending on the event echo. Cleanup is identity-owned by runtime, normalized directory, and session ID: queued messages, persisted todos, composer drafts, per-session input-history buckets, inline-comment drafts, and pins clear only that tuple, while the active runtime's folder store removes the session from every active or archived folder scope and the header tab store drops its id from every tab set. Stale-runtime events and unresolved/global directory identities do not mutate persisted state.

Persisted sidebar state is never reconciled destructively from the first successful startup list. That list establishes an authoritative active+archived baseline. Only a session present in that baseline and omitted from a later complete snapshot is treated as a missed external deletion, and that judgment commits the same reconciliation as a confirmed deletion through `reconcileExternallyDeletedSession`: the session leaves every live store and the global cache, the current-session pointer clears when it pointed there, and `cleanupPersistedSessionState` runs. Clearing only persisted state was the earlier behavior, and it left the session in every live store, in the sidebar, and as the open chat still prompting an id the server no longer has when the `session.deleted` event was lost. The reconciliation is rechecked against the captured runtime before it mutates the non-runtime-scoped live, global, and UI stores. Archive and directory moves retain the session ID across snapshots and are not deletion cleanup. The judgment runs in `MainLayout` and `VSCodeLayout` through `useSessionListSync` and in the mobile shell's `MobileAppContent`. Both consume `authoritativeSessions`, published only by complete global loads. Head checks never advance this baseline. Full app roots sweep on startup, return from hidden state, and every 10 minutes while visible. Mobile has no poller: the sessions sheet and the session switcher read the list when they open, its head while the complete snapshot is under ten minutes old and the complete snapshot otherwise (`refreshGlobalSessionsWhenShown`), and the last-session restore reads a complete one. A deletion whose event was missed therefore stays listed for up to ten minutes there, as on desktop. This favors harmless hidden stale metadata over irreversible user-state loss when startup data is incomplete.

Session materialization recency is keyed by runtime and directory. Foreground loads promote navigation recency. Prefetch reserves only unused per-directory capacity before HTTP starts and inserts speculative entries behind visited sessions. A prefetch cache hit does not promote recency, and a full cache skips uncached speculation. Otherwise the sidebar's neighbor prefetch displaces visited sessions and causes repeated HTTP on every navigation cycle near the limit. Prefetch pagination metadata has a global count ceiling and is removed with session eviction, directory disposal, loader runtime reconfiguration, and loader disposal.

`SessionCacheRetention`, owned by `SessionMessageLoader`, evicts whole session histories and never trims them. A settled session nobody is looking at keeps its history for a five-minute idle grace and is then dropped, so a quick return needs no request while a long-abandoned session frees its messages, parts, and derived caches. Twenty materialized sessions per directory on web/Electron and six on VS Code, hosted mobile, and Capacitor are a soft safety net: past that count the least recently visited unprotected session is evicted immediately. Selected or externally viewed sessions, busy/retrying sessions, pending forms/permissions, optimistic sends, in-flight loads, explicit history readers, and the transcript still rendered through a deferred switch are protected and may overflow the limit. Protection ending restarts the idle grace from that moment.

Selection changes and directory message/status/blocking-request publications schedule one coalesced retention pass per directory, and one timer per directory wakes the pass when the earliest idle grace expires. Part-only streaming updates do not schedule retention. Switching runtimes and disposing directories cancel the old cleanup ownership. Eviction resets the loader entry and marks it evicted: messages that later arrive by event for that session are renderable but are not history coverage, so the next navigation fetches the transcript again and merges it with those events instead of presenting them as the whole history.

A viewed transcript is never evicted, so someone working in one chat would keep every turn since they opened it, and every timeline pass (turn projection, record snapshots, timeline rows, the part map clone per event batch) walks all of them. Measured with `profile:session --grow` on a CPU slowed four times: one agentic turn kept the main thread 14% busy with 10 turns in memory and 26% with 100, with 28 long tasks instead of 5. `SessionMessageLoader.trimHistory` therefore cuts a transcript that outgrew the cold-navigation window back to that window (ten prompts, or 300 records once the newest prompt is in), at the prompt that starts it (with the `synthetic` context carriers sent right before it, which its chips and a revert or fork of it need), and moves coverage to a cursor below the first kept record (`olderMessagesCursor` in `@/lib/opencode/messageCursor`, OpenCode's own `next` cursor shape), so loading older history reads the dropped turns again. `ChatContainer` asks for it 3 s after a turn starts or ends, only while the reader is pinned to the end, where removing rows above moves nothing on screen. The timer keys on the newest turn id so prepending older history does not schedule a cut. It cuts nothing while a load runs, while an export or title read holds the transcript, while any timeline showing the session is scrolled away from its end or has its prompt navigator panel open, while the session timeline dialog is open, while a timeline searches older history for a linked message or a remembered position (all of these hold the transcript with `retainSessionHistory(..., "browsing")`), while a revert is pending (its marker hides the tail, and a cut counted over hidden turns could drop the marker), after a stream gap the transcript was not confirmed since, or at a prompt the server has not echoed. A pending prompt is never the cut and does not count as a turn. Browser find in page does not see dropped turns; the in-chat search is server-indexed and loads history itself. Readouts that sum the loaded records describe the loaded window, as for a session opened cold: the Context panel's message counts drop at a cut, while its total cost comes from the session record (`Session.cost`).

### Why the viewed transcript is cut back and not kept whole

Trimming retires the optimistic shadows of delivered records. A prompt still in the inbox, from any client, or only held locally stays above the cut window with its parts and shadow. Neither is a valid pagination anchor: the anchor is a delivered record. When a history page confirms an inbox prompt in place, it clears the pending mark and keeps the prompt as an overlap so a reply received during that fetch stays after it.

Keeping it whole made each agent step cost more the longer the chat ran, until a slow machine dropped frames on every step. Making every pass incremental bounds part of that cost but not the memory or the per-batch part map clone; a bounded window bounds all of them and matches what a freshly opened session holds. The cut runs at every turn edge rather than after the transcript doubled: with a cut at twice the window, an agentic chat held 300 to 600 records between cuts, and its turns still cost a third more than in a freshly opened session (16.5% of the main thread against 12.3%, CPU slowed four times). A cut with the reader at the end moves nothing on screen and walks only the window, so cutting often costs nothing visible.

Hover and neighbour prefetches request 100 records (50 on constrained surfaces). On web and desktop a cold open the user starts (a click, or the prefetch a pressed sidebar row starts, which the click then takes over) asks for OpenCode's page of 200 at once and keeps the newest 100, or back to the tenth newest prompt when the turns are longer, with a history cursor below the cut, so a session whose ten turns span 101 to 200 records opens after one request instead of two. Constrained surfaces keep their 50-record first page, which saves data on a phone where most sessions fit it. Every load, when the page holds fewer than ten user prompts, extends it backward through the server cursor until ten prompts are present, history is complete, or the window holds 300 records (200 constrained). Each extension page is sized from the prompt density already fetched, with 20% headroom, and a window without any prompt asks for OpenCode's maximum page of 200, so a long session needs one more round trip instead of one per hundred records. No request asks for more than 200 records, OpenCode's limit. The record ceiling never stops the window before the newest user prompt: the timeline groups records into turns by their prompt, so a window holding none renders an empty chat, and a last turn longer than the ceiling is read back to its prompt. Nothing already downloaded is requested again. On web and desktop a cold window whose first page already reaches a prompt publishes that page at once and the whole window when its extension arrives (`canShowBeforeWindow`): the newest turn is what the reader sees, and waiting for ten prompts held the screen empty for another round trip on every lead with long turns. The older part goes above the reader, who stays where they are; a remembered place outside the first page still waits for its message (`showTargetFromOlderHistory`). Constrained surfaces publish once. History readers such as export need only one prompt boundary. Interactive history loading requests 100 older records per action; if the batch does not start on a user prompt it reads up to two more whole pages, keeps every fetched record, and stops, unless the batch still holds no user prompt at all, in which case it keeps reading until one arrives so the action always adds a visible turn. The server cursor stays authoritative, the batch publishes once, and a failed follow-up read preserves the previous history and cursor. Overlapping demands share that batch. Programmatic prepend compensation and the settling guard cannot trigger another batch. On desktop an underfilled pinned viewport requests one batch per opened session; the load-older button remains available on every runtime while coverage is incomplete. Explicit complete-history readers use 100-record pages until complete without turn alignment. Exports and title-context reads hold a loader history lease until their result has been copied out.

Machine cold opens and pressed-row prefetches start with 30 records on web,
desktop and mobile. An assistant-only page extends to the latest prompt
before publication, since the timeline needs a prompt to render a turn.
When fewer than ten turns fit, the loader prepends older history separately.
The first page exposes its real continuation even while the prepend is in
flight. Blocked inbox reads do not delay this prepend. Foreground initial
loads read the inbox alongside history and use that one answer for both
seeding and settling pending candidates; a cancelled ID cannot be seeded by
an older read. Failed inbox reads leave pending records alone.

### Global session list

Use `useGlobalSessionsStore` when the UI needs a **shared global session cache**.

Each full app root owns one global polling lifecycle through
`useGlobalSessionsPolling`. The web/desktop root and the VS Code chat root load
a complete snapshot when mounted; the desktop Mini Chat window does not
(see *Why Mini Chat reads the newest page and not the complete list*). After
that the live event stream keeps the list current: it is one global stream,
and `session.created` reaches the client for every directory, opened or not.
The list is read again only where the stream cannot answer: a complete
snapshot 10 minutes after the last one, a complete snapshot when the app
becomes visible again, and a head check after a stream gap (a reconnect or a
transport switch, `sync/stream-gap.ts`), because a session created during the
gap arrives in no event. Before the first successful global load, failures
receive at most three earlier retries after 1, 2, and 4 seconds, then retry
every 45 seconds; a failed snapshot or head check after a success also
retries after 45 seconds, and the snapshot keeps its deadline. A gap that
ends during a load is checked right after that load, the first one included. Store error status, including a chats-root lookup failure, drives
recovery because the loader returns retained data on failure. Runtime changes
retire the old timer and start a fresh load immediately; late completions
cannot restart the old timer or seed the new runtime, and a gap reported for
another runtime reads nothing.
A snapshot that comes due while the app is hidden does not run; becoming
visible takes one. On desktop the document stays `visible` while the window
is hidden, minimized or closed to the tray, because windows run with
background throttling off, so the hook reads the shell's
`openchamber:window-visibility` instead. A window the shell sends no
visibility to counts as visible.
The sidebar and tray consume the same store and must not start their own
full-list timers. The tray renders only the sessions the sidebar can place — a
configured project or worktree, a managed chat, or an isolated space — because
its twenty rows are the recent-work shortcut, and a session from an
unconfigured or deleted directory has no row in the sidebar's project or chat
lists. Pending approvals follow the same admission rule. Surface-specific refreshes, such
as opening the mobile session sheet or returning from suspension, may still
request freshness at their explicit lifecycle edge; the store coalesces an
overlapping in-flight load.
Until a load has succeeded, OpenCode's first `server.connected` in the runtime
runs the refresh at once instead of waiting for the next retry; when it
arrives during a load that then fails, one more load follows immediately.
After a success it changes nothing.

### Why the list is read after stream gaps and not on a timer

A 45-second head check ran here to catch sessions created in directories this
client never opened. The stream now delivers those, so the timer read the head
of the list for nothing. It was not free either: while a turn ran, the
running session's `time.updated` in the page differed from the record events
had left, so every check republished the store and rebuilt the sidebar
projection over every session. A gap is the one time the stream may have
missed a creation, so the head check runs once after it, and the complete
snapshot every 10 minutes stays the baseline for deletions missed meanwhile.

### Why Mini Chat reads the newest page and not the complete list

The Mini Chat header switcher shows the ten most recent root sessions, and
nothing else in that window needs every session: the open session is read by
id, and its directory comes from the window URL. Polling the complete list
there cost each new window nine requests and 3.3 MB at about 4,000 sessions. The
window calls `refreshRecentGlobalSessions` when it mounts and each time the
switcher opens (`SessionSwitcherDropdown` with `recentOnly`): one page of 50
records, newest first, merged like the first page of a complete load, so
`hasLoaded` stays false, `authoritativeSessions` stays null and nothing is
persisted from it. Fifty and not ten because sub-agent sessions and archived
records share the page with the roots. The rows below the page come from the
persisted snapshot the main window wrote and from live events. A failed read
leaves the lists untouched, and a change made while the page was in flight
wins over it. When something in the window has loaded the complete list (the
`@` session picker, a due retention run), the same call checks its head.
Consumers that need a complete list already wait for `hasLoaded` and load it
themselves.

### Why head checks and complete snapshots have separate authority

The head check reads 20 records in newest-updated order and merges the whole
page, continuing while every returned record is new or changed. A known unchanged
record ends pagination. This bounds the read independently of historical
session count. Only complete loads publish `authoritativeSessions`, the committed
active-plus-archived snapshot consumed by missed-deletion cleanup. A partial or
failed check cannot establish absence or advance that cleanup baseline. A session
deleted by another process therefore disappears on the complete-sweep cadence
when its deletion event was missed. Head checks skip the host status seed and
do not republish unchanged space marks, avoiding their follow-on requests.

**Startup seed.** The global store starts from the managed-chats snapshot plus
a global snapshot of active sessions outside the chats root (see
`stores/DOCUMENTATION.md`), so worktrees and other projects paint before the
first list arrives. The seed is never authoritative: `hasLoaded` stays false and
`status` is not `ready`, so authoritative cleanup and last-session restore wait
for a complete load, which replaces the seed silently.

**Isolated spaces.** With the feature on, the first global page carries the
host's `spaces` mark: one entry per space with its name, the state of its last
answer (`complete`, `partial`, `stale`, `unknown`), the registered project it
was made for and its directory inside. `lib/spaces/spaces-store.ts` keeps the
marks of the latest successful global read, including head checks, reset on a runtime switch. A space's sessions
live at `/spaces/<id>/<folder>`, and the server sends a request that names
such a directory in its query or its directory header to that space, so the
sidebar's per-directory reads of a space go to the space; a request that names
its directory only in its body passes it to `runtimeFetch` as `directory`,
which `lib/spaces/space-route.ts` turns into that header for a space. Rules that follow from the
mark: a session of a space whose answer was not `complete` may be missing from
the snapshot without being deleted, so the authoritative cleanup skips it; the
event pipeline hands the host's `openchamber:space-stream` announcement to
`upstream-stream-follow.ts`, which marks a lost stream as stale and, when it is back,
re-reads that one space's directories with `refreshSessionsForDirectories`,
whose answer marks the space reachable again; a stream back on a space the
journey list holds as stopped means it was started from another window, so
the list is read again too. The models of a space folder are grouped under the host's providers of the
project the space was made from, which the mark names; `space-catalog-sync.ts`
reads the catalogs this page loaded for a space's folders again when that
space's project first becomes known, since a space made while the page is
open is chatted in before the list names it; a stopped space is skipped. While the journey list says a space is stopped or
its container is gone (`isDirectoryOffline` in `lib/locations/liveness.ts`, which also covers a machine the `nodes` mark does not list as online), the active-session
watchdog skips that space's directories, status poll, stale resync and child
discovery alike, because every request would be the dispatcher's refusal
and a log line on the host; the sessions keep the status they last reported,
and the polls resume with the list that says the space runs. The browser
panel's dev-server look pauses on the same rule, and so do the sidebar's
speculative message loads and the chat's load of a session it opens: the
chat shows `SpaceChatPlaceholder` (the space's state, with Start for a
stopped one) instead of waiting for a load's timeout, and loads the session
once the list says the space runs. The active-session snapshot that
settles an unfinished turn is the host's, global, and never covers a space, so
`getActiveSessionStatuses` asks a space directory's own server for it; the
host's empty answer would otherwise mark a turn running inside as interrupted.
A space that dies in the middle of a turn sends no settle event, so the
session keeps the busy state it last reported until the space answers again
or the user acts; the group's stale mark is what says the space is gone, and
the group's status line turns it into "not answering" with a restart of the
container (`lib/spaces/space-repair.ts`). That module derives the line from the
journey entry (`state`, `damage`), the mark, and the one action this window has
under way or saw fail on the space, which `spaces-store.ts` keeps per space and
clears on a runtime switch. After a start or restart that went through it marks
the space reachable, because the host answers those only once the server inside
is ready, and it reads the journey list again whatever the outcome; the action
stays the line's word until that read lands, and for a start or a restart until
the global session list is read again too, because its mark is what the host
set stale when the space did not answer during its own restart. Shown as they
came, the lists of before said "stopped" with a Start at the end of a start, or
"not answering" with a restart after a restart, for about two seconds. After a
removal that went through it also reloads the global session list, saying
"deleting" meanwhile: the mark of the removed space goes only with the host's
next complete list, and until then the sidebar kept an empty group for the
space, about forty seconds measured.
A deleted space's chats are on the Archive page under the archive's own
directory, so what this browser cached for the space's directory is a lie
from then on: a store seeded from it listed the chat under the project and
addressed it through the prefix of a space the host answers with 404
("Session could not be loaded"). Two rules close that. A store of a space
directory seeds its session list from the persisted cache only while this
window knows the space, by its mark or its journey entry (`seedDirectorySessions`, given
to `ChildStoreManager` at construction so no store escapes it,
`isDirectoryOfKnownSpace`); at start-up, before
the first lists, a space's chats wait for the authoritative list instead of
painting from the cache. And when a space leaves both lists, deleted here or
from another window, `sync-context.tsx` forgets every store of its
directories (`ChildStoreManager.forgetDirectory`: the list emptied, the cache
dropped, the store disposed once nothing holds it) and moves the open chat of
that space to the archive directory once the global list names it, which may
be a later page than the one that dropped the mark. A reset of the store, a
runtime switch or the switch turned off, empties the lists without deleting
anything and forgets nothing.

**Machines.** The first global page also carries the host's `nodes` mark: one
entry per machine it forwards to, with its reach (`checking`, `online`, `unreachable`,
`needs_update`, `refused`), the state of its last list answer and its projects.
`globalSessions.ts` hands it to `lib/locations/nodes-store.ts` on every global
first page; a page without the field keeps the last known machines, an empty
list clears them, a runtime switch resets them. A machine's sessions and events
arrive with `/nodes/<id>/…` directories, which route like a space's. The same
rules as for a space follow from the mark through `lib/locations/liveness.ts`:
cleanup skips a machine whose list is not `complete`, and polls, reconnect
resync and prefetch skip a machine marked `unreachable`, `needs_update` or `refused`. A machine still checking can be read. `openchamber:node-stream`
(`{ nodeId, state }`) marks a lost stream stale and the machine unreachable,
reads the global head again (the mark changes only there) and, when the stream
is back, marks it online again, re-reads that machine's loaded directories and
its message queue. The live stream is the earliest word on reach; the head
read that follows replaces the guess with the server's mark.

A `list` hint reads up to 100 recent rows from the named machine's cache through the global session route with `x-openchamber-machine-head`. It updates only that machine. A complete slice may remove absent rows; partial, stale and unknown slices keep older active and archived rows. A hint received during initial pagination can commit once the first page has been applied. The full snapshot preserves those later mutations when the remaining hub pages arrive.

The server-owned message queue has one owner per server (`upstreamKeyOf`): the
host, each space and each machine number their own revisions. A snapshot, a
revision or a broadcast of one owner (`spaceId` or `nodeId` on
`openchamber:message-queue.updated`, neither for the host) never clears or
outdates another owner's sessions, and each owner's snapshot is read from its
own server (`upstreamRootDirectory`), once when it first appears and again after
a reconnect: the hub's stream, the machine's OpenCode stream
(`openchamber:node-stream`) or the machine's control connection
(`openchamber:node-queue-stream`), which carries the queue's broadcasts.

The host also announces each step of a creation as
`openchamber:space-progress`; the pipeline hands it to `sync-context.tsx`, which
moves the space's entry in `spaces-store.ts` on. That store also keeps the
journey route's list, the only source that knows a space still being made or
one whose making failed, read on every (re)connection while the switch is on:
a step announced after a read began wins over that read's answer, and a read a
runtime switch overtook is dropped. The sidebar shows a group for every space
of either list (`useSidebarSpaces`). VS Code never applies
the prefix and never shows a space (decision 16 of the design).

Not done here: the session-keyed actions still fall back to the current
directory when nothing confirmed the session's own, in `session-actions.ts`
and inside the SDK wrapper's `clientFor`. A guess that names the wrong side is
refused by the server's guards or answered not-found by the far side, which
cannot act on a foreign id, so nothing crosses the boundary; the action fails
where it used to succeed by luck. Making those actions fail before the request
is a later stage.

### Child sessions on demand

Children are most of a long-lived install (4,438 of 5,652 sessions on the
measured stand), and a window that holds every one of them pays for it in heap
and startup work without showing them: a collapsed parent draws one chevron.
When the server advertises `api.session-roots-only.v1`, the window holds every
root and only the children it needs (`sync/session-children-window.ts`,
`stores/childSessionsWindow.ts`). VS Code and servers without the capability
keep the complete list; `areChildSessionsWindowed()` is the one switch every
caller reads. The mode is decided once per runtime and does not change inside
it (a capability check that times out decides "complete"): the missed-deletion
baseline compares lists of one coverage, so a list that suddenly left out
children would read as their deletion and clear their tabs, folders and drafts.

- **What is listed.** The global snapshot, the head check, the per-directory
  refresh and the directory bootstrap ask for roots only (the
  `x-openchamber-roots-only` header; the client drops children from the answer
  too, so an old proxy cannot leak them). Archived children stay in the answer
  on both sides: nothing demands them later, and the Archive lists a
  subsession archived on its own while its parent stays active. Isolated spaces are not covered by the
  server's index, so their sessions, children included, stay complete: a
  space-directory list never asks for roots only, and its bootstrap merges it as
  a complete list. After the roots arrive, directory initialization resolves
  the active children in that directory and the open session's lineage before
  filtering the active-status snapshot. Labels, parent navigation and pending
  requests can then use the directory's session records without loading its
  whole history. A failed active-child read leaves status readiness unset.
- **What is known without records.** The server's session index answers every
  child's parent and archived state (`/api/openchamber/session-index/children`).
  The map is read after the first complete load, again after a stream gap, and
  kept current from `session.created`, `session.deleted` and `session.patched`
  (archive state, and metadata links set, moved or removed: taking over an
  operator child unlinks it, a native parent stays); events that arrive while a
  read is in flight are replayed on its answer (`sync/session-child-links.ts`). A failed read retries after 1, 2, 4, 8, 15 and 30
  seconds; every successful read applies the open and live sessions' demand
  again, and a read that a stream gap overtook is followed by another before
  its callers go on. The status parent resolver falls back to the map, so a busy child
  marks its collapsed ancestors without its record.
- **What is held.** Every child already held survives a reload: a roots-only
  list never proves a child deleted, so the missed-deletion baseline
  (`authoritativeSessions`) is the loaded list plus the held children, and a
  session the server's index still lists as a child is never reported deleted:
  evicting a record, or a root becoming a child between two lists, is not a
  deletion (host children in windowed mode only; complete lists and spaces keep
  the plain rule). An evicted child that later leaves the map is cleaned up as
  deleted from the folder it was evicted from, once a read by id confirms it
  is gone (a take-over in another window leaves it a root, not deleted); a read
  that fails keeps it for the next map refresh. Children missing from the map are dropped when the map arrives,
  which the next baseline then reports. The sidebar publishes its
  demand on every row-model build: all children of an expanded row, and one
  listed child of a collapsed row (its chevron; children that fail the row's
  filter are not inserted). The open session's ancestors and subtree, and every
  live (busy or blocking) session with its ancestors, are held too, and so are
  the subtrees of the last four opened sessions, so returning to a lead loads
  nothing. Records loaded for this demand are evicted once nothing above needs
  them, 1.5 s after the change that freed them: dropping hundreds of records
  inside the click cost more than the switch. Children held only for a chat
  are listed in `getChatOnlyChildIds` and the sidebar leaves them out, so
  opening or leaving a lead does not rebuild the project list. A directory
  bootstrap holds the window while it reads its active and open children back,
  with the same count the whole-set holds below take (`session-children-hold.ts`).
  Its children are usually not live yet when it reads them, and
  without the hold a sidebar build in between whose rows do not show their
  parent (a later page of its list, In work turned off) evicts them, so
  the bootstrap fails with "Active child record unavailable" on every load. The
  hold ends without an eviction pass of its own, so the children usually stay
  until the status commit (or a stream event) makes them live; a pass that lands
  first only costs a second read once they are, and a pass the hold made wait
  runs at the next trigger (a sidebar build, a change of the open session, of
  the busy sessions or of pending requests).
  Whether a
  collapsed row already shows a child is read from the held records, the same
  way for the load and for the eviction: when the load judged by the map and
  the eviction by the record, a held record whose archived state disagreed with
  the map made the load read another child that the eviction dropped again, on
  every sidebar build, which kept the window's renderer at full CPU. Every
  successful map read also reads again the held records whose parent or
  archived state disagrees with it, since a child restored from the saved list
  is never replaced by a roots-only list and would stay stale otherwise. A
  reply older than the held record (a rename landed during the read) is not
  applied. A record is
  published only while the runtime instance that asked is current and no
  stream gap happened since its read began; a record
  whose session saw an event after its read began is read again, and an
  otherwise fresh record corrects the map (parent, archived state). Probe
  rejections are forgotten when the sidebar's filter changes or the session
  changes. A held child restored from the saved session list has no cost,
  tokens or permissions, and no roots-only list replaces it, so a load for
  demand or for an action reads it like a child that is not held and replaces
  it (`isLoaded`), the open session and its ancestors included; it stays held
  afterwards. The open session and directory bootstrap share one read of
  the indexed subtree. Native children can be listed by parent; metadata links
  cannot. When the tree needs a full walk, one walk answers all levels and only
  missing records from that tree are published, together. Publishing per parent
  rebuilt the sidebar for every branch, even after the user had left the tree.
  Changing selection stops pagination and invalidates the pending publication.
  Expanded rows and lineage actions have their own demand independent of selection.
  The open session's subtree
  load is tried again after 1, 2, 4, 8, 15 and 30 seconds when it fails (a
  failed read, a record that changed twice during its read), until the session
  changes (`session-load-retry.ts`; a load that fails because the map is not
  ready is left to the map's own retry, which applies the demand again): its
  cost readout shows nothing while a child is unread
  (`getUnloadedChildIds`, `components/chat/work-status/DOCUMENTATION.md`), and
  a load that failed once used to leave the session at the cost of the few
  children already held.
- **What loads everything it acts on.** A lineage action loads its lineage
  first and stops when that fails. `ensureChildrenLoaded` resolves true only
  when every indexed child down the tree is held (false for a failed list, a
  failed read of a still-linked child, or more than 32 levels); when the child
  index is unavailable (`503` or stale), it falls back to reading OpenCode's
  session list directly so revert and restore find both native and
  metadata-linked children and reconcile taken-over records, and removes
  indexed children that OpenCode confirms gone (`404`, guarded by per-session
  mutation revision) instead of failing the whole action. `ensureLineageLoaded` repeats it over the lineage the action
  walks, review edges included, until no new session appears. After a stream
  gap the map is stale until a read that started after the gap succeeds:
  display keeps using it, an action waits for that read and stops when it
  fails. Before walking
  the lineage, held children whose parent differs from the map are read again,
  and the action takes its descendants from that lineage, not from the rows
  (archived state included, so Restore sees children archived meanwhile, and a
  held root the map now links is read again; a move carries only the verified
  active lineage). A subtree load that a stream gap overtakes fails. The revert cascade takes only active
  descendants:
  archive and delete, single and bulk, resolve the subtree before the
  confirmation counts it; archive-all, moving a tree, export, revert, clearing a
  revert and restoring a tree do the same. Records loaded for an action stay
  held. Whole-set readers hold every child, or every child inside a directory,
  for as long as they run: the retention run and its Settings preview, Overview (which shows
  loading, or the load error, until the hold is complete),
  worktree delete and keep-sessions removal, merged-worktree cleanup and the
  take-over menu (`holdEveryChild`, `holdChildrenInDirectory`,
  `useHeldChildren`, which reports loading, ready or error and retries a
  failed hold every 5 seconds while mounted). A hold that a stream gap
  overtakes fails. A hold also corrects every held child the fresh list
  shows differently (folder, parent, archived state, update time, metadata such
  as pins and In work), inside its scope or not, unless the held record is
  newer (a rename the list page predates stays). A child the reconciliation
  confirms deleted (404 by id, no newer event) goes through the regular
  deletion cleanup. A hold that cannot read the list
  stops the operation. A
  worktree removal then archives the dialog's sessions still inside the
  worktree plus every active session now inside it, and merged-worktree
  cleanup, Overview removal and Done-with-archive check activity again after
  the hold. A parent with more than 40 unlisted linked children reads them
  from one complete list instead of one request each.
- **Worktree use.** A busy session that is not held counts for a worktree only
  when its own record is inside it; a failed read answers `unknown`.

### Session retention

`session-retention.ts` owns eligibility and cleanup execution;
`useSessionAutoCleanup.ts` connects it to the app and Settings. Manual and
automatic runs share a lock acquired before loading. Each run requests a fresh
complete global snapshot and refuses the loader's error/fallback state. A
runtime switch stops the batch and prevents writing its cooldown into the new
runtime. Automatic attempts are limited to once per day and need someone at
the app: they start at launch or on the first pointer, key, focus or
visibility event after the cooldown, and not when the app has been left
untouched for ten minutes. A window that mounts hidden waits for it to be
shown. Manual runs bypass the cooldown and enabled checkbox. A run that
throws before it holds a complete list stamps nothing: the cooldown starts
only once a run reaches the candidate list. The automatic path remembers
such a failure in memory for a day, so the retry comes at a later activity
instead of looping while the app stays active. Turning cleanup off forgets the
failure, and a run still in flight from before cannot bring it back.

Cleanup touches only sessions of the host the window is on, because its
settings belong to that host and each machine has its own. A session whose
directory is a machine key (`/nodes/<id>/...`) is never a candidate, is checked
again before it is archived or deleted, and takes none of the five recent places.
As a child or parent it still protects its relative on this host where deleting
is at stake. Sessions of isolated spaces stay in cleanup, because a space
belongs to this host and has no cleanup settings of its own.

An automatic run waits until this host's own settings have been applied since
the switch to it (`lib/settings/appliedHostSettings.ts`). Until then
`useUIStore` still holds the previous host's switch, period and action, and a
failed read leaves them there, so the run stays off until a read or a save
reply brings this host's values. Clearing the values on a switch instead would
make the settings auto-save write them to a host.

The archived-only mode rechecks each session in the global list right before
its delete, then deletes through the server's conditional route
(`requestArchivedSessionDelete`), which deletes only a session still archived
before the cutoff, in order with restores. A session the server keeps counts as
neither deleted nor failed. The local recheck alone left a restore that landed
while the delete request was on its way to be undone. A server without the
route (404) gets the plain delete, as before.

A session's age counts only time the app was in use. Each run credits this
device with one interval (a day) of use; when the next run comes later, the
stretch from the end of that day to the run is an absence, excluded from the
age of every session older than it, on that run and every later one. Automatic
and manual runs, the Settings preview, both actions and the archived-only mode
all use the same cutoff from `currentRetentionAbsences`. Absences behind the
cutoff no longer change any result and are pruned on each run, so the list
holds at most one entry per day of the period.

Each host has its own clock (last run and absences), in its own `localStorage`
key (`openchamber.sessionRetention.hostClock:` followed by `getRuntimeKey()`):
a run on one host neither holds back another nor counts as use of it, and a
write for one host, also from another window, leaves the other hosts' clocks
alone. A host that is removed and added again counts as a new host. A clock is
read when a run starts and read-merged-written when it ends (latest last run,
union of absences), so one tab's stale `ui-store` write cannot erase what
another tab recorded, and a tab with an older view cannot run again inside
another tab's cooldown: the clock's last run drives both the cooldown and the
absences. A host without its own clock starts from the single clock all hosts
shared before (`openchamber.sessionRetention.clock`), which is left as it was;
a shared clock that was reset (no last run) is no history. Only where no clock
was ever stored, neither a host's own nor the shared one, reset or not, as on
an install from before the clocks, does the store's `autoDeleteLastRunAt` take
their place; otherwise the stamp only tells the hook that a run ended, because
it is not per host. A stored value that fails the schema is ignored. Absences
count only while automatic cleanup is on: a run with it off uses plain wall
time and clears that host's clock, and turning it on in Settings clears that
host's clock and the stamp, so the period applies as stated at once, as the
preview showed. A host with no history at all (no clock of its own, no shared
one with a last run, and no usable stamp: a new browser profile, cleared
storage, a webview that keeps none, or a newly added host where the shared
clock is absent or reset) cannot tell a week away from a first launch, so its
first automatic run only starts the clock and cleans nothing (`no-history`);
the next one is a day later. Run now and the preview still count plain wall
time there. A client that keeps no storage between launches (a private window)
therefore never cleans automatically; other clients on the same server still
do. A desktop mini chat window never runs automatic cleanup and does not load
the complete session list for it: for a direct or SSH host it has no saved-host
runtime key, so it would read another clock than the app window. VS Code
webviews keep separate storage, so turning cleanup on in the Settings webview
does not reset the chat webview's clock; that webview then keeps excluding its
own absences.

Retention targets unarchived sessions by last activity by default. The opt-in
`sessionRetentionOnlyArchived` setting switches both the preview and execution
to archived sessions and measures their retention period from `time.archived`.
It forces Delete in the store and cleanup runner; Archive is disabled in Settings.
Turning it off leaves Delete selected and makes Archive available again. The
setting uses the instance settings registry across web, desktop, VS Code and mobile.

Both modes preserve the five most recent sessions in the selected scope, ranked
by that scope's retention timestamp, plus the selected session,
sessions with observed live activity, and sessions the user keeps: pinned or in
the In work block. The opt-in `sessionRetentionIncludeInWork` setting lets
retention take In work sessions too, the same way for Archive and Delete, and
with sessions in work turned off (`sessionWorkEnabled`) the block keeps
nothing. An archived session is never in the block, so open work left in its
metadata does not keep it, and Settings disables the opt-in for that target. Pins keep their sessions either way; `inWorkKeepsSessions` is the one
rule the Settings preview, the candidate list and the recheck before each
request share. Parents with an attached `/btw` conversation also stay,
because the canonical archive/delete actions remove that temporary fork.
Sessions outside the selected scope remain protected. Because
OpenCode cascades deletion, every ancestor of a retained session is protected
too. Eligible deletions run children first and recheck current selection,
activity, age, and child membership before each request. A failed child
blocks deletion of its ancestors while unrelated sessions continue.

Cleanup uses the canonical archive/delete actions, including confirmed `404`
deletion, persisted-state cleanup and runtime guards. Settings shares the run
state and shows loading or fetch failure separately from an eligible count.

### Why time away from the app does not count, and is stored

Counting wall time meant a user with a short period who came back after a
holiday lost at once everything they had been working on before leaving.
Excluding only the gap since the last run, without storing it, merely moved
that loss to the next day's run, so every absence is kept until it is behind
the cutoff. A prompt before a large cleanup was rejected: the maintainer wants
it silent. An app left open but untouched counts as away, because a run while
nobody is there would credit the following day as use; that is why automatic
runs wait for user activity rather than a timer. Pruning uses the current
period, so raising the period later can count a pruned absence again for
sessions that had already expired under the shorter one.

### Why In work sessions stay unless the user includes them

The In work block is work the user has not closed, and Done is how they release
a session, so cleanup leaves it alone by default. Every sent message opens work,
so someone who never presses Done would have every session protected; the
opt-in lets them clean those up. A split between work a message opened and work
tracked by hand was rejected: a session already in work offers no Track, so the
user could not move it from one kind to the other. Without sessions in work
nobody sees the block or can press Done, so stale work metadata protects
nothing.

### Live cross-directory session/status view

Extension session subscriptions project these same stores through `lib/guests/workspace.ts`; they own no poller or git discovery. `global-session-status.observedById` retains explicit live activity/outcomes for at most 2,000 sessions in memory. A status snapshot can establish current activity but does not manufacture a successful turn. An error followed by idle retains its failed outcome until another run starts; runtime reset clears observations. Extension task status remains extension-owned.

The session creation action accepts `navigation: "preserve"` for background extension launches. It still registers the returned directory, initializes message loading, marks the session as OpenChamber-created, and updates the global cache, but never selects it. Explicit guest `openSession` performs selection later. `session-ui-store.worktreeDiscoveryByProject` publishes topology loading/ready/error separately from retained worktree records; the existing sidebar discovery and control-event refresh own these flags.

An explicit creation title is recorded as `metadata.openchamber.workTitle`
with `by: "user"`, preserving the caller's other metadata. Titleless creation
leaves metadata unchanged. The title and its ownership reach OpenCode in the
same create request. `work.name` never changes a session title. When a session
moves into a new worktree, this marker carries explicit user ownership to its
task title; without it the current session title seeds an agent-owned name.

Use the sync hooks backed by aggregated child stores when the UI needs **live truth** for sessions or statuses across all initialized directories.

Current consumers:

- `SessionSidebar.tsx`
- `SessionNodeItem.tsx`
- `Header.tsx`
- agent/session activity surfaces using `useGlobalSessionStatusStore` / `useAllSessionStatuses()`

A cross-project session list (a picker or panel listing every project's sessions) merges two sources, as `MobileSessionsSheet.tsx` does: `useGlobalSessionsStore().activeSessions`, replaced by the live copy from `useAllLiveSessions()` where one exists, plus live sessions the global list does not hold yet. `useSessions()` is scoped to one directory and the global list alone does not cover every initialized directory. Call `refreshGlobalSessions()` or `ensureGlobalSessionsLoaded()` on open for projects not bootstrapped, and map a session to a project by prefix-matching its directory against the project root and its worktree paths (`pathBelongsToRoot`), not by an exact directory lookup.

Cross-directory selectors subscribe to the narrow child-store field they aggregate. Session aggregation listens to `state.session`. Live busy/retry state is also maintained in `global-session-status.ts`, where each row subscribes to one session ID instead of scanning every child store. Events update the index incrementally; authoritative per-directory status snapshots seed it, clear sessions omitted as idle, and reconcile missed events. Unrelated streaming events such as `message.part.delta` must not trigger global session/status scans.

Per-directory snapshots only cover directories with a store, and on mobile that is the open project alone. A turn in another project that ended while the stream was down sent its idle once, into the gap, so its row stayed running until a reload. After every stream gap (a reconnect, a transport switch, or OpenCode's `server.connected` outside the boot window) `reconcileActivityAfterGap` therefore reads OpenCode's global `session.active` once and applies the difference as status events (`buildActiveListReconcileEvents`): an index entry the list leaves out settles, and a listed session the index does not hold turns busy when the global session cache knows its directory. Neither records a turn outcome. A status written while the read is in flight, by an event or a directory snapshot, is newer than the answer and is left alone (`watchGlobalSessionStatusWrites`), and so is a session whose prompt OpenCode has not admitted yet. Isolated-space directories are skipped, since the host's list never names their sessions. A failed read changes nothing.

Directories that are not bootstrapped get their initial activity from the host instead: `host-session-status-seed.ts` fetches `/api/sessions/status`, the cross-project map the OpenChamber host keeps from its single upstream event stream, after each global session load. One request, no OpenCode instance creation. The seed is additive only. It adds busy entries (retry collapses to busy; the next live event restores details) for sessions the client has not observed itself, resolves each session's directory from the global session cache, skips entries the host last updated more than 30 minutes ago, and never clears anything: the host payload carries no directory, so absence proves nothing. A live event that arrived first wins. In VS Code the webview shim answers the same route from the extension host's activity watcher, whose phases collapse busy and retry and settle themselves, so every entry it reports is current. The host also reads OpenCode's running list each time its event stream connects and marks those sessions busy, so a turn that started before the host (an external OpenCode, or a host restarted mid-turn) is seeded too. The same read settles host sessions the map held busy that the list leaves out: their idle fell into the host's own stream gap, and without it every client started within the seed's age limit showed them running, a reopened phone included. Sessions of isolated spaces are left alone there, since the host's list never names them. The seed also applies the host's turn starts (`buildHostTurnStarts`): a busy entry's start is its running turn's; an idle entry's is its last turn's and is applied only to a session this device does not see running itself, which is a parent whose subagent, workflow, background command or background image keeps that turn open here. A pull request watch or extension wait does not hold the timer, so an idle session waiting only on one is left out.

Pending permissions and forms get the same treatment in `global-blocking-requests.ts`: the dispatcher feeds it `permission.asked`/`permission.replied`, `form.created`/`form.settled`, and `session.deleted` for every directory, and the host seed adds the `pending` map the server keeps from its own stream (`getPendingBlockingRequestsSnapshot` in `session-runtime.ts`). The index keeps what its consumers render and what an answer needs: `id`/`sessionID`/`action`/`resources`/`save`/`message` for a permission (`message` is the safety-net note), and `id`/`sessionID`/`title` for a form, plus its `fields` and `metadata.kind`. The host snapshot and live events read the latter two through one schema (`formAnswerableSchema` in `lib/opencode/session-status.ts`). `fields` are kept only when every field is a `string`, `multiselect` or `boolean` that is visible and unconditional; otherwise the entry has none at all, never a shortened list, so no surface can send a partial answer. A web-search consent form keeps its fields, so a surface that answers forms must check `metadata.kind`. A malformed `fields`, `metadata` or `message` drops that part only, never the snapshot. A request this client saw settled never comes back from a later snapshot: by a live `permission.replied`/`form.settled` (including one that arrives during the read), a directory read, its own form reply or cancel, or a reply refused because the form was already settled or the form or permission is gone. A later `permission.asked` or `form.created` with the same id takes that mark back, since the request is asked again (a plugin re-posts its question under the same id after an OpenCode restart). Events of one request arrive in order and are never coalesced, so a late ask for an answered request is followed by its settlement, which marks it again. A re-post whose event was missed cannot come back from a host snapshot, which alone cannot tell it from a host record that missed the settlement. It comes back from OpenCode's own pending form list for its directory (`watchListedForms`, used by the directory bootstrap and the request re-read), which takes back only marks made before that read was sent, so a form settled while the read was in flight stays settled. Without such a read it stays hidden until a reload. A successful list read of open forms also refreshes a form the index still holds when its content differs (`watchListedForms`), because a plugin can settle a form and post another under the same id inside one stream gap; a form an event changed during the read stays as the event left it. `settleAbsentBlockingRequests` drops the requests the index held for that directory before the read and the answer lacks, per kind, for the sessions the read covered, and a later host snapshot cannot add them back, since the host may have missed the settlement or been read before it; a failed read drops nothing. A reconnect makes that read for every directory the index holds a request for, creating the store without a bootstrap when no row has. A descendant in an unadmitted directory refreshes through its admitted lineage directory in the same way, so its request lands in the lineage store without opening its own directory as a project. Directory stores stay the source for open directories; desktop and phone row badges also count the index's permissions and forms while that directory's store has not completed a bootstrap, because such a store learns only of live ones. Once the bootstrap completes, the store alone answers for the sessions it listed at that moment (`requestCoverage`), since its reply and reconnect paths clear requests the index can keep after a lost `permission.replied` or `form.settled`; a status change notifies form subscribers so rows switch source. A session that bootstrap did not list (created during a stream gap) reads the index too, also after it joins the list, because joining reads no requests; so a request the seed brings for it shows without opening its project. The index serves the tray's approval list and any surface without a mounted row. The mobile shell has no global poller, so its entry (`renderMobileApp.tsx`) runs the seed again each time the session list first loads for a runtime (`seedHostStatusWhenSessionListLoads`), because the stream-ready seed can answer before the list places any session and an extension opened from the workspace drawer never opens the sheet (its sessions subscription starts the list load itself, `observeGuestWorkspace`). Overlapping seeds share one request only within a runtime, so a new server's seed never joins the old server's discarded read. Its sessions sheet also runs the seed after the list load it does each time it opens, and again when the stream reconnects while the list is shown (the iPad's sidebar, or a drawer left open in the background), since the events of the gap are lost; without it, phone rows miss every request already waiting at startup in a directory whose store has not loaded. A page an agent shows that waits for the user's answer (`render.page` with `awaitAnswer`) is a third kind, `pages` (`id` is the tool call id, plus `sessionID`/`title`). OpenCode never hears of that wait, so no directory store holds it: the server announces both ends as `openchamber:page-waiting` and `openchamber:page-settled` (`applyWaitingPageEvent`, placed by the session's directory when the server does not name one) and lists it in the seed's `pages`. A session on a paired machine is absent from the hub's seed: its window's tool view (`nodeToolView.ts`) hears both ends from the machine, and the view's ready event replaces the session's pages with the machine's list (`replaceWaitingPages`), settling the ones the list lacks the way a `page-settled` would. A machine older than that list (2.10.2 and before) sends a ready event without `pages`; the view then reads the machine's own `/api/sessions/status` through the hub (the session's directory routes it there) and takes the list from its `pending`, only from a complete snapshot in which the hub names that machine (`machine`), so a window opened while a secret card already waits on such a machine still sees it (`readWaitingPages`). Page events heard during that read are laid over its list, so a late list never drops a wait that started meanwhile nor brings back one that settled. A hub of 2.10.2 or before answers that read from its own snapshot, which never holds a machine's pages and names no machine, so its answer counts as a failed read and waits heard live stay. An incomplete or failed read is tried again after 1, 2, 4, 8, 16 and 30 seconds and then given up, since the stream never asks for another read; the read belongs to the stream connection that asked for it, and a reconnect stops it and its retries, because the new connection makes its own. The list applies only when the session's entry, or its known directory when it has no entry, is on the same machine (`isSameUpstream`, not the same path): a session moved to another folder or worktree on that machine keeps taking it, and a session of the hub, a space or another machine that has the same id is never touched, so the hub's own id wins as it does in the session list. Every surface counts it as a form: collapsed and expanded rows, mobile rows, run overviews and the tray, which only opens the session for either. Pages stay apart from `forms` so the form dock never tries to answer one. While one waits, the composer sends a message at once instead of queueing it, because the turn cannot end until the wait does; the message reaches the agent's plugin, which ends the wait.

The phone's session switcher runs the same seed after its own list load each time it opens, because it can be opened before the sheet ever was and its rows carry the same marks.

A roots-only list holds no record of a waiting subagent, so the seed places a pending request of a session the cache lacks by the directory in the server's child index (`getIndexedChildDirectory`); archived children stay unplaced. The index entry then makes that child live, which loads its record and its ancestors only, and the parent's row counts the request (*Child sessions on demand*). When the index is still loading, or stale after a stream gap, the seed reads the host again once after it loads (`onceChildLinksLoad`). It reads again instead of replaying the first answer, so a request settled in between is not brought back.

### When a snapshot can replace pending requests

The host owns waiting pages directly, so its complete `pending` map is authoritative for its own page waits. `readHostBlockingRequestsSnapshot` clears pages omitted from that map and overlays page events received during the read, including a settlement whose ask never reached this client. Otherwise a delayed snapshot can resurrect an answered page, and a lost settlement leaves a question badge indefinitely. Observers live only for the read and runtime reset invalidates them. Unchanged entries keep their references. Failed reads and hosts that omit `pending` clear nothing; page waits of a space or a machine belong to their own server and are left untouched.

Forms and permissions normally seed additively because the host's map can miss a settlement. After a machine reconnects and the hub has replaced its pending requests from that machine, `session-statuses-ready` names the machine whose forms and permissions the client's next complete snapshot can replace. Live asks during that read stay. A reseed also follows the session-list refresh on reconnect so it can place requests for sessions created during the gap.

A `permission.asked` is a request that waits for the user in every mode: OpenCode's `permission.evaluate` hook settles Safety and Auto before a request exists (`packages/web/server/lib/permission-auto-accept/DOCUMENTATION.md`), so `handleEvent` stores, counts and announces every request at once. VS Code has no such hook: for a directory with a store the global index gets the request only after the auto-accept check declines it, so a request it answers itself never shows as waiting.

Some announcements the server sends take the control stream too (`subscribeControlStreamSync` in `control-stream-sync.ts`): a page waiting for an answer (`openchamber:page-waiting`, `page-settled`), a pending recap (`session-assist`), a workflow run (`workflow-run`, `-removed`) and an archive (`session-archived`). The first three kinds have the control stream as their only reader, and `handleEvent` drops the WebSocket copy: each switches something on and off or replaces a run summary without a revision, so two copies interleaved between the streams could put an older state over a newer one, and a waiting page raises a toast. An archive arrives as a `session.patched` the pipeline cannot tell apart, so it is applied from both streams; the same patch twice changes nothing. Each connection of the control stream reads the shown runs again (`reloadLoaded`) and the host's snapshot (`seedGlobalSessionStatusFromHost`), which settles a page whose end fell into the gap. `openchamber:session-metadata` is left to the WebSocket: the server writes metadata into OpenCode, whose own `session.metadata.updated` reaches every transport.

In-app permission and form toasts for a directory without a store are shown from `handleEvent` directly, except in VS Code, whose extension host owns the auto-accept path. VS Code's `/api/sessions/status` shim reports no pending requests.

"Open session" on a permission or form toast opens the session and passes the request id to `request-reveal.ts`. The permission or form dock that holds that request expands, and the permission dock switches to it. Selecting the session alone would leave a dock the user collapsed collapsed when that session is already open. The id waits until a dock holds it, so a dock that mounts after the session switch still expands.

An MCP elicitation arrives as a `form.created` whose `sessionID` is the `global` sentinel (`LOCATION_SCOPED_FORM_SESSION_ID` in `location-scoped-forms.ts`): no session record exists for it, so event routing does not treat it as a session address and it never enters the session routing index, otherwise a second directory's elicitation would land in the first one's store. Since 2.1.4 OpenCode publishes these forms, `form.created` and `form.cancelled` alike, with their location, so the event is filed by that directory. The directory store keeps the form under `form["global"]`, bootstrap's directory-scoped `form.list` returns it like any pending form, `useScopedBlockingForms` surfaces it from every session of that directory, and reply/cancel resolve the directory from the store that holds it.

Error details for a failed turn (`notification-store.ts`, shown under the turn by `SessionErrorNotice`) are recorded before the directory-store lookup in `handleEvent`, so an unopened directory still keeps them. The subtask check reads the directory store when the directory is open and the global session cache otherwise. Event routing likewise consults the global session cache: a session-addressed event with no directory is routed to the directory the cache records for that session before any active-session or single-store fallback, so another project's events cannot land in the one open store.

Session display order is independent from streaming-frequency `time.updated` publications. `session-ordering.ts` promotes a session exactly when its authoritative activity phase crosses `settled` (`idle`/`error`) and `active` (`busy`/`retry`) in either direction. Repeated busy/retry or idle/error events are no-ops. The first authoritative status snapshot establishes a baseline without synthetic promotions; later snapshots reconcile missed transitions. Root sessions compare lifecycle rank only with other roots, while child sessions compare lifecycle rank only with siblings sharing the same `parentID`, so child activity never moves its root conversation. A list that shows sessions as siblings under one parent, whatever links them to it, passes `sameParent` so their ranks compare too: the sidebar does this for a parent's children that mix subagents with reviews or `/btw` sessions. Pins remain the first ordering bucket. The timestamp/creation fallback is frozen when a session first participates in ordering, so later metadata-only updates cannot reorder it; creation time and ID provide deterministic ties. Runtime switches clear all phases, baselines, and ranks.

`session-activity-timing.ts` counts how long a turn has been running. `SessionStatus` carries no timestamps, so the OpenChamber host keeps when each session's latest turn began (`session-runtime.js`: `session.execution.started`, or the turn's first message read back from history for a turn already running when the host connected) and hands it out beside the status: `turnStartedAt` on `openchamber:session-status` events and on `/api/sessions/status` entries, on the host's clock. The client moves it onto its own clock by elapsed time (`hostTurnStart`: now here minus the host's now minus the start), so a phone whose clock is off still shows the host's elapsed time. The module is driven from the same two write paths as `global-session-status.ts`, so a row can never count a turn that index calls idle. A session entering a turn takes the best start known: a host start, this device seeing `session.execution.started` (stamped on arrival), or a start persisted before a reload. The last two stand in until the host's arrives and make the host request below. A running session with none of them is held in `startUnknown` and shows no duration. The first time in a turn that a session has no host start, the module asks once through `setHostTurnStartRequester` (wired by `sync-context.tsx` to `requestHostTurnStarts`, which waits 300 ms for the host's own status event and then reads the host map through the seed when a start is still missing). A host start replaces a stand-in and fills a missing start. Against an earlier host start, a difference under 1 s is network delay and is ignored; a later start is ignored for a turn this device holds open through running background work (`global-session-status.ts` reports that hold), because it is the session running again inside the turn already counted; any other different start means this device missed a turn change, and the host's is taken. A host map read is ignored for a session whose start this device learned while the read was in flight: the map describes the turn before it. A session this device only joined from a status snapshot is not such a case, so the read's start still applies. Settling converts the start into a finished duration, kept in memory only. Rows show a finished turn's length while the session is unread, through `session-turn-duration.ts`: the length the server recorded on the session (`metadata.openchamber.turn`, `lib/sessionTurnMetadata.ts`) wins, and this page's measurement covers the moment before that record arrives. That is what keeps the length on a row after a restart and on every device. VS Code's extension host reports the start of a running turn it saw begin as an age, and the webview anchors that age on its own clock, so a webview reload resumes the count. A turn that began before the extension host was listening still shows no duration until a live event marks a later turn.

A background subagent keeps its parent's turn open for display. The parent goes idle while the child session works and runs again when OpenCode hands the result back; `global-session-status.ts` therefore holds the parent's timer through that pause while a descendant runs or has running background work: a workflow run, background command or background image. The last such work to finish settles it, and snapshots count ancestors of running sessions and running background work as active. A pull request watch or extension wait keeps the session marked as waiting in the activity helpers below, but it does not hold the timer: a session that goes idle with only those waits settles, shows no elapsed time while waiting, and a wake starts a new turn with its own start. `useSessionTurnActivity`, `useFirstSessionWithOpenTurn`, `useBackgroundWorkSessionIds`, and `collectOpenTurnSessionIds` propagate that lineage to sidebar rows, collapsed groups, header tabs, switchers, the Work Status and Subagents panels, and the tray. `statusById` and `activeSessionIds` stay the session's own status: sends, cleanup and retention must not treat an idle parent as busy. The parent lookup comes from the global sessions store through `setSessionParentResolver`, wired by `sync-context.tsx`. A temporary `/btw` fork has no `parentID` and is linked only from its origin's `btwSessionID` metadata; the shared desktop, web and VS Code sidebar row, the phone session row, collapsed groups and worktree work rows pass that linked session explicitly to `useSessionTurnActivityDetails` and `useFirstSessionWithOpenTurn`, so the fork's running turn marks the origin row and supplies its duration without changing the global parent resolver, timer settlement, unread or blocking-request rules. `useFirstSessionWithOpenTurn` keeps session order: the first session with its own turn, subagent or linked fork wins, and a session's own turn, subagent or running background work comes before its fork. A worktree row counts a child session's fork for the root above it.

### Why auto-fusion observes transitions before batch publication

`subscribeSessionStatusTransitions` synchronously exposes the active-ID draft
after each busy/retry or idle/error event. Listeners must consume it during the
callback without retaining or mutating it, and unsubscribe on unmount. Auto-fusion
uses its own merged session map to record a parent waiting for a descendant.
The store still publishes once per batch. A React effect alone misses the wait
when the parent and child settle in the same batch and can fuse an earlier answer
before the parent resumes.

A background shell command keeps its session's turn open the same way. OpenCode settles a `shell` call with `background: true` at once, the session goes idle, and it runs again when the command's result is handed back. `background-shells.ts` indexes the commands OpenCode runs on behalf of a session (the shell tool tags each with `metadata.sessionID`): `shell.started`/`shell.ended` events keep it current for every directory, applied before status events in the same flush; a directory's `/api/shell` list is authoritative for that directory and is read by directory bootstrap and, on `server.connected`, for directories without a store that the index holds commands for. The list is keyed by the directory OpenCode answered for (symlinks resolved), which its shell events carry, and events that arrive while it is read win over it. A failed read changes nothing; a runtime switch resets the index and discards reads started before it. OpenCode runs every shell call as such a command, including one the turn waits for, so each entry carries `background`: set when the call that started it settles while it runs (`message.tool.transition` success with `metadata.status: "running"` and the `shellID`, remembered when it arrives before the start), false until then, and true for a command first seen in a list, which has no event to tell. A shell's human title is optional: `RunningShell.callID` keeps the shell tool call id OpenCode puts in `metadata.callID`, and the index keeps the call's non-blank `input.description` in a bounded map keyed by session and call id. Live tool transitions and parts record it before or after the shell starts, `materializeFetchedSessionPage` adopts it from loaded transcript pages (`adoptBackgroundShellTitlesFromParts`) for restored shells, a list read keeps a known title, and a title update does not count as a shell event against an in-flight list read because titles are historical data and cannot keep an ended shell alive. A shell without one keeps only its command; OpenCode's shell input has no `description` of its own, our plugin adds it (`packages/web/server/lib/opencode/DOCUMENTATION.md`, *Shell descriptions*). The shell job list's title is not read for this because OpenCode 2.6.4 sets it to the command itself. The turn state below counts every command; the composer's background commands strip shows only background ones. A command that leaves the index moves to its `ended` list (extensions read it through `lib/guests/shells.ts`) with how it ended: `shell.exited` gives `exited` / `timeout` / `killed`, its exit code and the event time; `shell.deleted` of a running command is `stopped`, since only a user's Stop (the shell route) or an aborted turn removes a running command; a list read that no longer has the command records `unknown`. Removing a running command kills it, and OpenCode usually reports that kill as `shell.exited` with no exit code before the `shell.deleted`, so the index remembers each stop note (`message.updated` with `openchamberShellCancellation` metadata, written by `stopBackgroundShell` before it removes the command) and reads an exit without a code after one as `stopped`; an exit with a code after a stop that failed stays `exited`. Only the first end of a tracked command counts, so OpenCode evicting an exited command later (also `shell.deleted`) changes nothing. The list holds the latest `ENDED_SHELLS_MAX` (200) and resets with the index on a runtime switch. `waitForShellSettle` lets the foreground shell row's Stop wait for its call to move to the background: it resolves on that call's settle event or on the command's end, never on the `background` flag (which a list read sets by default), and rejects on its timeout and on a runtime switch. `stopBackgroundShells` captures the runtime and throws before any removal when it changed while the note was on its way; the note then stays on the old runtime and the commands keep running there, which beats removing commands on the wrong server. The session turn activity combines this index with live session status; the turn timer does not settle while a command runs, and the last command of an idle session ending settles it. The session's own status and the queue gate are unchanged: a dev server left running in the background must not hold queued messages.

Generating an image or video keeps the turn open. `background-images.ts` shares one session index across the sidebar, tray, overview and automatic completion. `experimental.job.updated` and the settled tool call can arrive in either order. The call supplies the model missing from OpenCode 2.6.6 video jobs. A terminal event or synthetic result retires the job for that session, even if it arrives first. Video Stop calls `experimental.job.cancel` in the owner's directory and leaves the row in place until the end arrives. Images have no Stop.

On connect and `server.connected`, the global running job list reconciles host jobs. Events during a read win. A failed or unsupported read changes nothing. A newer successful read supersedes an older one, and a runtime switch resets the index. An isolated space has its own OpenCode, so only its events update those jobs. One timer clears stale jobs a minute after OpenCode's deadline: 30 minutes for images and two hours for videos.

`session-live-work.ts` keeps, for every session, the tool call it started last and has not finished, and what its context window held after its latest step, for surfaces that show many sessions without loading their messages (extension session records). It reads the tool and step events themselves in the dispatcher's global effects, before the store gate, because parts of a directory without a store are dropped. A session works with its newest unfinished call, else with the call that ended last while the agent thinks about its result: most calls start and end inside one batch of events, so a reading of only running calls would rarely see one. The path comes from the input as it streams in (the first 4 KB of each call), from its end, and from the call itself. Calls clear on idle and on error, and readers show them only while the status says the session runs, so a lost end cannot leave a stale tool. The context reading follows `findLatestContextFill`: the step's reported total, else its breakdown, and unknown after a finished compaction. The host keeps the latest readings too (`session-runtime.js`, served in `/api/sessions/status` as `context`), and the host seed fills sessions this client has not seen a step of; a live reading always wins. Both maps hold 2,000 sessions and reset on a runtime switch.

An agent waiting on its pull request reads as working too, last in that order (`pullRequest`): the session is idle, but the server wakes it, as a background subagent's result does, so the activity helpers keep it in an open turn. `pr-watch.ts` is the projection of the server's watches (`packages/web/server/lib/pr-watch`), a list per session in the order it started them: `pr-watch-sync.ts` reads `GET /api/pr-watch` at mount and after every control-stream reconnect and applies `openchamber:pr-watch.updated`, which carries the session's whole list, by revision, so an older update or snapshot never undoes a newer one; a runtime switch clears it. An event from a server older than the list (only `watch`) reads as a list of one. The wait does not hold the turn timer: the session settles when it goes idle with only watches or extension waits, shows no elapsed time while waiting, and a wake starts a new turn with its own start; the queue is not held. The host's turn start is not applied to a session waiting only on these waits, so a reload does not resume a count. The composer row (`PullRequestWatchStrip`) stops one watch, or all of the session's, optimistically. A stopped watch stays out of the projection until a list from the server leaves it out: a list the server sent before the stop still names it, and two stops in one round trip would otherwise show the second one again. The stop's answer carries no revision and arrives on another connection than the events, so a list without the watch is the only signal that orders after the stop. Watching the same pull request again starts a new watch with its own start time, which shows. When the server refuses, the row gets back what it took as the server last listed it; a watch a later list left out has ended and stays gone.

An agent waiting on a timer or an extension (`wait.start`, `packages/web/server/lib/extension-waits`) reads as working the same way, after a pull request (`extensionWait`). `extension-waits.ts` projects the server's waits per session, all of a session's waits in one list: `extension-waits-sync.ts` reads `GET /api/extension-waits` at mount and after every control-stream reconnect and applies `openchamber:extension-waits.updated`, which carries a session's whole list, by revision, with the same rules as the pull request projection. Every reader of the pull request waits (the turn state, sidebar sections and collapsed groups, the overview, the tray) reads these beside them. Extension waits do not hold the turn timer either. The composer row (`ExtensionWaitStrip`) names one wait and how many more there are (the timer in the user's language with the minutes left, updated each minute; the extension's name only for an extension's wait, since the timer and pull requests are the app's own), and stops one wait, or all of the session's, optimistically, with the pull request row's rules: a stopped wait stays hidden until a list from the server leaves it out, and comes back as last listed when the server refuses. A 404 for one wait means it already ended, which is what the stop asked for, so it counts as done. With several waits the row's Stop stops all of them, and clicking the row lists every wait below it, each with its own Stop, with the same chevron (down when closed, up when open) as the other rows above the input. The list once opened above the row, because the composer grows upward and a list below moves the row out from under the pointer; the maintainer chose one direction for all rows over that. So that a press never lands on a neighbouring wait, while a mouse is over the list, a wait that ends, stopped there or ended elsewhere, leaves its slot empty until the mouse leaves, and a wait that arrives meanwhile goes on top; touch does not hold it. The row's Stop is a new button whenever what it stops changes, so a press that began on "Stop waiting" never ends as "Stop all" because a wait arrived before the release.

Starts are persisted so a reload resumes the same count, but a persisted start is a lookup table and never a claim of activity. **A busy status does not mark where a turn begins.** OpenCode publishes busy at every step of the agent loop, so a busy event means "still running", not "just started"; after a refresh one of those repeats normally beats the first status snapshot, so treating it as a turn boundary reset the counter on nearly every reload. Only `session.execution.started` marks a start, and a reload or a late join never sees it. Turn *ends* are marked — `session.idle` and `session.error` fire once, live, and retire the persisted record — while a snapshot that omits a session is not evidence of anything, since it may simply not see it yet.

That leaves the case with no observable answer: a turn that ended, and another that began, entirely while the tab was gone. Two bounds stand in for the evidence the client cannot have. A liveness stamp sits beside the start — refreshed while the session is observed active, at most every 15s, and stamped precisely as the page hides (`pagehide`/`visibilitychange`/`freeze`, written immediately rather than through deferred storage so it cannot lose that race) — and is compared against this page's `performance.timeOrigin`, so the measure is how long the app was absent rather than how long bootstrap took; a 20-second startup must not spend the allowance. Records may only be adopted within 90s of load, after which they are discarded — a backstop for a runtime whose event stream is down and where snapshots are therefore the only signal. A runtime switch resets the module, since the previous instance's turns are not ours.

Reconciliation walks the running turns and asks the snapshot whether it covers each one, rather than being handed everything the snapshot covers. Only a live start can settle, and there are a handful of those against a directory's hundreds of sessions, so the pass stays proportional to the timing work and allocates nothing per poll. Malformed, wrong-shaped, over-age, and future-dated entries are rejected on read. The payload is not runtime-scoped: records live for seconds and are keyed by instance-unique session IDs, whereas the runtime key is derived from injected globals and is not guaranteed stable across early startup — a read under a key the previous page never wrote to is indistinguishable from "no turn was running".

**Only the stamp expires a persisted start.** A snapshot that covers a session without reporting it busy is not proof the turn ended: bootstrap fetches status and sessions in parallel and directory scopes resolve at different times, so a snapshot legitimately arrives before it can see a running session. Treating one of those as a settle deleted the start moments before the real busy snapshot arrived, which reset every counter to zero on reload. Settles therefore act only on sessions that already have a live start in this page session.

### Why each machine has its own wait revision

Each server numbers its own changes. A snapshot can clear waits only on the
server that sent it. The client reads each machine on discovery and control
stream reconnect, keeps its last list through a failed read and drops it on
removal. Stop and any recovery read go to the machine that listed the wait,
even when the wait has no directory. The session catalog can establish local
ownership after the first read. A conflicting machine's waits disappear then,
and a corrected snapshot can remove them even at the same wait revision.

### Why a turn with no known start shows no duration and not the time since this client looked

Counting from the moment a client first saw a session busy made every late joiner wrong: a phone opening a 20-minute turn read "12s", and the same happened on one device after a reload past the persisted bounds (#5259). The host now records each turn's start, so the client waits for it instead of guessing; a turn that neither the host nor this device can date shows no duration rather than a wrong one. Host starts travel as "elapsed on the host's clock" for the same reason: a phone's clock can be minutes off.

Forks (`forked-session.ts`): OpenCode 2.x publishes only `session.forked` for a fork, with ids and no record, and no `session.created` follows. `handleEvent` reads the fork's record with `session.get` and replays it as a `session.created`, so other clients show the fork without a list reload. A session the global cache already holds (the forking client inserted it from the fork response) is skipped; a failed read or a runtime switch applies nothing.

Fork permission modes are independent copies of the source's effective mode, including `ask`. Web, Electron, hosted mobile and Capacitor use the permission runtime's `session.forked` handler. VS Code's fork actions refresh the extension host's policy and persist the source mode through `permissionStore`, preserving any explicit fork choice already present. A policy failure is logged and keeps the created fork usable at `ask`; metadata cleanup and goal objective copying continue. A runtime switch stops further policy and metadata work. Ordinary new sessions continue to use Settings defaults.

Child-session discovery (`child-session-discovery.ts`) adds only children the global sessions cache does not list as archived: the listing asks for active children, but a response that left the server before an archive completed still carries them without `time.archived`, and re-adding them would show the just-archived subagents as active orphans until the next refresh.

The active-session watchdog in `sync-context.tsx` sends status recovery through the active-session priority of `runBackgroundNetworkTask`. Its child-session discovery pages use `runSessionListNetworkTask`, alongside global and bootstrap session pages. Both lanes live in `@/lib/background-network`. Git, skills, and directory initialization use the background lane. These limits reserve browser connections for interactive message requests rather than letting startup fan-out occupy the whole pool.

Queued reads belong to the instance where they were submitted. On an instance change, both lanes retire their waiters and the new instance gets its own capacity. Active old requests finish against their original lane counters. A retired task resolves `undefined`; value-consuming callers must preserve state or signal failure, never turn retirement into an empty snapshot. Multi-step reads also check ownership before their next request, because the queue cannot stop a callback that has already started. Session pagination retains one owner across pages and retries.

### Why queue ownership follows instances, not transports

`captureRuntimeInstance` in `lib/runtime-switch.ts` captures the instance key and an instance-change generation. Returning to the same instance cannot revive work from a previous visit. A LAN/relay rebind of the same instance keeps its work and concurrency budget. Lanes retire on the will-change event so changed-event listeners can enqueue new work without losing it to listener order.

Reconnect and watchdog candidates come from non-idle status, the viewed session, or unresolved materialized messages and tool parts. Only ancestors of those candidates join recovery. The pending-request read of a reconnect also covers sessions whose only live state is a request the store or the blocking-request index holds for that directory (`getReconnectRequestSessionIds`); they join neither the status poll nor message recovery. After a gap `reconcileActivityAfterGap` reads pending requests of completed stores too, only for listed sessions OpenCode reports active and the store holds idle, because a turn that began and asked during the gap left nothing else in the store. The watchdog's status poll and its child discovery run only for sessions with live work of their own; the viewed session joins them only when it is busy or unresolved. An idle viewed session gets its updates from the event stream, and the stale-stream check still covers it. Polling it every 5 s kept the private relay awake for as long as a session stayed open on any device, because the relay hibernates only after 10 s without a message. Parentage in cached session history alone starts no status polling, child discovery, or message materialization; an idle directory with only cached metadata does not scan its history.

### Why failed watchdog polls back off per directory

A failed watchdog status read preserves the previous status and waits 10, 20, 40, then at most 60 s after failure completion before retrying. A successful snapshot, including an empty one, restores the normal cadence and reconciles normally. Directory disposal, having no recovery candidates, and restarting the watchdog for a new SDK clear the delay.

### Why the status poll slows down on a healthy stream

The stream carries every status change, and a lost `session.idle` behind a completed message is caught by the completion check 750 ms later. The poll is left for a frame lost with nothing else to show for it, so it runs every 30 s while the stream delivers anything (heartbeats included) within the stale window (20 s, 35 s on a phone), and every 5 s once it does not. At 5 s throughout, a running turn cost twelve status reads a minute that changed nothing.

### Why a status snapshot keeps a retry status

`session.active` only says a session runs, so its snapshot reads a turn waiting for a retry as busy. Taking that busy replaced the directory store's retry status a few seconds into the wait (the 5 s poll), or right after it began (the resync a turn started from a draft runs), so a model pick made during the wait no longer reached the retrying turn. A snapshot's busy therefore confirms a retry status in both modes until the attempt is due (the status's `next`); the attempt's `session.step.started` turns it back into busy. Past that time the snapshot's busy wins, so a busy lost in a stream gap is repaired by the next snapshot.

### Why stale resync and child discovery have separate retry state

Stale resync and child discovery each wait 30 s after a failed attempt completes, then 60 s after subsequent failures. A successful attempt clears only its own delay. A failed discovery stays owed and runs again once its delay allows. The watchdog keeps its 5 s tick and per-directory overlap guards. Failure in one directory cannot delay another directory or reset another mechanism's outstanding failure. The 60 s cap bounds the added wait for a missed idle event or an undiscovered child once reads become available again.

### Why child discovery runs after a stream gap

A child session reaches the client in its own `session.created`, with `parentID`, from the global stream, so listing children every 15 s while a parent ran read the same few records again for as long as it worked. Discovery was added when children created elsewhere did not reach this stream; the stream is now one global stream from the server's OpenCode, which announces every session it creates. What the stream cannot deliver is a child created while it was away: a reconnect resync refreshes only sessions the store already knows. So each gap (a reconnect, a transport switch, or the watchdog's stale-stream resync) owes one discovery per directory, run on the first tick that finds live parents there and dropped after 30 s without one.

A resync reports failure when its active-session snapshot is null, a session record cannot be fetched, the message loader reports a tail-load error, or a form or permission read fails. Successful parts still reconcile and failed parts retain their previous data. `resyncBlockingRequestsForDirectory` returns `{ succeeded, listedIds }`. `succeeded` covers the directory's own lists only: a child directory outside the projects that cannot be read does not fail its ancestor's refresh. `listedIds` names the sessions whose requested lists were all read, and only those may join `requestCoverage`. An inactive detached child is skipped and a failed detached read is left out, so neither adds coverage. Callers that only need its best-effort updates may ignore the result. Stream-reconnect recovery bypasses the watchdog delay, so a restored stream can repair state immediately. The watchdog's own stale-stream check is different: its reconnect-and-resync attempt waits out the stale-resync delay, while transport-level reconnects and gap recovery stay ungated.

### Why recovery reconciles a pending list through the snapshot watcher and not a reply watcher

A resume or reconnect reads the pending permission and form lists while live events keep arriving. The list can name a request another client already answered, and it can lack a request asked after the list was read. `resyncBlockingRequestsForDirectory` opens `watchDirectoryPermissionSnapshot` or `watchDirectoryFormSnapshot`, the watchers initialization uses, before each read. A watcher keeps the directory's requests as they were and records every ask, reply, settle and session removal until the list is applied. Its `reconcile` drops requests answered during the read, even when the store had no card for them, keeps requests asked during it, and clears requests the list no longer names. Forms reconcile inside the synchronous apply of the live-forms read, which also drops from the reconciled result every form this window answered or cancelled during the read: the watcher still holds the earlier `form.created`, and the `form.settled` event may not have arrived. Permissions reconcile after the VS Code auto-accept pass, so reconcile and the store write share one tick. The watcher stops when the refresh ends, so a later read or a new ask can bring a genuinely pending request back. In VS Code the watcher's `answered` check keeps already answered entries out of the auto-accept pass, a reply received during the pass shows no card, and a request the pass accepted is dropped from the reconciled result even when its ask arrived during the read.

A reply watcher with a per-session signature comparison before the final write was rejected. It kept a late ask only when its session was missing from the list. A list that held another request of the same session replaced that session's array, so the late ask vanished until the next reconnect while the global index still held it. Reading the forms inside the watcher's own read callback was rejected as well: it leaves a microtask hop between the live-forms filter and the reconcile, where a local removal of a form absent from the store goes unseen.

Discovery keeps the session-page helper's existing 3 attempts, with waits of 500 and 1,000 ms. An exhausted page starts the outer delay, and a complete empty list clears it. This preserves brief-error recovery within one attempt while pacing repeated failures of the whole discovery. Disposal, loss of recovery candidates, and a new SDK clear both mechanisms' delays. Late discovery completions from an obsolete watchdog or directory store publish nothing.

Visible sidebar change-request discovery is separate from child-store bootstrap demand. Worktree topology supplies directory ownership only. The sidebar acquires at most 50 unique demanded directories through the shared [repository binding owner](../lib/source-control/DOCUMENTATION.md), with cold reads behind the background-network gate, then asks the provider-neutral status store for one-shot status under each binding's primary provider account and revision. Binding publications refresh only the affected directory's status demand. Connected accounts outside the binding do not add requests. Hiding the sidebar or collapsing a project removes that demand; missing, unsupported, and failed binding reads issue no status request. A provider association must have ready endpoint authority; aggregate `needs-attention` on an unrelated provider or transport does not suppress it.
The watchdog calls the stream stale once a heartbeat is 5 s overdue: 20 s without stream activity at the default 15 s heartbeat, 35 s on a phone and over the relay, which ask the server for a 30 s heartbeat (through the relay every heartbeat is a billed message, and the tunnel watches the path itself). `message-stream-heartbeat.ts` owns the interval for the surface and the stale threshold; the surface is fixed for the life of the page, because a surface switch reloads it, so both are read when needed. Stream activity is anything the event pipeline receives, reported through `onStreamActivity`: an event, a WebSocket frame, or a keepalive that carries no event. OpenCode 2 sends its heartbeat as an SSE comment and the WebSocket bridge sends `openchamber:heartbeat`, and neither becomes a delivered event. Counting delivered events alone made an idle viewed session look stale, so the stream reconnected and resynced every 15 to 20 s, as reported in #4062. Starting a connection attempt is not activity, so a stream that receives nothing still goes stale.

The global WebSocket names its heartbeat interval in the `heartbeat` query parameter, and the event pipeline calls the socket dead after two silent intervals (30 s, 60 s on a phone or over the relay). Each connection reads the interval anew, because a runtime can move between a direct address and the relay without a new pipeline. While the server has lost OpenCode it sends `upstream-unavailable` in place of the heartbeat, and on connect when the outage is already running. The pipeline reports the disconnect, clears the ready timeout and keeps the socket; the server's `ready` when OpenCode returns marks it connected and starts the gap repair. Reconnecting instead would only repeat a two-second ready timeout with backoff, or fall back to SSE, until OpenCode came back.

Of the event pipeline's callbacks, `onDisconnect` marks the connection state (`useConfigStore` `isConnected` and `connectionPhase`) lost and `onReconnect`, fired when a transport delivers, marks it live. The HTTP health checks (`checkConnection`, `probeConnection`) also mark it live on their own, so `isConnected` does not prove the stream is delivering. A transport switch resyncs like a gap and leaves the state alone. It follows a WebSocket that failed to open or dropped within 2 s of ready, and when the server went away it came right after the disconnect, so marking the switch live left the app connected to a dead server while every SSE retry failed (`notifyDisconnected` reports once per cycle).

Imperative cross-directory session lookups use the cached ID index from `getAllSyncSessionMap()`. The index is rebuilt only when a child store's `state.session` reference changes; permission lineage checks must reuse it instead of rebuilding a full session map per call.

VS Code does not run the OpenChamber server or its permission hook. The extension host persists and broadcasts authoritative policy, while its foreground UI runtime resolves missing child-session lineage through the OpenCode API before deciding whether to suppress and answer a `permission.asked` event. Once policy is enabled, a live `permission.asked` event sends the directory-scoped `permission.reply` immediately and does not block on a permission-state preflight request. Enabling the policy treats permission cards already present in the directory store the same way and replies immediately, then reconciles the server's pending list by replying to listed requests directly without a permission-state preflight: `permission.list` is served by the V1 pending map while the state check reads the separate V2 map, so a preflight "resolved" verdict cannot prove a listed request settled. Reconnect/bootstrap reconciles pending requests in the session directory the same way, including requests inherited by child sessions. Unknown lineage and exhausted reply retries fail closed and leave the request available for manual action. Every webview of every VS Code window on the same server answers the same request, so all but the first reply come back not-found: that answer is final and counts as handled, with no retry, no notification and no replayed card. Only the webview's own successful reply is remembered for deduplication, because a client may raise a new request under an ID another window just settled. A later `permission.replied` event invalidates any older deferred ask so the async policy check cannot resurrect a resolved request. With every OpenChamber webview closed or suspended no responder runs; this is an intentional VS Code limitation. Other runtimes remain fully server-owned.

### Why child discovery lists each live parent's children

Each discovery pass lists the children of every live session in the directory with `parentID`, one paged list per parent, one after another. It used to page through the whole directory list and keep the children of live parents. In a directory with 1,100 sessions that was 3.6 MB on every pass (then every 15 s) for as long as any session there was working, about 1 GB an hour over loopback, which users saw as the app's network traffic. A parent's own children are a few kilobytes. A live subagent is itself a live session, so its children are listed by the same pass.

### Mutation responsibility

`useGlobalSessionsStore` is kept correct by:

1. shared global fetch/reconciliation via `loadSessions()` / `refreshGlobalSessions()`
2. session create/update/delete events; updates that change only `time.updated` and spend (`cost`, `tokens`) for existing sessions are retained latest-per-session and committed once on `session.idle`/`session.error`, while structural updates and create/delete remain immediate and runtime switching discards pending updates. A patch arriving while an update is pending applies to the pending record, so a turn's later patches keep what its earlier ones carried, and a structural patch publishes them together. Display ordering reacts separately to active/settled lifecycle transitions, not to these recency publications
3. direct mutation from session actions after successful SDK calls:
   - create
   - title update
   - share
   - unshare
    - archive
    - delete
    - move to another worktree directory
   - retention cleanup batch archive/delete

This keeps cold/global lists responsive without requiring a refetch after every change.

Live activity/status indicators must not depend on this cache. They must use the event/snapshot-reconciled global live status index.

### Unread sessions

`session-unread.ts` owns the unread mark, and OpenCode owns the state behind it. A session record carries `time.idle` (when its last turn ended, whatever the outcome) and `time.viewed` (a watermark of the last turn end a viewer saw, which OpenCode keeps monotone). A top-level, unarchived session whose `idle` is past its `viewed` is unread. Rows, tabs, switchers, collapsed aggregates, run overviews, the tray, the dock badge and the iOS widget all read that one rule from the global sessions store. OpenCode stamps `idle` when a session only idles on background work, so the sidebar's user sections, the tray and the dock badge also leave out a session whose turn is still open (`collectOpenTurnSessionIds`: the running sessions, their ancestors, and sessions waiting on a workflow run, a background command or image, or a pull request). It counts once that work ends, with no change to its record, which is why the tray hook subscribes to those stores even with the tray off. The tray and the dock badge also require a sidebar row (`sessionHasSidebarRow`): an unread session the user cannot see or open would hold a dock count nothing clears. The badge counts a session that only the Chats, Pinned or In work section lists while that section is shown; a pinned Chat with Chats hidden also counts while Pinned or a shown section whose Pins condition matches lists it, as the sidebar does (`isChatListedInPinSections`, with the same facts: archived subtasks count toward activity, and with the menu bar off the hook rechecks on the hour while such a section filters on activity). The tray list keeps it with the section hidden, because a tray row opens the session directly.

Marking a session seen (`markSessionViewed` in `notification-store.ts`, which also clears its native notifications) writes the watermark locally at once and sends `POST /api/session/:id/view` with the `idle` it saw; a failed write restores the previous watermark unless a newer record replaced it. OpenCode announces the view as `session.viewed` to every client, so a session seen on one device stops being unread on the others. The global store's change signatures include `idle` and `viewed`, so these updates publish immediately instead of waiting with recency-only updates, and `busy`, which a turn start moves without advancing `updated` and which the waiting sign is compared with. The signatures also carry the usage and selection fields a `session.patched` can change without advancing `updated` (cost, tokens, model, permissions, outcome, revert, subpath): a patch touching only those fields would otherwise read as no change and be dropped by the store's same-record filter. Spend (`cost`, `tokens`) waits with the recency updates: OpenCode reports usage after every step of a turn, the sidebar paints none of it, and publishing it rebuilt the whole sidebar once per step (24 rebuilds and about 2 GB of allocation in one 21-step turn with 3,700 sessions; 4 rebuilds once deferred). Live usage readouts read the directory stores, which apply every step (Work status, subagent cost); a run lane in a folder no store holds gets its spend from the deferred records (`useDeferredGlobalSessions`), which `useMultiRunSessions` lays over the global list, reading only the run members again and never the whole list. A deferred report also moves the store's mutation revision without a publication: nothing renders the revision, and each publication would run every subscriber's selector on every agent step. The selection fields (model, permissions, outcome, revert, subpath) still publish at once.

### Why session metadata is parsed once per object

Metadata predicates the sidebar asks of every session (in work, pinned, multi-run lane, workflow agent) go through `parseMetadata` (`lib/metadataParse.ts`), which keeps one zod result per metadata object and schema. A failed `safeParse` builds a `ZodError` with its formatted message, and the sidebar asked thousands of sessions on every rebuild: that was the largest single source of the window's garbage. Metadata objects are replaced, never mutated, so the cache needs no invalidation; a write path that builds new metadata keeps calling zod directly.

The user can also mark a session unread from its menu (rows, work rows, tabs, the mobile long-press menu) or with Alt+click to come back to it. That mark is `metadata.openchamber.markedUnread: { at }` on the session record, written through the OpenChamber metadata route as a merge patch, so OpenCode persists it and every client, VS Code included, gets it with the record. `isSessionUnread` is true for an unseen turn or a mark; `isSessionMarkedUnread` is the mark alone, and rows show it even on the open session, where an unseen turn never shows. Opening the session clears it like a view does, with one exception: a mark made in this window stays while the user is still on the session it was made from, because the open session is marked seen on every record change and on window focus. `releaseKeptUnreadMarks` ends that when `setCurrentSession` moves to another session, so the mark clears on the next visit. Mark as read and Mark all as read (`markSessionRead`, `markAllSessionsViewed`) clear a kept mark at once. A failed write takes the change back, unless something else replaced the metadata meanwhile. On a work row, Mark as unread marks the session whose turn ended last, and Mark as read clears every unread session of the work.

Archive and delete clear the mark whatever did them (the archive action, retention cleanup, worktree removal): an archived session is never unread and a deleted one has no record. Restoring an archived session marks its last turn seen, so it does not come back unread.

OpenChamber clients recorded no views before they read this state. The server keeps a baseline per data dir (`packages/web/server/lib/openchamber-sessions/unread-baseline.js`; the VS Code extension shares the file) and serves turns that ended before it as seen, so the first run does not light up every old session.

### Why OpenCode's viewed state and not an OpenChamber store

The unread mark used to be a client-side list of turn-complete events. It lived in one window's memory, so a restart lost every unread session and each device kept its own. OpenCode 2.x already persists exactly this state per session and broadcasts views, and its own apps read the same fields, so the record is the single authority and OpenChamber adds only the baseline.

### Why the user's unread mark lives in session metadata

OpenCode keeps `time.viewed` monotone, so marking a session unread cannot lower it, and OpenCode's own apps keep their manual marks in local storage, one device at a time. Session metadata is persisted by OpenCode and broadcast with the record, the way pins and In work travel, so a mark made on the desktop shows on the phone and in VS Code with no OpenChamber store or event of its own. The cost is that each mark and each clear bumps the record's `time.updated`. Session rows order by their last conversation (`getSessionActivityTime`) and stay put; the project order by recent activity reads `time.updated`, so a mark moves its project up, as a pin does.

### Viewed sessions and surface attention

A turn that ends in the selected session counts as seen only while the user can see this surface; otherwise the session stays unread. `viewed-sessions.ts` watches the sessions on screen (the selected one and those shown in side panels) and marks one seen when its record turns unread while it is viewed. `lib/surfaceAttention.ts` owns that answer. Web, desktop, and mobile use document focus; on web and desktop, `App.tsx` also marks the selected session viewed when the window regains focus. A VS Code webview document's focus does not track what the user sees: it loses focus whenever the code editor takes it while the chat stays on screen, and it can keep focus while VS Code is in the background. There the extension host reports window focus and webview visibility (`viewerStateChanged`); once a report arrives it replaces document focus, and `VSCodeApp` marks the selected session viewed whenever a report says the webview is seen again. `session-unread.ts` also keeps, for the visit in progress, the watermark from before it (`readVisitBaseline`); for an unviewed fork (`session.fork` set and no `time.viewed`), it falls back to `time.created` instead of `0` so copied history does not read as unread. The chat list ends the visit when attention leaves or the session closes.

Opening a new-session draft clears the main chat's view before publishing the draft. The window can stay focused while the previous session is out of sight, so focus alone cannot mark its reply read or suppress its request toasts. Side panels keep their own view registrations.

## Session message loading

The event pipeline's reconnect callback carries `replayReset`. A global WS
`ready` frame with that flag means the server's bounded replay suffix no longer
covers the client cursor. The pipeline clears that cursor and the sync provider
runs normal authoritative gap repair even during early boot. Ordinary reconnects
retain their existing startup grace period.

`replayed` on that callback means the server found the cursor and sent every
event after it. The stream then has no gap, so the repair reads only what the
server announces live and replay does not carry: session statuses, pending
forms and permissions, and the global active list (`"stream-replayed"`). It
reads no session record and no transcript tail, and marks no cached transcript
stale. A full repair asked for while that one runs is queued behind it. A
`ready` frame without `replayed` names the server's cursor, which the pipeline
adopts, so a client that received no event can still resume.

The pipeline moves to SSE for 60 s when a WebSocket fails before `ready`. Once
a WebSocket has been ready in this pipeline the route is known to carry it, so
a failed open is the network or the server being away: the pipeline retries
the WebSocket, with its cursor, and falls back only after three failed opens
in a row while the browser reports online. The SSE stream has no cursor, and
its first event (`server.connected`) starts a bootstrap of the current
directory.

While `useAuthSessionStore` says the OpenChamber session is not usable
(confirmed expiry, or a login in progress), the event pipeline and the
OpenChamber control stream do not reconnect: every attempt would be refused
with 401 (#3778). A stream that is still connected keeps running. The store
returns to `ok` when a login succeeds, a confirm probe finds the session alive,
or the session gate's status check answers 200, including the check behind the
banner's "Log in" after the user already logged in from another tab. Then both
streams reconnect at once, cutting short any backoff wait, and the normal
reconnect callback repairs the gap. VS Code never reports an
expired session, and native mobile clears it on the spot, so the pause applies
where the session gate's banner and login exist.

`SessionMessageLoader` is the shared authority for session message requests. Navigation, reactive chat loading, sidebar prefetch, pagination, reconnect/recovery, and optimistic reconciliation must delegate to it rather than issuing parallel initial requests.

Rules:

1. Request identity is runtime key + normalized directory + session ID. Session IDs alone are not globally unique across runtimes or directories.
2. One in-flight request is shared by all callers. Foreground demand may promote the visible load kind of an existing prefetch without starting another request. A promoted prefetch, or the first open of a session a prefetch loaded, reads the session's inbox once it settles; prefetch alone does not. When that read no longer holds a pending row the prefetch kept, the open runs a tail refresh, which settles the row inbox first and then history; a failed read keeps it.
3. Load state is explicit per session: `idle`, `loading`, `ready`, or `error`. Fetch failure preserves prior materialized records and exposes retry; it never becomes authoritative empty success. An initial load that started before the page's first OpenCode connection (`openCodeStartupSignal`) reads at once, since OpenCode may already answer; if that read fails, the load stays `loading` and reads once more when OpenCode connects, so a session opened at launch never ends on an error or an empty transcript just because OpenCode was still starting. Callers share that one held load. It becomes `error` only when the second read fails or OpenCode does not connect within the startup wait. Prefetch does not wait. A cold open and a tail refresh also read `GET /api/session/:id/inbox` and repaint the session's pending `user` and `synthetic` items; the read is best effort, never changes the load state, and is skipped by a prefetch. The chat leaves a pending `synthetic` item out while a page or a secret card waits (`packages/web/server/lib/openchamber-control/DOCUMENTATION.md`, *Why a background message waits behind a page*).
4. Async commits are generation-checked. Runtime switches, forced refreshes, eviction, and disposal must reject stale completion.
5. Prefetch coverage and persisted directory data are runtime-scoped. Legacy persisted directory entries may seed startup continuity, but they are not live truth. A prefetch coverage record holds pagination hints only, no messages, so a loader entry created from it starts unresolved: the first open reads history again. Restoring `resolved` from it claimed coverage for a store rebuilt since, and one live assistant step then rendered as the whole transcript (#7337).
   Navigation and rendering require the loader's history coverage as well as complete message parts. A successful history read or confirmed local empty-session creation establishes coverage; failure preserves partial records and leaves the load retryable. A `refreshTail` on an unresolved session extends back to at least one user prompt (or the cached window's start when cached rows are on screen) before resolving coverage, so opening the session or joining the in-flight refresh never lands on a prompt-less tail. Structural materialization checks that omit `historyCovered` inspect parts only.
6. Message and part materialization preserves references for unchanged records and maintains direct message-to-parts lookup. Consumers subscribe to the selected session's records rather than broad message/part containers.
   Directory `sessionStatusReady` records successful status-snapshot authority independently of bootstrap's general readiness. Before that flag or an explicit session status arrives, telemetry treats an omitted status as unknown, and `useSessionActivity` reads an incomplete trailing assistant message as a running turn. Once the flag is set an omitted status is idle for both: a turn OpenCode was stopped under (an app restart) keeps its assistant message incomplete for good, and without the flag the composer showed Stop and a working status on it until the next prompt. Archiving invalidates status authority for that session alone: restoring it cannot inherit the directory's older snapshot as proof of idle. A live status event or a successful fresh status read clears the invalidation; a failed read leaves it unknown. Neither the flag nor invalidations are persisted.
7. Pagination demand must carry the selected session's effective directory. It must not fall back to the sync provider directory because the visible session may belong to another worktree.
8. A stream gap (reconnect, transport switch, or `server.connected` outside the boot window) advances the loader's history epoch. A cached transcript confirmed before that epoch still renders at once when opened, and its tail (30 records) refreshes in the background; prefetch never does this. A tail that does not reach the cached records is read back until it joins them, or until the cold-navigation window is full, in which case the window replaces the cache so no hole is left behind it. After a gap the tail joins only through the gap anchor: the newest record the transcript held when the first gap since its confirmation happened. Records that arrived by live events after the gap may sit past a hole, so holding one of them is not a join; a stale transcript without an anchor (its load was still running at the gap) takes a fresh window. A refresh without a gap joins through any record cached before it started. A successful read confirms the transcript at the epoch it started in; a failed one keeps the cached records and the stale mark, so the next open tries again. A tail refresh repeats the inbox read so items enqueued during the gap reappear and items cancelled during it leave.
9. The ref-stable loader is disposed only after the current task when its provider unmounts. This lets React Strict Mode's development setup → cleanup → setup probe retain a usable loader for child effects, while real disposal still invalidates the preceding lifecycle's work.
10. Transcript arrays preserve server insertion sequence, independently of `message.time.created` and message ID. Descending history pages are reversed before materialization. An older page always goes above the transcript, even when one of its rows sits at the live tail because an event admitted it before its page loaded; the page's order wins and the row is reconciled once. Overlapping refreshes restore authoritative page order. A refresh overlaps through a record that kept its place; a queued prompt the page just delivered moved, so it anchors the merge only when nothing else overlaps. A refresh that replaces the cache drops every record the transcript held before the read began and the window lacks, and keeps the records admitted or delivered live during the read with their parts; a pending inbox item stays through a failed inbox read, until the inbox or a history read settles it. An initial or replacing page goes above prompts the server has not echoed yet. A page confirms an optimistic record when it returns the message with every optimistic part; outstanding optimistic records stay visible. OpenCode answers a send only after it admits the prompt, so a successful send marks its shadows `admitted`: the inbox or the history holds the records from then on. Steered optimistic sends start with `pending: true` and the client-only `steer` mark, which the inbox projection also sets from an item's `steer` delivery, so the waiting state survives a reload; an ordinary send that OpenCode holds is `pending` without it. See [Why inbox replay follows the held record's state](#why-inbox-replay-follows-the-held-records-state). Rolling back a failed send restores `session_status` to `idle` only when the in-flight batch itself marked an idle session busy, no other prompt for that session remains in flight or was already accepted, and the current status is still `busy` (preserving an already-active or `retry` session's status). An admitted shadow keeps every protection of a shadow while its record may be pending. A shadow whose visible row is the server's and no longer pending is delivered, whatever the inbox read says: a trim and a tail refresh retire it (`retireDeliveredShadows`). An inbox read covers the shadows whose row is gone or never echoed. A tail refresh and an older-page load that find admitted shadows read the inbox first, then the page, and drop the shadows found in neither (`idsOutsideInbox`, `dropShadowsOutsidePage`): a record admitted before the inbox read and absent from it was delivered before it, so it is history, and a page read afterwards either returns it (and then replaces the client's copy) or does not reach it. A failed inbox read proves nothing and drops nothing. A tail refresh settles the rows held as pending before that read the same way: one in neither the inbox nor the page was cancelled during a gap, or was delivered behind a replacing window, and leaves with its parts unless its delivery arrived meanwhile. Initial loads apply the same check only when the store already holds a pending inbox row or an admitted shadow, avoiding an extra inbox read on cold opens; a prefetch never reads the inbox and leaves that check to the open that follows. A row with a local send the server has not answered is no candidate, and a live cancel drops its shadow too. The early inbox read serves these proofs alone; the baseline of held records is taken before it, and seeding still reads the inbox after the commit, so a cancel or an enqueue during the reads is not undone by an older snapshot. Seeding after commit upgrades an un-echoed non-pending optimistic shadow if OpenCode's inbox still holds it, while leaving server-updated and delivered rows alone so a stale inbox read cannot re-mark a delivered prompt. Waiting for a page to return the record instead kept the shadow forever whenever the agent wrote more records than the next refresh read, and each later page commit put that old prompt back below the newest messages, with a "no reply" notice under it. Rejected: dropping the shadow as soon as the send resolves (a queued prompt would lose its place through a replacing window, could be taken for a gap anchor, and a lost echo would leave the client's copy without the server's skills and metadata), taking a position before a trim's cut as proof of delivery (OpenCode can deliver later steers ahead of a queued prompt), and settling pending rows by the inbox read that follows the commit (a prompt delivered after the page was read is in neither, and removing it loses the delivery event that arrives next). A prompt without text (context only) gets no optimistic text part, as OpenCode stores none for it, so a page can confirm it. Sends show context before their optimistic prompt, and server records reconcile by identity. Synthetic context arriving in the prompt's millisecond is inserted before an already optimistic prompt. A delivery-time update moves its pending record to the live tail; ordinary updates retain their position. A page returning the server's copy of an optimistic record replaces the client's copy outright unless a live event already did. A page whose compaction record has ended replaces the running copy a missed `session.compaction.ended` left. Message IDs are identity and reconciliation keys: OpenCode's fixed-width timestamp prefix rolls over, so a newer `msg_000...` can follow an older `msg_fff...`. Fetch, pagination, materialization, optimistic insertion, events, reconnect inspection, rendering, and revert/undo/redo preserve this sequence.
11. Session-scoped ArrowUp and ArrowDown recall merges the visible transcript's user prompts (without those another session sent, marked `metadata.openchamber.promptedBy`: the user never typed them) with the persisted input-history bucket for runtime + normalized directory + session identity. Revert markers hide prompts from the transcript source only; the persisted bucket still recalls them. Global scope reads the persisted runtime bucket alone. `useTranscriptHistory` also collects the transcript's shell commands (`role: 'shell'`, text from `command`) under the same revert boundary; they feed shell-mode recall and never enter the prompt list, and nothing persists them. Each list keeps its reference when only the other one changes, because recall compares attachments by reference and a rebuilt prompt list would move the cursor of someone browsing it.
12. Part arrays preserve authoritative response/event order. Part IDs are identity keys and have the same rollover limitation; identity lookup/removal must not require a part array to be lexically ID-sorted.

Pages the loader reads ask for finished tool results as shells
(`lib/opencode/toolContentShells.ts`, server side
`packages/web/server/lib/opencode/message-shells.js`): a completed or failed
call keeps its status, time, input, metadata and error, and its result text is
replaced by an `openchamberContentShell` marker in its metadata; a result that
was an OpenChamber tool envelope also leaves its `{ ok, action }` there, which
the collapsed row names the call by (`toolContentShellEnvelope`). The adapter
sends the request header only to a server that lists
`api.message-part-shells.v1` among its `/api/version` capabilities, learned
once per hub runtime when the sync provider starts; an older server on another
origin would refuse the unknown header at CORS preflight and fail the page.
A page asked before the answer arrives waits for it, because a restored
session's first page is asked during the first render and would otherwise
download every finished result in full. The wait ends at most 5 s after the
check started, once for all pages: a check that hangs past that lets pages go
out whole until it answers, and a check that fails leaves the answer unknown,
so that page goes out whole and the next one starts a new check. A runtime
switch during the wait drops the page before it is sent.
For a machine, capability discovery runs beside the first page. That page can
travel whole. Later pages use the capabilities of that machine, shared
across its directories; a refused header disables shells only there.
Rows that need the result (an expanded tool, an extension header that reads
`{output}`) complete the message by id through `tool-content-completion.ts`;
a failed or empty completion shows a retry, never an empty result. A page's
shell never replaces a whole call the store already holds
(`mergeMaterializedPart`), and an incoming text or reasoning part that lacks
`time.end` never unseals an already-finalized part whose text starts with the
incoming text, so a tail refresh cannot undo a completion or a live call. Every
tool row opens on a click, so the client keeps no tool whole;
file edits, subagent calls and the results the chat draws a card from (`workflow.run`, `image.generate`) are never shelled by the server. Single-message reads are
always whole, and so are calls arriving by the event stream, except `read` and
`skill`: their rows open the file in the app and never show the result, so the
reducer drops it the moment the call finishes (`withoutUnshownResult`), with
the same marker.

Tool completion checks the store the row renders from: membership and a result
shell there gate the request, and the merge fills that same store. The read
routes through the session's directory (`getToolContentMessage`, which may walk
ancestors as described in `lib/opencode/DOCUMENTATION.md`; ordinary message
reads remain session-strict). A chat can show a session in another directory's
store than the session's own (a deep link without a directory, or a worktree
beside the main checkout), so the row's store is the one that must hold the
message and receive the result. A row finds that store through
`useChatTranscriptDirectory`: its column's directory, or the fork's directory
in a `/btw` transcript, which renders inside the parent's column. Both checks
keep an evicted store or a removed message from being recreated, and a message
outside the displayed transcript is never requested.

A successful local session creation publishes its session record and calls `SessionMessageLoader.initializeCreatedSession` before selection starts navigation loading. The create response confirms the new session's history even if live messages already arrived; it creates an empty transcript only if none exists. Initialization supersedes an earlier unresolved history load, preserves received messages, newer metadata and any history coverage already read, and uses the server-returned directory. Opening that new session needs no history read; forced recovery and later eviction still use normal fetching. Creation responses from a previous runtime cannot select or initialize a session in the current runtime.

Initial loads use smaller requests on constrained VS Code/mobile surfaces and publish the cursor-extended ten-turn window described above. The mounted chat timeline requests one history batch when its pinned viewport is underfilled, when the user scrolls toward history, or when load older is pressed; mobile uses the explicit button. Timeline caches, pending work, prepend snapshots, and stale checks use runtime + directory + session identity so equal session IDs in different worktrees cannot share lifecycle state. Older pages are fetched through the same loader and merged with optimistic records before publication. The same server-sequence contract applies in the VS Code webview because it consumes this shared loader and sync store; the extension bridge must transport OpenCode records without introducing its own ID-based ordering.

### Why live records cannot establish history coverage

A fork's notice can arrive before its copied prompt and answer have been read. Treating complete parts on that notice as a complete transcript skips the history request and leaves the fork empty. Navigation and rendering therefore use the loader's coverage authority, which survives live steps until eviction, rather than inferring history from the records currently present.

### Why Mini Chat asks for its transcript before the provider mounts

A Mini Chat window knows its session from its URL as soon as its script runs,
before the first effects of the React tree, where the open used to start the
read. Asking then puts the request 85 ms earlier and the transcript on screen
about 70 ms sooner (a 492-message session, median of 8 interleaved opens; 426
against 494 ms). `prefetchSessionBeforeMount` (`sync-context.tsx`) creates
the child store manager and the message loader early and runs the loader's
ordinary `prefetch`; `SyncProvider` adopts those same objects when it mounts,
so the page lands in the directory store the timeline reads and the open that
follows joins the request or finds it done. The alternative, a one-off fetch
whose result is handed to the loader, would need its own rules for failure,
staleness and the optimistic shadow; the prefetch already has them. A failed
prefetch leaves the entry in `error`, and the open reads again. A window whose
URL carries no directory, or whose session has moved to another directory,
gets no benefit: the open resolves the real directory and reads there.

## Failed-turn diagnostics

Successful HTML responses and the packaged protocol's `runtime-unavailable` response are definite routing failures. The SDK boundary rejects them before decoding and marks the normalized error through `lib/relay/transport-error.ts`. Send-failure classification uses that authority before HTTP timeout heuristics, so even the packaged `503` uses normal optimistic rollback. These failures do not count against a model provider's circuit. Requests whose outcome the transport cannot confirm remain ambiguous and are not retried as definite rejections.

A `session.error` event is the live account of a turn OpenCode stopped, and
it can arrive with no assistant message to attach to. Since OpenCode 2.0.27
the `idle` record that closes a failed turn keeps the same error, so after a
reload `SessionErrorNotice` reads it from history (`findRecordedTurnError`)
and shows it where the live event would have. `session-error-log.ts`
keeps the last 20 of them in memory (`recordSessionError`, fed from the
event pipeline next to the error notification) and `summarizeOpenCodeError`
reads the `{ type, message }` structured error the event carries. The chat shows the newest
error for the open session under its last message while that turn is the
latest one (`SessionErrorNotice`), and also names a user message that an idle
session has left unanswered for five seconds, since an accepted send that
produced neither a message nor an error would otherwise look like nothing
happened. Before that no-reply notice shows, the session tail is re-read
from the server (the live stream may have dropped the reply); the notice
appears only if that read settles with the prompt still last, or fails. Two
more reads, at 10 and 30 seconds, keep running under the visible notice so a
late reply still replaces it. An error the transcript prints on a message is
classified before it is shown: `lib/messages/assistantError.ts` reads the
`{ name | type, message }` shape once and names the interruptions — OpenCode's
`MessageAbortedError` / "Step interrupted" and this client's own `aborted`
close — as the stop they are, so a deliberate Stop never reads as a failed
send. Both buffers — session errors and rejected sends — appear in full
in `__opencodeDebug.statusReport()` together with the managed OpenCode
process's last error and stderr tail. The diagnostic timeline
(Ctrl/Cmd+Shift+L, see `lib/diagnostics/DOCUMENTATION.md`) carries them
with numbered session labels and the error class only.

## Loading diagnostics

Session loading instrumentation is disabled by default. Set `localStorage.openchamber_session_load_perf` to `"1"`, reproduce the interaction, then inspect `window.__openchamberSessionLoadPerformance.events`.

The bounded event buffer records only controlled bootstrap, message, and global-list operation/caller labels with queue/duration, outcome, retry count, and downloaded record count where applicable. Message-page events also record the requested limit and whether a cursor was present. When diagnostics are enabled, the selected chat records its first painted renderable message snapshot once per recent session identity and immediately clears the corresponding browser performance entry after emitting the trace mark. Canceled frames retain no measured identity, so returning to that session can schedule a replacement measurement; completed identity tracking uses the same 1,000-entry ceiling as the event buffer. Exported events never retain runtime keys, directories, session IDs, credentials, or message content. Initial-message expansion counts every downloaded page, not only the accepted page. The browser profiler independently validates the known labels and finite numeric fields before export. Instrumentation is diagnostic only; unit/type/lint checks do not replace production runtime profiling at representative project/session scale.

High-frequency sync diagnostics are separately disabled by default. Set `localStorage.openchamber_sync_perf` to `"1"` before reload to enable fixed numeric counters for pipeline traffic, reducer publications, streaming reconciliations, entries/messages visited, targeted heartbeat work, and persistence serialization/write volume. The hot path performs only a null check while disabled; counters never retain IDs, payloads, or user content.

Browser profiling also enables `localStorage.openchamber_stream_perf` to capture bounded aggregate timings and render counts for chat projections, message components, and major sidebar boundaries. These metrics contain no session IDs or user content and are reset immediately before each recording.

The profiler also emits a user-timing mark when pending global-session recency is committed at a lifecycle edge. `summary.json.longTaskAttribution` correlates that mark with enclosing long tasks without recording session data.

Streaming assistant and reasoning text is throttled once before reaching the
Markdown renderer. The existing visibility/commit layer controls when source
is shown; Streamdown owns parsing and React block updates after that boundary.
The renderer adds no character-pacing timer or application HTML block cache.
Native code components own their shell, line numbers and application-owned
highlighting: Highlights on the main thread. Non-Markdown code views and
CodeMirror use it too, independently of Markdown rendering.

The event pipeline delivers each ordered per-directory flush as one reducer batch. Events retain their individual notifications, cleanup, routing, materialization, and debug side effects, while directory mutations accumulate in order and publish one store transaction per touched directory. Global session mutations and live status, ordering, and timing transitions also accumulate in event order and each owner publishes at most once for the flush. Each top-level state slice is cloned lazily at most once in that batch; no-op events do not change references.

A visible directory with only text deltas queued can publish on the next animation frame. Mixed batches keep the 100 ms window, or 200 ms under backpressure. Text and reasoning of a session nobody sees is `background` (`event-flush-clock.ts`): it leaves with the next flush of its directory or after 500 ms. `isTextShown` counts the open and externally viewed sessions with everything below them, and any session something reads messages of (`session-message-subscribers.ts`), so a row or panel that starts to show a session's text gets frame cadence by subscribing. Text already waiting when its session becomes shown leaves with the next frame, even beside a status that keeps the 100 ms window: opening a session, showing it in a side panel and the first subscriber to its messages all call `noteSessionTextShown`. A new way to show text has to call it too. The server's stream is not slowed, statuses and everything else keep the 100 ms window, and an event with a shorter window takes waiting background text along. With forty working agents almost all text belongs to sessions nobody sees, and each of its flushes copied the directory's `part` map for no pixel. The timer also drains a delta batch when the browser stops painting. The server still merges token fragments for 50 ms before fan-out to bound transcript publications.

Streaming lifecycle derivation has two paths. Directory attach, switch, bootstrap, and reconnect may perform a full reconciliation. Normal store publications reconcile only sessions whose `session_status` or `message` bucket changed; part-only events update the affected streaming message heartbeat directly and must not rescan all busy sessions.

A trailing assistant message that the server stamped `time.completed` is never marked as streaming: the stamp means the whole response (text plus every tool call) finished, so even while the session stays busy for the next step of the turn, the typing indicator and the streaming part-update suspension must not linger on finished content. The message-level streaming state (`streamingMessageIds` / `messageStreamStates`) is therefore a *message* lifecycle, not a turn lifecycle — it is completed by an explicit `time.completed`, by a newer trailing message, or by the session leaving `busy` or `retry`. A retry is still mid-turn: the provider call failed and OpenCode tries it again, so the failed step's trailing message keeps its streaming state instead of looking finished.

When an assistant `message.updated` event carries `time.completed` and the store still believes the session busy, sync schedules one deferred status check (`maybePollStatusAfterMessageCompletion`, ~750ms). The status is re-read when the timer fires, so a normal turn whose `session.idle` lands inside that window issues no request at all; only a still-busy session spends a directory status poll, sharing the watchdog's one-in-flight-per-directory guard. The invariant is unchanged from the watchdog escalation: the monotonic pass confirms or raises active status and never lowers it, and an authoritative resync runs only when the snapshot disagrees with a store that still believes the session busy. This narrows the stuck-spinner window after a lost `session.idle` from a watchdog interval to one round-trip; the watchdog poll remains the backstop.

A sent prompt sets its session busy before the request goes out, and OpenCode answers the request only after it admits the prompt. A directory starting cold, with plugins or MCP servers that take a while, holds the request open for that long, and until then the active-session list does not name the session. `prompts-in-flight.ts` counts the prompt requests `optimisticSend` has open per session. While one is open, no status snapshot lowers that session: the authoritative pass and the directory bootstrap snapshot keep its busy status in the directory store and in the global status store the sidebar reads, and the watchdog does not escalate for it. Lowering it there made the chat read as idle on an unanswered prompt, and five seconds later `SessionErrorNotice` reported a reply that never started while the folder was still starting (#4875). Live `session.status`, `session.idle` and `session.error` events still settle the session, and a rejected send restores `idle` only when the in-flight batch itself marked an idle session busy, no other prompt for that session remains in flight or was already accepted, and the current status is still `busy`.

Incomplete-session materialization is deduplicated by runtime, directory, and session for the full cooldown window, including after a fast success or failure. A settled-running-tool recovery may supersede a different request in that window so an earlier pre-settlement refresh cannot consume the only terminal recovery signal. Deferred recovery is dropped if its captured runtime is no longer active. If recovery requests a tail refresh while an older load is in flight, one refresh runs after that load instead of losing the newer authority demand. Completion retains the cooldown marker until expiry, and an older completion cannot clear a newer request marker. Recovery starts after the current ordered event batch and rechecks whether local state already contains the requested entity before starting HTTP. An explicit empty part bucket is authoritative fetched-empty state, not a missing snapshot. This prevents repeated orphan/missing-part events from creating message-tail and status request storms while preserving later recovery.

### Why a running step without parts is not a gap

OpenCode 2.x opens every step of a turn as a new assistant message (`session.step.started` becomes a `message.updated` without parts) and sends the step's parts once the model answers, seconds later. Two checks read that wait as lost parts: the `message.updated` handler requested empty-assistant recovery (a 30-record tail, an inbox read and a status read), and the session counted as not renderable, so the chat reloaded the session record, its first page of 100 records and the inbox. Both ran once per step, with pages that grow with the turn; a 21-step turn on the fixture provider made 149 requests, 98 of them these. Now empty-assistant recovery runs only for an assistant message that completed without a part bucket, and `getSessionMaterializationStatus` takes `historyCovered`: when the message loader holds the session's history (`coversHistory`: read and not evicted since), an assistant message still running without parts does not make the session unrenderable. A part lost before completion still shows as an orphan or missing-part delta, which has its own recovery. Records only events delivered are not history, so a session the loader has not read keeps loading its transcript as before, and reconnect recovery still counts such a step as a candidate.

When `session.idle` or `session.error` settles a session but the trailing assistant message still contains a `pending` or `running` tool, sync refreshes that session tail. This narrowly reconciles a missed terminal tool-part event without refetching normally completed turns or stale tools from older turns. A stale refresh or delayed part event cannot regress a locally observed terminal tool to an active status.

A completed assistant message is authoritative for its own tool parts. During materialization, a `pending` or `running` tool under `time.completed` becomes `error`/`Interrupted` with an end time. This handles stale persisted tool state during reload. The merge preserves a terminal part already observed live, and a later terminal server snapshot can replace the local interrupted marker.

A turn is marked stopped only when OpenCode says it stopped: a `session.execution.interrupted` event (any reason but `shutdown`, which keeps the turn for resumption) or `session.execution.failed`, translated to `session.idle` with `outcome: "interrupted"` and to `session.error`, or, in loaded history, an `idle` record after the trailing assistant message whose outcome is `interrupted` or `failed` (`markRecordedInterruptedTurn`, run after every message load; the newest record after that message decides). The server does not always finalize the message and its parts before that record (anomalyco/opencode#19023), so with no pending form/permission and the session not running again, the unfinished assistant message is completed locally (`closedLocally`) with the error OpenCode reported for a failed turn (the live `session.error`, or since 2.0.27 the `idle` record's `error`) and with an `aborted` structured error for a stopped turn or a failure that came without one, including text-only turns and turns whose tools had already finished, and any active parts are finalized as `error`/`Interrupted` with an end time (`errorSource: "local"` marks the manufactured end, so `sync/recoverable-questions.ts` can tell it from OpenCode's own report and a later authoritative tool transition supersedes it), so tool timers stop and cards render the error state. A later terminal event can supersede the mark, while a stale unfinished refresh cannot regress the locally finalized message or parts. Supersession is concrete: a `message.patched` that carries `time.completed` without an error drops the local mark and its error, and a server snapshot whose assistant record is completed replaces a record this client still holds open or marked. Nothing else marks a turn: not an idle status, a status snapshot that lowers or drops a session, a `session.idle` without outcome or with `succeeded`, nor an unfinished answer on its own. OpenCode keeps run state per process, so a turn another OpenCode process runs on the same database (the TUI, `opencode run`) reads exactly like that while it is still going (openchamber#4156). The cost is deliberate: a turn whose process was hard-killed (crash, force quit, power loss) has no record, because nothing ran to write it, and stays open until the session is stopped or continued. A plain `opencode serve`, which is what OpenChamber manages, does not sweep such turns on start; OpenCode's registered service mode does (`SessionRestart`).

Directory stores also own session-keyed sidecar notification channels for permissions, forms, and message materialization. Collapsed sidebar rows group their hidden descendants by owning directory and subscribe to the exact permission and form buckets; expanded rows subscribe only to their own buckets. High-frequency realtime part events annotate the exact session/message before committing, so visible records, user history, renderability, and sidebar permission and question rows are not notified by unrelated sessions. Structural message replacements notify only changed subscribed session buckets; unannotated bulk part replacement conservatively resets active message subscribers so bootstrap, pagination, rollback, and legacy writers cannot leave stale projections.

Message sidecar consumers also filter targeted updates by purpose before notifying React. Suspended live-tail text/reasoning changes do not rebuild visible message records, but structural Task session identity changes bypass suspension so a parent can link a newly created subagent immediately. The chat suspends nothing while a page or a secret card in its session waits for the user: only the live tail overlays a suspended message's newest parts, and an opened Activity builds its rows from the record, so a suspended record left the session waiting on a page nobody could see. Part changes rebuild the records during the wait, which costs little: the waiting call streams nothing, only a call running beside it can. When the wait ends the message is suspended again from its latest parts, never from a snapshot cached before the wait. Assistant-only part changes do not rebuild user input history, and targeted updates that preserve authoritative part buckets do not recheck a session that is already renderable. Message replacements, removed final part buckets, and conservative resets always notify.

### Why a follow-up bypasses part suspension

A native `subagent` call can name an existing child in its input before
progress supplies the child ID. That change must reach the parent history
with the live row, even while another tool in the same step is still running.
Otherwise a fast report can overwrite the launch row and extend its timer.
Input deltas and text appends alone still leave the suspended record alone.

## Session directory resolution

`session-directory-resolution.ts` owns the precedence used to answer "which directory does this session belong to". Every send, message fetch, message-queue key, and send-confirmation lookup is routed by that answer, so a wrong value is not a display problem: the prompt is posted against a directory that does not own the session, the request is rejected, and the optimistic message is rolled back with no visible error.

Precedence, highest authority first:

The discriminator is whether the server confirmed the path, not whether the value is local or synced.

| Source | Meaning |
|---|---|
| `authoritative` | The session record's own directory, then a child store that holds it |
| `selected` | Server-confirmed directory captured at selection; a guessed one is never passed |
| `attachment` | Worktree attachment recorded by this client; the *requested* path |
| `worktree-metadata` | Worktree captured when the session was created in one; the *requested* path |
| `remembered` | Per-runtime directory persisted across restarts |

Rules:

1. Ownership comes from the session record's own `directory`. When directory sync has no owning record yet, the global session index supplies that record's directory before local selection, worktree, or remembered hints. `getSyncSessionDirectory()` reports *containment*, not ownership, and is only the fallback for a record without a directory: a project's session list includes the sessions of its worktrees so the sidebar can group them, so the parent repository holds worktree sessions too, and reading ownership from membership routes a worktree session to its parent. `null` means "not indexed yet", never "no directory".
2. A project opened on a folder of its repository (`repo/ai`) starts the sessions of its worktrees in the same folder of the checkout, so a session's directory can lie inside its worktree. `WorktreeMetadata.path` and `worktreeRoot` stay the checkout root for Git, bootstrap, removal and moves; only the session directory, the attachment's `cwd` (`setWorktreeMetadata(sessionId, metadata, cwd)`) and the draft's first directory take the folder. `lib/worktrees/worktreeStartDirectory.ts` is the one owner: it reads the project's folder from git (`resolveGitRepositoryPrefix`, one operation on every runtime: the toplevel route's `prefix` over HTTP, `api:git/repository-prefix` in VS Code), waits for the checkout, confirms the folder exists inside it, and answers with the root plus a reason otherwise. Its only rejection is a checkout that never populated; `resolveCreatedWorktreeStartDirectory` then removes the worktree the caller just created, with its branch, and rethrows. A guest's `startSession` keeps that worktree instead, because the SDK contract hands it to the guest as `bootstrap-failed`. A session moved into another worktree takes the folder of its own project (`resolveFolderProjectRef`, `projectPathForCheckoutFolder` in `lib/worktrees/worktreePaths.ts`): with `repo` and `repo/ai` both registered, the project owning the worktree list is `repo`, yet a session in `<worktree>/ai/src` keeps `ai`, as `session.moveToWorktree` on the server does. Every lookup that maps a session's directory to its worktree is prefix based (`findWorktreeHoldingDirectory`, `findPrefixWorktreeEntry`, `isWorktreeDirectory`, the parent walk of the sidebar's session ownership, the guest workspace projection, multi-run's `locateRunMember`): the longest checkout holding the directory wins, and a checkout that holds a registered project, such as the primary checkout `repo` of the project `repo/ai`, is never a session's worktree. Exact comparison stays where the input is a worktree root by contract: refreshing one worktree's metadata (`getLatestWorktreeMetadata`), a guest naming an existing worktree, and the draft rule above, which resolves a start folder only for a draft aimed at a worktree's root. `attachment` and `worktreeMetadata` hold the worktree path this client asked for, before the server canonicalized it. They are a hint for a session sync has not indexed yet, never a correction of a confirmed directory — otherwise a stale local path re-creates the very mismatch this precedence exists to prevent.
3. Never persist or rank a guessed directory. `selectSession` may fall back to the active directory to keep routing usable, but that value is not written to runtime memory, not written to the last-active snapshot, and not passed as `selected` — a persisted guess outlives the race that produced it and survives reloads and restarts.
4. Components must not read `currentSessionDirectory` to build request or queue keys; use `getDirectoryForSession()` so every consumer resolves identically. `session-actions.ts` resolves the directory for rename, share, archive and delete the same way: the global record's own directory first, directory-store containment only as a fallback. A project root's store indexes status, permissions and questions for its worktrees' sessions, so containment there named the root for a worktree session and the server rejected the mutation with 404/500.
5. A disagreement between sources is logged once per session, and `__opencodeDebug.diagnoseSessionDirectory()` reports every source in precedence order.
6. Opening a session by id (`?session=` routes, deep links, in-chat session links) can select it twice: first with a guessed directory, then with the real one after `ensureGlobalSessionsLoaded`. The directory is part of the chat's session key, so the timeline remounts, and the first timeline may already have shown the target. Work tied to the entry must survive the second entry: a message-link request (`lib/router/messageFocus.ts`) ends on a user gesture, on entering another session, on a missing message, or after 60 s, never because the message was shown once.

## AI session titles

`use-session-ai-rename.ts` connects the shared menus to Small Model and the
existing title action. `session-title-context.ts` uses `SessionMessageLoader`
to page backward only until three completed user/final-answer pairs are covered.
Opening a menu checks eligibility on demand; row mounts do not load history.
The collector uses chronological records (a turn is a user message plus the last
assistant message before the next one), excludes unfinished, failed, summary,
synthetic-only and reverted turns, and retains user-attached context even when
its transport part is synthetic. The Small Model input is the current session
title followed by those turns. Sessions usually end on housekeeping requests
such as "commit and push", so the system prompt in `lib/sessionTitle.ts` names
the work those requests refer to and uses the current title as the anchor when
the turns still match it.

`session-title-generation.ts` owns runtime/directory/session-scoped pending
operations. Manual title saves cancel generation before sending their write.
Runtime changes abort pending generation, including a switch away and back.
After generation, a fresh session read rejects changed titles, directories,
archive state and revert markers before the normal title action saves. Failure
retains the old title and always releases pending state. The current OpenCode
title endpoint has no compare-and-set operation, so another client's write
after this final read cannot be guarded atomically.

`lib/messages/messageMarkdown.ts` formats attached quotes and user comments for
both title context and Markdown export. Export keeps full text; title input
limits individual fields and each message while retaining head/tail excerpts.
Web, Electron, hosted mobile and Capacitor use the existing Small Model route.
Mobile session rows expose the same action inside the manual rename editor
(swipe, then rename), with a session-scoped generation spinner on the row.
VS Code has no Small Model route and exposes a disabled action with an explicit
explanation.

## Session action rules

- Archive, restore and delete return booleans and id lists through the store contract shared by sidebar rows, the bulk bar and the mobile sheet. The reason behind a failure is recorded separately in `session-action-failures.ts` at the catch site and taken once by the surface that reports it, so the toast can quote the OpenCode status, error class and log `ref` (`OpencodeApiError` from `lib/opencode/client.ts`, which keeps `tag`, `detail` and `ref` from the tagged body) instead of a bare "failed". Rename fails loudly the same way and closes its form.

Session actions live in `session-actions.ts` and are the canonical place for SDK-calling session mutations that affect global session lists.

Rules:

1. If an action mutates session list membership or visible session metadata, update `useGlobalSessionsStore` there.
2. If an action targets a session by ID, resolve the **session's own directory**. Do not assume the current directory is correct.
3. `session-ui-store.ts` should delegate to `session-actions.ts` for these mutations instead of duplicating SDK calls.
4. Sending after a revert commits the new branch optimistically: remove the reverted tail and marker before inserting the new message, and restore both if the send is rejected before the server committed the revert (see *Committing a revert*).
5. Composer and queued sends carry their captured runtime, directory, and session through asynchronous preparation. A runtime change cancels the send instead of re-resolving it against the new runtime. Outside VS Code the queue itself is server-owned (`packages/web/server/lib/message-queue/`): the UI hands the server the captured send configuration, resolved text, attachments, and attached context at queue time and the server delivers on idle; the composer only sends a queued message itself after taking it back from the server (`takeForSend`). See the `messageQueueStore.ts` section in `stores/DOCUMENTATION.md`.
6. A draft aimed at a worktree's root creates its session in the project's folder inside it (`resolveDraftStartDirectory`), and the composer's agent and model catalog is activated for that folder while the draft is open. The preview stays quiet; the send reports a fallback to the worktree root. After session creation, the directory returned by the server is authoritative over the requested draft directory. The server may canonicalize a worktree path, and the first prompt must use the same directory identity as the created session. A first send shows the message in the worktree root before that folder is resolved; when the session ends up elsewhere, `adoptSessionMove` carries the transcript there and the chat follows (see *A draft's first send*).
7. A directory stat can repair an open draft only on the same runtime visit, for the same draft and work draft, selected project, folder and active fallback. Project IDs can normalize while the project path stays the same. Leaving a target retires the probe even if the user returns. Only a confirmed missing directory permits fallback. Keep pinned and pending worktrees and unknown or offline results unchanged. Opening a draft persists its repair. Creation can follow that same automatic repair, but a manual choice at the same path supersedes it. Check ownership through creation before selecting the session. A create probe alone must never persist a fallback before creation succeeds. A first Send has already closed its draft, so it keeps its captured fallback and runtime visit. Completing that send must leave a newer draft's saved target and catalog alone.
8. A prompt send that fails **after** the request left the client is ambiguous, never a definite failure: the server may already be answering it. Transports tag those errors (`markAmbiguousTransportFailure` in `@/lib/relay/transport-error`): the relay tunnel tags every stream that dies with a request in flight, and the SDK boundary tags the plain `Transport` reason, which is a fetch that rejected or a body that died mid-read. `isAmbiguousSendFailure` reads the tag before falling back to status/text heuristics. `opencodeClient.sendMessage` resends a prompt only while the OpenChamber proxy proves OpenCode never received it (`lib/opencode/DOCUMENTATION.md`, *Transport and authoritative state*); an ambiguous failure is never resent, because a cancel from another client during the gap must stay a cancel. An ambiguous failure waits for the connection to return, refetches recent messages, and confirms the optimistic message in place instead of rolling it back — rolling it back lets the message queue re-send a prompt the engine is already running, producing two independent AI responses for one user message. While the app is in the background (`isAppInBackground` in `@/lib/appActivity`: the native shell's own state on Capacitor, page visibility elsewhere), confirmation pauses without spending its reconnect window or retry attempts, and a miss read while the app left is not an answer. It continues when the app returns, or on the web when `openchamber:system-resume` fires, then waits for stream reconnection within its bounded visible timeout before declaring failure. A full 30-record tail that omits the sent ID also checks `getSessionMessage`; when that confirms an older prompt, `optimisticSend` drops the rows still optimistic (`isUnechoedOptimistic`), keeps those the stream already echoed with their parts, and refreshes the tail rather than splicing the older prompt below newer replies. After a send that saw the background is confirmed and releases `prompts-in-flight`, one authoritative status read (`resyncDirectorySessionStatuses` over `readDirectoryStatusSnapshot`) settles a session that finished meanwhile in the directory store and the sidebar index alike; a status event that lands during the read wins over its answer. A runtime switch aborts in-flight confirmation reads and cancels the wait immediately without querying or mutating the next runtime.
9. `SessionLiveActivity` has three answers and `unknown` is never `idle`. `getSessionLiveActivity` reports `active` when any child store or the global session-status index holds a non-idle status. Idle requires an explicit idle event or a successful status snapshot in the session's owning directory. A loaded list, a parent repository containing the worktree session, or an omitted global active-index entry does not grant idle authority. Callers that gate a destructive action must refuse on `unknown`. Session moves ask through `readSessionsLiveActivity`, which settles `unknown` with one `session.active` read, because a folder nobody opened has no store and a folder that is gone never gets one; a failed read stays `unknown`.
10. File-restoring revert and unrevert cascade through known descendant sessions before mutating the parent. Revert uses the first descendant user message at or after the parent's target timestamp, including equal timestamps because message IDs do not define chronology. A descendant discovery or stage failure is logged and does not block its siblings or the parent. A failed restore check for any scheduled session blocks the whole cascade before staging. The parent runs last so its shared-directory file snapshot remains authoritative. A busy descendant is aborted before it is reverted, like the parent, so nothing keeps writing past the revert boundary. Redo clears the revert marker on every descendant, including markers the user set on a subagent independently of the parent undo. Conversation-only revert plans, stages and restores only the selected session: descendants keep their transcripts and independent markers, and a running descendant is not stopped.
11. Starting a session from an assistant answer carries the source session ID, rendered directory, and answer text into the action. It must not rediscover that context from the globally active child store or the OpenCode client's fallback directory: the visible session may belong to an existing worktree while the active provider directory points elsewhere. New isolated worktrees resolve their registered parent project from that captured directory, preferring recorded worktree metadata when available. The dialog offers creation only after the project root is confirmed as a Git repository, and the creation boundary repeats that check so stale or bypassed UI state cannot run Git commands against a non-repository directory; failures leave the dialog open and visible.
12. Slash commands use `session.command` so OpenCode expands their templates. Slash skills use the optimistic prompt path with native skill attachments, preserving any inline skill mentions and arguments. Slash lookup (`slash-invocation.ts`) prefers an exact command, then an exact skill, then a unique case-insensitive match across commands and skills using the registered spelling (with command precedence over a same-name skill). Two distinct registered spellings that differ only by case are refused as ambiguous and sent as plain text unchanged, as is unknown slash text; Goal Mode objective resolution (`resolveGoalObjective`) shares the same live resolver. The command name ends at the first space; a newline or tab right after the slash word keeps the text a plain prompt. Exact cached hits skip live discovery; any non-exact, ambiguous, or missing cached result reads both live catalogs before deciding so a stale or earlier failed skills load cannot shadow an exact match or hide a case conflict. A failed skills load fails the send. A case variant resolves only when the skills read was complete (`selectSkillsCatalogCompleteForDirectory`): `loadSkills()` also succeeds on a partial read (`openCodeSkillsUnavailable`), which may miss the exact-case skill, so after a partial read a variant is sent as plain text unchanged, like unknown slash text. Both routes carry files and admit attached context, including session knowledge, as synthetic messages before sending. A context part that brings its own id is admitted under it, the way a failed send's recovered hidden context is retried, and OpenCode answers an id the session already holds with that record. `optimisticSend` adds no shadow for a part the transcript already holds, and its rollback keeps a part whose shadow OpenCode echoed during the send, replaced or acknowledged in place (`isUnechoedOptimistic`), so a retry that fails again leaves those records in place.
13. A prompt's optimistic message appears before the session's project knowledge is written (`POST /api/session-knowledge/sync`, which puts it into the session's OpenCode instruction entries). `sendMessage` starts the write alongside the goal write and hands it to `routeMessage` as `knowledgeSync`; `optimisticSend` inserts the prompt at once and only the prompt request waits for it (`ready`). The command route awaits it before `session.command`; shell sends do not write it. The knowledge is never a message in the transcript, so a revert cannot cut it.

### Why backgrounded send confirmation waits for foreground return and not a wall-clock deadline

Mobile shells and browsers suspend a backgrounded WebView and cancel its in-flight prompt request before the server answers. A fixed wall-clock deadline and immediate refetches burn all three attempts while the WebView is suspended or before the foreground stream reconnects, rolling back an admitted prompt and restoring the draft with a send-failed toast. Pausing confirmation while hidden keeps the optimistic message and the unsettled `unconfirmedSends` record intact until the app returns, while keeping foreground aborts bounded to the same 3-second reconnect window and three retry attempts. A WKWebView's visibility state can lag behind the app in both directions, so on Capacitor `useNativeMobileLifecycle` records the native state and confirmation reads it instead of waiting for an event that may have passed before the request failed. iOS sends `resume` before the app is active, so `openchamber:system-resume` alone does not end the wait there. The event pipeline's retry backoff wakes on `openchamber:system-resume` as well as `visibilitychange`. A 6-second post-resume reconnect budget covers mobile LAN-to-Relay failover. When a full 30-record tail omits the sent ID and `getSessionMessage` confirms it, dropping the optimistic shadow and refreshing the tail prevents an older prompt from being stranded below newer assistant replies. Passing an `AbortSignal` tied to the captured runtime aborts hanging reads immediately on server switch so stale failures cannot touch the next runtime.

### Why conversation-only rewind uses a separate stage route

OpenCode 2.5.1 can restore a previous file rewind even when a new stage sends `files: false`. A conversation-only request plans only the selected session and never stages descendants; OpenCode cannot atomically publish across sessions, so descendant transcripts and independent markers stay untouched. Staging, moving (`/redo`) and clearing (Restore) a conversation-only marker all resolve the capability of the active server, paired machine or isolated space first; an unknown, pending or confirmed-unsupported answer stops before mutation. A server that predates `pendingCapabilities` (v2.11.0 and earlier) cannot report the capability, so the request goes to its dedicated route, which performs it or refuses it. The bundled server then checks the current marker inside the projection transaction. A staged file rewind returns `409` with code `openchamber:staged-file-revert`; the UI shows the specific remedy only for that response. Unexpected failures remain errors, and an unsupported route never falls back to file rewind.

The server records the mode in the revert marker. Redo and Restore read the current marker from the server. Redo moves a conversation boundary through the same dedicated route and Restore clears only that session's marker. Descendant transcripts stay untouched and independent descendant file rewinds stay staged, including when another window already restored the root. The server checks the expected boundary in its projection transaction, before updating it. Conversation-only stage, move and clear never call snapshots or reverted-folder endpoints. A stock OpenCode server refuses the route and the client never retries through ordinary rewind.

Examples of global-store updates performed in `session-actions.ts`:

- `createSession()` -> `upsertSession(session)`
- `updateSessionTitle()` -> shows the new title at once (`showSessionTitle`), renames, and takes the old title back when the rename fails; the "named by the user" mark follows the rename, built from the shown record, since a read or an echoed metadata write from before the rename would bring the old title back
- `shareSession()` / `unshareSession()` -> `upsertSession(result.data)`
- `archiveSession()` / `archiveSessions()` -> hide the rows at once (`hideSessionsUntilSettled`), wait for server confirmation, then upsert each archived session; a refused archive shows the rows again
- `unarchiveSession()` / `unarchiveSessions()` -> wait for server confirmation, then upsert each restored session. Restoring a top-level session brings its archived subsessions back with it. A subsession under an archived or unknown parent comes back only with that parent, and its id alone fails. A subsession archived on its own while its parent stays active restores alone and brings its own archived subsessions; `isRestorableOnItsOwn` (`session-restore-rule.ts`) is the one rule, shared with the Archive page and the chat header's session menu. `undo` still puts back exactly what an archive just moved, where it was: a rollback of a worktree removal that failed must not carry sessions out of a worktree whose folder is gone.
- `deleteSession()` / `deleteSessions()` -> hide the rows at once, wait for server confirmation or `404`, then remove the session and its persisted state; `deleteSessions` runs four deletes at a time and a refused one shows its row again. A delete the user asks for waits behind a 5-second Undo first, with the rows already hidden (`components/session/sidebar/DOCUMENTATION.md`). While any archive or delete is unconfirmed or waiting, the sidebar's session list is `aria-busy`: a reload before the server answers shows the session again
- `setSessionWorkState()` (Track / Done) -> writes the new work state into the shown record at once (`showSessionMetadata`) and takes it back when the server refuses it

### Why row actions show before the server answers and how they go back

Track, Done, rename, archive and delete waited for two to four requests in a row before the row changed; at a 40 ms round trip that was 100 to 200 ms per click and about a second for ten deletes. They now change the row at the click, as sends, pins and unread marks do, and every failure keeps its existing error toast.

Two mechanisms, both in `session-optimistic-edits.ts`. A title or metadata edit is written into the global record, like an unread mark (`session-unread.ts`): the field goes back to its last value from before this client's pending writes (a server value that landed between two of them included) only when every write of that field failed and the record still shows what this client wrote; a server event that replaced the field meanwhile is authoritative and stays, after a refused write and after a saved one alike. Overlapping writes of one field settle together, so a failed first write cannot undo a second one still in flight. Archive and delete only hide the rows, like pins' pending overlay (`useSessionPinnedStore`), in the sidebar collection (desktop and mobile) and the Archive page: moving a record to the archived list or out of the store would start folder cleanup, tray, widget and persistence subscribers that a refused request could not undo. The hide is released after the stores commit the confirmed removal, so a confirmed row never flickers back, and a refused one reappears as it was.

The metadata patch for Track / Done is built from the shown record, as `updateLinkedIssues` does, without reading the session first: the server merges the patch into its own fresh copy. Pin edits keep their read, because they replace a pin list whole (*Why metadata writes send operations and not whole stale records*). Archive and delete read the session first only when the client does not hold it; a held record already says whether a review or `/btw` link needs cleanup.
- `moveSessionToDirectory()` -> move the session between directory stores and update the global directory index
- `session.moved` (an agent's `session_move`, another client, or the echo of our own move) -> `adoptSessionMove()` does the same store move, routing registration and open-chat directory switch. A move the event already applied is kept when the request's response lands later, including when the server stored another spelling of the requested folder (a symlink resolved to its real path): an event that arrives while `moveSessionToDirectory` waits is recorded, the response then skips its own relocation, and the call resolves to the server-confirmed folder, which the worktree move uses for the attachment and refresh, and a tree move that rolls back uses as the folder it moves that member out of. When the response lands first, the session is placed at the requested spelling, and the later event moves it on to the folder the server stored, like any other `session.moved`. Without this the chat kept reading the source store while sends went to the destination, so a new prompt never appeared until the session was reopened. A chat pinned in the side panel (a subagent opened from the parent) is not the open chat; it reads the directory its session record names (`usePinnedSessionDirectory`), so it follows the move too instead of freezing at the move step. In a flushed batch the move runs after the stores publish, so the batch cannot write the session back into the source. The move also drops the session's transcript and status from every other store and moves any pending permission or form they held into the destination; their session lists keep it, because a parent repository lists its worktrees' sessions. OpenCode reports the move's own steps (the delivered move notice) in the source directory in that same flush, and the transcript recovery they ask for runs after the move. A recovery for a session the store removed, no longer lists, and the global list places in another directory goes to that directory's store instead: read in the source, it put the transcript back into the store the session left, and the gap stayed in the one the chat reads.

### Blocking-request (form/permission) reply routing

A form reply resumes the turn, so `replyToForm` first puts the session on its composer's selection through `applySendSelection`, the guarded entry the sends use (#6053). The form's record is read from the reply's directory store first, then from every initialized store and the global cache, so a record held elsewhere is still classified (#6555). A root session open in the main chat uses the app-wide composer, and an open review session does too: the codebase treats review sessions as independent conversations even when an older record still carries `parentID` (`chatPromptReadOnly`). The composer's model goes with the reply only when it is the session's unsent pick, comes with an unsent agent pick, or is Auto, as for a send (#7456). Any other session uses only what is held for it: its own unsent model and agent picks and its saved effort still apply, so a pinned chat or a `/btw` fork keeps its own selection, and a child session keeps what a workflow bound it to whichever chat shows it, because the app-wide config can still hold the previous chat's selection when the child was just opened. Only a record marking a non-review child diverts from the composer; an extension's prompt to an open session (`captureGuestPromptSelection` in `lib/guests/start-session.ts`) classifies the same way. When no store holds the record, the reply reads it from the server first (`session.get`) and classifies it exactly like a store record, so a subagent whose record has not loaded yet still keeps its own agent and model, and that record's server-confirmed `directory` addresses the answer. A failed read, or a runtime change during it, sends nothing, switches nothing, and leaves the form pending for a retry (#6555). A location-scoped form has no session to switch. A failed switch or an unavailable agent leaves the answer unsent and the form pending. Auto reaches the session as the sentinel, and the server routes the reply itself (`packages/web/server/lib/routing/DOCUMENTATION.md`). The reply captures the runtime instance before its first wait and rechecks it after the switches, so a switch away, even with a return, stops the answer; a late result from an old runtime touches no local form.

`replyToForm`, `cancelForm`, `respondToPermission`, and `dismissPermission` route the reply through `resolveBlockingRequestTarget`. The directory chosen decides which OpenCode instance resolves the pending request, so it must be the **session record's own server-confirmed directory** (ownership), never the containing child-store key (containment): a project store legitimately holds its worktree sessions, and a reply addressed to the parent instance makes the server answer `FormNotFoundError` while the form stays pending in the worktree instance — the session is then stuck on the running form tool with no recovery. The containment guess from `resolveDirectoryForBlockingRequest` only finds the record. When no store and no global cache holds it, the record is read from the server before anything is sent, and a failed read, or a runtime change during it, sends nothing and keeps the request pending for a retry: a guessed parent's not-found must never dismiss a valid worktree request (#6555). A location-scoped form has no record and keeps its directory; a permission reply with an explicit directory from the raising event uses it as is. When no directory store holds the request or its session and the UI has no directory for it, the guess is the directory of the blocking-request index entry, before the open folder; the record check above still applies. A form reply or cancel that succeeds settles the form in that index. So does a refusal tagged `FormNotFoundError` or `FormAlreadySettledError`, and `PermissionNotFoundError` for a permission (`isRequestSettledError`); a missing location, a transport error or a 404 without one of these tags settles nothing, since it does not show that the request ended. When a form reply/cancel comes back not-found or already settled, the stale request is removed locally and a `settled-running-tool` tail materialization is enqueued so the trailing tool part converges to the server's actual state instead of leaving the UI on "asking question" forever. A permission reply/reject that comes back not-found only removes the request locally.

`respondToPermission` passes a rejection note as the existing OpenCode `message`, trimmed at the edges. Blank feedback and approvals omit it. OpenCode stops the step on a plain denial; a denial with feedback still blocks the tool and gives the feedback to the agent.

A reply or cancel made while the connection is down is refused by `waitForConnectionOrThrow` before any request leaves, with a `ConnectionLostError` (`connection-lost-error.ts`) that keeps the last disconnect reason and whether the page ever connected. The form surfaces turn it into a translated "nothing was sent" toast through `connectionLostMessage` (`form-request-error.ts`), never "could not submit", and keep the answer so the same click retries; there is no automatic retry and the reconnect grace is the same as for sends. The error's English `message` stays for callers that show it as is (the composer, `/btw`).

A direct composer send (not a queued one, not a queue row's own Send) cancels the open forms of the session and its native subagent subtree that hold a turn through `dismissOpenFormsForSession`. Metadata-linked background children (`ownWork` operator children and `workflow-agent` sessions) and their descendants are excluded from send-time dismissal for both forms and permissions, while the dock still collects the full subtree so their prompts stay visible and actionable. A form holds its turn unless its `metadata.tool` link points at a tool part that completed or failed (`formTurnHold` in `recoverable-questions.ts`): a plugin that asks a deferred question posts its question and its tool call returns at once, so cancelling it would throw away a question nobody waits behind. Such a form stays open and answerable, the send is not queued for it, and the composer's phase ignores it (`useSessionActivity`), so a running turn keeps Stop and Queue. When the linked part is not in the store (its message lies before the loaded window), `useSessionActivity` reads that one message (`getSessionMessage`) as soon as it sees the form, and records a completed or failed answer in `releasedForms`, so the composer's phase is right before the first send; until the answer arrives the form keeps the composer idle. A failed read is tried again when the session's forms are refreshed (a reconnect or materialization resync), not in a loop. A send reads too when no answer is recorded, and shares a read already in flight on the same runtime instance; a read started before a runtime switch is never shared, even after switching back. A failed read or a missing part records nothing, and the send cancels the form as before. A form can sit in more than one directory store; the send decides once per session and form id over every copy, after its reads, and ended-call evidence from any copy (its store part or a recorded read) keeps the form open. A same-id form of another session is a different form, decided, removed and cancelled on its own. A runtime switch during a read stops the send's dismissal: nothing is removed or cancelled. That check covers the reads, not the cancel request itself, which resolves its target after the removal like any other `cancelForm` call. The cancelled forms are removed from the store before the cancel request so the card disappears at once. A not-found or already-settled answer keeps them removed. Any other failure puts each form back into the store and session it came from: the agent is still waiting, and no event will return it. The mounted chat's form-only recovery would refetch the open session's own form, but a subagent's form shown in the parent chat has no other path back. Open permissions follow the same rule through `dismissOpenPermissionsForSession`, which rejects them: a not-found answer keeps them removed, any other failure puts each one back. Permissions have no in-chat recovery at all, so without the restore even the open session's own prompt stays hidden until a reconnect. A restored card can belong to a request the server already settled (its response was lost, or another client answered it); any reply from the card then comes back not-found, and `respondToPermission` removes it. The same cleanup applies to its other callers, VS Code auto-accept and the desktop tray's approve action.

The open session's own waiting question is the exception: OpenCode's question tool waiting inside its call (`isWaitingQuestionCall`: a `metadata.kind: "question"` form linked to a pending or running `question` tool part) gives way to the message and is not dismissed (#5391). When the part is not in the store, the send's server read decides: a read that shows a waiting `question` call counts like the store's part. `dismissOpenFormsForSession` with `deferQuestions` leaves it in the store and returns it in `deferred`. The composer sends the message directly, also when a subagent's request was dismissed in the same send (queued, it would wait forever behind the question that holds the turn), and only after the send resolved, when OpenCode has admitted it to the inbox as a steer, `deferQuestionsAfterSend` cancels the form with `DEFERRED_QUESTION_NOTE` as the cancel's `message`. It does so only when the send went out as a plain prompt to the question's own session: `sendMessage` reports the route it took (`prompt`, `command`, `shell`) and the session it went to through its `onSent` option. A send on the command route keeps the question pending with no cancel, as for a queued send: `/goal pause` admits no user message, and a subagent command admits one to the child, so the note would be false; a configured command's prompt does reach this session, but the route does not tell these apart, so that prompt waits behind the question until the user answers (`main` cancelled the question and queued the command). Local prompt commands such as `/summary` never reach the dismissal: they send a real prompt, which waits in the inbox behind the open question until it is answered. That is a known limit; deferring for them would need their own route check. The question tool hands that text to the model as the call's failure and the step goes on, so the model reads the note and the message in the same request. Cancelled first, the model could start its next step before the message reached the inbox. A failed send cancels nothing. A failed cancel leaves the form pending: the message then waits in the inbox behind the question, which is answered the normal way. A not-found answer, or OpenCode's `FormAlreadySettledError` (decided by its tag, not by any 409), means the question settled meanwhile, for example answered on another page during the send: the form is removed and recovery reconciles it. A subagent's question, a form with no question call behind it (web-search consent, an MCP elicitation, a plugin form) and every form a shell-mode send meets keep the plain cancel: the subagent never sees the message, the others never show the note to a model, and a shell command is no message. When the same send also denies a permission or cancels another form, it is queued as before and the question stays open, because a queued message is not in the inbox and the note would tell the model something false.

A lost question can be answered through a new paid turn in the asking session. `recoverable-questions.ts` captures only observed session-owned question forms with a tool link. Recovery requires that linked call's exact interruption error or a local interrupted-turn mark. A recorded interrupted or failed turn also grants that mark to stale active tools finalized by materialization under an already completed assistant message; the server's completed message stays unchanged. Explicit replies and local dismissals veto recovery; shutdown, still-running calls and unknown evidence do not qualify. Later authoritative tool transitions supersede local marks. An error typed `unknown`, the wrapper OpenCode puts on an error it did not classify, falls through to the wording checks like an untyped one. Interrupts reach the classifier in more than one shape: `Tool execution interrupted` on its own, `Tool execution interrupted: question` with the tool's name, and a settled subagent call with the session appended as ` (sessionID: …)`; the `Tool execution interrupted` wording is matched as a prefix, so it covers the bare and named forms, and `All fibers interrupted without error` as a whole. Each reads as turn death and is offered. A dismissal is not one of those shapes: the real one arrives as `The user dismissed this question`, typed `aborted` or `unknown`. Typed `aborted` it classifies as `unresolved`; typed `unknown` it stays `dismissed`, final, so a dismissal seen from another client is never turned into a recoverable question by a later interrupt transition on the same call. `dismissed` is also what any other typed error (a type other than `aborted` or `unknown`) classifies as. The two outcomes are not interchangeable in `recordDisposition`: `dismissed` is final and no later transition replaces it, while `unresolved` is not final, so a later `message.tool.transition` on the same call can replace it.

A form id does not name a question by itself, since another session or directory can reuse it: the captured question, its tombstone and its submit lock are keyed by session and form id, so one session's question does not hide or close another's. The key is the session and not the directory or the runtime because the store is cleared on a runtime switch (`apps/runtimeEndpointReset.ts`), so it holds one runtime's questions, and every reader selects by session id; the directory rides on the entry for the reply and is no part of its identity. The disposition stays keyed by tool call (message and tool id), so forms whose metadata names the same tool call share it, whether they sit in different sessions or in the same one. No ordinary producer of such metadata is known.

A question deferred on send keeps a card too: its linked call failed with exactly `DEFERRED_QUESTION_NOTE` (`classifyQuestionToolError` returns `deferred`, evidence `deferred-on-send`). The deferral removes the form without the local dismissal mark, so the card shows on the sending page and on every connected page that saw the form, once the call's failure arrives. Its notice says the user sent a message first and that Submit sends the answer as a new message. That message opens with `DEFERRED_ANSWER_LEAD_IN` and carries `metadata.openchamber.deferredAnswer: { formID }`; a page that sees a user message of the question's session with that marker closes its card. The live `message.updated` event closes it for good. A page that missed the event closes it for good as soon as a history or inbox read loads the marked message: `SyncProvider` watches every directory store's messages and `noteDeferredAnswersLoaded` records the answered outcome, reading only sessions with an open captured question. The close is a tombstone, so the card stays closed after the marked message leaves the loaded window, and its Submit sends nothing. Settlement is scoped to the question's session: a reply event, a local reply or dismissal, or a marker that names the same form id in another session leaves the card open. The marker closes cards after the fact and locks nothing: two pages that submit before either sees the other's message both send. Dismissing a deferred card, from the dock or the card in the chat, closes it and drops its draft on this page and sends nothing to the agent: no reply, no cancel, no message. The note tells it an answer may come and to say so and stop when it cannot go on without one, so a dismissal leaves it there. Any text other than the exact note still classifies as dismissed, so a changed wording on either side shows no card.

Recovery is memory-only and retains the last 100 captured questions together with their outcomes and tool dispositions. Closed questions remain tombstoned within that window; eviction forgets the question and its auxiliary records together. Session deletion clears its entries and runtime switching clears everything. A reload starts empty, so a deferred card does not survive one. These cards do not hold directories, protect caches or count as blocking requests, and show no badge or notification. Both form surfaces warn about the new paid turn, or on a deferred card about the earlier message, use the normal send path with a per-request lock, and retain drafts after rejected sends. Recovered answers explicitly disable Goal Mode for their turn and leave the main composer's armed goal untouched.

### Why a send leaves ownWork and workflow-agent prompts open

`ownWork` operator children and `workflow-agent` sessions are independent top-level sessions in OpenCode whose `parentID` is synthesized on the client from `metadata.openchamber.parentID` for sidebar nesting and dock visibility. Dismissing every descendant in `computeSubtreeIds` rejected a waiting worker's permission whenever the user sent or steered a message in the parent session, interrupting the worker and diverting an idle parent send into the queue (#8474). Stopping send-time dismissal traversal at `isOperatorChildSession` and `isWorkflowAgentSession` keeps those workers and their own subagents running and actionable in the dock, while preserving parent-owned and native subagent dismissal.

### Why a send reads an unloaded tool call and not only the store

A form's tool part can lie before the loaded window, so the store alone cannot tell an ended deferred-question call from a running question. Taking a missing part as ended would leave a running question open and the send would wait behind it; taking it as running cancels the deferred question this rule keeps. One message read answers it from the server. The answer goes to `releasedForms` (memory-only, cleared on runtime switch), not into the message store, which would then hold parts of a message outside its window. An entry is keyed by session, form id and tool link, since a form id can be reused once the old form is gone. A tool call that ended never runs again, so an entry needs no revoking while its form is open; it goes when the form settles, or at the next recorded read once the form is no longer open in any store. A read that finishes after its form closed records nothing. Open forms bound the set, so there is no count cap that could drop an open form's answer.

### Why a send defers the open question and does not hold it

Holding, a steer with no cancel, keeps the question a real form but leaves the agent and the message waiting until the user answers, because OpenCode promotes a steer only at a step boundary and the waiting call holds the step. Deferring lets the message reach the agent at once. Its cost is that the agent runs without the answer, so the note forbids choosing an answer, acting on what the question was meant to decide and asking again now. A failed cancel falls back to holding, which loses nothing.

### Why a deferred card is decided from the call's error text

A local mark would show the card only on the page that sent. The call's failure reaches every connected page, and its exact text is the one thing that tells a deferral from a dismissal with a message, which the question tool reports the same way.

### Why recovery needs a linked tool outcome

A missing form can have been answered on another client. Recovery therefore requires request-specific turn-death evidence; missing forms, idle status and disconnects alone cannot re-ask a question.

### Restore (unarchive) contract

An explicitly user-initiated composer send restores an archived top-level
session after OpenCode accepts the prompt or command. Queueing from the
composer is the same intent: the session is restored once the queue accepts
the message, so delivery itself never restores anything and the server queue
has no archive logic. A prompt an agent or the CLI sends through
`session.send` is the same intent, and the server restores the session there
once OpenCode accepts it (`restoreAfterSend` in
`packages/web/server/lib/openchamber-sessions/routes.js`), with its archived
subsessions. Opening the archive, typing, shell commands, scheduled
tasks and automated continuations do not restore it. The send captures the
session's archive timestamp and runtime; a newer archive, manual restore or
runtime switch supersedes that intent. Restoration uses the existing tree
action, so archived subsessions come back with the session, and reports
failure separately from the accepted message, so a restore failure cannot
cause a duplicate send.

OpenCode holds archive state since 2.1: archive and restore go through
OpenChamber's batch routes (`session-archive-batch.ts`), which set it on
OpenCode's record, and OpenCode announces `session.archived` /
`session.unarchived` to every client, so a session archived in the TUI moves
here too, and since 2.2 that works for a session whose directory was deleted.
The server folds the archive file an older OpenChamber wrote onto the records
it serves until its entries move to OpenCode, and announces the change as
`openchamber:session-archived` when one leaves. Restore clears
`time.archived`; every reader classifies archive state by its truthiness.
The directory stores and the global sessions store apply `session.patched`
through one function (`applySessionPatch` in `event-reducer.ts`), so a restore
event clears the stamp on the records each store already holds. It does not
re-add a row a store dropped: a directory store removes a session when it is
archived and ignores patches for sessions it does not hold.

OpenCode's `archived` list filter cannot see the sessions only that file
marks, so the global sessions store loads every session of a scope and splits
active from archived client-side (`splitGlobalSessionsByArchived`). A restored
session re-enters its live directory store through the event; until then it
remains fully visible through the global store (sidebar, switcher) and
addressable by ID (message loading).

The full-app collection retains active records whose directory is absent from
the current topology. Display grouping first resolves exact configured
project/worktree ownership. If that fails, authoritative OpenCode project
metadata may resolve the record only when its canonical worktree maps to a
configured project root. The fallback never replaces the session's real
directory for requests. An unresolved record has no guaranteed project group.
VS Code keeps exact workspace-directory scope without this fallback. Mobile
uses the same resolver as the full-app sidebar.

Archive and delete actions capture the active runtime key when they start and
recheck it before every store reconciliation, so a response
produced by the previous runtime is rejected instead of mutating the current
runtime's live or global session state. Restore follows the same guard: a
stale completion returns `false` without touching any store. A guarded batch
stops at the first observed runtime change: sessions the server already
confirmed remain archived, restored, or deleted and stay in
`archivedIds`/`restoredIds`/`deletedIds`, while every ID not confirmed on the
captured runtime is returned in `failedIds` so existing partial-failure
feedback stays truthful.
Callers whose confirmation can span a runtime switch may pass an
`expectedRuntimeKey` captured earlier; ordinary callers are guarded by default.

`unarchiveSession` clears the archive timestamp in the session's existing directory. When that directory is missing, the session then brings back the archived worktree that holds it, or moves to its project root (`lib/worktrees/relocateRestoredSession.ts`). Server failure keeps the session archived locally; confirmation updates the global cache and reads fresh live status for an existing child store. A failed status read does not undo a confirmed restore or claim the session is idle. If the runtime switches after confirmation, the status read cannot write into the new runtime, but the confirmed restore still returns success on the captured runtime. `unarchiveSessions` preserves partial results and stops committing when its captured runtime changes.

### Deletion runtime guard

Deletion needs this guard more than archiving does. Session IDs are not unique
across runtimes, and a committed deletion does more than hide a row: it evicts
the session from every live store, removes it from the global cache, clears the
current-session pointer, and calls `cleanupPersistedSessionState`, which erases
that session's queued messages, todos, folder membership, inline-comment drafts,
chat draft, and pins. Committing a stale deletion can therefore destroy user
state belonging to an unrelated session on the new runtime.

`cleanupPersistedSessionState` already refuses an identity whose runtime is no
longer active, so `finalizeConfirmedSessionDeletion` must forward the **captured**
runtime key. Passing the live key would make that check compare a value with
itself and always pass. The in-memory live, global, and UI stores it mutates are
not runtime-scoped, so the calling action must reject a stale runtime before
committing rather than relying on that helper alone.

A `404` still means "already deleted" and commits cleanup, but only while the
captured runtime is active. After a runtime change the `404` describes either
the previous runtime or one this session never belonged to, so the action
reports failure instead of committing. The deletion already accepted by the
server stays deleted there; its persisted state is left as harmless stale
metadata and the next authoritative load reconciles it.

### Missing worktree directories

Existing sessions keep their directory when a worktree disappears. Session activation makes no directory-availability probe, and terminal failures and archive restoration never move sessions. Manual movement still goes through `moveSessionToDirectory`; for a session outside any worktree the composer's row and Move session… are that manual way. Worktree deletion still archives its sessions before removing the worktree. Missing-worktree groups stay visible with a warning so users can choose either action.

After a restore succeeds while its captured runtime is still current, the
action promotes the session through the ordering-only restore entry point. That
rank is ephemeral and resets with runtime ordering. It does not alter server
timestamps, synthesize activity, or change live status. Recent keeps its
existing active/48-hour membership rule.

## The golden rule

### Managed chat directories

Ordinary user-created drafts default to the OpenChamber-managed Chat target. The first submit creates one isolated directory under the server-resolved managed chats root (`OPENCHAMBER_CHATS_DIR`, default `~/.config/openchamber/chats`) as `YYYY-MM-DD/session-<id>` before creating the OpenCode session. That root acts as a system project owner for sidebar membership and Notes, Todo, Plans, pinned knowledge, and project memory, but it is never persisted or rendered as a user project and exposes no Git/worktree controls. Project and worktree actions remain explicit targets. Archiving retains a chat directory so restore remains lossless. Confirmed deletion accepts only descendants of the configured root or the actual server home's legacy chats root. It rejects both shared roots themselves, dot segments, lookalike paths elsewhere, and a runtime switch during root resolution. It also removes a directory only once no other known session still resolves to it: forks, side threads, and subagents share the directory of the chat that created them, and OpenCode fails every prompt in a session whose directory is gone. The deleted session's own subtree does not count, because the server cascade-deletes it, and an unloaded global cache keeps the directory because it cannot prove it is unused. It never removes project directories.

The home API also supplies filesystem-confirmed `canonicalChatsRoot` and
`canonicalLegacyChatsRoot` aliases. Membership and cleanup compare each alias
exactly, protecting the shared roots themselves. Helpers still return the original
configured/legacy root as the identity for folders and scopes. Older servers
without these fields retain exact matching against their original roots; the UI
never guesses filesystem case sensitivity from the client's operating system.

A machine's chats classify by the roots that machine reports in its mark (`chatsRoots`, keyed under `/nodes/<id>/`), never by the shape of the path: a chats-shaped folder a machine did not report stays a project folder. Those sessions join this window's Chats list with the machine's mark on the row. Creating and deleting chat directories stays with this computer's roots; a machine chat's directory is never deleted from here.

The UI never guesses the chats root from the home either. `getChatsRoot` is
null until the home API answers, and `useChatsRoot` re-renders its readers
(the sidebar's chats group, a chat draft's effective directory, the project
context owner) once it does. With `OPENCHAMBER_DATA_DIR` the root is outside the
home and the home's legacy folder does not exist, so a guessed root failed to
initialize and the chats group said "Could not initialize workspace."

Typing the first character in a managed Chat draft starts one directory preparation for that visit to No project. Switching to a project and back keeps the draft ID but ends the visit, even if a store observer makes both changes synchronously. A returning draft starts its own preparation. The earlier result cannot overwrite or consume that folder. Concurrent callers on the same visit can share preparation, but only one can take the exact prepared folder.

First Send captures that visit and the runtime at submission, before waiting for the editor, attachments, mentions or prompt expansion. A returning visit can submit while the old visit is still preparing. The store checks the original visit when it takes over, then guards the exact folder through session selection. Once selected, the pending session owns delivery. Moving away at that point does not cancel the submitted prompt. A write already started on the old visit can finish, but its result cannot replace the returning draft's files or start another write.

The store rechecks the submitted input together with the Chat visit through the last selection guard. It acknowledges acceptance to the composer only after the pending session is selected. Until then the composer retains its editable originals and any prepared upload result belongs to that attempt. Selection consumes the captured input and starts unconfirmed-send tracking.

Materialization checks ownership before resolving the target and again when taking the folder. Taking it retires this page's prepared-folder recovery record before publishing the empty slot. Before dispatch, cleanup can remove only the operation's own private folder. Reusing the path revokes pending removal, and retries check for live drafts and sessions again before sending. A new preparation on the same draft invalidates a pending handoff. First Send guards its Chat folder up to the pending-session transition, then keeps its own pending-session and unconfirmed-send lifecycle.

Draft materialization and a store create matching the open draft's directory own that draft, including active projects and pinned worktrees that need no directory stat. A workflow request for that same directory can therefore be cancelled before its follow-on prompt. A different explicit directory or a command started with no draft keeps its existing navigation contract. After session registration, the guarded handoff waits for admission, publishes the submitted transition when applicable and checks the owner again before closing the draft and selecting its session together. An observer can open a replacement during any of these steps.

### A draft's first send

First Send guards the captured draft and worktree request through directory resolution and session admission. A replacement or a denied admission stops the send before creation. Once the pending session owns the prompt, switching away leaves delivery with that session and keeps the new selection.

For an admitted draft, `sendMessage` mints the session id (`descendingId("ses")`: OpenCode mints session ids counting down with time, so the client's lists where the server's would, and `session.create` accepts the id), opens an empty transcript for it (`initializeSessionTranscript`), saves its selection, selects it with the `submitted-draft` transition (which closes the draft), and publishes a `pendingDraftSends` entry for it. The prompt then goes through the same `routeMessage` and `optimisticSend` as any other send: the user message is inserted at once, without marking the session busy (no agent works yet, so no working status shows next to "Creating session…"), and the request waits on `ready`, which is the session's creation (`createSession` with the minted id and `navigation: "preserve"`, so the response does not re-navigate), the post-creation bookkeeping, the busy mark, the armed goal and the knowledge write. Whether the server has the session is answered by the create response alone; a different returned ID does not establish ownership. After dispatch, a stale or uncertain result cannot authorize deleting a session or its folder. A send that fails once the session exists (a goal or knowledge write, a command lookup, a lost connection before the insert) leaves the session in place, idle again, with its text back in its composer. The waits that decide where the session is shown (a worktree still being made, a chat folder being prepared) happen before the switch, with the draft still open and its own status line; the waits that only delay creation (a worktree's setup commands, the start folder inside a worktree, the missing-directory probe) run while the message is on screen, and a session that ends up in another directory than the one it was shown in has its transcript carried there by `adoptSessionMove`.

The entry says what the composer shows: `sessionCreated` false is the "Creating session…" line (shown once the wait has held 300 ms, so a fast server never flashes it); while the entry exists, Send is disabled and Enter does nothing, so a second message cannot reach OpenCode before the first prompt. The response style rides in the same knowledge sync that `ready` covers, so the first prompt reads it from the session's instructions and the message still appears without waiting for that read. The sidebar lists the session once the server has it, as before #5783; the early busy mark that listed it at once is gone. The entry goes when the request that starts the turn leaves the client (`beforeSend` from `opencodeClient.sendMessage` and `sendCommand` right before their last request, after the context parts ahead of it; before `shellSession`), never when it resolves: a prompt request can resolve only after the directory's services started, long after the agent began answering. A shell command therefore does not hold the composer for its lifetime.

`firstSends` blocks a second `sendMessage` for the same draft while its Chat visit or project target is current. Selection replaces that temporary owner with a permanent claim for the submitted draft ID. A failed creation releases its own claim. `SendMessageOptions.progress` reports the minted session id, the prompt's message id (`optimisticSend`'s insert) and the moment the request that starts the turn leaves (the same `beforeSend` point, on every route and for existing sessions too), so a composer whose page dies mid-send can tell after a restart what may have reached the server (composer documentation, *Why an unconfirmed send is its own record and not the draft left in place*).

`SendMessageOptions.messageIds` fixes the prompt's message id and its context ids for a caller that may send the same message more than once: `context(index)` names the caller's context part at that index unless the part carries its own id (`part.id ?? messageIds.context(index)`), which a synthetic part captured with a queued row does and keeps on every attempt; `sendMessage` applies it before it adds a Lead-return note of its own, so the index counts only the caller's parts, and the note takes the next index, so a retry that adds it again admits nothing new, and `skillInstruction(names)` names an instruction for skills OpenCode does not know or no longer has, by its missing names. OpenCode answers a second admission of an id with the first one, so a repeat under the same ids admits nothing new, except after OpenCode deleted a prompt it admitted and then cancelled: a repeat then admits it again, as a fresh copy would. `SendMessageOptions.slashRoute` makes a `/name` go as the command, skill or plain prompt the caller resolved earlier with `resolveSlashRoute` (`slash-route.ts`, which maps `resolveSlashInvocationForDirectory` to a route carrying the registered name; `routeMessage` runs it itself otherwise), so a claimed `/Deploy` goes out as the registered `deploy` on every attempt. The VS Code queue's auto-send is the caller of both (`stores/DOCUMENTATION.md`); every other send mints fresh ids in `optimisticSend` and resolves the route at send time. `SendProgress.requestLeaving` may return a promise, and the request waits for it, so the queue's auto-send records that its request is leaving before it does, and a failure to record it stops the request.

A rejected `ready` is a definite failure, not an ambiguous one: `optimisticSend` rolls the message back without a confirmation read. The store then reopens the same draft object (same `draftId` and `workDraftId`, so the composer's draft key is unchanged and the sent text returns there), clears the pointer a cold launch would restore, removes a chat's directory, and rejects with `DraftSendError`, which names the session, its directory and whether the server created it. The composer restores the text under the identity the error names: the created session's when it exists, the draft's otherwise, with the text typed meanwhile kept above it. A user who moved to another session or draft meanwhile is left where they are; the created session simply is in the sidebar, and a draft that failed to create stays listed.

### Why the session is selected before the server creates it and not shown from inside the draft

The transcript, its scroll, its optimistic shadow and every status index are keyed by session id and directory. Showing the message inside the still-open draft would need a second message system that is re-keyed when the response arrives, and that is what a 450-line attempt grew into. Minting the id on the client makes every record valid from the first frame; the create response finds the transcript, the record and the selection already in place, and nothing is re-keyed. The sidebar lists the session when the server has it, as before.

The global sessions store persists and hydrates one bounded, runtime-scoped startup snapshot containing only active managed chat sessions. Every global session surface, including the main sidebar and Electron Mini Chat switcher, sees that stale snapshot while the global list is unresolved or failed; the first authoritative global snapshot replaces it. Full and directory-scoped global loads resolve the active server's chats roots before fetching or classifying sessions. The store enters loading before resolving roots and hydrates its saved snapshot once roots are available, preserving any newer mutations. Root lookup failure preserves the snapshot for a later retry; a failed global request retains the hydrated sessions. Old runtime completions cannot hydrate or fetch for the destination runtime. Persistence waits for root authority; before hydration it overlays explicit mutations onto the saved seed rather than replacing it with a partial list, and the first page of a still-paginating full load is merged into the visible lists (status stays `loading`) without ever being persisted as that snapshot. Hydration happens once per runtime, so a later global load cannot undo an earlier directory refresh. Runtime reset to idle must hydrate rather than erase the destination runtime's snapshot; authoritative empty, archive, and delete updates do persist the resulting empty or reduced list.

VS Code uses managed Chats only when the host's workspace folder list is empty.
Regular drafts then ignore the last project directory, and the global session
store, sidebar and switcher admit Chats. Windows with folders retain workspace
drafts and exclude Chats from snapshots and live upserts. VS Code does not read
or write the managed Chats startup cache; reopening uses the OpenCode session list.

### Remembering the last draft target

`session-ui-store.ts` persists the side of the composer's target selector the user last worked on under `oc.chatInput.lastDraftTarget`, so a plain new session reopens there instead of always landing on Chat. The record holds a project id, a directory, and `target`, which is `"chat"`, `"project"`, or `null`.

`null` is what a record written before `target` existed reads as, and it leaves the Chat default in place rather than guessing a side from the directory. A recorded project that no longer exists falls back to Chat the same way. Only a picker choice writes `"chat"` or `"project"`.

A session's own directory is not a target choice. "New session in the current directory" forwards the current session's directory even when that session is a managed chat, and a chat scratch directory names no project, so those overrides resolve to a chat draft. Treating one as an explicit project target is how a plus pressed inside a chat opened a project draft.

A live directory that names no registered project is not a target choice either: an implicit, user-initiated open stays on the managed Chat target for that draft and leaves the recorded project target untouched. Delayed stale-directory recovery repairs only project drafts, so it cannot replace that Chat target or its remembered project target.

When creating a draft in `handleDirectoryEvent`, **only clone the state fields the event will mutate**. Never spread all fields eagerly.

```typescript
// WRONG — clones everything, breaks referential equality for all subscribers
const draft = {
  ...current,
  session: [...current.session],
  message: { ...current.message },
  part: { ...current.part },
  permission: { ...current.permission },
  // ...
}

// RIGHT — only clone what this event type touches
const draft = { ...current }
switch (event.type) {
  case "message.part.delta":
    draft.part = { ...current.part }
    break
}
```

## Why this matters

Zustand skips re-renders when a selector returns the same reference (`Object.is`). If you spread `session: [...current.session]` but the event only modifies `part`, the `session` array gets a new reference. Every component using `useSessions()` re-renders for nothing.

During streaming, `message.part.delta` fires ~60 times/sec. Eagerly cloning all fields caused every subscriber in the entire app to re-render 60/sec — a 10x overhead. Targeted cloning reduced MessageList renders from ~1972 to ~296 per session.

## Event → field mapping

Queue recovery is independent of the directory-bootstrap debounce. The sync
provider subscribes to `message-queue-sync.ts` (and to `auto-review-sync.ts`,
which follows the same triggers for auto-review runs) for control-stream updates and
requests a queue refresh on every main-stream connection or transport switch,
including the first connection. The queue store coalesces these requests with
bootstrap and owns snapshot ordering and legacy-upload lifetime.

Chat folders follow the same shape through `session-folders-sync.ts`: the
provider subscribes for the runtime it mounted with, a
`session-folders-changed` control event with a newer revision reads the
server's folders again, and every control-stream connection reads them and
sends the changes still queued. A window that comes back does the same, at most
once in 2 seconds: `visibilitychange` to visible, `focus`, `pageshow` and
`openchamber:system-resume`, because its stream may be dead without it knowing
and the heartbeat timer that would notice is throttled while hidden. `online`
ignores that limit, since a read made just before it failed and has no timer
behind it. A hidden window reads when it becomes visible.
`useSessionFoldersStore` owns the revision ordering, the queue, the retry of a
failed read and the first contact with a server.

Keep this in sync with `handleDirectoryEvent` in `sync-context.tsx`:

| Event type | Fields to clone |
|---|---|
| `session.created/patched/deleted` | `session`, `sessionEventRevision`, `sessionDeletedRevision`; an archive patch or a delete clears the session's caches, and the reducer copies the `message`, `part`, `session_status`, `permission` and `form` maps it deletes from. A usage patch arrives after every agent step, so cloning those maps up front handed their subscribers new maps that held nothing new |
| `session.status/idle/error` | `session_status` |
| `message.updated` | `message` |
| `message.patched` | `message` |
| `message.removed` | `message`, `part` |
| `message.part.updated/delta`, `message.tool.transition`, `message.parts.replaced` | `part` |
| `vcs.branch.updated` | (none — mutates `draft.vcs` directly) |
| `permission.asked/replied` | `permission` |
| `form.created/settled` | `form` |
| `openchamber.notification` | (none — side effects only) |
| `openchamber.page-waiting/settled`, `openchamber.session-assist`, `openchamber.workflow-run`, `openchamber.workflow-run-removed` | (none: dropped here; `applyControlStreamOnlyEvent` applies the control stream's copy) |

These are `SyncEvent`s from `packages/ui/src/lib/opencode/events.ts`, not OpenCode wire events: the event pipeline translates every OpenCode 2.x wire event (`session.text.delta`, `session.tool.called`, `session.step.ended`, ...) into this vocabulary before coalescing. Wire-level knowledge lives only in that translator; the reducer applies patches and tool-state transitions against the store.

### Directory-less session events

The global stream can omit a directory for a session-addressed event. OpenCode 2.1.4 can send `permission.asked` without a location. A permission or form event without a directory goes to the directory the global session list records for its session, when that store exists: the chat reads a session's requests from that store, and holding the session proves nothing, since a store the session moved out of gets a copy back when that directory is read again later (a stream reconnect, opening it) and that read points the index at it. Other events resolve through the session routing index first. If the index is briefly stale during a session transition, route only when the event session matches the active session and that directory store exists; otherwise leave it un-routed rather than updating another directory.

## Adding a new event type

1. Add the case to the event reducer (`event-reducer.ts`)
2. Add a corresponding case to the switch in `handleDirectoryEvent` (`sync-context.tsx`) that clones **only** the fields your reducer writes to
3. If your event fires frequently (more than a few times per second), verify that unrelated components don't re-render — check with the stream perf counters

## Selector hygiene

### Runtime context versus directory context

`SyncProvider` publishes two contexts. `SyncRuntimeContext` (`useSyncRuntime()`)
holds the child-store manager, message loader, SDK, runtime key, and a
subscribable `currentDirectory` source; its value changes only on runtime
reconfiguration. `SyncContext` (`useSyncSystem()` / `useSync()`) adds the
current directory string, so every consumer re-renders on each directory
switch.

A hook that takes an explicit directory, or needs only runtime fields, must
read `useSyncRuntime()`. `useDirectoryStore(directory)` reads the current
directory through `runtime.currentDirectory` with `useSyncExternalStore`, so a
consumer that passes its own directory gets a constant snapshot and is not
re-rendered by a cross-project switch. This is what keeps sidebar rows
(pending permissions and forms, session lookups) out of the switch commit: a
row must not pay for the chat changing directory.

### Why registry changes reach React readers a microtask later

Sidebar rows call `ensureChild` during render, so a row can create a directory
store mid-render. `subscribeAll` and `subscribeAllSelected` feed
`useSyncExternalStore` readers; calling them from inside that render made React
report a setState in another component (`VisibleSessionProjects`) during a
row's render. Their registry callback attaches the new store's subscription at
once, so no store update is missed, and defers only the reader's notification
by one coalesced microtask. Plain `subscribeRegistry` stays synchronous:
`SessionCacheRetention` must have attached a store before the loader's
`admitPrefetch` that follows `ensureChild`.

### Session switch commit

A desktop row or tab press calls `selectSession` (`session-select.ts`): it
publishes only the pressed id, which the active row reads through
`useHighlightedSession` and a retained transcript shows on
(`RetainedTranscriptBox`), and opens the session in the task after the next
frame. The press used to share its task with every reader of
`currentSessionId`, so the highlight waited for all of them. A later press,
another navigation or a runtime switch replaces the pending one. For that
frame and until the column catches up, the composer still belongs to the
previous session. Mobile and every other caller use `setCurrentSession`.

`setCurrentSession` publishes `currentSessionId`/`currentSessionDirectory`
synchronously, and the message fetch starts before that publication so the
request is on the wire while React renders. `ChatContainer` consumes a
`useDeferredValue` copy of the selection: the first commit paints the cheap
reactions (active row, URL, tabs) and the timeline for the new session renders
in a transition behind it. Selection *policy* inside `ChatContainer` (auto-
opening a draft when nothing is selected) reads the live store value, because
the deferred one still names the previous session for one commit. A selection
arriving from nothing (a draft just submitted, an empty chat) is not deferred:
there is no previous conversation to keep, and a deferred `null` beside the
already-closed draft rendered the empty state for a commit, remounting the
whole column, composer and work-status card included. Opening a new-session
draft is not deferred either: a draft has nothing to load, and a commit still
naming the previous session had the composer build its draft identity from that
session, so a dictation started in that window recorded the previous session as
the transcript's origin (#6927). The same session in another directory is not
deferred either, whatever changed it: the old directory no longer holds the
session or was only a guess (the directory adopted at startup, a runtime
switch, following the chat to its archive, a new worktree session), so reading
the session there is wrong. A move is the main case: it already took the
session out of the old directory's store, and a commit still naming that
directory had the chat's load effect read the session and its transcript back
into it.

The deferred switch is capped at 300 ms (`STARVED_SWITCH_MS` in
`useShownSessionSelection`). React restarts a deferred render whenever an urgent
update arrives, and every streamed store update is one, so a column render
longer than the gap between stream events never finished: the previous session
stayed on screen until React expired the lane, about 5 s after the click (a 120
ms column render under an event every 16, 50 or 100 ms committed after 5.0 to
5.1 s, measured with the real scheduler and a busy-looping column; with the cap
the same runs committed after 0.43 s). Once the target has waited 300 ms
(`useShownAfter`) the column renders the target as an urgent update, which a
stream cannot interrupt, so such a switch commits within the cap plus one
render. 300 ms sits above a warm switch on a throttled stand (239 ms median
from the click to visible with three sessions streaming, the deferred render
only a part of it), so an ordinary switch never reaches it and looks as before.
While the column is still behind, a further click shows its target at once,
never the older deferred value; the timer is not restarted per click, so a
second click inside the 300 ms can commit sooner than 300 ms after itself, which
only shows the newest session earlier. A cleared selection (`null`) is never
forced: it keeps the transcript until the draft opens, as before. That
measurement is no unit test: it spins the CPU against real timers for seconds
and fails on a busy machine.
The cap counts only time the deferred value lags: while the previous
timeline is held for a cold load (below), the target is the session already
shown, so the hold and its 400 ms limit are unchanged. Once the hold gives up
and forwards a session that is still loading, the cap can force that commit
too; it shows the same loading state the deferred render would.

A session whose messages are not in memory at the click keeps the previous
timeline on screen while they load (up to 400ms), then swaps straight to the
finished view; the skeleton appears only when loading takes longer. The
finished view appears without a fade, whether it was waited for or ready: it is
already in place, and a fade only delayed the moment it could be read (about
100 ms of a 210 ms switch). The sidebar prefetches the row on either side of the open session shortly
after it settles, and a row the mouse rests on or keyboard focus reaches for
180ms (`useSessionHoverPrefetch`), so most switches are warm. Both share one
queue with a concurrency cap; VS Code does neither.

The column changes as one. The composer and the status chip above it read
the session the timeline shows (`components/chat/chatColumnSession.ts`), not
the live selection: read live, they re-shaped a commit ahead of the swap
(a taller draft, chips, a working chip) and the outgoing timeline, pinned to
its end, jumped before it was replaced. The reveal effect below runs once per
gate for the same reason: re-running it for the outgoing session hid that
timeline before the next one mounted.

The timeline's first paint for a session is atomic. `ChatContainer` owns a
`TimelineRevealGate` per session key (`components/chat/timelineRevealGate.ts`).
Holds are only for work that moves things on screen: the scroll hook holds it
until the viewport is in place, and a remembered position whose message must
first be loaded raises the cap (below). Markdown does not hold it. Its native
code shell can show readable source while highlighting loads; Streamdown and
the shared CSS own code/table geometry. Highlight updates must preserve content
and avoid moving unrelated rows. Layout parity and large-input costs require
renderer/browser evidence; the shared worker's tests do not establish them.
The timeline root stays at
opacity 0 until every hold releases (capped at 250ms) and the content height
has held still for two frames, then appears as a whole. The gate stops
accepting holds after the opening commit so rows mounting during scroll never
hide the timeline. Once the lazy markdown
module has loaded, `MarkdownRenderer` mounts it synchronously instead of
through `Suspense`: a suspended boundary shows its fallback for a tick and
React then throttles later-resolving boundaries by ~300ms, which staggered
user and assistant text on a cold open. Since markdown does not hold the gate,
an entry that can open on a transcript starts loading the module at boot
(`preloadMarkdownRenderer` in `main.tsx`, `renderMobileApp.tsx` and
`renderElectronMiniChatApp.tsx`). The mini chat window, opened on a session
without it, revealed the timeline with empty message bodies and the text
arrived about 250ms later, moving every row (layout shift 0.6).

An opened session is shown already in place: at its end, or where the reader
left it. Before KeepAlive hides a list on a session switch, and again on list
detach for ordinary unmounts, `useChatTimelineScroll` records the topmost visible
message and its offset (`lib/scroll/messageViewportAnchor.ts`) in an in-memory,
100-session memory keyed by runtime, directory and session
(`lib/scroll/sessionScrollMemory.ts`); a reader on the end clears the record.
Unavailable measurements preserve an existing record. The before-hide snapshot
also captures a first visit while the outgoing transcript is still measurable.
Nothing is persisted across reloads. Re-entering the session aligns that
message frame by frame until it holds still, with follow off and the
scroll-to-bottom pill shown; any wheel, touch, pointer or key input ends the
alignment. Turn group expansion is cached by turn ID in `MessageList` so the
restored rows have the shape they were left with. When the message lies before
the loaded window (the history was evicted meanwhile),
`useChatTimelineController.loadHistoryUntilMessage` loads at most three older
batches while the timeline stays hidden; that hold raises the gate's cap to
800ms, so a fast load shows the session already in place. A slower one reveals
the end first, and the reader is moved only if the message arrives and they
have neither scrolled nor sent in the meantime. Mobile skips that search because it
loads history only on an explicit tap.

Session-only navigation and `/btw` parent resolution belong to the
[router](../lib/router/DOCUMENTATION.md). Its `openSession` registers the opener
a toast uses, so the session store keeps no dependency on the router.

A message link opens the session on one message instead. Links are built and
parsed in `lib/sessionLinks.ts`: the web copies `?session=<id>&message=<id>` on
its own origin, desktop and the Capacitor app copy
`openchamber://session/<id>?message=<id>`, and VS Code offers no link because
its sessions live on its own OpenCode. Every entry point (the web route, the
desktop `openchamber:open-session` event, mobile deep links, a session link
clicked in chat content) calls `openSessionLink`, which records the message in
`lib/router/messageFocus.ts` and opens the session through the route opener so
a cross-project session resolves its directory. The timeline serves the
request on entry, ahead of a remembered position, or immediately when that
session is already open. Being shown does not end the request: a link can
select its session twice, first under a guessed directory and then under the
one the session list reports, and the second timeline must show the message
again whether the first was torn down mid-search or had already shown it. The
request ends when the message proves missing, when the reader takes the
viewport (any real gesture), when another session is entered, or after a
minute. A repeated click on the same link is a new request and is shown
again. Controls that raise a request can show progress through a separate
status channel (`subscribeMessageFocusStatus`, `readMessageFocusInFlight`):
the timeline marks a request shown when it lands, which is progress and does
not serve the request again. The message lands just below the scroller's top fade
(`--scroll-shadow-size` plus a small gap), not inside it where it reads as
cut off, and is tinted briefly (`[data-message-link-target]`). A target
folded into a collapsed turn (an assistant step before the turn's last one,
whose text lives in the folded activity) opens that turn first
(`MessageList` `revealFoldedMessage`), the way a browser's find opens a closed
`<details>`; the final answer is visible folded and opens nothing. Message
search uses this path: a hit in Cmd+P (`components/ui/commandPaletteMessages`)
opens its message through `openSessionLink`, and the in-conversation bar
(`components/chat/search`) opens an off-screen hit with `requestMessageFocus`,
then centres the match itself and paints matches with the CSS Custom
Highlight API. Before it moves the viewport it ends the message alignment hold
through `takeViewport` (`useChatTimelineScroll`). A navigation release does not
end that hold, because a quote reveal dispatches it too. The index itself is the
server's (`packages/web/server/lib/message-search`). A linked message outside the
loaded window is first checked with one `session.message.get` request: a 404
shows a "not in this session" toast, anything else loads older history until
the message or the start of the history, on every runtime including mobile.
"Loaded" for this search means the message has a row in the timeline
(`MessageListHandle.hasMessageRow`), which is more than being in the store: a
batch of older history can end inside a turn, and a reply whose prompt is
still unloaded is kept without a row, so the search loads on until the prompt
arrives. When the search stopped at store presence, a link to such a reply
found the message, could not align it, and left the reader at the end of the
chat with no toast; whether a link hit that depended only on where the batch
boundaries fell. The search also holds the history as a browsing reader does
(`retainSessionHistory(..., "browsing")`): the reader is still pinned to the
end while it runs, and the 3 s history trim would otherwise cut what it has
loaded and send it back to the start of the window.
Chat markdown keeps `openchamber://` hrefs only for session links and turns
pasted ones into links; pairing and other routes stay stripped. A web session
link opens in place when it points at the page's origin or at the instance
the app is connected to (the desktop page has its own scheme, so a link to
its connected remote host would otherwise leave through the host-window
path). On desktop a link to a saved instance opens in that instance's app
window: an open window for the instance takes it (brought to the front and
moved to the session through `openchamber:open-session`), otherwise
`openHostWindow` creates one on the session route; "New window" from the
instance switcher always opens a fresh one. A link to any other address
keeps the external path. A session
deep link that launches the desktop app arrives before the renderer listens:
`main.mjs` keeps it pending and the main window takes it on mount through
`desktop_take_pending_session_links` (`takePendingDesktopSessionLinks`). That
request is what tells main the document listens; until it comes, a link stays
pending however loaded the page looks, including on the splash. Ten seconds
after an application document loads without asking, as a remote page does, main
emits the links and treats that document as listening. A desktop session
link can name the saved instance that owns the session (`?host=<id>`, `local`
for the app's own server). Main passes it on as the runtime key a
notification click carries, and the receiving window routes both the same
way: a window on that instance opens the session in place, any other hands
it to `openHostWindow` through `desktop_open_host_session`, together with
the `?message=` it names. A mini-chat routes them the same way, since with
the main window closed it is the window that receives them. The renderer
decides because main cannot: a window can switch instance in place, so
only its runtime key says what it shows. On desktop a window reports that
key to main at boot and on every switch (`desktop_set_window_runtime_key`),
and `openHostWindow` looks for a window to reuse first by the live key,
then by the creation-time tag: a link that names an instance lands in
whichever open window shows it, including a main window switched in place
and a switcher window opened for a direct instance, which main marks the
same way it marks relay windows. A notification a window forwards names its
owner by the same rule: the instance the window reports, and the creation-time
tag only before it has reported. A notification click brings the receiving
window forward only when it already shows the instance that owns the
session; otherwise the window it hands the session to is the one raised.

On launch the app reopens the session that was open when it closed
(`sync/last-session-restore.ts`, used by `App` for web and desktop and by the
Capacitor shell). `setCurrentSession` persists the pointer per runtime and a
user-opened draft clears it, so the pointer names exactly what was on screen;
without one the launch stays on the automatic draft. The desktop Mini Chat
shares that storage with the main window and neither writes nor clears the
pointer (`leaveLastActiveSessionToMainWindow`): what a Mini Chat has open is
not what the main window reopens. The shell shows before
OpenCode is ready, so `App` selects the session in a layout effect
(`beginLastSessionRestore`), before any passive effect of the tree runs;
ChatContainer's passive effect would otherwise open the automatic draft first
and the launch would flash it. Selecting needs no OpenCode answer: the
directory is the pointer's own, or the persisted session list's. The header
takes the title from the directory's persisted session list when that holds
the session, and the transcript shows its loading state, or the cached
transcript, until OpenCode answers (see *Session message loading*). The
authoritative session list checks the choice afterwards. While OpenCode is
starting the list falls back to what the store holds and marks itself
`error`; the check reports `failed`, changes nothing, and `App` runs it again
once initialization completes. Only a completed list load may say the session
is gone (deleted or archived): then the pointer is dropped if it still names
that session, and the chat falls back to the draft only if that session is
still the one on screen. A session the list places in another directory is
reselected there. When the directory is unknown, or a route names a session,
nothing is selected up front and the restore waits for the list as before
(`restoreLastActiveSession`). The Capacitor shell keeps its own overlay and
calls `restoreLastActiveSession` after it connects. A route, link, or click
that selected a session first wins, also while its session is still being
looked up or admitted: the restore waits for that open to end
(`waitForSessionOpening`, `session-opening.ts`) and reopens the last session only if nothing was
selected. The sidebar's project session selection
(`useProjectSessionSelection`) ignores the project active when the list
mounts and reacts only to later project switches; it used to pick that
project's remembered or first session on launch. For the same reason the
restore passes `keepSingleProject`, so reopening a session does not rewrite
the sidebar's remembered One project picker: the restore is launch state, not
the user choosing a project. The selection keeps that policy in memory until
the next navigation, so a space's project arriving later also leaves the picker
alone while making the restored session's project active.

The scroll hook holds the gate
until the viewport is in place. The reveal itself runs on the frames after the
last hold releases, pinning against the content height until it settles. Afterwards "at the end" is an invariant, not a scroll:
while the reader sits on the end of a session that is not producing output,
content growth re-pins with one instant write; output growth belongs to the
follow logic, which glides only while the session is working.

`useChatTimelineScroll` retires an outgoing scroll container through
`components/chat/lib/scroll/retireScrollContent.ts`. Chromium can retain a
queued scroll event's target while animation frames are suspended, keeping its
detached conversation tree alive. After React's commit, a microtask clears the
retired container's remaining children. The
cleanup requires both a disconnected node and released ownership, so ref
reattachment, Strict Mode and connected hidden views keep their contents.
Markdown has no detached DOM transfer cache. This shared cleanup runs
independently of animation frames across all chat runtimes.

`bun run profile:switch` measures both moments; see `scripts/perf/DOCUMENTATION.md`.

### Pinned chat columns

A chat opened in the side panel ("Open in side panel" or Shift-click on a
sidebar row, a subtask, a review session) is a second `ChatContainer` in the same app, pinned to its session
(`pinnedSession`). It used to be an iframe that booted a whole second app per
tab. The main chat follows the app's selection; a pinned column keeps its own
and changes only through its own navigation (open a subtask in place, return
to the parent), never the main chat's selection or draft.

Everything inside a chat reads its session through `chatColumnSession.ts`:
`useChatSessionSelection()` is the column's session inside a column and the
live selection elsewhere (it does not subscribe to the selection inside one),
`useEffectiveDirectory` resolves the column's session, and
`useChatColumnActions()` routes what a chat does on its own behalf: open a
session, open the timeline dialog, focus its composer. App-wide state the main
chat drives stays the main chat's: the work-status panel and its flags, the
prompt navigator's keyboard panel, the global timeline dialog, the expanded
composer preference, and the new-session draft. A pinned column keeps local
copies where it needs them and leaves the global ones untouched, including on
mount and unmount. Double Escape in a column's composer stops that column's
session: the column root names its session and whether it runs
(`data-chat-column`, `data-chat-session-id`, `data-chat-working`).

The composer's per-column state (model selection, attachments, pending text
and context) is described in the composer documentation, *Pinned composer*.

Select leaf values, not containers:

```typescript
// WRONG — returns entire Map/object, new reference on any mutation
useDirectorySync((s) => s.permission)

// RIGHT — returns the value for one key, stable unless that key changes
useDirectorySync((s) => s.permission[sessionID] ?? EMPTY)
```

Same applies to `useStreamingStore` — select `.get(key)` not the Map itself.

A session record and a session's message list are replaced on every streamed
step (`session.updated` moves `time.updated`), so always-mounted chrome that
reads a few fields of either goes through `useSessionSelector` or
`useSessionMessagesSelector` with an equality for the derived value, never
`useSession` or `useSessionMessages`. `useSessionDirectory` is one such
selector. These read the directory store alone: pinned columns, machine moves and the
mobile title depend on an unknown record staying unknown. The same holds for a directory's session list: `useSessions`
changes on every streamed step, so a reader that needs when sessions started
uses `useSessionStartTimes`, which changes only when a session is added or
removed. A list that must ignore sessions another source already holds reads
`useLiveSessionsExcluding(ids)` instead of filtering `useAllLiveSessions()`.

A published session list is never edited, so indexes over it are built once
per list and shared through a `WeakMap`: the parent-to-children index in
`scoped-blocking-requests.ts` backs `computeSubtreeIds` and `readChildSessions`
(the running-subagent rows read a parent's children there instead of scanning
the list on every flush). Scoped permissions and forms skip the subtree walk
entirely while no session has a pending request. `useRecoveredQuestions`
derives inside one selector and keeps its previous array while the result is
equal, so the form dock and the transcript beside a streaming reply do not
re-render on each `part` change. `useSessionStartTimes` compares the new list
with the last one position by position before building a map, since a streamed
step keeps every id where it was.

## Store splitting pattern

### Why split

A single Zustand store with N properties means every subscriber's selector re-evaluates on every state change — even if the change is unrelated to what that subscriber reads. During streaming, `sessionMemoryState` updates ~60/sec. Before the split, all 68+ `useSessionUIStore` subscribers re-evaluated on each update. After splitting into focused stores, only `useViewportStore` subscribers (2-3 components) re-evaluate.

The optimization multiplies with targeted event cloning: fewer new references per event × fewer subscribers per store = dramatically less work per SSE frame.

### The stores

| Store | Owns | When it changes |
|-------|------|-----------------|
| `session-ui-store.ts` | Session selection, draft lifecycle, abort, worktree, SDK actions | Session switch, draft open/close |
| `voice-store.ts` | Voice connection/activity state | Voice toggle |
| `input-store.ts` | Pending input text, synthetic parts, attached files, pending guest attach | User typing, file attach, revert/fork, guest chip |
| `selection-store.ts` | Per-session model/agent/variant choices | Model/agent picker |
| `viewport-store.ts` | Scroll anchors, session memory state, sync status | Streaming, scroll, session switch |

### Rules for new UI state

1. **Never add to `session-ui-store`** unless it's session selection, draft lifecycle, or abort state
2. **Group by change frequency** — state that changes during streaming (viewport, memory) must not live with state that changes on user action (selections, input)
3. **Skip canonical no-ops** — selecting a session must not republish an already-reset draft; session ID and directory remain the authoritative navigation publication.
4. **Group by subscriber set** — if only 2 components read a value, it should be in a store that only those 2 components subscribe to
5. **Prefer a new store over growing an existing one** if the new state has different subscribers or change frequency
6. **Cross-store reads use `.getState()`** — actions in one store that need to read another store call `useOtherStore.getState()` (imperative, no subscription)

### Anti-patterns

```typescript
// WRONG — stuffing unrelated state into one store
const useEverythingStore = create(() => ({
  voiceMode: "idle",
  scrollAnchor: 0,
  selectedModel: null,
  pendingInput: "",
  // 20 more fields...
}))

// RIGHT — separate stores by concern + change frequency
const useVoiceStore = create(() => ({ voiceMode: "idle" }))
const useViewportStore = create(() => ({ scrollAnchor: 0 }))
const useSelectionStore = create(() => ({ selectedModel: null }))
const useInputStore = create(() => ({ pendingInput: "" }))
```

## Sends before OpenCode is ready

The app shell and composer are usable before OpenCode answers its first health check. `opencode-startup-gate.ts` holds a send made in that window: `sendMessage` and `waitForConnectionOrThrow` await `waitForOpenCodeStartup`, which resolves when the page first connects, and rejects after three minutes or on a runtime switch so the composer restores the text. Only the page's first connection waits this way; after OpenCode has connected once, a disconnect keeps the short reconnect grace and fails a send quickly. `useOpenCodeStartupStore().waitingSends` counts the held sends; while it is above zero the composer footer shows a quiet "Waiting for OpenCode…" note beside the send button. `sendMessage` runs through `runAfterOpenCodeStartup`, which releases held sends one at a time in the order they were made: each starts only after the one before it was handed to OpenCode or failed, and a send made while held sends are still going out queues behind them. Released together, a later message could reach OpenCode first.

### Why the send gate gives each health probe the server's 3 s budget and not a 500 ms slice

`waitForConnectionOrThrow` holds a send for a 3 s grace and gives each health probe the whole time that remains. The web server's `/api/opencode/health` answers within 3 s: healthy, or unhealthy once its own read of OpenCode's `/api/info` times out at 3 s. A probe cut shorter abandons its request before the server replies, so a server that needs one to three seconds for that read, for example while a location boots for the first time, never looked healthy and the send failed with `health_probe_unhealthy` while OpenCode was coming up (#9349). A stall past 3 s is unhealthy by the server's own measure, so the send is refused and the composer restores the draft. The gate cannot tell a slow server from a down one before the window ends, so a down server refuses a send after the full 3 s. Every runtime shares the window. The gate also watches `isConnected` while a probe is pending, so a live reconnection releases the send or reply at once; awaiting the probe alone would hold it for up to 3 s after the stream came back. Only the runtime the action started on can release it: a runtime switch rejects the wait, and `probeConnection` drops an answer that arrives after a switch.

### Why a delta carries append identity

`part-appends` associates immutable arrays and text parts with a weak, in-memory lineage. Only a reducer append can continue it. It proves that task identities are unchanged and that a text reader can inspect the appended suffix. It holds no chain of previous arrays or strings. A replacement starts fresh, including one with the same part ID. Never persist the identity or infer it from length.

### Why a lead history seek publishes one prepend

Older pages stay in fetch order until the requested input and its turn boundary are covered. Flatten once in transcript order and preserve the oldest page's cursor. Repeated prepends would make every subscriber process an ever larger prefix. Regular scrolling still stops at the first aligned window.

### Why `useParentSession` falls back to the global store with folder-scoped tombstone checks

After a cold reload directly onto a child session in a linked worktree, the
parent's repository directory may not be bootstrapped into a live directory
store yet, so checking live stores alone hides the parent link. `useParentSession`
prefers the parent's own live directory store, then the child's store, then any
other live store, and finally `useGlobalSessionsStore.entityById`; a deletion
tombstone in the parent's own directory store suppresses the fallback (deleted),
while a tombstone in a different directory store does not (moved from an old
folder).
