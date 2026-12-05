# account-sync

## Ownership

This module is the one sync engine for account storage: per `(account, keyspace)` it scans local stores through adapters, pulls encrypted objects from `/v1/sync`, reconciles, applies, and pushes. It owns the device-side sync state under `<data>/account-sync/<keyspace dir>/`, the round order, the delete guard, first-sync handling, scheduling, status, and the change channel client.

It does not own keys or ceremonies (`account-keys` provides a `KeyAccess`), byte formats and crypto (`@openchamber/account-core`), or the stores themselves (each kind has an adapter that goes through its owning module). The server exposes status, per-kind switches and first-sync choices while the Account page and production key wiring are separate.

`test-support/` holds the fake sync server, a folder adapter and an in-memory key access. The fake server implements the `/v1/sync` protocol as the plan describes it and is the reference the backend's `KeyspaceDO` has to match.

## Invariants

- Absence never deletes. A local delete is only an item missing from a scope the adapter lists as `complete`; a failed `list()` stops the round. A remote object missing after a snapshot marks the local item `orphaned` and uploads it again.
- The cursor moves only together with the item state it produced: state, base and cursor are written after `apply()` returns, and after each successful commit. A process killed anywhere re-pulls from the old cursor; an item whose local copy already equals the remote one is only recorded (`record`), and a commit whose answer was lost comes back as the device's own object with the same digest.
- Every pulled object passes `acceptObject` (oid derived from the header key, `q` and digest against what this device saw, generation and cutover manifest) before it can reach an adapter. Rejected objects are listed in status and never applied.
- An object written with a newer `schemaVersion` is held (`needs-update`), kept in `pending/`, and the local copy is never uploaded over it.
- An upload's `q` is the highest `q` this device knows for the object plus 1; after a merge or a conflict the remote side's record is taken first, so the upload lands above both.
- Outgoing deletes over the guard (more than 10 and 30 percent of live objects, or more than 100) pause the push until `confirmDeletes` is called with the token of that exact set.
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

### Why `@openchamber/account-core` is copied into the server build

The published `@openchamber/web` cannot depend on a private workspace package, and the desktop app bundles the server with every package left external. `build:server` compiles account-core and copies its `dist` to `build/server/vendor/account-core`, then points the built server's imports at that copy (`scripts/build-server.mjs`). npm, the desktop bundle, Docker and Nix all ship `build/`, so none of them needs anything of its own; in development the server imports the workspace package as usual. Publishing account-core instead would make the formats a public package before the account direction is announced.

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

`<catalog id>` carries a custom catalog's label, portable source and relative
subpath. Git identity is a device selection and never enters the object. A
feature write to settings preserves the local identity on a matching catalog.
