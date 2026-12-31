# Global snippet write notifications

The host captures the active account engine's `Binding` before a serialized
`occomposer.apply`. Use the canonical private data directory, the exact
OpenCode config root used for the write, the authenticated engine account ID
and a nonzero generation unique to that subscription. Retire the generation
on stop, policy or kind disablement, sign-out, key reset or engine replacement.
Drain old work before switching. Never take binding fields from the request.

Before returning the local reply, call `receive` with its status and
`global_snippets_changed`. The flag includes moves into or out of global
scope. Skip absent subscriptions. Read `Live` from the current engine under
its lifecycle lock, including the accountSync policy, enabled snippets kind
and whether snippets have deferred items. Keep the lock through `dispatch`
and both synchronous local calls. Recheck `Live` on redelivery.

Map `Pull` to `requestPull("snippets")` and `Dirty` to `markDirty("snippets")`.
The web adapter emits a user hint, but account-sync/server.ts only forwards
that hint for idle adapters. Snippets use the scheduler's trailing 5000 ms
debounce. A pending pull advances the full round to now. Repeated submissions
overwrite the same namespace slots. Never enqueue individual file operations.

Return true only when the local scheduler accepts the action. `Rejected`
stops dispatch at the failed action. Retry the notice with fresh state, never
the file write. `Inactive` drops stale work. `Scheduled` says nothing about
remote delivery. Preserve the original HTTP reply for every outcome.
The account engine owns scans, file watches, policy checks before transport,
retries and remote confirmation. Without that engine there is no subscription.
