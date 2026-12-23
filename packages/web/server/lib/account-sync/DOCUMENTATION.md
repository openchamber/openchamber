# account-sync

## Ownership

This module is the one sync engine for account storage: per `(account, keyspace)` it scans local stores through adapters, pulls encrypted objects from `/v1/sync`, reconciles, applies, and pushes. It owns the device-side sync state under `<data>/account-sync/<keyspace dir>/`, the round order, the delete guard, first-sync handling, scheduling, status, and the change channel client used only by the development sync config (`readDevSyncConfig`). With real accounts the engine gets channel messages from `account-keys` (`onChannel`), whose socket is the shared per-device hub in `../openchamber-account/channel.ts`.

It does not own keys or ceremonies (`account-keys` provides a `KeyAccess`), byte formats and crypto (`@openchamber/account-core`), or the stores themselves (each kind has an adapter that goes through its owning module). The server exposes status, per-kind switches and first-sync choices while the Account page and production key wiring are separate.
It does not own keys or ceremonies (`account-keys` provides a `KeyAccess`), byte formats and crypto (`@openchamber/account-core`), or the stores themselves (each kind has an adapter that goes through its owning module). The server exposes sync routes and per-machine kind switches. The Account page and production key runtime are separate work.
The key runtime provides `KeyAccess`, `@openchamber/account-core` owns byte formats and crypto, and each adapter goes through the owning store. The development server registers the status, per-kind switches, first-sync choice, and conflict routes when it starts.

`test-support/` holds the fake sync server, a folder adapter and an in-memory key access. The fake server implements the `/v1/sync` protocol as the plan describes it and is the reference the backend's `KeyspaceDO` has to match.

To run `test-support/stands/staging.ts`, set `OPENCHAMBER_ACCOUNT_API_URL` and `OPENCHAMBER_ACCOUNT_SITE_URL`, and pass `--api-dir <openchamber-website>/apps/api`. `--api` can also supply the staging API.

## Invariants

