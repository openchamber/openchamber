# Agent switch

`begin` handles a session agent switch.
It follows `web/server/lib/session-knowledge/routes.ts`: pass the decoded route
parameter, raw directory header or `""`, and the UTF-8 JSON body or `.None`
when the JSON parser does not apply. The adapter handles content type,
decompression, charset, BOM and the 1 MiB stream limit. Reject `InvalidJson`
with 400 and `TooLarge` with 413. A nonempty agent includes whitespace.
Malformed percent encoding keeps the whole header. The query never supplies
the directory for this hook.

The parser validates the whole document with a depth budget derived from
the byte limit. It only decodes the final top-level `agent` string. Normally
`Target.agent` is plain UTF-8. When `agent_is_json` is true it is a complete
quoted JSON token containing unpaired UTF-16 escapes. Pass that token directly
to a JSON-aware collector without quoting it again. Copy both fields into
`Knowledge` for the same target. If a collector requires scalar UTF-8, report
the sync as failed and forward the original request. A replacement character
or the literal text of an escape could select another agent.

Keep one switch per request. Serialize syncs per runtime and session before
reading metadata, through the last write. Authorize the switch independently,
including when sync is skipped. Bind the session to its actual project and
location before looking up knowledge. Header text alone grants no access.
On a pending `target()`, await sync for that exact next agent and directory
with no response style argument. Pass its boolean to `complete`. A missing
instruction service or failed collection completes with false. Only a true
`forward()` permits dispatch of the original request, once. A failed sync
still permits dispatch. An authorization failure must discard the switch.

## Instruction adapter

`Switch.sync` applies the `syncOnce` comparison from `session-knowledge/runtime.ts`
and calls `complete` itself. Supply the trusted owner scope separately from
the collected `Knowledge` and `Current` list. Use a stable nonempty project
owner identifier, including for Chats. `WrongScope` and `WrongStage` are
integration errors. Stop without writing or forwarding.

The collector owns session pins, project reads, memory filtering, plugin proof,
permission evaluation for the next agent followed by session overrides, and
text rendering. Supply final `buildKnowledgeEntries` strings for that target.
Omit unavailable sources, pass `""` to remove, and use `Tools.Unknown` for
unresolved plugin or agent rules. `Tools.Absent` clears tool instructions.
`Tools.Worker` takes the worker guidance. Switches always preserve response
style and other plugins' entries.

Use `.None` for a failed instruction list. `.Some` with zero entries means
the session has none. Return false for a failed write. The synchronous
adapter attempts every change in order. For asynchronous transports call
`writes` once, settle every returned operation as the web runtime does,
then `complete` with their aggregate success. Never reuse snapshots between
requests. No HTTP, persistent storage or global state lives here.

## Scenarios

The tests use disposable in-memory snapshots. Web counterparts are
`session-knowledge/routes.test.js` ("an agent switch") and `runtime.test.js`
("only updates changed entries", "the agent the session is about to switch to",
"an agent OpenCode does not know", "a Squad worker").

## Summary and pin persistence

`GET /api/session-knowledge/summary` and `POST /api/session-knowledge/pin`
use the same authorized `Scope`. Use `clean` on the single-string query
values `directory` and `sessionId`, treating absent or repeated values as
empty. An empty directory answers immediately. Session-less reads skip
metadata. An unresolved project has an empty project ID. `Metadata.Read`
takes the session metadata object, not the OpenCode response envelope.
Use `{}` for a session without metadata, `Missing` for a missing session
and `Failed` for an unavailable read. A failed summary returns 500 so the
client can retain the previous panel.

Call `needs_context` before loading project notes and plan titles. Supply
only the matching project's data, in source order. Never read plan bodies
to build a summary. Missing or disabled memory counts default independently
to zero. Copies are held by the session and still appear without a project.
Only local notes have an `origin` field. When shared plans could not be
loaded the reply names unresolved pins so clients can keep them.

OpenCode owns persisted pins. Serialize `pin` → session metadata read →
`prepare` → write → `finish` per runtime/session with all other metadata
writers. Verify the session directory and access before reading and before
committing. Use the existing metadata store with `update.patch`, or pass
`update.metadata` as the complete metadata object to `session.update`
under the same serialization. Never write both. Preserve the legacy
metadata migration and stored-field hooks in the adapter. After a successful
write publish `openchamber:session-metadata` with the merged metadata.
On error use `Saved.Failed` with the public error message if available,
discard the update and read fresh metadata before retrying. No in-memory
pin state survives a call. On restart or a session change read the new
session's metadata again.

