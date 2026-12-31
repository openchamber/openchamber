# Session todos

`packages/web/server/lib/session-todos/{runtime,routes}.ts` define this cache.
OpenCode owns tool execution, flags and message history. Project knowledge
todos belong to `project-context`. Session todos have no item IDs. Each
successful `todowrite` replaces the ordered list, including duplicate items
and empty lists.

Use `Dep { name: "octodos", caps: [.Fs] }` with `std.sys.Host`. Keep one
`Runtime.start(data_dir, now_ms)` per private profile and OpenCode instance.
Serialize calls on this owner, including timer and stream callbacks. Do not
run a second writer on the same profile. The v1 file keys records by globally
unique session ID. Authorize the session and its directory together before
`begin`, including for uncached IDs. A conflicting known directory fails
closed. A draft can select its ID before Core creates the session. For a
managed session GET returning 404, back off between reads while Core creates
the session. The initial validation, history walk and any stream refresh
share the request's 15-second deadline. Never answer from the cache while
the session is missing. Recheck the project
grant after the read and before broadcasting changes.
Supply the isolated-space check and the managed instance's flag
overrides, or an empty string for external instances.

For `GET /api/session-todos/:sessionId`, reject repeated or missing directory
values. Call `begin(id, directory, space, overrides)`. For `.Get(request)`
perform one authenticated OpenCode GET of `request.path` with the remaining
timeout and `Accept: application/json`. Only set `x-opencode-directory`
when `request.directory_header` is nonempty. It is already encoded. Pass the
raw successful JSON or `.None` on failure to `reply(request.token, body,
now_ms)`. Complete every request even after a client disconnects. Repeat
until `.Off` or `.Ready`, then return `step.json()`. Share identical
in-flight reads. Queue `.Busy` behind the active walk and retry `begin`.
`.Invalid` maps to 400 `{"error":"a session id and directory are required"}`.
Other failures map to 502 `{"error":"OpenCode did not answer"}`. An invalidated
walk returns `.Stale` without consuming a newer walk's request.

Subscribe at startup, even without UI clients. Feed `event(payload, now_ms)`
the decoded global event payload, and `connected()` every upstream connect.
Use `event_json(raw, now_ms)` instead when the original JSON is available
to preserve unpaired UTF-16 escapes. `Todo.content.json` holds a quoted
JSON token because the 2000 code unit limit can split a surrogate pair.
Serialize the full list or event with `std.json.encode`.
After each transition broadcast each `std.json.encode(event)` from `drain()`
in order to authorized clients. Reconnect clears verification and in-flight
work. Live success wins over an older history walk. Deletion and revert
cancel pending calls for the session so their late completions cannot
resurrect the list. Config changes invalidate affected walks and flag caches.

`loaded` distinguishes missing, unreadable, malformed and present data. No
record is verified on load. The cache is disposable and rebuilt on demand.
Run `flush(now_ms)` on a timer. It writes the latest snapshot atomically once
the first pending change is at least 1000 ms old. Unsubscribe and call `stop()`
before switching owners. Both operations retain dirty state on I/O failure
for retry. Use Unix milliseconds for clocks.
