# Session permission modes

This package plans metadata writes and old client responses for
`web/server/lib/permission-auto-accept/{runtime,legacy-clients}.ts`. It needs
no capabilities. The host owns authentication, session reads and writes,
policy files, index settlement, timers and delivery. A `permission.asked`
always waits for a person. Only OpenCode's `permission.evaluate` plugin
can apply the mode before a request exists. Never use a snapshot, `effective`
or a mode patch to answer an existing request. Keep configured denies and
the plugin's per-action policy checks in force.

Use one serialized `Runtime` per authorized owner. Subscribe before UI
connections. Capture `stream()` with the reader, replace it on `reconnect()`
and drain old operations before replacing the owner. Never feed historical
events into `background`. Resolve a global event to the authoritative
directory before planning a write. Supply fresh records from that directory
including the chain up to 32 nodes, with `parent` resolved by
`sessionWalkParentId`. Set `linked` only for a verified metadata parent
without an OpenCode `parentID`. A child event missing the physical parent
must not apply the root default. Check the owner, access, identity and current record
again at commit. A `Change.patch` is a JSON Merge Patch inside the metadata
writer's serialized read/modify/write, never a complete replacement record.
Recompute if the underlying records changed. Use only a trusted translated
creation event for the default and a verified fork for inheritance.

Read `Policy.new` from current enterprise limits, `Policy.closed()` on error.
Stored and forked modes remain raw like the web runtime. Limits mask them
as Ask on read, including legacy PUT responses. The configured default passed
to `background` comes from the isolated space file inside a space. Never
register the legacy client routes or forward space notices there.

Load `Stored` from one profile's `permissionAutoAccept` subtree after a
successful settings read. Resolve the legacy boolean from the previous
safety switch first. Bind `stored` by verified unique session ID, and
overlay it only when metadata has no mode, including on unrelated writes.
Save `pending()` as a settings update, serially, calling `persisted()` only
after success. No session write on startup. A turn migrates the nearest
stored entry. Call `forget` only after successful migration or an explicit
not-found for that owner. Retain the entry on any transient failure.

Pass the complete authorized index to `get`, `saved` and `announce`, or
`None` for an unavailable index. Set `Cache-Control: no-store` on GET success.
Enforce JSON and the 16 KiB limit at ingress. Validate `put` against a live
session with `Put.change`, then touch the index after success and return
`saved`. Use `error_response` with 404 for missing session or 500 for write
failure and a safe message. Feed `observe` raw authorized wire payloads,
forward `Broadcast` to old clients, and on `Touch` refresh the session before
`announce`. Retry `announce` when `due(now)` using epoch milliseconds. The
unversioned partial PUT response cannot replace a complete client snapshot.
