# Account sync subscription for snippets

Keep one `Engine` for the lifetime of the host, including across sign-outs.
Serialize all calls with the same mutex as identity, policy and kind changes.
Call `update` on every transition and refresh before each operation using the
current verified provider snapshot. Ignore stale provider callbacks. Supply
`verified: .None` on sign-out, unavailable keys, revoked credentials, disabled
accounts or absent transport. Use canonical trusted profile and config roots.
Only supply the device and incarnation from the verified account's key access.
Never construct identity from request data. `accountSyncSecrets` does not gate
snippets. The snippets kind defaults to enabled.

Capture `binding()` before the serialized composer operation, checking both
roots against its paths. Under the lock refresh access and pass the captured
option, status and `global_snippets_changed` to `receive` before returning the
original reply. A scheduled notice only updates local timers. File watchers
call `mark_dirty` under the lock. It requests an immediate pull when snippets
are deferred and otherwise debounces the upload for 5000 ms. Channel open and
snippets notifications use `request_pull`. Both paths use the binding captured
at subscription. Drop watchers on retirement.

Rearm from `status().wake` after changes. Times are milliseconds on a common
clock. Zero requests an initial scan. `begin` reserves one full snippets
round. Run I/O outside the lock using the exact bound transport. Refresh and
check `current` under the lock before dispatch and before applying results.
Cancel retired work and call `finish` even for aborted or timed out rounds,
after all old writes have drained. A replacement waits for that acknowledgment.
Re-read authoritative access after revocation, never reuse cached credentials.

The host supplies the round executor, including key refresh, conflict retries,
reconciliation and storage. `Confirmed` requires a completed round and its
actual namespace summary. `Failed` takes the terminal round error. Only
offline, server error and rate limiting use scheduler backoff. The next
ten-minute scan or a new signal may run earlier. No credentials, content,
cryptography or networking belong to this scheduler.
