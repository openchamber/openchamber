# Global event frames

Use one `Hub` per immutable audience. Generate a fresh random instance tag on
creation. Supply exact, canonical directory strings and authenticated owners.
An empty route list denies everything. A `global` route admits unlocated
payloads, including primitives. Grant it only to an isolated source whose
entire unlocated feed the audience can read. A directory label alone cannot
establish trust in a shared OpenCode process. `folders` replaces the folders of
this host and drops the replay when one of them left. For any other access
change discard the hub.

Feed one complete UTF-8 SSE block per `accept`. The caller owns byte framing,
stream errors and the 16 MiB limit while reading. The module checks the size
again, unwraps the envelope and rejects conflicting directory labels. For
session events, the destination in `data.location.directory` or `data.info.directory`
also needs its own route for the same owner. This allows moves between two
authorized projects. Directory labels must survive ECMAScript trim unchanged.
Hidden IDs use the server translator's ECMAScript trim for both registration
and lookup. Seed
`hide` with internal session IDs before delivery. A session record with
`metadata.hidden` teaches the registry for that owner until the hub is discarded.
Filtering happens before numbering. A new hidden marker affects subsequent
admission. Replace the hub if a previously public session becomes private.

`Delivery.sse` carries the original JSON as one compact data field. SSE
resumption belongs to the upstream. `Delivery.ws` carries the global event
frame. Host IDs come from payload or envelope; absent IDs, reserved local
prefixes and injected remote events use a generated cursor. `sequence` is
delivery order, independent of OpenCode's `durable.seq`. Apply turn ordering,
quiet compaction and delta coalescing outside this module before committing
events. No open sockets, timers or activity snapshots live here.

For `deltas=visible`, observe the admitted payload once with the feed's
`Tracker` and pass its visibility to each negotiated socket's own `Hold`.
Only live delivery is held. Merge adjacent fragments of the same part only.
Each emitted cursor must cover a complete prefix, even if a reader stops
mid-batch while two messages are streaming. Keep original frames in the ring and send ready
and replay directly, even when the recipient also requested `lines=1`.
Join whole serialized frames with LF, without a trailing separator. A control
message changes only that reader's reasoning cadence. Times are monotonic
nanoseconds. Drain before sending a new ready cursor and discard state on
disconnect. Each SSE reader requesting `x-openchamber-deltas: visible` has
its own tracker and hold after admission. Flush before a folder recheck so
an earlier fragment cannot join a newly admitted one.

The directory WebSocket shares the host reader, including its access checks.
`placement` is the folder resolved at admission for an unlocated session event.
Keep that audience with the retained frame: a session may move before a replay.
The global socket keeps the original label. A directory socket gets only the
matching audience, with its folder on the wire. `directory_resume` accepts a
cursor from that folder only and never exports the global high-water mark.

Serialize admission and client attachment. Send `resume(...).ready` first,
then `frames`, before newer live events. Only negotiate scoped gaps with a
client that can repair individual owners. After an upstream break, fence the
old reader and call `reconnect` before accepting new events. Wait until the
new reader is open to send another ready frame so clients can repair from
authority. During the outage only global clients negotiating a heartbeat
receive `upstream-unavailable`.
Both rings clear, the sequence continues and old generated cursors expire.
As in the web hub, upstream event IDs must be unique.
