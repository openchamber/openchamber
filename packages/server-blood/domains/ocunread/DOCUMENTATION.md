# Unread sessions

OpenCode persists `time.idle`, the monotone `time.viewed` watermark and
`metadata.openchamber.markedUnread.at`. Never put new marks in the legacy
`ocstorage` migration file. The only local data is `sessions-unread.json`,
shared with the web server and VS Code. Its positive safe integer `since`
prevents the first run from lighting up old sessions.

Use one `Baseline.new(data_dir)` per trusted absolute private profile directory.
Serialize access including across processes. Call `get` at startup with Unix
milliseconds and again on reads. `.Retry` means no overlay for this response.
`.Corrupt` leaves the file untouched and disables the overlay until restart.
`.Volatile` keeps the first timestamp until restart after a failed atomic save.
Report those failures at the caller. Use `Dep { name: "ocunread", caps: [.Fs],
allow_ffi: true }` and `std.sys.Host`. Only the permission tests need Libc.

Follow `web/server/lib/opencode/proxy.ts` and `openchamber-sessions/unread-baseline.ts`:
call `overlay` on each session in a successful list or detail response after
archive and legacy metadata. Preserve envelopes. Pass the same `Reading.since`
to `occompact`. Never write a projected watermark upstream.

`inspect` and `State.plan` implement the record rules in `ui/src/sync/session-unread.ts`
for valid OpenCode records with safe nonnegative millisecond timestamps.
`view_idle` requests `session.view({ sessionID: id, idle })` for the observed
turn only. Independently, `.Clear` requests the metadata merge patch
`{"openchamber":{"markedUnread":null}}` and `.Set(at)` uses `{"at":at}` in
place of null. `.Keep` sends no patch. Existing client requests already carry
these choices. Do not generate a second write when forwarding them.

The client owns focus, kept marks, pending IDs, visit baselines and optimistic
rollback. Scope pending views by runtime and session. On failure release only
the matching pending watermark and retry from the latest authoritative record.
`apply` consumes confirmed `session.viewed` and deletion events against that
record. A deleted record is null. A late view cannot recreate it. The caller
rejects obsolete streams and stale snapshot completions, keeps records on
failed reads and supplies fresh records on reconnect. No per-session cache
survives here. Archive, restore and metadata updates use the resulting
authoritative session. The caller owns authorization, directory and HTTP.
