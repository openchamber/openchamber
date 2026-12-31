# Usage history

`Runtime` owns the private profile's version 1 `usage-history.json` and the
serial collection loop for `GET /api/usage-history` and
`POST /api/usage-history/sync`. Use one owner per absolute, stable, private
profile directory. Authorize the entire profile before serving either route.
The host provides the server IANA zone at construction, Unix milliseconds,
absolute chat roots and a fresh path ID to storage ID map at read time.
Repeated or non-string query bounds should be passed as `Some("")` for 400.
Only the shape of the inclusive day keys is checked, matching the web route.

Serialize state transitions. `begin(now, true)` checks freshness for POST.
Drive `tick` regularly, also after each completion. Feed `event` the raw
payload type from the same upstream. On `Join` wait for the in-flight
completion, including its failure. Only `Fetch` starts a request. Release
the mutex during I/O and pass its ticket to `advance`. Deliver one result
or a timeout for each request. Use `cancel(ticket)` when the initiating
request loses access. It releases the writer, discards uncheckpointed
changes and lets the next POST retry immediately. Use `stop` before discarding the owner,
cancel upstream work and never forward old callbacks to a new owner.

The standalone server's POST accepts no project selector. It limits the
upstream catalogue to the launch folder and confirmed project roots,
checking the grants again before applying each response. This adapter
drives explicit sync only. The timer and event hooks below are separate.

| Source | OpenCode Promise operation | `Response.Json` payload |
| --- | --- | --- |
| Projects | project.list with archived true | bare array |
| Sessions | session.list with project, limit 1000 | object with data and cursor |
| Cursor | session.list with cursor alone | object with data and cursor |
| Owner | session.get for an absent or ambiguous session | unwrapped session |
| Messages | message.list with limit 200 and either order asc or cursor | object with data and cursor |
| Log | experimental.session.log | array of creation, move and usage events through log.synced |
| Stats | experimental.session.stats with query fields, omit absent from | unwrapped stats object, HTTP response's data field |

Use the supplied timeout and return sanitized `Error` or `Timeout` on
failure. The host owns transport, authentication, deadlines and cancellation.
Session discovery shares 30 seconds across a project's pages. A discovery
timeout skips that project and continues with the next one.
Stats failures preserve completed pieces. Stats timeouts stop the pass because a
busy OpenCode continues computing after client cancellation. Growth over
the latest raw open-day baseline preserves spending after deletions.
Stats never reopen sealed dates. Discover session owners before collecting
stats, including on projects with a saved cursor. Return `Missing` only for
an authoritative 404. A failed page or incomplete log keeps both projects
out of the stats pass until the next retry.

A move transfers the session's settled usage and raw baselines together.
`sessionProjects` and `sessionBounds` record ownership and the interval
covered by a move. The source's per-day response times distinguish costs
already recorded from steps still running at the last read. A fork excludes
inherited messages. Compaction comes from the log, not message tokens.
Keep unrelated usage even when a session was deleted. Commit both sides
before applying new raw totals so a restart cannot count the move twice.

The host counts admitted `session.moved` events in `Pages`. Pass that
generation to `observe_moves` before starting a collection and before
applying each response. A newer generation invalidates the freshness
cache and rejects in-flight reads. Retry from the last durable checkpoint.

`native.c` uses ICU calendars per operation and POSIX file primitives.
Link `icui18n` and `icuuc`. Process-wide TZ changes would race other workers.
History reads require a regular file of at most 128 MiB. Treat larger files
as I/O errors. Corrupt input is preserved under a non-overwriting backup
before sync. A PID hard link coordinates with web. Native writers additionally
serialize stale PID replacement under a directory lock. Keep one writer
process per profile during migration, since web does not take this second lock.
Temporary files are private and renamed only after a complete write.