- Absence never deletes. A local delete is only an item missing from a scope the adapter lists as `complete`; a failed `list()` stops the round. A remote object missing after a snapshot marks the local item `orphaned` and uploads it again.
- For keys an adapter claims with `recordedDeletes.matches`, scope completeness plays no part: a missing item is a delete only when `list()` reports its key in `deletedKeys` (a delete the owning store recorded when it deleted the item). Any other missing item is held, whatever the engine state says. A pending delete of a claimed key is held while its key is missing from `deletedKeys`, also when this device never had a synced base for it. A record stays until the account has the delete or holds no live copy this device had and the item has no unsent change; once the round's state is saved, the engine passes those keys to `recordedDeletes.forget`. A namespace state written before `pausedDeletes` existed is converted once, before the first listing. Its unsent deletes (dirty or deferred items with `localHash` null and a live remote) become the paused set when they trip the guard and are not the confirmed set. Those of claimed keys were only inferred from absence, so they go back to held copies and are never turned into records. The converted state is saved before the listing, so a round that fails later cannot replay the conversion.
- The apply journal keeps the content hash of every item it is about to create (`imports`), carried over until a round saves its state. When a later round imports newer content over such an item, its hash is replaced only after `apply()` returns, so a stop before that write cannot make a delete of the old copy win over an edit this device never had. When the process stopped between the write and that save, a recorded delete of the item wins over the replayed import only if the account still holds that same content. An edit made since is imported.
- The cursor moves only together with the item state it produced: state, base and cursor are written after `apply()` returns, and after each successful commit. A process killed anywhere re-pulls from the old cursor; an item whose local copy already equals the remote one is only recorded (`record`), and a commit whose answer was lost comes back as the device's own object with the same digest.
- Every pulled object passes `acceptObject` (oid derived from the header key, `q` and digest against what this device saw, generation and cutover manifest) before it can reach an adapter. Rejected objects are listed in status and never applied.
- An object written with a newer `schemaVersion` is held (`needs-update`), kept in `pending/`, and the local copy is never uploaded over it.
- An upload's `q` is the highest `q` this device knows for the object plus 1; after a merge or a conflict the remote side's record is taken first, so the upload lands above both.
- An item whose scope the adapter could not read (not listed, its scope not `complete`) is held: its unsent local edit is not uploaded, never as a delete, and a remote change to it waits in `pending/` as `deferred` until the scope reads again.
- A conflict stays a conflict until it is resolved explicitly (`resolveConflict`, `POST /api/openchamber-account/sync/resolve`). Writing the chosen text through the owning store and then resolving uploads it above both sides; any other local change (a pin, a rename) leaves the conflict open. "Keep mine" is a resolve without a write. The resolve carries the `token` that `GET /sync/conflict` or `/sync/plan-conflict` returned; when another pull replaced the remote side meanwhile, the resolve answers 409 and the picker reloads.
- An item counts as held when its scope is not complete and this device has a local copy or a synced base for it, so a deletion noticed earlier is not sent while the store cannot be read either.
- Items an adapter keeps local on purpose are reported by `list()` as `skipped` with reason `machine-bound`, and the status lists them.
- Outgoing deletes over the guard (more than 10 and 30 percent of live objects, or more than 100) pause the push until `confirmDeletes` is called with the token of that exact set. The state keeps the paused keys (`pausedDeletes`): a later set that still contains one of them pauses again, whatever its size, until that set is confirmed. A paused key leaves the list only when its commit succeeded or it stops being a pending delete, so a failed or conflicting commit after a confirmation keeps the batch paused (its item came back, or the account deleted it), so part of a held batch coming back, or turning unreadable for a while, cannot release the rest.
- `secrets` and `ssh-keys` sync only when policy allows `accountSyncSecrets`; nothing syncs when `accountSync` is off. The engine checks this, not the adapter.
- A round never throws to its caller: failures become the namespace's `error` in status.
- A commit refused with `generation_stale` or `423 rotation_required` asks the keys for a refresh, which runs or waits for the rotation, and retries the round.
- After a rotation a full round uploads again, unchanged, the synced items that are still under an older generation, at most 200 a round, and at once any the new cutover manifest does not list as this device has them. History objects are never re-encrypted.

## Decisions

### Why the journal is a marker and recovery relies on re-pulling

Replaying a journal of half-applied operations needs the adapter to be able to tell which ops landed. Re-pulling from the unchanged cursor gets the same answer from data the engine already trusts: an applied op shows up as local equal to remote, an unapplied one is applied again with its expected revision. The journal only forces a full re-read of local items in the next round, so a fingerprint that did not change cannot hide a write made just before the kill. The crash tests kill a real process at every checkpoint.

### Why idle kinds get pull-only rounds

Memory, notes, todos and plans upload only when no session runs, yet they must still receive other devices' changes. The scheduler runs pull-only rounds for them on channel messages and the ten-minute net, and a full round only when their upload is due.

### Why adapters report `scopeOf(key)`

A remote object for a key this device never saw needs a scope before it is applied or deferred, and the logical key's first component is not the scope for every kind. The adapter knows its own key layout.

### Why removing a kind marks its tombstones

"Remove this kind from my account" (`retire.ts`) reads the kind from a fresh snapshot, writes a tombstone for every live object with `m.retired: true`, and writes the reserved `$state` object `{ retired: true }` in the same commit when everything fits in one, or first when it does not, so a peer never sees the tombstones of a removal without its marker. A device that reads the marker stops syncing the kind and keeps its files; a device that keeps pulling the kind and reaches a retirement tombstone treats it as "the account dropped this", never as a person's delete: it uploads its local copy again. That keeps a machine that was offline while the kind was removed and brought back from deleting its files. A removal that fails halfway on a large kind leaves the marker and some objects; removing again from a machine that still syncs the kind finishes it. A retired device still pulls the kind each round and resumes on its own when `$state` says `retired: false`.

### Why export reads the account, not the local files