Pin requests take UTF-8 JSON up to 1 MiB. The adapter handles body parsing
errors and unsupported media types. IDs and paths must be scalar UTF-8.
Copy text and titles stay as JSON tokens, including unpaired escapes.
The response body is already JSON. Pass it through without re-encoding.

## Project-backed summary

Grant `Dep { name: "ocknowledge", caps: [.Fs] }`. Use `project_root(directory,
managed, configured, primary)` with absolute normalized paths. The first
containing Chats root wins, then an exact registered directory, then the
primary worktree root or the requested directory. In a single-root stand
the authorized root is sufficient. Set `Scope.project = project_id(root)`
before reading metadata. Pass that same scope and the metadata to
`read_summary(owner, metadata, sources)`. `Sources.root` is the resolved
project root. Authorize it separately when different from the session
directory. `Sources.profile` is the private data directory. Supply Unix
milliseconds as `now_ms` and set `memory_enabled` only when the current
base settings have `agentMemoryToolEnabled === true`.

For a managed chat, `Scope.directory` stays at the session leaf that Core
reports. `Scope.project` uses the shared Chats root. The panel can therefore
read the same notes and memory in another chat, while each session keeps
its own pins. Sharing this store never grants file access to other leaves.

The path ID is `path_` followed by unpadded base64url of the UTF-8 path.
Pass the current reconciled `storageIdOf(projectId)` as `storage_id` when
available. Otherwise the reader uses the saved Git identity from
`project-identities.json` or the path ID. It does not probe Git or migrate
storage. Storage keys longer than 200 characters use `path_sha256_` and
the lowercase hex SHA-256 of the key. `projects/<storage stem>/context.json`
owns notes and plan links. Per-project `memory.json` lives beside it, global
`memory.json` at the profile root. Missing context is empty, broken context
fails a pinned read, and memory scopes fail independently. Summary counts
include flagged memories as in `readAll`; memory content is never returned.

`identity_view(profile, id)` returns the public identity document for one path
ID, including the other path IDs under the same storage identity. Records are
validated one by one as the web registry does. `.None` means the registry is
unreadable. Report it as a failure, never as a project without an identity.

Set `checkout` only for an authorized, stable checkout. Repository notes
require `notesTodosInRepository` in `projects/<path stem>.json` and come
from `.openchamber/notes-todos.json`. Shared titles come from pinned Markdown
files in `.openchamber/plans` or the directory in `.openchamber/project.json`.
Personal plan titles come from the stored links. Legacy note lists can be
read without writes. Migrate legacy `projectPlanFiles` through the storage
owner first: the summary reader never follows their external paths.

The stand expects stable canonical directories and UTF-8 files of at most
16 MiB, with up to 1024 JSON containers. It rejects symlink components and
opens files without following the last link. Protect parent directories
from replacement during a request. It does not serialize concurrent writers
or reconcile identities. Recheck access after an owner change.

## Explicit sync

`pinned_text` renders the `openchamber.pinned` entry with note and plan bodies
as `buildPinnedBlock` does. `.None` means a source could not be read: keep the
stored entry. "" removes it. `sync_writes` compares it, the response style
and the supplied `render`, `secrets` and `cards` entries with the session's current list.

The local server reads Core's agent permissions after plugin activation and
applies the session rules last. Agent switches use the incoming agent. A
missing ruleset preserves existing entries. A confirmed denial, disabled tool,
worker restriction or missing managed channel removes both page entries.
Only a lead with access to the control tool gets lead-specific asking guidance.

## Team entries

`openchamber.team-rules` and `openchamber.authority` are instruction entries,
so they hold for later turns, after a compaction and after a restart. `team`
derives the owner from the session's own metadata. Two rules decide what a
sync may write:

- A child's authority comes from its metadata. A squad worker's authority
  belongs to one task, so only the dispatch of that task sets it.
- Rules of an owner on another computer arrive from that hub. A sync here
  leaves them alone and never reads a local file instead.

A session without an owner loses both entries, which is how taking a session
over removes them. `.None` rules mean the owner's file could not be read and
keep the stored text. An empty or missing file removes the entry.

The server reads `leads/<sessionId>.team.md` in its profile and only for a
session that is still a lead. Every prompt syncs first. An edit is found by
comparing file identities once a second and reaches open children and workers
as instruction writes, never as a message. `team_sync` reads the file again
after writing, because an older sync may finish after a newer edit.

For other computers the hub sends `workflow-agent.team-rules` and repeats it
with a growing pause until the machine answers. After a start it sends once to
all, because an edit may have been made while the server was down. The machine
checks each member against its own metadata: the paired computer and the owning
session or squad must both match. A start or follow-up carries `team` with the
request. It stays out of the request fingerprint, since a retry after an edit
is still the same turn.
