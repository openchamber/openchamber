# Child links

One `occhildren.Index.new()` owns the global child map for one OpenCode runtime.
Never combine a host, another machine or an isolated space in this map. IDs
are unique within that runtime. Directory comes from the child, including
when the parent is somewhere else. The map contains archived children too.
It holds no messages or full records. It cannot answer activity queries.

The adapter serializes method calls. Release the lock for all I/O. Capture
`stream = index.connect()` per connection, then send `event(stream, payload,
now)` with OpenCode's `type` and `data`. Call `disconnect(stream)` on a gap,
error or stop. Local archive changes also call `touch(id, now)`. Times are
monotonic milliseconds. Feed `drain_hidden()` to the shared hidden registry
after each update. A hidden ID stays hidden throughout this owner's lifetime.

Drive `poll(now)` after each change and until `.Idle` or `.Wake(at)`. Schedule
a timer for `at`. `.Overlay(token)` requests the current legacy archive store:
`overlay(token, .Some(map), now)` with true for an archive timestamp, false
for an explicit restore and no key for an untouched ID. Use an empty map for
an absent store and `.None` for failure. `.Get { token, path }` requests a
global authenticated upstream GET with a 15 s deadline, without a location
header or roots filter. Call `reply(token, status, body, now)` on completion
or use status 0 on transport failure. Keep callbacks bound to their original
owner. Use a new index when switching runtimes.

`entries(started, now)` waits for the full walk and pending by-ID reads. It
returns `.Unavailable` on a gap, failed walk or timeout. The snapshot includes
roots, hidden and archived sessions. Read `permission_mode` from the record
before applying stored defaults or policy. An invalid scope or malformed
metadata makes the row unsafe for permission decisions. The single-directory
adapter rejects the entire permission snapshot if any visible row is invalid
or outside the authorized root. It excludes hidden IDs from client responses.
After a confirmed metadata patch, call `touch` before reading the snapshot.

The managed sidebar starts discovery on its first global request. Wait while
`discovering(started, now)` before collecting `link_folders()` so restored
chat workspaces are eligible on the first read. Use the same start time for
discovery and pending updates.

`GET /api/openchamber/session-index/children` calls `children(hidden_ids,
started, now, roots, excluded)` with the current registry. The map spans the
launch project, confirmed folders and open chat workspaces. A directory hint
must be authorized, but does not narrow the map. Check both ends of a link
against the current grants and retain exclusions for missing parents across
reconnects. Settings rows alone confer no access. `.Ready(json)` means 200
with `Cache-Control: no-cache`. `.Unavailable(json)` means 503. On `.Wait` drive
`poll` immediately and recheck when work settles or at `started + 10000`.
No partial map is readable, even during a refresh. Tokens survive reconnect
and never repeat. A deletion blocks late pages and reads until creation or a
new walk. A newer event during a read schedules a fresh authoritative read.
