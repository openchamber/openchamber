# Agent memory

`ocmemory.control` handles owner memory calls through control. The host
supplies Unicode casing and letter/number categories, a fresh ID for saves,
and the same profile lock and project binding as the panel. Only a checked
`contextDirectory` selects project storage. The optional `sessionId` records
the source of a new entry and grants no session or dreaming authority.
An unreadable setting closes access. Combined reads can return one healthy
scope and report the other as unavailable.

`ocmemory.apply` owns the five panel operations in `web/server/lib/agent-memory/routes.ts`.
The host authorizes the profile and project, resolves the storage identity,
checks cancellation before entry and serializes calls with adoption, dreaming,
sync and any other memory writer. Lock by storage identity across checkouts.
Keep the profile tree private and stable. The package rejects symlinks,
`.` and `..` as project keys, and files over 16 MiB. It assumes no external
writers, hard links to other stores or concurrent directory replacement.

Use `Dep { name: "ocmemory", caps: [.Fs] }` with `std.sys.Host`. The compiler
supplies `regex`. Pass the canonical data directory as `profile`, current
milliseconds as `now_ms`, and the current feature setting as `enabled`.
Use `.None` when the setting cannot be read. Pass decoded `scope` and
`projectId` as `scope` and `project_id`, defaulting to empty strings.
`storage_id` comes from the same trusted resolver as `ocknowledge.Sources`.
Pass the authorized project ID itself for path storage. Never take the
storage ID from a separate request parameter.

| Request under `/api/agent-memory` | Operation |
| --- | --- |
| GET | `.Read` |
| GET `/all` | `.All` |
| PATCH `/:id` | `.Edit(id, body)` with decoded ID and raw JSON up to 1 MiB |
| DELETE `/:id` | `.Delete(id)` |
| POST `/dream/undo` | `.Undo` |

Forward `status` and JSON `body`. Notify memory subscribers with `origin: "user"`
when `changed` is true. Read both scopes afresh for `/all`, keeping the healthy
scope available on failure. The web writer keeps the edited row in place in
the response and file. The next read sorts by descending update time, preserving ties.
Lengths use UTF-16 units. Clipping keeps complete Unicode scalars, so a split
surrogate at the boundary can differ from JS. Stored unpaired surrogates
cannot round-trip as Blood strings.

Only a recorded dreaming pass can be undone. `memoryFile` must match the
actual target, and the pass must still have a snapshot and after-versions.
Restore removed rows and unchanged pass versions. Keep later user edits
and deletions. The memory document and the consumed pass are separate atomic
replacements, in that order. If the second fails, `changed` is true with a
500. Reread both files before retrying. A process exit between replacements
can leave the same state. Migration belongs to other callers.

`pass.blood` says when a memory is due and what a pass may touch. The loop that
starts the hidden session is `server/memory_dream.blood`.
