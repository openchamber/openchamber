# Project Context

Server-owned storage for the Project Notes surface: free-form notes, todos, and
plan markdown files.

The managed Chats root (`~/.config/openchamber/chats`) is also one context owner. Every dated per-session directory beneath it resolves to that root, so Notes, Todo, Plans, pinned knowledge, and project memory are shared across ordinary chats without registering Chats as a user project.

## Ownership

| Path | Owner | Contents |
|---|---|---|
| `<projectsDir>/<projectId>.json` | `packages/web/server/lib/projects` (`project-config.js`) | scheduled tasks; personal setup until its first write moves it (see that module) |
| `<projectsDir>/<identity>/setup.json` | `packages/web/server/lib/projects` (`project-setup.js` keys behind `/api/projects/:projectId/config`) | worktree setup, draft starters, project actions |
| `<projectsDir>/<identity>/context.json` | **this module, exclusively** | notes, todos, plan manifest |
| `<repo>/.openchamber/notes-todos.json` | this module, while the personal `notesTodosInRepository` option is on (see *Notes and todos in the repository*) | notes and todos |
| `<projectsDir>/<identity>/plans/*.md` | **this module, exclusively** | plan bodies |
| `<projectsDir>/<identity>/memory.json` | `packages/web/server/lib/agent-memory` | what the agent chose to remember about the project |
| `<repo>/<plansDir>/*.md` | this module (read, edit, delete, move) when the team config names a `plansDir`; the folder is the team's, any tool may write there | shared plan bodies |

`<identity>` is the project's identity id (`storageIdOf`, from
`../project-identity`): every checkout of one repository shares the folder,
and the write queue is per folder, so two checkouts never interleave a write
to one `context.json`. A queued write keeps the folder it resolved when it was
queued (`withPinnedStorage`, scoped to that call through `AsyncLocalStorage`),
so a remap during a reconcile cannot split it and a new request resolves the
current folder. A project without a remote is its own identity. The
legacy config file stays per checkout. `adoptProjectContext` joins one
folder's notes, todos and plans into another's by id when a project's
identity changes; the target keeps its entry and plan file on a clash.

`<projectId>` and `<identity>` in these paths are the bounded stem `projectConfigFileStemOf`
(`packages/web/server/lib/projects/project-id.js`) gives the id: the id itself
up to 200 characters, `path_sha256_<digest>` beyond that, so a deeply nested
checkout gets a folder the filesystem accepts. The folder, the config file,
and the memory file all share that one stem; nothing here composes a path from
the raw id. The legacy-migration read below looks at the bounded config file
for the same reason: a read of `<raw id>.json` would fail with ENAMETOOLONG
and turn an empty project into an error.

The split is the point. Both files were previously one, written by the client
with a whole-file read-modify-write. Adding a server writer to that file would
have made unrelated features (project actions, draft starters) clobber notes
across processes, with no lock able to span both sides. Separate files remove
the shared resource instead of trying to coordinate access to it.

Nothing outside this module may write `context.json` or the `plans` directory.

## Storage format

```json
{
  "version": 2,
  "notes": [{
    "id": "", "body": "", "createdAt": 0, "updatedAt": 0,
    "source": "manual | selection | agent",
    "origin": { "sessionId": "", "messageId": "" },
    "planId": ""
  }],
  "todos": [{ "id": "", "text": "", "completed": false, "createdAt": 0, "planId": "", "dependsOn": [""] }],
  "plans": [{ "id": "", "file": "1700000000-title.md", "title": "", "createdAt": 0 }],
  "planSessions": { "<planId>": { "sessionId": "", "linkedAt": 0 } }
}
```

Notes are entries, not one blob. Version 1 stored a single string; it converts
to a single `manual` note on read (an empty string converts to no notes at
all). The conversion lives in the read path rather than a separate migration
pass so that every reader — including one racing a writer — sees one shape.
Legacy `pinned` fields may remain in existing files but are ignored; attachment
ownership lives in each session's metadata.

`source` records where a note came from, and `origin` links it back to the
message it was distilled from, so a note taken off a chat selection can be
traced to its conversation.

Notes and todos are written through separate routes. That split is what stops a
todo toggle from persisting half-typed notes alongside it, and stops an
agent-authored note from clobbering a concurrent todo change.

