# account-sync

## Ownership

This module is the one sync engine for account storage: per `(account, keyspace)` it scans local stores through adapters, pulls encrypted objects from `/v1/sync`, reconciles, applies, and pushes. It owns the device-side sync state under `<data>/account-sync/<keyspace dir>/`, the round order, the delete guard, first-sync handling, scheduling, status, and the change channel client.

It does not own keys or ceremonies (`account-keys` provides a `KeyAccess`), byte formats and crypto (`@openchamber/account-core`), or the stores themselves (each kind has an adapter that goes through its owning module). Routes, the Account page and the per-kind switch in instance settings come with the key runtime and the first real adapter.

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

## Decisions

### Why the journal is a marker and recovery relies on re-pulling

Replaying a journal of half-applied operations needs the adapter to be able to tell which ops landed. Re-pulling from the unchanged cursor gets the same answer from data the engine already trusts: an applied op shows up as local equal to remote, an unapplied one is applied again with its expected revision. The journal only forces a full re-read of local items in the next round, so a fingerprint that did not change cannot hide a write made just before the kill. The crash tests kill a real process at every checkpoint.

### Why idle kinds get pull-only rounds

Memory, notes, todos and plans upload only when no session runs, yet they must still receive other devices' changes. The scheduler runs pull-only rounds for them on channel messages and the ten-minute net, and a full round only when their upload is due.

### Why adapters report `scopeOf(key)`

A remote object for a key this device never saw needs a scope before it is applied or deferred, and the logical key's first component is not the scope for every kind. The adapter knows its own key layout.

### Why `@openchamber/account-core` is a dev dependency of the web package for now

Nothing reachable from the server entry imports this module yet, and the published `@openchamber/web` cannot depend on a private workspace package. When the engine is wired into the running server, account-core has to ship with it (bundled into the server build or published); that decision comes with the wiring.

### Why the fake server lives here

The backend for these routes is built separately. The engine is proven against a server that follows the plan's protocol, including paging by whole versions, `410 cursor_expired`, staged blobs and `409` on a stale base, so the backend has one concrete reference to match.
