# Session snapshot

`GET /api/sessions/snapshot` in `notifications/routes.ts` awaits watcher startup
and responds with the available live reports even if startup fails. Under the
activity lock, recheck access after that wait and call
`ocsnapshot.render(directory, now_ms, hidden_ids)` with the current `ocsync`
owner, Unix milliseconds and current exclusions from `ocproxy.Buffers`.
Send `.Some(body)` as 200 JSON. `.None` means the internal status projection
failed and requires a server error. Do not substitute an empty success.

For several authorized owners, use one fresh `Frame.new(now_ms, hidden_ids)`
per request and `add(directory)` for each, then `render()` under the same lock.
The host resolves ID collisions before merging. Never reuse a frame across
requests, grants, profiles or runtime changes. A single directory read needs
no owner enumeration. Directory parameters on the request confer no access.

`opencode/session-runtime.ts` returns the full status map including reports
exactly 24 hours old. The route has no pagination, machine selection, archive
filter or completeness flag. Archiving alone does not remove a live report.
Hidden sessions are excluded at event admission and checked again at read time.
The result cannot establish deletion or authorize replacing the session list.
`ocsync` owns expiry, retries, turn timestamps, reconnection and active reads.
Only commit complete upstream coverage for each owner. Pass `.None` to
`Directory.finish_at` for missing pages or failures in that scope.
