# OpenChamber sessions

## Ownership

This module owns server-side session creation, dispatch, forking, archive and metadata persistence, linked-item operations, task naming, and moves into worktrees. The control service consumes these operations. The UI owns its direct OpenCode fork repairs and linked-item display shapes; Git owns worktree creation, bootstrap, and removal. Server operations preserve the same selection, project-folder, archive-restore, and naming contracts as their UI counterparts.

## Invariants

- The OpenCode session record is authoritative for metadata and archive state after migration. A pending legacy metadata entry overrides that record in reads and proxy responses until a metadata write to its session pushes it; a pending legacy archive entry, until migration succeeds. Archive entries distinguish a timestamp, an explicit unarchive represented by `null`, and an absent entry represented by `undefined`.
- Every session OpenChamber creates or forks carries the `openchamber` metadata namespace from creation or fork repair, empty when no other mark applies. Consumers that identify OpenChamber sessions, such as hook runtimes and the agent-memory adapter, can run before asynchronous work state lands; an initially absent namespace would make them skip the session's first events.
- Archive-file mutations, persistence, and rollback form one serialized transaction. Serializing only disk writes lets an older rollback erase a later committed batch from memory and from the next snapshot. Temporary files share the destination directory so rename exposes a complete snapshot atomically.
- Archive writes remain disabled until the file is known. A missing file permits writes; a failed read preserves memory and permits a later retry. Loading merges into memory so changes made during loading survive. Malformed archive and metadata files are moved aside for recovery.
- The session index and lead inventory need a complete archive overlay. They use
  `getAll({ requireComplete: true })` so an I/O failure cannot look like absence
  of a legacy archive or restore.
- Archived-only cleanup deletes through `POST /api/openchamber/sessions/:id/delete-if-archived`
  (`deleteIfArchivedBefore`): inside the same per-session queue as restores, it
  reads the archive state and deletes only a session still archived before the
  cutoff, answering `deleted`, `kept` or `missing`. A restore from another client
  that reached this server first is therefore never undone by a cleanup that
  decided earlier. A restore made directly against OpenCode, outside this server,
  can still land between the read and the delete.