Plan links store a **base name**, never a path. The file always lives in
`<projectId>/plans/`, so moving the project storage directory cannot invalidate
a reference and a caller can never address a file outside it. `title` is
denormalized into the manifest so listing plans costs one read rather than one
read per plan; `readPlan` returns the title parsed from the file, which wins if
the two ever disagree.

## Notes and todos in the repository

The personal project option `notesTodosInRepository`
(`packages/web/server/lib/projects`, `resolveNotesTodosFile`) moves notes and
todos to `<repo>/.openchamber/notes-todos.json` (`{ version: 1, notes, todos }`,
the same entry shapes) so Git carries them between machines. Plans, plan
sessions and the legacy migration stay in `context.json`.

- **Switching moves the entries.** While the option is on, notes and todos
  are read from and written to the repository file only. Turning it on moves
  this machine's entries from `context.json` into the file, after the entries
  already there; turning it off copies the file's entries into `context.json`
  and leaves the file, which Git shares, as it is. An entry the target already
  holds (same id) is not added twice: the version moved in replaces it, since
  the target holds at most an older copy from an earlier or failed switch. So
  a retried or repeated switch converges and keeps the edits made since. `switchNotesTodosStorage` does this under the project's write
  lock and commits the option itself (`projects/project-config.js` hands it
  the write): on, the repository file is written first, then the option, then
  `context.json` loses its notes and todos if its local file is exclusive.
  If another project shares it through a symlink, or the server cannot verify
  that cleanup is safe, the local entries stay. Off, `context.json` first, then
  the option. A failure before the option is written leaves it as it was and
  a retry finishes the move. Turning on over a conflicted file fails; turning
  off copies nothing from one, so it stays the way out.
- **A whole list names its store.** Every context read carries
  `notesTodosStore`, an opaque token (`local` or `repository`, then the
  switch count of this server run), and a whole-list todo write
  (`PUT …/todos`: reorder, Clear completed) sends it back. A list read before
  any switch since, including two that land on the same store again, is
  refused with `409`, so one store's list never replaces the
  other's; the panel then reloads. Single-entry writes address entries by id,
  which the move keeps.
- **One store per write.** Each locked write resolves the option once and
  reads and writes that store, so a switch during a write cannot copy local
  entries into the repository file.
- **Each file is written only when its part changed.** A note or todo write
  commits to the repository file alone, and a plan-only change leaves it
  alone, so Git shows no change and a missing file is not created.
- **Deleting a linked personal plan takes two commits.** The repository file
  drops the links first (announced), then `context.json` drops the plan, then
  the markdown goes. A failure at either step still lists the plan, so
  deleting again completes it. A `shared:` plan that is unshared or deleted
  while entries link to it still changes both files in one request,
  `context.json` first; a failure between them leaves stale links.
- **Unreadable is a failure.** A conflicted or hand-broken file, or one whose
  `notes` or `todos` is not a list, fails every read and write of the
  project's context (`500`), so nothing is written over it; a missing file or
  key is empty.

Changing the option announces `openchamber:project-context-changed`, so open
panels read the selected store.

### Why app-data saves follow symlinks

The user controls app data and can place `context.json` elsewhere. Saves
replace its resolved target and retain its mode. If the target holds agent
memory, a context save is refused to protect that document.
Repository-backed `notes-todos.json` saves replace a symlink at the file
path. A checkout could supply that link and redirect a save outside the
project if the writer followed it.

### Why a personal option and not a team setting

Each machine opts in by itself: a teammate who pulls the file keeps their own
notes until they turn the option on, and nothing the repository brings in can
change where this machine saves. Plan ids in the file keep their meaning; a
link to a personal plan that only exists on another machine stays unresolved,
as any stored link to a vanished plan does.

### Why switching moves the entries

A switch that only picked a store showed an empty list on the side just
turned on, and the user's notes looked lost. Turning the option on is the
user saying these entries belong in the repository, so they move there.
Turning it off copies rather than moves, because the file is shared through
Git and removing entries from it would delete them for the team.

## Plan progress

A plan's progress is its `## Steps` checklist: the knowledge tool tells agents
to open every plan with one and to tick a step when it is done, and
`plan-progress.ts` counts ticked and total items in that section only (later
checklists are detail). There is no separate status field to drift from the
file. Listed plans carry `progress: { done, total }`; a plan without the
section, or whose file cannot be read, carries none, and one unreadable plan
never fails the list. `knowledge.save` answers a plan saved without the
section with a `warning`, so the agent adds it in the same turn.

