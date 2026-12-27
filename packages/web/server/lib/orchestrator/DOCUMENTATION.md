# Orchestrator storage

`database.ts` owns `<dataDir>/openchamber.sqlite` on the server. Watch,
lead history, Squad and area maps open separate connections lazily and close only their
own connection. `schema.ts` reserves `watch_`, `lead_`, `pools`, `pool_`, `area_map` and
`board_`.
Search can rebuild `message-search.sqlite` independently. OpenCode owns
its own database.

## Why writers take the lock before reading

WAL lets readers see the last commit during a write. `BEGIN IMMEDIATE` waits
up to three seconds for the writer across processes, before a read can pin a
snapshot that SQLite cannot upgrade. Keep callbacks synchronous. Finish the
transaction before notifying another service or asking it to write.

## First open after upgrade

Stop old writers before upgrading. The first writer checks `user_version`
again under the lock, creates the schema and imports `watch/watch.sqlite`,
`leads/history.sqlite` and `pools.sqlite` if present. Each source uses a
query-only snapshot. SQLite can still open WAL sidecars on a clean shutdown.
Keep row order, event and decision sequences, and their high-water marks:
an old quota cursor must never hide a new event. Inline squad facts move
into `pool_facts` in order.

The version commits with all three imports. Failure rolls back the schema
and data and propagates to the caller. Fix the source and retry. Once the
version commits, retained originals cannot repopulate deleted records on
restart. Future schema changes belong here, never in a feature's opener.

Version 8 splits each owner snapshot into one `lead_pool_rows` record per
squad, preserving newest-first fallback order. The squad body stays canonical.
`pool_schedule` is a revision-matched projection, never an independent
source of claims. Both migrations and regular writes commit atomically.

Version 9 adds `pool_artifacts` without rewriting squads. A report and its
attachments commit in the same transaction. Deleting a squad also deletes its
attachments, including on connections with SQLite foreign keys disabled.
An owner deletion can precede the last worker report. The same transaction
removes the bytes and records the affected squad IDs in
`pool_artifact_revocations` so late reports cannot recreate the files.

Version 10 adds the empty `area_maps` and `area_map_sessions` tables
(`../area-maps/`) and changes no existing row.

Version 11 adds `board_marks`, what an owner has judged on its board
(`../work-board/`). It starts empty.

Version 12 adds the `landing_` tables (`../landing/`). They start empty.