Export (`export.ts`, `POST /sync/export`) snapshots every namespace from the service, verifies and opens every object with this device's keys, and writes the live ones: JSON for settings and lists, markdown for memory, plans as they are. It shows what the account holds, including kinds this machine does not sync. Secrets go in only when asked and allowed by policy; the whole export is refused when policy turns sync off. Names that do not fit a tar header go under `long-names/` with a map in `long-names.json`.

### Why resolving a plan conflict is one engine operation

The picker shows the remote side (its digest is the token) and the local side (its hash travels back as `local`). `POST /sync/plan-resolve` runs inside the engine's queue: it checks both, writes the merged text through the plans store with the shown local text as `expectedRaw`, and only then marks the item dirty. A pull between showing and resolving answers 409 instead of overwriting what the person never saw.

### Why `@openchamber/account-core` is copied into the server build

The published `@openchamber/web` cannot depend on a private workspace package, and the desktop app bundles the server with every package left external. `build:server` compiles account-core and copies its `dist` to `build/server/vendor/account-core`, then points the built server's imports at that copy (`scripts/build-server.mjs`). npm, the desktop bundle, Docker and Nix all ship `build/`, so none of them needs anything of its own; in development the server imports the workspace package as usual. Publishing account-core instead would make the formats a public package before the account direction is announced.

### Account sync in the test runtime

The development server connects account sync only when it has a stand
configuration or an account that holds keys on this machine.

### Why the fake server lives here

The backend for these routes is built separately. The engine is proven against a server that follows the plan's protocol, including paging by whole versions, `410 cursor_expired`, staged blobs and `409` on a stale base, so the backend has one concrete reference to match.

## Adapters

The personal library uses a 5-second upload debounce. These adapters run on
the OpenChamber server for web, Electron, hosted mobile and Capacitor clients.
The VS Code extension host does not run the sync engine. `accountSync` gates
library transfers at the engine. A first sync with data on both sides uses
the engine's existing choice, status and backup paths.

### themes

`<themeId>` carries canonical custom-theme JSON, keyed by its metadata ID.
`<themeId>/background` carries image bytes and the referenced filename. The
strict disk listing does not consult the visible theme list or the runtime's
last-valid cache. Built-in themes, machine-local image paths, font files and
served asset revisions stay local. The runtime uses the theme-package queue
to check both revisions before replacing a theme and its background. An image
without a matching reference is deferred. Removing a reference leaves the
file available to any local consumer.

### magic-prompts

`overrides` carries only global fields. A three-way merge compares each prompt
ID independently using the observed change times. Project and effective
prompts never enter the item. UI writes and imports share the prompt runtime
queue. A post-write hook wakes sync, with a user hint for UI changes.

### snippets

`global/<file>` carries markdown as stored, including frontmatter and its
original formatting. The filename is lowercase to match case-insensitive
snippet lookup. The `snippet` folder takes precedence over `snippets`. Project
snippets stay with their project. The store uses the OpenCode atomic writer
and sync watches for edits made outside the app.

### agents

`global/<file>` carries user markdown from `agents`, with `agent`, `modes`
and `mode` as legacy roots. Project files, built-ins and JSON config entries
are outside this adapter. The file watcher includes over-limit items in the
scan so the engine reports them without uploading them or inferring a delete.
Synced changes cannot overwrite an over-limit local file. The read stops after
the first byte over the engine's limit.

### commands

`global/<file>` carries user markdown from `commands` and its `command`
fallback. Project commands and JSON config entries stay outside this adapter.
The shared file adapter preserves the file body and executable bit and watches
editor changes.

### skills

`<skill>/<relative path>` carries authored files from the user's OpenCode and
Agents skill directories. `<skill>` carries the source, source ref, selected
repo path and resolved Git commit for an installation. The existing installer
fetches and verifies that exact commit before copying files. Provenance is
recorded before the install returns to callers, under the skill mutation
queue. Installed bodies are excluded even when an older provenance record
has no commit. Project skills, built-ins, credential-bearing URLs and
machine-local sources stay local. An authored folder that shares a ref's
name or an installed folder with local edits holds the incoming change for
review. A local marker binds a provenance record to the installed folder.
Renaming the local folder keeps the original synced ref and key. If a
staged deletion is interrupted, the live provenance record restores the
folder before the next scan.

