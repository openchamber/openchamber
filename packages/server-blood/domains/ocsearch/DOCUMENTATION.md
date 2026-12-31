# Message search index

`Store.open` takes the absolute path of an existing private data directory
controlled by the server. Use one serialized owner per runtime and directory,
off the HTTP thread. Enable `allow_ffi` and provide `ocsearch.Native` with
system SQLite supporting FTS5 trigram. The C adapter manages SQLite ABI and
private file creation. Blood owns schema 5, migrations, writes and queries.
Open once before serving concurrent readers. Each operation opens a scoped
FULLMUTEX connection. The native service requires a threaded SQLite build and
rejects connections without a mutex. Keep process-wide SQLite configuration
stable and never set single-thread mode. No connection or statement escapes
its synchronous call. SQLite copies bound text, each result copies the current
column before stepping, and errors use return codes on that call. The native
failure sentinel is compared by address only. Closing the connection rolls
back unfinished transactions, including a failed legacy migration. A failed
post-commit vacuum leaves `compaction_skipped` true. Drain readers before
deleting the index and reopen after a reset.

The caller supplies effective archive state and authenticated root session
pages from one runtime. Serialize event updates with snapshot publication.
Pass `reconcile(.None)` after an incomplete list. `.Some` authorizes deletion
of everything absent, so only pass a successful complete global walk.
Use `sync` per ascending role page. Supply only assistant text parts, with
`completed` absent until settled. Unsupported records may use an empty ID.
Pass `synced` on the last successful page. Resume from `checkpoint` per role.
For an empty page with a stored cursor, verify the anchor upstream. A rejected
cursor or confirmed missing anchor requires one restart of both roles from
the beginning, with `reset` on the first batch. Keep data on transport errors.
`revert` needs the reverted message's creation time in `cutoff`. An unknown
boundary hides all messages. Never retain a cursor past a partial page.

Use the query validation in `web/server/lib/message-search/routes.ts` before
constructing `Query`. Empty directory filters search all indexed sessions.
The host must authorize scope independently. Grouped search returns totals on
the first page below 20000 matches. Ordinary hits use `messageId` as wire `id`.
The host adds runtime status, schedules walks, controls index deletion and
maps disabled or unavailable search to 503. It must skip opening while off.
Malformed SQLite values outside the typed string and integer contract fail
with `InvalidRow`. The web adapter can expose unchecked values. Snippet cuts
use complete UTF-8 characters when a UTF-16 boundary splits a surrogate pair.

## Feed ownership

Create `Feed.new(root, generation)` under the search owner mutex for one
authorized runtime and root. Use the generation from `search_start`. Replace
the feed after deleting the index or replacing the runtime. On disconnect
call `stop`, then `reconnect` on the same instance once connected. Stop before
shutdown or disabling search. Abort outstanding requests and discard replies
and events from old owners or streams.

Drive `next(store, now_ms)` with a monotonic millisecond clock on a background
worker. On `Idle` wait for the next tick. On `Fetch(req)` check `current(req)`
and the host's runtime and project authorization, release the lock and perform
one authenticated GET at `req.path`. Forward `req.directory_header` only when
nonempty. Return status and raw JSON to `reply(req, status, body, now_ms)`
under the mutex, including status 0 on transport failure. Impose a timeout.
On `Apply(update)` keep the mutex, translate the variant to `search_apply`
and call `applied(ok, now_ms)` before any other operation. Failed writes block
advancement. The index stores committed cursors. Only the complete unfiltered
session walk can authorize `Snapshot` for this isolated profile.

Call `event(directory, payload, now_ms)` with authorized translated events
and raw `session.archived` for the same root. Overlay legacy archive state
at the transport boundary if the profile still needs it. Deliver deletion and
move-out events using the original root. A missing directory is never a grant.
OpenCode can send archive and restore events with global scope. The managed
server forwards those to the index only when the session's resolved directory
matches the launch root exactly and the directory is still present.
