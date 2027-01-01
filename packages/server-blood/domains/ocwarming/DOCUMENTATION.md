# Session warming

## Single-root server

Use `Runtime.start_scoped(data_dir, now_ms, root)` for a scoped server. It returns `Scoped` or fails before exposing an owner. Both directories must already exist, be absolute and canonical, and have stable parents without symlinks. `Denied` means wrong scope or a replaced owner, `Corrupt` means invalid input, and `Unavailable` means the file or directory cannot be read or written. Reject the operation on failure. Never retry with unscoped `Runtime.start`: it implements the trusted whole-profile web reader including corrupt-file quarantine.

The scoped reader checks every saved directory against the exact root, including disabled and expired rows. Missing minutes and deadlines retain web defaults. Refusal leaves the file intact. To prevent a stale owner from replacing another profile's state, the reader compares directory identities and saved bytes before GET, PUT, dispatch, nonempty drains and writes. Keep the state file within 16 MiB. The host must serialize all writers and keep directory ancestry stable throughout each operation. On a scope error stop dispatch and reopen from an authorized profile. Forward only events for that root and check live session access before dispatch. `next` only reserves. Never issue a request without successful `dispatch`.

`file` names the state file, `session-warming.json` by default. A profile with many projects gives each root its own `file` and passes the common one as `shared`. While `file` does not exist, the rows of `shared` whose folder is exactly the root are used, with its mode and minutes. A row named twice or with an unclear folder is left out. The first change writes `file`, and from then on `shared` is not read. `shared` is never written.

The scoped methods `snapshot`, `put`, `dispatch`, `drain`, `flush` and `stop` need `std.sys.Fs` and fail with `ScopeError`. Hold the shared config writer lock around `put` and use `occomposer.save_warming(paths) { doc => change.apply(doc) }` inside its callback. Supply `occonfig.warming_layers` for the model reply. The host owns both dependencies.

## Runtime

One serialized `Runtime` owns `session-warming.json`, activity, revisions and due work for one local OpenCode instance and private data directory. Start before admitting events or routes. Use Unix milliseconds for all calls. Supply only authorized local sessions, translated events and trusted user config layers. Isolated space paths are rejected on PUT and skipped on restore. Select the config target and authorize paths in the host, including restored directories.

GET returns `std.json.encode(r.snapshot())`. PUT uses `r.put` with `Route.Mode`, `Route.Duration` or `Route.Session(id)` and the parsed body. Its callback applies `change.apply(user_config)` to the current global JSON object, writes only changes, and returns `.None` on success or `.Some(message)` on failure. Serialize with other config writers. A failed global write leaves local mode unchanged. The callback never runs for session duration or selection.

Forward `session.status`, `session.deleted` and `server.connected` to `event`. Call `flush` after changes and `stop` on shutdown. A failed save keeps the dirty snapshot for retry. `drain` returns full revisioned broadcasts and must run even without listeners. `is_warm` includes the routing cache grace period.

Run `next` until empty after every input and on a timer, even without clients. The plugin readiness poll uses 25 ms steps for up to 5 seconds. `next` reserves a request. At handoff to transport call `r.dispatch(req, now_ms)` under the owner lock. Drop it on false. On true issue it once outside the lock without further queueing. `current` only inspects dispatch eligibility. A reconnect invalidates an unsent generate and schedules a fresh reservation after confirmed idle. A claimed generate cannot be claimed again and still accepts a completion during the probe. Always pass the completion to `reply`, even when `current` is false.

Pass the given path verbatim, add OpenCode auth and JSON Accept, set `x-opencode-directory` only for nonempty `directory_header`, and use JSON Content-Type for POST. Enforce `timeout_ms` and discard the generate response body. Call `reply` with the original request, HTTP status, raw JSON, config layer array and completion time. Transport failures and timeouts use status 0. No automatic transport retries. Tokens belong to this runtime instance only. Discard outstanding work before replacing the owner.

The status probe gates new dispatch during reconnect, including when a ping becomes due before the status reply. A failed probe retries after 30 seconds. A turn, deletion or mode change invalidates pending work. A request already delivered to OpenCode can still finish. The next interval runs from completion, even on failure. A generate 404 removes the session. Model TTL overrides Claude Agent subscription detection. For an unknown lifetime the interval is 4 minutes.
