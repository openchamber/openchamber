# Session activity

`Directory` owns activity for a single authorized runtime and canonical directory.
Give every space its own runtime key and each replacement owner a fresh generation.
Serialize mutations. Capture `stream()` when attaching a listener. Call `reconnect()`
when retiring it, before scheduling recovery. This changes a separate connection
counter, invalidates outstanding reads and retains live state and sequence numbers.
Discard the owner on runtime replacement or directory disposal. Sequence fences
and idle records last for the owner's lifetime.

Feed each admitted live payload once to `wire(stream, payload, now_ms)`, including
the synthetic busy payload before a quiet compaction becomes visible. Use Unix
milliseconds. The transport validates the scope and filters hidden sessions.
`wire` rejects a conflicting location and a malformed sequence. It translates
status, permission, form and context events. False means no activity transition.
The other fields can still change. Use nonnegative integer clocks, sequence
numbers, attempt and token counts within the JS safe integer range.

For already translated statuses, feed one `Event` per live input to `apply_at`, with its original stream,
trusted session ID and optional per-session durable sequence. Use `Started(created)`
for execution start, `StatusUpdate(.Busy)` for a step with an assistant message ID,
`StatusUpdate(.Retrying(...))` for scheduled retry, `Interrupted(reason)` for
interruptions and `StatusUpdate(.Idle)` for success, failure and idle. Pass
`Deleted` for removal and `Other` for unrelated durable events. Shutdown preserves
the claim. `apply` reports a visible change, so false can include a repeated
status that still protects the session from an older read. Without a sequence the
stream must provide ordered, deduplicated delivery. Never replay persisted
messages as live events.

Normalize session IDs with ECMAScript `trim` before access checks and routing.
`apply` also trims live IDs and interruption reasons like the web translator.
Lookups and active snapshots take canonical IDs. A padded or blank snapshot key
invalidates the entire read so it cannot settle unrelated sessions.

Capture `begin()` before reading `session.active`. Partition by owner, excluding
quiet and hidden sessions. Pass `.None` to `finish_at` for failure or incomplete
coverage in that scope. Only a complete `.Some(ids)` can settle missing sessions.
The latest request wins once. `finish_at(read, ids, now_ms)` returns the committed
changes or `.None` for a discarded result. The untimed `finish` and `apply`
use epoch zero and are for activity-only consumers. Idle clears permissions.
For a live turn without a start time, capture `missing_start(id)`
before reading its timestamp and pass that token to `restore_start`. A stale
token cannot start a turn or overwrite a live timestamp. Repeated busy and retry
events advance the snapshot revision but keep the same turn identity, so a
single pending timestamp read can complete across those updates.

## Recovery and routes

On disconnect call `reconnect` and reset the matching `occompact.Quiet` under
the same lock. Discard old callbacks before quiet admission. A new connection
needs a fresh complete active read, even when no browser requests one. The
adapter retries failures with delays of 1, 2, 5, 10 and then 30 seconds. Feed
`quiet.filter_active` output to `finish_at`. An adopted busy status alone does
not prevent `quiet.begin`. Quiet admission tracks observed live starts.

After recovery call `begin_pending()` and read the named sessions, skipping
permissions for `forms_only`. Pass each result to `finish_pending` using its
original token. `.None` preserves prior data. Retry unconfirmed reads. Live
replies protect individual requests against late responses. A page owner calls
`page(stream, session, call, title)` with `.None` on settlement.

For an explicit managed interruption call `restart(now_ms)` on the host and
`host_restarted(now_ms)` on every remote owner under the same lock, before
serving another snapshot. Both invalidate reads and stream tokens, clear turn
starts and return interrupted IDs for the host's error broadcasts and resume
policy. Only the host drops its pending requests. Capture fresh stream tokens
for subsequent live events. A cold process starts with an
empty Directory. Automatic continuation, timers, delivery, I/O and permission
decisions belong to the adapter.

Both GET routes return 200 JSON. Start the watcher lazily, awaiting startup for
`/api/sessions/status`. Forward requests naming a node directory before local
handling. `sessions_json(now_ms, query)` takes `own` from authenticated hub
identity or `origin=own`, the first decoded `machines` query value, the current
connection flag and hidden IDs. A failed watcher or missing active baseline
gives `complete: false`. `activity_json(now_ms, hidden)` returns phases. Busy
to idle has a two-second cooldown. The web status projection deduplicates
repeated status labels for five seconds. Idle reports the last confirmed turn
start even if an intervening active read could not recover a newer start. Busy
and retry only report the current turn's start. Run `cleanup(now_ms)` hourly
to retire state older than 24 hours.

For multiple authorized scopes build a fresh `Snapshot.new(now_ms, query)` and
`add(directory, origin)` for each disjoint owner, `.None` for host and
`.Some(machine)` for a remote. The caller resolves ID collisions before merging.
The machine filter applies to sessions, context and blocking requests together.
Activity ignores the machine filter. Context tracks up to 2000 sessions per
owner. Use a separate owner for each remote, including when reconciling its
requests. The host active read cannot settle a remote session.
