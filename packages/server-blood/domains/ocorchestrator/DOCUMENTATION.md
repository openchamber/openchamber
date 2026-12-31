# Orchestrator database

The server owns one `ocorchestrator.Host.new(dir)?` per trusted profile.
Run synchronous callbacks on its single owner loop or behind one mutex.
The exclusive borrow spans the entire callback, including any transaction.
Never reenter the host from a callback. Queue notifications for later.

```
let reply = host.access(.Squad, .Existing) { db => try read(db) }?
let result = host.report { lead, watch => try publish(lead, watch) }?
```

`access(scope, mode, work)` returns `Option<T>` and `report(work)` returns
`T`. Both need `ocorchestrator.Native` and fail with `ocorchestrator.Error`.
Callbacks return `Result<T, ocorchestrator.Error>`. `.Existing` returns
`.None` only if both the unified and scoped legacy files are missing.
Opening an existing legacy store can migrate it. `.Create` also initializes
an absent store. `report` lends Lead then Watch for `oclead.report`.
Each slot retains its own connection until callback failure or shutdown.
Transactions belong to the domain. The host never retries a failed write.

Quiesce ingress, drain scheduled database work, then call
`host.shutdown() { stop_and_join() }` with a synchronous non-failing callback
that stops all remaining scheduler activity before the connections close.
The callback must not wait on work that needs the host. Shutdown consumes
the host. Keep the profile and its parents stable for its whole lifetime.

Watch, Lead and Squad each own a separate linear `Db`. On first use call
`open(dir)` with the canonical absolute path of a private data directory.
Use `present(dir, scope)` when reading an absent store should avoid creation.
Close only the service's own connection. An error is distinct from absence.
The host must serialize each connection's use and keep untrusted writers out
of the directory and its parents. The FFI requires threaded SQLite with JSON
functions, WAL and `SQLITE_OPEN_NOFOLLOW` on POSIX. Link ICU `icuuc` for
locale-independent Unicode lowercase. Web queries search the persisted
lowercase string verbatim, so per-character folding loses Greek final sigma.

Use `db.transaction { tx => try write(tx) }?` for synchronous mutations.
The callback returns `Result<T, Error>`. Read inside the callback so that
`BEGIN IMMEDIATE` acquires the writer lock first. Contention can block the
calling thread for 3000 ms. Return `.Err(.Cancelled)` to abort deliberately.
Send notifications only after the wrapper returns successfully. On I/O
failure discard the connection before retrying. Only pass trusted single
statements to `run` and `all`, with values bound separately. The owner
controls SQL, including which tables it may touch. Use bounded queries for
large histories and attachments because `all` materializes every result.

Stop old writers before upgrading. The opener checks `user_version` again
under the write lock. Schema changes and all three read-only legacy imports
commit together. The original databases stay in place, and an initialized
store never imports them again. Sequence high-water marks survive deleted
rows. Version 8 reverses snapshot insertion order so descending rowid still
returns the newest squad first. Version 9 adds artifact cleanup by trigger
on connections with foreign keys disabled. Version 13 adds `board_marks`.
Each mark belongs to one owner and covers results only through the observed
timestamp. Existing read-only team and squad queries still work on version 9.