### plugins

`<file>` carries a global plugin file; `ref/<package>` carries the portable
package ref. `switches` carries the disabled portable package resources as a
set. Plugin options, custom and project configs, absolute paths and local
plugin switches stay local. An explicitly empty portable set can clear the
last disabled package without treating local-only switches as sync data.
The OpenCode config and switch store retain their
own atomic writers, and an imported switch refreshes managed config.
External OpenCode's policy entries are outside the managed switch file.

### skill-catalogs

`<catalog id>` carries a custom catalog's label, portable source and exact relative
subpath, including spaces. Git identity is a device selection and never enters the object. A
feature write to settings preserves the local identity on a matching catalog.
These adapters run on the OpenChamber server for web, Electron, hosted mobile and Capacitor. VS Code has no account-sync server. The server exposes per-machine switches and deferred or skipped items through `/api/openchamber-account/sync/status`.

### secrets

`provider/<integrationId>` holds a stored OpenCode API key. The SDK's stored-credential list is separate from launch-environment projection. A provider with multiple stored keys is left alone until there is one unambiguous key for the sync slot. The import leaves any OAuth login selected and intact.

`env/user/<NAME>` and `env/project/<P>/<NAME>` hold saved environment variables and secrets. Project imports wait for a local project with identity `<P>`. Project commands and agent settings stay local. `git-identity/<id>` holds the portable profile with its ID, with signing paths under home rewritten. Legacy private fields remain local. `extension/<id>/<account>` holds a static source-control extension credential and preserves its credential ID. The source-control importer updates only the matching PAT.

`config/document/<field path>/<destination digest>` and `config/mcp/<server>/<field path>/<destination digest>` carry inline OpenCode and MCP credentials. A credential arriving before its definition sits in a private, encrypted staging file. Its key is derived for this device and account incarnation, so staged values survive restart and key rotation without retaining another plaintext copy. Applying the definition moves the value into the owning config file and removes the staging entry. A secret arriving for an existing field updates the field through the same conditional config writer.

Each import checks the expected revision inside its owning writer. File publication hooks and OpenCode credential events schedule rounds. The namespace debounces for 2 seconds, pads without compression, keeps hash-only bases and has no snapshot or conflict-body route. `accountSyncSecrets` gates the entire namespace.

### ssh-keys

The SSH namespace is off by default. Each fingerprint names the verified private key bytes, the original managed credential ID and its optional passphrase. The receiver verifies the fingerprint, creates a private file with a free name in its `.ssh` directory and registers that path through the managed credential store. Passphrases are separate OpenCode credentials. Imports roll back newly prepared files and credentials if registration fails. A tombstone removes the managed registration; existing key files are left in place. The namespace uses padded envelopes, hash-only bases and the secrets policy.

### sign-ins

`<provider>/<account>/<deviceId>` records an OAuth login on one device. The device's own login stores are authoritative for its records. Other devices' records go into an account-scoped metadata cache. Signing out removes only the record for that device. The metadata includes the provider, account, label and the information needed to open the existing sign-in flow. Access tokens, refresh tokens and launch credentials never appear in the record.

`GET /api/openchamber-account/sign-ins` lists logins known on other devices and missing here, with device IDs and an action descriptor. An unreadable local source suppresses its suggestions and cannot produce sign-out tombstones. Claude uses the reported account when available and otherwise tracks login presence.

### opencode-config

One `opencode.json` item holds the global document outside `mcp`. If the device has only `opencode.jsonc`, the adapter uses that file. Project and custom layers stay local. Top-level fields merge independently and upload after 5 seconds. Backups and bases hold the portable form with secret references. Absolute paths inside home become relative to home; an outside path, a TLS client certificate or an opaque command argument makes an item machine-bound. The conditional config writer edits current top-level fields, so a config update leaves MCP alone and an MCP update leaves the rest of the document alone.

