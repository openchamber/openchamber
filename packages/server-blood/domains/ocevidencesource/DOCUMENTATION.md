# Live evidence

The trusted native writer owns the lifetime of each dispatch. `Records` exposes
its independent policy observations for one critical section. Supply `Offline`
when the host cannot establish continuity. Neither layer reads a grant. Only
the issuer may refresh a grant, and only for a new trusted dispatch.

Before lookup, match the exact scope with `owned_event_current`. Project a
fresh bridge event with `bind(read(target)?, batch.event)` or use the already
bound rows from `owned_journal_events`. Supply `Current` around the account
lookup, with the bridge's live Core checks. Discard all projections before
releasing the writer. Repeat after any wait, before using an existing lease.
Do not renew a stale lookup by treating it as a new dispatch.

`Record.dispatch` is the complete private dispatch ID. For a registered answer
it includes the receiver execution suffix. `resource` selects the exact task
or persisted wake token. The host sets `scheduled` from the matched timer or
queue claim. A manual run requires an authenticated, matched run route.
Each import includes the root scope first and one independent policy record
per distinct session, all at the same dispatch and revision.

The nonzero writer revision covers dispatch, resource, settings, trust,
runtime, unlocked account and session membership. Advance it on every
transition, including revoke, re-registration and restoration of identical
bytes. Stop on overflow or a gap in observation. A file digest alone cannot
establish continuity. A session in a journal or configuration is not proof of
membership. The writer must establish membership before a session GET.

The adapter reads the project store directly under the writer and takes the
queue mutex only to check a committed receipt. Never enter it holding that
mutex. A queued claim and a matching message receipt establish completion
only. This evidence cannot authorize a first send or a retry. The adapter
does not cover loop-managed tasks or new-session delivery. Missing sources,
unsupported actions and ambiguous records return `None`.