Agents tick steps with their own file tools, which announce nothing, so the
Plans tab re-reads the list while it is on screen. Listing therefore opens and
checks each plan file once: it is read and parsed again only when its identity,
modification time or size changed. Clients receive the counts, never the text.

`planSessions` records the session a plan was last sent to with Implement or
Improve (`PUT .../plans/:planId/session`), so its card leads there. It is a map
beside the manifest because a plan that only lives in the team's folder has no
link to carry it. Deleting a plan drops its entry; a `shared:` plan made
personal takes its entry to the new id. A `null` session id clears the entry;
an omitted one is a validation error.

## Plan links and dependencies

A note or todo may carry `planId`, and a todo may carry `dependsOn`, a list of
todo ids. Both are optional and absent when empty, so existing records need no
migration. On every create, patch and whole-list write an omitted field keeps
its stored value, `planId: null` removes the link and `dependsOn: []` removes
every dependency. The whole-list write reads omission per todo id, so a client
that does not know these fields reorders without erasing them.

Every todo write validates the full candidate list under the project lock:

- A dependency joins two todos with the same non-empty `planId`. Standalone
  todos have no dependencies, and moving or unlinking a todo that would leave
  an edge across plans is refused (`400`).
- Self-dependencies and cycles are refused (`400`). Two concurrent requests
  that each add one half of a cycle serialize on the lock, so the second sees
  the first edge and fails.
- A new `planId` must name a plan in this owner, and a new dependency an
  existing todo (`400`). A stored reference whose shared plan file or todo
  vanished outside the API stays as it is; nothing repairs it. A todo that
  keeps a dependency on a vanished todo also keeps its plan until that
  dependency is removed.
- Deleting a todo, by the item route or the whole-list write, drops its id
  from the todos that depended on it in the same write. Only ids the write
  removes are dropped; a stored reference to a todo that vanished outside the
  API stays.

Deleting a plan unlinks its notes and todos in the same write (two writes for a
personal plan while notes and todos live in the repository, see above), and its
todos lose their dependencies, which could only name todos of that plan. When
`unsharePlan` gives a `shared:` plan a manifest id, linked notes and todos
move to that id in the same write as its session entry. Refused writes change
no file and announce nothing.

### Why deleting unlinks and not refuses

The panel has no control for links: a refusal left a user who deleted a plan
or a todo with a generic error and no way to clear what blocked it, and Clear
completed failed for every finished plan whose steps depended on each other.
A deleted dependency counts as met, the same as a completed one.

## Shared plans