Credential references are bound to their field and destination. Endpoints that resolve through environment or file substitutions stay local because the two machines may resolve them differently. A definition with a missing reference stays deferred as a unit. The engine only records a successful apply after it can read back the full canonical item. A secret tombstone authorizes removal of that revision; the config adapter removes it with the matching definition change. Deleting the field before the definition arrived would look like a local edit and could bring the definition back.

### mcp

Each key names one global server definition. It uses the default merge and a 5-second debounce. Header and environment values follow the same secret reference rules as OpenCode config. The MCP editor and sync share the conditional writer.

OAuth tokens, redirect URIs, callback ports and MCP OAuth assignments stay local. An edit preserves the receiver's callback routing when it keeps an OAuth definition. A new server that uses OAuth needs to be authorized through the existing MCP settings.
The knowledge namespaces use the server's `accountSync` policy. Web, Electron,
hosted mobile, and Capacitor clients that use the server share these stores and
routes. VS Code has no account-sync server and Capacitor has no on-device
adapter here. Project keys use the Git identity. A path-only identity encodes
an absolute checkout path, so its entries are listed as `machine-bound` and
stay local. Incoming entries wait for an eligible checkout. Identity changes
wake the adapters and retry deferred items. Scope reads and import checks use the
owning stores, and the engine can back up canonical items before first sync.

When an incomplete scope hides an item the engine already knows, the
knowledge wrapper temporarily supplies its verified sync base for the scan.
This keeps the entry visible long enough for an incoming tombstone to go
through the engine's deferred path. Previously dirty entries resume with
their last real hash and scan time after recovery. Uploads and tombstones
for incomplete scopes are checked before the commit leaves the machine.

### memory

`global/<entryId>` and `project/<P>/<entryId>` hold individual memory entries.
They merge by field and upload at idle, with a six-hour deadline; Memory
panel edits upload immediately. `importEntry` preserves IDs and timestamps
without running similarity matching. `readSyncEntries` distinguishes a failed
scope from an empty one, and the store subscription distinguishes human edits
from agent and import writes. The receiving store computes the threat flag
locally. Dreaming history, snapshots and undo state are local. While memory
sync is on, dreaming waits until the namespace has finished a round since the
server started, so a device that starts offline or waits for a first-sync
choice does not rewrite memory before it reconciled the account copy.

### notes

`<P>/<id>` holds a personal note, including its original `origin.sessionId`.
`importPersonalEntry` preserves the ID and timestamps. Fields merge
independently, and the context subscription makes panel edits upload immediately.
When all local checkouts use `.openchamber/notes-todos.json`, the scope is
incomplete and incoming notes wait. Git carries the repository copies.

### todos

`<P>/<id>` holds a personal todo with its creation timestamp, completion and
links. It uses the same store import, repository exclusion and upload
schedule as notes. A todo whose plan or predecessor is missing waits for the
target. The store checks the dependency graph before publishing an import.

### plans

`<P>/<planId>` holds exact markdown bytes and the personal plan's manifest
fields. Manifest fields merge independently; `diff3` merges markdown and
reports overlapping lines. Linked sessions, computed progress, shared
markdown and checkout paths stay local. `importPersonalPlan` checks the
manifest and raw-text revision under the context lock, then writes both.
Panel writes use the context subscription, and the plan folder watcher
detects edits outside OpenChamber. Both use the idle upload schedule.

`GET /api/openchamber-account/sync/plan-conflict?key=…` returns ordered `chunks`.
Clean chunks include the surrounding lines needed to assemble the file;
conflict chunks contain the three versions of each overlap. The picker saves
through `PUT /api/project-context/:projectId/plans/:planId` with `raw` and
the current `expectedRaw`. The plan write advances its manifest edit time, so
choosing the existing local text counts as a resolution. The wrapper records
the plan's edit revision when it detects the conflict. It compares against
that revision, so pinning the plan or scanning it again does not count as a
resolution. The wrapper requeues resolved files before the next round and
leaves the record of both sides for the engine to assign the next sequence.

### tasks