- Archive migration and user archive operations share a per-session queue. Migration reads the entry inside its turn so an older archive cannot overwrite a newer restore. Unknown sessions lose their legacy entries; failed pushes retain them for a later migration. The lead runtime runs a sleep compaction's last checks and its request in the same queue (`runForSession`), so none of these lands between them. A scheduled task's Run now restores through `unarchiveIf` for the same reason: its checks run in the session's turn, right before the write.
- An archive or restore batch takes its place in the per-session queue for every session as soon as it arrives; a separate limiter bounds how many OpenCode calls run at once. Queuing a session only when a worker lane reaches it would let a conditional delete that arrived after a long restore batch run before that batch's restore of the same session.
- Archive batches bound request work and return per-session partial results. Callers split larger sets into batches. `archiveState` preserves an unknown read result for callers that might wake a session; the display-oriented `archivedAt` falls back to active on read failure.
- Restoring an archived top-level session discovers archived descendants across every directory and uses OpenChamber lineage as well as OpenCode parentage. Moved parents can leave children in another worktree. Parents precede children, and repeated pagination cursors terminate the walk.
- Once OpenCode accepts an archive, the running background shell commands of that session and its descendants stop (`archived-session-shells.ts`, called from `apply()` here and from the VS Code bridge's archive). Descendants follow `sessionWalkParentId`, so OpenChamber links count as well as OpenCode parentage. Right before stopping, it reads the session again and goes ahead only while it is still archived, so a restore that lands before the stop starts keeps its commands. A command whose owner cannot be traced to the archived session keeps running, and so does every command of another session. Each owning session gets a cancellation note (`resume: false`, metadata `openchamberShellCancellation`, the key the UI reads to show the command as stopped) before its commands are cancelled through `experimental.job.cancel`, or removed with `shell.remove` in that session's folder where an OpenCode before 2.4 has no cancel, as the UI's Stop button does; a session whose note fails keeps its commands. Stops run one archive at a time per OpenCode server (the web server holds one queue, the VS Code bridge one per OpenCode manager), so a command archived with its ancestor is stopped once. The archive does not wait for the stop, and a failed list, note or cancel is only logged. Restoring a session starts nothing again.
- A send reads the archived tree before restoring its root and yields to a newer archive or restore. When an agent sends to its own operator child, only that child is restored; its descendants keep their archive state. Only the control caller's session ID can authorize this restore. The prompt's sender attribution is display metadata. Restore failure after prompt acceptance is logged without failing the accepted send.
- Metadata read, merge, decision, and write are serialized per session; unrelated sessions proceed independently. A failed authoritative read never becomes empty metadata and never permits a write over unseen fields. A session OpenCode does not know reads as empty metadata but cannot receive a metadata write.
- A merge patch that marks work done gets this server's time as `doneAt` and drops the session's waiting sign inside that queue (`../session-work/DOCUMENTATION.md`, "Why Done removes the sign on the server").
- Conditional metadata writes, used for context pins and goal edits, go through the separate `metadata/compare-and-set` route, compare the expected record inside that queue, and return the current metadata on conflict. A conditional write that lands a goal patch tells the goal loop, as the plain merge route does. An older server cannot silently treat that route as an unconditional write. The queue is process-local and cannot serialize writers in another process.
- Legacy metadata loading must succeed before writes or migration. An unread file can hold newer state than OpenCode, and loading it after a write can overwrite newer state. Cancelling one reader cancels its wait and SDK read without cancelling the shared file load.
- Legacy metadata rewrites are serialized so an older snapshot cannot land last. A legacy entry is pushed only by a metadata write to its session, merged with that write; nothing pushes entries on start. Pushed entries leave memory and the legacy file; an empty file is retained with a `.migrated` suffix for recovery. A failed write keeps the entry, and the entry of a session OpenCode no longer has stays in the file.
- Fields another module still holds for a session (`withStoredFields`: the permission mode saved in settings before 2.9, `../permission-auto-accept/DOCUMENTATION.md`) are part of the record every read returns and every write merges into, so the first write stores them on the session.
- Failure to rewrite the legacy metadata file does not fail an already successful OpenCode write. The stale disk entry can be pushed again after restart until a later successful rewrite clears it.
- Metadata broadcasts contain the full merged record so clients that missed a patch can recover, and tag the frame with the caller's directory when supplied. Injected writers own persistence, broadcast, and goal-loop notification; local fallbacks perform persistence and broadcast without duplicating the injected writer's work.
- Linked-item requests contain operations against the record at write time. Accepting a client-computed `linked_issues` snapshot can erase a concurrent agent link even with serialized writes. Identity validation preserves unrelated metadata, untouched entries, and UI-owned extra fields such as author, avatar, guest payload, and thread.
- An extension links an http(s) address or an app link in a scheme `isAppUrlScheme` from `@openchamber/sdk` accepts (`obsidian://…`, the same rules as `contributes.urlSchemes`); `file:`, `javascript:` and OpenChamber's own schemes are refused. The UI asks before it opens a stored app link.
- An extension can remove only links its installation added to that session. The ownership check runs in the metadata write queue. An explicit target must resolve to the same registered project as the frame directory; an archived session whose worktree checkout is gone resolves through the project's worktree archive records. A failed lookup writes nothing. The project check and the write share the session's location turn (`session-location-gate.ts`), which every move this server makes or proxies also takes, so a move lands before the check (and the call gets 404) or after the write. The turn is held in this process only (`withSessionLocation`; proxied `POST /api/session/:id/move` holds it until OpenCode answers), so a move OpenCode receives from another client, such as the TUI, is not covered. OpenCode answers a move of a busy session before applying it at a step boundary, and the agent's own moves skip the turn, so right before the write the session's inbox must hold no pending move (else 404) and its location is read again; a move both queued and applied in the instant between that read and the write still lands after the link, because OpenCode's metadata write takes no location precondition. A same-ID link with no owner (from before owners existed, or edited by the user) is refreshed by an extension link the way a plain link always was and stays unowned.
- Stored link identity prefers the id even when the stored number is unusable. Older repository links can match by kind, number, and normalized address. UI re-link operations remove matching identities and append the refreshed entry; agent re-links preserve the original time, position, and fields the agent cannot know.
- Link URLs determine service and thread kind because an agent-supplied kind can be wrong. Native GitHub issue and pull entries exist only for github.com; discussions remain external entries that every UI can retain. Provider thread patterns canonicalize tab and query URLs so repeated links name one thread.
- Tracker matching follows registry order. A tracker that fails to load leaves its links usable as external entries. Unlinking accepts canonical thread URLs and case-insensitive identifiers; an ambiguous identifier removes nothing and requests a URL. `#N` identifies GitHub entries, while GitLab merge requests use `!N`.
- Explicit agent and model validation precedes session, worktree, and goal side effects. Create, send, and fork refuse an untrusted directory with 403 before contacting OpenCode or creating a worktree, and `waitForPluginList` rethrows `opencode_trust_required` refusals rather than turning them into a 503 plugin-activation error. A create checks a named concrete model in the session's own directory and returns 503 while the catalogue stays empty. Send and fork still accept an explicit choice on an empty catalogue. A new session's defaults require directory-scoped inputs to become ready within their deadline.
- Catalogue id wins over upstream `modelID` regardless of catalogue order so a base reference cannot select a derived entry accidentally. Saved upstream names remain accepted. Hidden-model keys and selection objects use catalogue ids, including the selection object's `modelID` field.
- Selection precedence matches the composer. A named agent's model binding outranks defaults; an existing session retains its selection when dispatch supplies no replacement. Project defaults outrank global defaults, and a chat's Chats defaults take the project's place; legacy agent display names still resolve to agent ids.
- A nonempty catalogue skips configured models it no longer offers. An empty catalogue preserves configured models and saved variants. Hidden models are skipped for remembered and fallback picks, while explicit configured defaults stay valid; an all-hidden catalogue still supplies a fallback model.
- Variant resolution uses the agent pin and matching project or global model defaults before remembered effort and Default. An empty project or Chats level on the global model takes the remembered effort first, then the global level. A send that reuses an empty session's selection resolves the variant for the default model it picks; only a stored session selection keeps its own. Unsupported known variants are ignored, and a failed remembered-settings lookup cannot invalidate a valid model-only dispatch. Settings keep variant fields separate; OpenCode config uses its canonical parser and last-definition-wins precedence.
- Auto must resolve before either the goal or session selection reaches OpenCode because SDK dispatch bypasses proxy interception. An unavailable or unanswerable routing check skips a remembered Auto pick without refusing an otherwise valid request.
- Create, send and fork send a prompt that parses as a slash command through `session.command` without reading the command catalogue first: on a cold project the catalogue is a non-blocking snapshot that can be empty while plugins load, and the command route waits for activation. Only a typed `CommandNotFoundError` sends the prompt as plain text; any other command failure fails the dispatch and never sends the raw prompt.
- Prompt delivery compares idle record ids so a remote clock skew cannot invalidate completion matching. No idle record is `null`; unreadable history is `undefined`. Prompt attribution retains the source session id even when its title cannot be read. A send result carries the target session's current title, so the caller's tool card names it; an unreadable title is left out and the send still succeeds.
- Server-dispatched sessions receive standing project context here because no UI writes it. A lead an agent starts (`create` with `lead`) gets its mark in the OpenCode create call itself, so that sync, which runs before the prompt, already writes the lead entries. Context synchronization failure does not prevent dispatch. Fork repair precedes dispatch so a newly armed goal can replace the copied objective.
- A hub-created session gets its working directory from the machine after directory resolution and worktree setup. This note also goes to sessions that return just one result and have no operator owner. Local Auto sessions keep `openchamber.chosenByAuto` so a result requested by a later send can still name the placement; a fork clears the copied choice.
- Forks clear source-owned side-thread and review links, the machine-move pointer (`movedTo`), the status the source reported (`report`) and scheduled-run ownership. A fork of a session another agent runs also loses that session's permission rules (`OPERATOR_CHILD_RULES`: the denied question and secret tools, the allowed report tool). An active inherited goal is paused so the fork cannot pursue the source goal concurrently. File-backed objectives need a fork-specific copy, with inline text as the fallback; repair failures are logged because the fork already exists and remains usable.
- `openchamber.authority` in operator child metadata records the decisions its owner delegated at creation. Session knowledge uses it to restore the instruction even after the initial prompt leaves context. Forking or taking over the child drops that grant with its ownership link. Older children without a grant retain their original prompts.
- A child OpenCode creates itself (a subagent) gets a copy of its parent's metadata. When such a session appears with an OpenCode parent (not one linked only by metadata, as workflow agents and operator children are), every key of its `openchamber` namespace that still equals the parent's is removed, and a list such as linked issues or pins loses the parent's entries and keeps the child's own (`inheritedFromParentPatch`, run from the session-lead runtime's `session.created` handler). The lead mark and the reported status (`report`) always go: a lead has no parent, a status belongs to the session that stated it, and the parent may have rewritten either before the cleanup ran. The same cleanup removes the `openchamber_report` allow rule the child copied with its parent's permissions (`dropInheritedReportRule`); until it lands, the agent tool hides the tool from a session with a `parentID` and the report action refuses it. A child created with metadata of its own keeps it, because its keys differ from the parent's.
- Forked context pins are mapped to copied messages using complete source and fork message reads. A temporary upstream 502, 503 or 504 gets one retry for the same page. Pin updates are decided inside the metadata queue so a concurrent pin is not overwritten. If the read still fails, inherited pins stay unchanged.
- Explicit Chats remain projectless even inside a checkout and resolve the Chats defaults. Other operations resolve the longest containing registered project within the same checkout, then the corresponding folder in the primary checkout, then the create-request lookup, then the directory itself. A registered path merely enclosing a linked checkout does not make that checkout its project. Checkout comparisons preserve project-path spelling because Git resolves symlinks.
- A worktree session starts in the corresponding project subfolder where OpenCode config lives. Git operations still use the checkout root. A missing folder, unavailable Git prefix, or unverifiable containment falls back to the root with a reported reason; an absent prefix never means a known root.
- New worktrees receive the registered project's merged setup through the bootstrap pipeline. Server-side setup resolution accounts for untrusted shared commands because no UI can ask for consent. Directories outside registered projects receive no setup. Contributor worktrees require the provider pipeline, whose head, fork, and remote cannot be contradicted by caller start refs or upstream choices.
- Session creation waits for checkout population and directory-scoped selection readiness. Git and setup have separate deadlines because dependency installation can exceed the Git deadline. After a minute a checkout still filling the folder gets the five minutes a network operation may run, because a partial clone downloads files there. Agent tool calls outlast the request timeout through keep-alive; a setup deadline returns not-ready without dispatching work. A failed prompt after session creation keeps that session's folder.
- Satellite session creation uses a local commit and never waits for background ref refresh. A request without an explicit start can use the existing satellite directory when there is no local commit for a new worktree.
- A move carries only explicitly named files because neither Git nor OpenCode's whole-worktree diff identifies which concurrent actor owns an edit. The session moves last. Stashes are applied by commit hash because concurrent pushes change stash indices; the drop by hash is attempted only through the single-stash checked transaction, and a refused drop leaves the stash listed and is reported in `stashNotDropped`. Stash-list evidence detects whether changes were saved regardless of Git's output language.
- A setup timeout stops a move before stashing because ongoing setup could overwrite the only remaining copy of carried changes. The worktree and source session stay in place. Only an identical session, source checkout, and worktree input reuses that pending worktree, after verifying it still belongs to the repository; pending retries live only in memory.
- A failed move keeps the destination worktree and branch and reports the exact checkout path. Git can delete ignored files even without force, and a separate inspection cannot catch files written after it.
- Rollback applies the stash once to the source. A failed Apply names the stash to recover. A failed Drop after restoration reports that the changes are back and explains why deletion could not be confirmed. A failed stash-list read after stashing reports how to locate the saved changes.
- Task names belong to worktree branch descriptions and never rename sessions. User-owned names win. Moving a session seeds the new worktree name from its current title, preserving explicit user ownership, because the new branch has no description and agents need not name the same task twice.
- Turn durations use OpenCode event timestamps and retain the first busy event through repeated busy steps. Only fully observed top-level turns are recorded, with subsession activity represented by the parent. Restart or event-stream reconnect discards starts because an end may have been missed; `endedAt` matches OpenCode's idle timestamp so readers can identify the turn.
- Archive rollback reads occupied entries and archived-tree traversal reads a nonempty parent queue. Their occupancy checks expose invariant failures without asserting away missing values.

## Decisions

### Why a remote create keeps the session after a failed prompt

The session ID and directory survive a failed initial prompt, so the hub can still name and nest the session. The machine frees the slot and drops the follower but keeps the owner, as a local operator child keeps its parent. Once OpenCode confirms a prompt, failure to write its separate goal intro is logged and the follower stays. Tracking whether OpenCode admitted a prompt whose answer was lost was rejected as too much machinery for a localhost failure: such a prompt counts as not dispatched, and its result does not come back (known residual).

### Why legacy metadata is pushed with a session's next write and not swept on start

OpenCode stamps `time.updated` on every metadata write. A sweep on start gave every session in `sessions-metadata.json` the start time, so months-old sessions sorted above recent ones and restarted their retention clock. A write a person or a turn causes stamps the session anyway, and reads serve the pending entry meanwhile, so nothing is lost by waiting.

### Why an extension link carries its owner

The ownership marker and link list share one metadata write, so a restart or a failed write cannot separate them. A duplicate does not acquire an owner. User and agent replacements clear the marker, and a copied marker cannot authorize removal in a fork because the marker names the source session. Pre-existing links have no recorded owner.

### Why an absent model is looked up again before it is refused

While OpenCode takes in a changed managed config (a tool switched in Settings),
its catalog lists only its built-in provider: 50 to 80 ms, measured on 2.4.1. A
send in that moment was refused with "Unknown model". `catalog-reload.ts` rereads
only the model list, for at most 3 s (the window reached 1.2 s on a machine at
load 42; the CLI gives up at 4 s), and keeps the last catalog when a reread
fails, so a wrong model is still refused. A default is treated the same: a
list holding only OpenCode's own provider counts no other provider's model as
missing, and when no named model is listed the create waits, then refuses.
Only a user who named no model gets the fallback.

A prompted create with a concrete model also rereads an initially empty list. It checks the destination after setup because setup can make the model available. So for a new worktree or pull request checkout, an empty source list does not stop the checkout, while a model missing from a nonempty source list is still refused before it. If the destination list stays empty, the create returns 503 with the `worktree-created` retry directory and no session exists.

### Why a server-side unread baseline and not marking all old turns unread

The server and VS Code extension share the data directory's `sessions-unread.json` baseline because earlier clients record no viewed watermark. Proxy responses treat turns ending by that baseline as viewed without writing OpenCode; an unreadable existing baseline stays unchanged because replacing it would silently mark newer turns seen. A save failure leaves the process using its in-memory baseline and permits another attempt on restart.

### Why require branch naming in the task-name call and not a prose reminder

An unpushed OpenChamber placeholder branch requires a branch name in the same call because agents can otherwise name the task and omit renaming the branch. User branches, pushed branches, and main-checkout branches remain untouched, and responses explicitly distinguish a kept branch from a successful rename.

### Why retain Linear's legacy kind and not store every tracker as tracker

Linear entries retain `kind: 'linear'` with the provider alongside it while the `/api/linear` alias supports older bundled clients. Those clients discard unknown kinds when writing their lists back, which would erase Linear links stored as `tracker`; readers accept both forms.

### Why measure turn durations on the server and not in the page

The unread duration remains visible after a page closes. The server's continuous event stream observes turns that no open page can measure, and stores their duration in session metadata.

### Why archived sessions' commands stop in the archive operation and not on OpenCode's `session.archived` event

Every OpenChamber archive, from the web server and from the VS Code bridge, passes through the archive operation, and only the web server follows OpenCode's event stream, so the operation is the one place both runtimes share. An archive made in the TUI or another OpenCode client leaves its commands running. Like the Stop button, archive posts a non-resuming note and requests `quiet: true`. OpenCode 2.6.4 suppresses the redundant cancellation notice that would wake the session and potentially its parent. Older servers may still send it.

### Why batch archive requests and not send one per session

Removing a busy worktree archives many sessions before removal. Bounded batches avoid the cumulative request latency of archiving each session separately while preserving individual failures.

### Why resolve fetch per call and not capture it when creating the client

Client fetch resolves `globalThis.fetch` at request time so runtime replacements and injected test implementations take effect for existing clients. Calls without a directory header can use OpenCode's default instance for session-id lookups.

### Why the local SDK contract accepts unchecked metadata and an absent signal

OpenCode 2.3.0 forwards `requestOptions?.signal` to fetch and serializes request
bodies with `JSON.stringify`. Its published types exclude explicit
`signal: undefined` and non-JSON metadata values that this module already passes.
`opencode-client-contract.d.ts` describes those inputs locally; the factory's
overload preserves the SDK implementation and every other client operation.
Tests exercise both inputs through the real SDK and record the fetch arguments.

Metadata uses the loose object's inferred type because its object guard does
not recursively validate values. A merge can retain a `Map`. Legacy JSON
container validation preserves the original parsed object, including session
ids such as `__proto__` that a parser's cloned output could omit. Recursive
merges narrow the previous field only after checking the incoming field, so
scalar replacements do not read inherited getters.

### Why archive batches read ids through `Array.from` and migration through a shared value iterator

Both yield each indexed value without asserting array occupancy, so a sparse
id array keeps its calls and result indices (`map` would skip the holes).
Migration's shared iterator also keeps its concurrency limit. The archive
predicate retains its number check for upstream and injected values, including the previous acceptance of non-finite numbers.

### Why route inputs retain unchecked fields

HTTP bodies and merged settings expose optional unknown fields until the existing
checks narrow them. Optional-property predicates preserve primitive property
reads and inherited fields without claiming validated values. Null send and fork
bodies retain their property-access failure. Metadata and link schemas retain
their loose inferred values, including non-JSON fields.

Catalogue agent names and ids retain their string checks because catalogue
responses and injected clients can omit them. Array checks remain on catalogue
lists, variants, settings projects, hidden models and archive ids. Remembered
effort lookup retains inherited values so the existing enum parser rejects them.

`session-goal/create.js` declares its unchecked creation fields explicitly.
Its null budget default does not establish a null-only input or a validated
numeric return. Session routes validate the budget before calling it; the goal
helper still forwards unchecked input to its persistence callback.

### Why route occupancy checks preserve existing failures

Store construction requires a data directory only when an injected store is
absent. Reusing a session selection requires the existing session id. A null
routing result and a null agent list retain their property-access errors rather
than becoming successful empty selections. These checks expose impossible
internal states without casts or non-null assertions.

The SDK persists agent and model selection on sessions, so both switch calls
precede dispatch. Forks omit `before` when copying the whole session. Worktree
bootstrap opens OpenCode's checkout gate at `git-ready` while setup may continue.
Goal objectives use the typed prompt because command templates are unavailable;
their synthetic reminder follows the user prompt. A returned inbox item id is
required to confirm prompt delivery.

### Why stored unlink candidates keep their loose schema type

Stored unlink candidates use the inferred `storedLinkSchema` type, whose URL,
kind and number may be missing. The shared matcher accepts this partial identity
as well as HTTP entries and preserves unknown snapshot fields. Matching ids
require no URL. Number-based repository matching still throws a `TypeError`
when the candidate has no URL; the explicit undefined guard preserves the
previous property-access error and its message without promising a validated URL.

### Why preserve property guards for external values

File contents, event payloads and thrown values remain untrusted. Timestamp
guards retain the positive safe-integer rule. Property-presence guards box
primitives before checking inherited properties, preserving optional property
reads without claiming an unchecked record shape. OpenCode fork metadata keeps
its loose schema's inferred fields and checks goal objects before reading status.
Directory headers use the client's percent encoding for non-ASCII paths.