Every `.md` file in the repository plans folder is a plan too: `.openchamber/plans`
by default, or the `plansDir` the team config (`<repo>/.openchamber/project.json`,
see `packages/web/server/lib/projects`) names instead of it (the custom folder
replaces the default outright; moving files between the two is the user's job). `readContext` appends them after the personal ones,
each marked `source: "shared"` (personal ones get `source: "personal"`), and
reports the folder as `sharedPlansDir`. When the folder cannot be resolved or
listed (an unreadable or broken team config, an unreadable folder), the context
still carries notes, todos and personal plans, leaves out every shared plan,
and names the reason in `sharedPlansError`; the client keeps the shared plans it
last had and shows the reason. Failing the whole read instead made a merge
conflict in the team config take the notes and todos down with it, and made a
personal plan saved meanwhile report failure after it was written. An
operation on a shared plan still fails with that reason. A shared plan is addressed as
`shared:<file>` when no manifest entry claims it; its title is parsed from the
file on every list, and `readPlan` / `updatePlan` / `deletePlan` work on the
file directly (an update writes the raw document verbatim, so a plan another
tool wrote keeps its shape). `setPlanPinned` is `404` for such a plan.

A plan the user moves there keeps its id: `sharePlan` moves the markdown into
the folder and keeps the manifest entry with `shared: true` (the flag says
which folder holds the file), so a session that attached the plan still finds
it, and the file is listed under that id instead of `shared:<file>`.
`unsharePlan` moves it back and clears the flag; a plan that only ever lived
in the team's folder gets a manifest entry (and an id) on the way in. A name
collision gets a numeric suffix. Sharing is refused only when the checkout cannot be located.

## Routes

| Method | Route | Notes |
|---|---|---|
| GET | `/api/project-context/:projectId` | full context; missing file is `200` empty |
| PUT | `/api/project-context/:projectId/todos` | replaces the whole list (reorder, clear completed); returns committed context |
| POST | `/api/project-context/:projectId/todos` | `201`; takes `{text, id?}`, adds one open todo before the completed ones; the panel sends the id its row already shows, and a taken or missing id gets a fresh one; returns committed context |
| PATCH | `/api/project-context/:projectId/todos/:todoId` | takes `text` and/or `completed`; completing moves it last, reopening puts it before the completed ones; returns committed context; `404` when unknown |
| DELETE | `/api/project-context/:projectId/todos/:todoId` | returns committed context; `404` when unknown |
| POST | `/api/project-context/:projectId/notes` | `201`; takes `{body, source?, origin?}` |
| PATCH | `/api/project-context/:projectId/notes/:noteId` | patches `body`; legacy `pinned` input is ignored by session knowledge; `404` when unknown |
| DELETE | `/api/project-context/:projectId/notes/:noteId` | `404` when unknown |
| PATCH | `/api/project-context/:projectId/plans/:planId` | legacy project pin state only; session attachment uses session knowledge; `404` when unknown |
| GET | `/api/project-context/:projectId/plans/:planId` | `404` when the link or its markdown is gone; the answer carries `path`, the markdown's absolute path, so comments on the plan name the file to the agent (reads and writes stay id-addressed) |
| POST | `/api/project-context/:projectId/plans` | `201`; takes `{title, body}`, never a path |
| PUT | `/api/project-context/:projectId/plans/:planId` | takes the whole `{raw}` document; `404` when the link or its markdown is gone |
| DELETE | `/api/project-context/:projectId/plans/:planId` | `404` when unknown |
| POST | `/api/project-context/:projectId/plans/:planId/share` | moves the plan into the shared folder; `400` without one, `404` when unknown |
| POST | `/api/project-context/:projectId/plans/:planId/unshare` | moves a `shared:` plan back; `404` when unknown |
| PUT | `/api/project-context/:projectId/plans/:planId/session` | takes `{sessionId}`, the session the plan was just sent to; replaces the previous one; `404` when unknown |

**Body parsing is attached per route.** This server has no global JSON parser:
`core-routes` parses only an allowlist of `/api` path prefixes so the generic
OpenCode proxy keeps an unread request stream, and every other `/api` request
passes through untouched. A write route that forgets `express.json()` therefore
sees `req.body` as `undefined` and rejects every request as a malformed body —
which is exactly how this shipped once. `routes.http.test.js` mounts the routes
on a bare express app so that failure mode fails the suite instead of the user.

`projectId` is validated against `/^[a-zA-Z0-9._:-]+$/`, which rejects
separators and traversal. Validation failures are `400`; malformed stored data
and I/O failures are `500`.

## Change notifications

### Personal account imports

`importPersonalEntry` checks the current item under the context lock and
preserves its ID and timestamps. It defers while the checkout uses repository
storage or while a todo needs a plan or predecessor that has not arrived.
Imports use the personal document writer, with the same todo graph checks
as local edits.

`importPersonalPlan` checks the raw markdown and manifest entry under the
context lock. It replaces the markdown atomically, commits the manifest,
and restores the previous body if the manifest write fails and the file
still contains the import. Importing past an occupied filename is refused.
An ordinary text save advances the manifest edit time even when its text
stays the same, so the conflict picker can choose the local version.
Pinning and session linking do not advance that time.

The store subscription receives a user hint for panel mutations. Imports and
agent changes announce their commit with no hint.

After `writeContext` atomically commits `context.json`, the runtime calls its optional `onChanged(projectId)` dependency. The server broadcasts `openchamber:project-context-changed` with `{ projectId }` on the existing OpenChamber control stream. It carries the path-derived owner id, not the bounded storage stem or any note content. Failed writes and missing-entry no-ops announce nothing. Updating or deleting a shared plan through the API announces the same way after the file write, since shared plans have no manifest entry.

Clients re-read authoritative context for the visible owner. This is a commit notification, not a filesystem watcher; direct changes to shared plan files outside the API retain their existing read-on-open behavior.

## Invariants

- **Plan files are opened, never followed.** Every read and write of a plan
  file (`plan-file.ts`) opens it without following a symbolic link and without
  blocking on a FIFO, then checks the open handle is a regular file; a link or
  any other kind of file reads as missing, so a plan in a team repository
  cannot read or overwrite a file outside it. Writes go through that handle
  (truncate and write) instead of reopening the path. Platforms without
  `O_NOFOLLOW` compare the handle's identity with an `lstat` taken before.
- **Plan reads are bounded before buffering.** A plan file is read up to
  `PLAN_FILE_MAX_BYTES` (four bytes per character of the body limit). Opening a
  larger plan fails with HTTP 413 and `code: 'plan_file_too_large'`
  (`PLAN_FILE_TOO_LARGE`), so clients can tell it from other read failures; the
  list shows its title from that prefix and no progress.
- **Sharing never lands on an existing name.** A free name is one `lstat` does
  not find, so a dangling link counts as taken, and the cross-device fallback
  copies with `COPYFILE_EXCL`.
- **Plan file identity includes its folder.** Personal and shared plans may
  have the same base name because their files live in separate directories.
- **Store tokens include a server-run prefix.** A token from an earlier run
  cannot match the current store merely because its switch count is the same.
- **The summary cache leaves read failures to its caller.** A missing file
  clears its cached summary and returns no summary; other errors propagate so
  callers retain control of whether the plan list fails.
- **Sharing moves the markdown before updating the manifest.** If the manifest
  write fails, the file remains visible as `shared:<file>` and the personal
  entry reads as gone.
- **Moved plans require a resolved shared folder.** When the project loses that
  folder, those manifest entries are omitted from the list and their files
  cannot be addressed through the personal plans directory.
- **Plan pin writes patch only pin state.** A pin change cannot roll back a
  concurrent edit to the plan.
- **Todo creation accepts the panel's displayed id.** A check sent before the
  creation response arrives addresses the same todo; a missing or taken id
  receives a fresh one.
- **Missing is not malformed.** A missing `context.json` (or repository notes
  file) is authoritative empty data. Unparseable JSON is a failure that propagates as `500`, so the client
  preserves what it already has instead of rendering an empty panel over intact
  data on disk.
- **Writes are serialized per project** through an in-process lock, and land via
  write-to-temp + rename so a crash cannot leave a half-written file.
- **`readContext` never takes the lock.** Every mutator calls it while already
  holding the lock, so locking there would deadlock. The legacy migration it can
  trigger is safe unlocked: both writes are atomic renames of identical content.
- **Plan create writes markdown before the manifest entry**; delete removes the
  manifest entry before the file. Either partial failure leaves an unreferenced
  markdown file, which is inert. The reverse order would leave a manifest entry
  that renders as a plan and fails to open.
- **Plan update takes the raw document, not title + body.** The editor owns
  the file verbatim; reassembling it from parsed parts would rewrite the
  heading and reformat what the user typed. The manifest title is re-derived
  from the saved content, and the file name never changes with the title — it
  is the stable identity behind the link. Renaming it before the manifest write
  succeeds could strand the markdown if that write fails.
- **Plan update refuses to recreate a deleted file.** If the markdown vanished
  underneath an open editor the link is already dead; writing would resurrect
  content the user believes was discarded, so it returns `404` instead.
- **A note patch touches only the fields it names.** Pinning sends `pinned`
  alone, so it cannot roll back an edit that landed between the two requests,
  and editing does not reset a pin. Editing bumps `updatedAt`; pinning does not,
  because a pin is not a change to what the note says.
- **A note body can be clamped but never blanked.** An empty body is rejected
  rather than stored, since a note with nothing in it is indistinguishable from
  a delete the user did not ask for.
- **Panel item writes touch one todo.** The panel sends a check, uncheck,
  add or delete as one item route, applied to the list as it is on disk, so a
  todo an agent added since the panel's last read survives it. Only a reorder
  or "clear completed" sends the whole list.
- **Agents write conditionally; the panel does not.** `updateNote` and
  `updatePlan` take an optional `expectedBody` / `expectedRaw` and answer `409`
  without writing or announcing when the stored text differs; `updatePlan`
  takes the stored text as unchanged when it equals `expectedRaw` or the form
  `createPlan` stores for it, trailing whitespace aside. Only the agent
  tool passes them (`../openchamber-control/project-knowledge.js`): what the
  user types in the panel is saved over an agent's change, and an agent that
  read before the user's save is refused and reads again.
- **Notes are capped at 200 per project.** Past that, creation fails loudly
  instead of silently evicting the oldest entry.
- **Per-entry sanitization never fails the whole read.** A malformed todo or
  plan link is dropped; the rest of the context still loads.

### Why the plan comparison accepts the text a plan was created from

`createPlan` stores a plan as `# Title`, a blank line and the trimmed body, with
LF line endings and no trailing newline. An agent that saved a plan and revises
it passes back the text it sent. That text usually ends in a newline, and it may
put its first heading or list straight under the title line. Exact equality
answered it `409 Plan changed; reload before saving` on its first revision,
though nothing had changed. So `writePlanFile` takes the file as unchanged when
it equals `expectedRaw`, or the form `createPlan` stores for `expectedRaw`
(`parsePlanMarkdown`, then `formatPlanMarkdown`), with trailing whitespace
ignored on both sides. The comparison reuses the code that stores a plan, so it
follows that code when it changes. A plan the user edited since, or an
`expectedRaw` that went stale, equals neither form and still counts as a
change. Comparing with `trimEnd` alone left the missing blank line after the
title as a `409`. Storing the agent's text as sent would have left the
comparison alone and changed the stored text of every plan an agent saves.
Trailing whitespace goes through `trimEnd` because a regular expression such as
`/\n+$/` takes quadratic time on a run of newlines: 0.3 s for 20,000 of them
and 7.6 s for 100,000, on text that arrives in a request.

## Legacy migration

`projectNotes`, `projectTodos`, and `projectPlanFiles` originally lived in
`<projectId>.json` (the bounded name, see Ownership). On the first read with
no `context.json`, those three keys are moved out and deleted from the
client-owned file; every other key is preserved untouched.

Plan links carried absolute paths. Migration converts each to a base name. A
file already in the plans directory is used in place; one referenced from
elsewhere — a stale path left by an earlier project id — is copied in rather
than dropped. A link whose markdown cannot be found at all is discarded, since
it could not have been opened either way.

The legacy keys are removed only after `context.json` is durably written, so any
failure simply leaves the migration to run again on the next read. Repeat and
concurrent reads converge on identical content.

## TypeScript boundaries

`contracts.ts` owns the stored and public context shapes, mutation inputs and
injected filesystem dependencies. File and mutation inputs keep unvalidated
fields until their existing sanitizers or validators run. Optional stored links
stay absent when cleared; a mutation's explicit `null` still removes a plan link.

### Why sanitizers are boundary parsers

Stored JSON can contain malformed entries and legacy note strings. Zod transforms
retain the existing sanitization and timestamp defaults while producing the
typed lists used by mutations. Record guards establish only that fields can be
read; each field remains untrusted until its existing validation runs.

### Route conversion contracts

`registerProjectContextRoutes` imports application and response types
from `../shared/http-contracts.js`. The shared Express declaration supplies the
existing JSON middleware factory. Route parameters name the fields Express
matches; request bodies remain unknown until their existing checks pass.

### Why store tokens remain unchecked until comparison

The route's regular expression coerces a supplied store token to text. A list
such as `["local:token"]` can pass that check, but the runtime compares the
original value strictly with the current token and refuses it with `409`.
`saveTodos` therefore accepts an unchecked store value until that comparison;
declaring it a string or coercing the value passed to the runtime would
misrepresent or change this behavior.

## Cross-module contract

`packages/web/server/lib/settings/settings-runtime.js` merges project storage
when a project id changes. Its `mergeProjectContextFiles` step must run before
`moveDirectoryContents`, because that mover only renames into a free
destination and would otherwise discard the old `context.json` whenever the
destination already had one.

`mergeProjectContextFiles` merges every list by identity and deliberately does
not convert a version 1 string note: this module owns that conversion, and
doing it in two places would mean two definitions of the same migration.

`mergeProjectConfigData` still merges the legacy `projectNotes` /
`projectTodos` / `projectPlanFiles` keys. That is deliberate: a project whose
context has not been migrated yet keeps its data in `<projectId>.json`, and the
migration picks it up from the merged destination afterwards.

## Tests

- `runtime.test.js` — storage, sanitization, migration, locking, plan lifecycle, repository notes and todos.
- `routes.http.test.js` — status-code mapping, payload validation, failure surfacing.