`<P>/<taskId>` holds an authored task definition. New imports go to the
first sorted checkout; edits follow an existing unique copy. Run state,
linked sessions, worktree cleanup settings and records, and loop approvals
stay local. A task that depends on a local session for its model is
machine-bound. `importScheduledTask` preserves the authored ID, checks the
revision under the checkout lock and refreshes the scheduler after applying
a change. `runsOn` follows the last enable, and the enabled intent merges with
it as one field. An import can keep an already enabled local owner running or
turn it off; it cannot start a task on the receiving device. A same-named loop
there takes an imported task over only when the task's `runsOn` is empty or
names that device, because a loop takes over only a task its device owns
(`../scheduled-tasks/DOCUMENTATION.md`, *Loop reconciliation rules*).
When a loop here already holds the incoming ID, the loop's task moves to a
new one and the import keeps its own.
Transfers take effect as devices reconcile.

A claim (`../projects/DOCUMENTATION.md`) changes `runsOn` on a paused task
without anyone toggling it, so its time says nothing about intent. When the
base was paused and only one side is enabled, the merge keeps the enabled side
if the paused side may be a claim. A device claims only tasks that were already
its own, so a paused side cannot be a claim when this machine paused a task
another device owned, or another device paused a task this machine owned. Those
are an enable followed by a pause, and the later side wins. A remote pause of a
task owned by a third device id stays ambiguous, because that id may be an
earlier one of the remote device; the enabled side wins there.

The server clears the task store's device id through the adapter's `release`
after the stopped engine drains. `account-sync/devices.json` lists the ids this
machine has registered under. It sits outside the keyspace folder because a
sign-out deletes that folder, and the next registration needs the old ids to
recognise this machine's paused tasks.

A task delete syncs only when OpenChamber deleted the task itself:
`deleteScheduledTask` (the UI and API) and a loop taking over a plain task
record `(identity, id)` in `<projects>/.account-sync/deleted-tasks.json` before
they write the checkout file, and the adapter reports the records as
`deletedKeys`. A task missing for any other reason, such as a removed
checkout, a hand edit of the config file, or a machine-bound task making the
scope incomplete, is held and its account copy stays. A record is dropped when
a checkout of that identity holds a task with that id again (checked under that
project's write lock, so a delete still writing keeps its record), when a task
with that id is saved or imported, when the write that recorded it fails, or once the
account has the delete. It cannot delete a newer copy later. A record is
`pending` until its checkout write finishes and never leaves the device in that
state (`../projects/DOCUMENTATION.md`). While a checkout
of the identity cannot be read, that identity's records wait. The adapter also
records the loop takeovers an older build left on disk, once per checkout of a
Git identity and only in a listing where every checkout of that identity could
be read: a loop task this device owns, with no plain task of that id beside it, whose id is not a
`loop:` id (a loop's own task is generated with one). A record for an id this device
never had as a synced task sends nothing. A task delete an older build
inferred and had not sent yet is dropped on the first round: nothing tells it
from a removed checkout, so the account copy stays.

`loops/<file>` holds a regular markdown file in `~/.agents/loops`. The
watcher picks up editor writes and the adapter keeps the file's bytes.
Concurrent loop edits merge YAML fields and the prompt. A combined edit
keeps the later side's YAML formatting where possible. If one side has
unparseable frontmatter, the later whole file wins.
The loop store writes imports atomically and holds the imported file paused
until someone enables it on that machine. A held file that no longer parses
turns its existing task off. A sync change that turns a task off here or moves
it to another device cancels its queued session prompt, as a local edit does. Repository loop files and task rows
derived from any loop stay out of sync. Both task definitions and personal
loop files upload after a five-second debounce.

An imported loop has a stable file-based task ID. It keeps its own row
when a locally authored task or loop has the same name.
### extensions

`extensions` has one global scope. A Git source key is `git_<SHA-256 of [URL, ref]>`; the item carries the resolved commit. A ZIP source key is `zip_<SHA-256 of the archive>`. The ZIP item carries the original archive bytes in base64 so the receiving device can run the standard ZIP installer with no dependence on the original download or local file. The 5 MB encoded-item limit includes that base64, so the effective ZIP limit is just under 3.75 MB. Older ZIP installations have no saved archive and become portable when reinstalled.

Items contain the manifest ID, source, disabled state, and a digest-bound approval. The disabled field, source, and approval merge independently. The grant, scope and digest move together. The adapter excludes folder and bundled installs, checkout paths, Git identity selections, local folder bindings, service socket overrides, storage identities, extension data and accounts. A capability approval with an absolute filesystem or executable path stays local; home-relative manifest patterns travel with the approval.

The guest store checks the revision under its write lock and runs new sources through the normal installer and its enterprise policy check. A local checkout at a different Git commit or an extension already installed from another source defers the incoming item. The local package and its data stay in place. Pending remote deletions disappear from the adapter's projection; this is how a disabled, retained package represents a tombstone without re-uploading it. A failed store read aborts the round.

The engine resolves a concurrent edit and tombstone in favor of the edit, before calling an adapter. An offline approval can therefore bring an extension back. A tombstone that reaches the guest store disables the installed copy and leaves its local data.

The store publication hook wakes sync on installs, Git updates, enable and disable changes, approvals, and removals. The store-file watcher covers edits made outside the app. The account routes expose the per-machine switch and deferred reasons. `GET /api/guests/sync-removals` lists IDs awaiting a local removal decision. The existing Guests routes expose missing grants and perform explicit enable or uninstall actions. Web and Electron use the server that owns the store; hosted and native mobile connections use that same server's state. VS Code has no extension store or adapter of its own.
Folders and drafts use the project identity registry to map a logical project
key back to the local checkout. A missing project or an identity with several
local checkouts defers imports. Each kind binds an identity to the first
unambiguous checkout it sees. Another checkout cannot report the original's
items missing and delete them from the account. The binding persists across
restarts; reassigning it needs an explicit choice. The registry signals sync
when its mapping changes. Adapters watch their store's JSON file for editor saves.
Web, Electron, hosted mobile and Capacitor clients use the server's existing
folder and draft routes. VS Code has no server implementation for these kinds.
The existing `accountSync` policy blocks both namespaces in enterprise mode
unless the administrator allows it.

### folders

`<P>/<folderId>` holds the folder id, name, parent, creation time, session ids
and their source device ids. `<P>/order` contains the ordered folder ids. A
folder id of `order` or beginning with `:` is prefixed with `:` to keep the keys
distinct. The store's absolute checkout path is resolved from `<P>` locally;
collapsed state, checkout-specific archive scopes and unregistered worktree
scopes stay local. Path identities only resolve to the original path id.

The adapter merges fields three ways and treats session ids as a set. A
session assigned concurrently to two folders keeps the lower folder id.
Two
independently created same-name siblings already have different object keys.
After both arrive, the next scan joins them under the lower id through the
store's sibling merge, rewrites parent and order references and records a
tombstone for the duplicate. The surviving folder carries the old id in
`mergedFolderIds` so later child updates and draft targets still find it.
A late rename cannot revive the duplicate; its session changes still join
the surviving folder. A redirect change refreshes the draft list.
Removing a bound checkout from the project list keeps its local folders.
The engine can send a delete for any tombstoned id
that it already observed. A tombstone from before the engine saw the folder
has no stored project scope or sync revision. It prevents local resurrection
for the store's retention period; publishing it as a new remote delete needs
an explicit tombstone API in the engine.

`importSnapshot` checks revisions and exchanges the snapshot under the same
queue as HTTP edits. `GET /api/session-folders` carries `sessionSources` for
remote session rows.

`<P>/sessions/<deviceId>` is that device's report on its own sessions in the
project: the machine's name and server id, and the title and pin of each
session it holds that is filed in P's folders or pinned in its checkout or a
linked worktree. The report uses the folders' project binding. The named
device alone lists and publishes the key. On other devices the sync engine
applies it to the active account's folder cache and excludes it from uploads,
including deletes and re-encryption. The engine replays received reports
when that cache is rebuilt, without replaying already applied folder edits.
An incomplete index holds only this device's report keys. Folder updates and
deletes still sync. Index changes wake sync once per burst when they change
the report or finish a held scan. The pin stays in the session's metadata on
its machine; pin lists and sidebar composition belong to profile sync.

### drafts

`<P>/<draftId>` contains the draft text, timestamps, its directory relative
to the checkout, and a manifest of attachment keys and sizes. The local
project id and absolute directory are restored when the draft arrives.
Drafts targeting an unregistered directory, including managed chat scratch
directories and worktrees outside the checkout, stay local. Absolute
confirmed file mentions stay local; the authored text is carried as written.
`<P>/<draftId>/att/<attId>` contains raw attachment bytes. Drafts and
attachments use the engine's default merge, with hashes as bases since this
merge never reads the old body. The configured debounce is 10 seconds;
the existing scheduler runs store changes marked `user` immediately.

The engine downloads and authenticates an attachment envelope during pull.
The adapter defers writing bytes for a draft that has not opened locally
with reason `lazy`. Its encrypted body remains in the engine's pending store.
The existing attachment GET opens the draft for one pull-only round and
marks the namespace dirty; the round imports pending bytes before the GET
tries to serve them. Once materialized, attachments receive updates during
normal sync. To defer the network fetch itself, the engine would need to
resolve authenticated manifest keys to object ids before blob download,
retain unseen blob references durably as the cursor advances, and recheck
generation, version and digest on open. The adapter does not move that
authority outside the engine.

An attachment above 5 MB is skipped by the engine and remains on its source.
A path attachment's path and bytes never sync. Both cases add entries in
`attachmentNotes` on `GET /api/session-drafts`. They contain the attachment
id, reason and size, plus a display filename for oversized uploads. A client
adds the same notes for files too large to upload with a draft. Imported
drafts list portable attachments even when their bytes are pending. A
remote discard defers if it would remove a draft holding local-only
attachments; its downloaded files are kept too. Remote text edits can
land while the local file references and confirmed absolute mentions stay
on their owner. Local notes missing from the incoming manifest can be
published again on the next local save. When a manifest removes a
portable attachment, the source can clean up its unchanged file and publish
the tombstone, even if the device that removed it never opened the file.
The draft revision includes local file stamps to detect edits during the
import. Before a scan, the store moves an attachment left in its recovery
folder by an interrupted removal back when the saved manifest still lists
it, and deletes it otherwise. An attachment still missing after that marks
its project scope incomplete instead of stopping the scan. Cleanup compares the current file with its last saved stamp and
preserves a file that changed independently of the draft.
If a device discards a draft before opening its pending
attachments, only a device that had materialized those bodies can send
their tombstones with the current engine.

The shared draft store imports metadata and bodies through `importItem`
under the route save queue, and publishes change and open signals. The
composer still needs to show skipped and pending attachment notices, and
the Account page needs the per-kind toggles, first-sync choice and skipped
lists. The existing sync status, kinds and first-sync HTTP routes serve
those controls.

### profile

One item, `preferences`, holds the syncable profile values per key and per surface (`key@surface`) from `preferences.json`, without `updatedAt`. Instance, device, derived, computed, secret and desktop-shell keys stay local, and so do `MACHINE_BOUND_PROFILE_KEYS` in `lib/settings/settings-profile-sync.ts` (including `customProviderLogos`, whose images live in this machine's data folder). Imports go through the settings write queue and lock: an expected revision of `null` means "no syncable values yet", and any value saved meanwhile answers `changed`. Both files are validated before either is replaced; a value this build cannot store answers `rejected` and the files stay as they were. A tombstone clears the syncable values and keeps the local ones. An empty profile lists no item, so a fresh device has no first-sync data. Every save, import and external edit is announced through `subscribeSettingsChanges` with its origin and the saving client's id; a window skips the announcement of its own save.

A profile containing only startup defaults adopts the account profile without asking. The defaults still participate in ordinary sync, so resetting a preference to its default travels to other devices. The first import uses the scanned revision and retries the first-sync check if a local save changes it.
