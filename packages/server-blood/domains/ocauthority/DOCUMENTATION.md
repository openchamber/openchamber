# Live authorization

`ocauthority` checks a single effect. `ocpolicy` owns the native supervisor's
exact grants. The read-only policy socket may request an identity and a lookup.
It must never expose `issue`, `revoke`, the registry or a choice of evidence.
Neither package decodes credentials or accepts a grant from the caller.

## Evidence

`client-auth/account-grant.ts` requires the account verifier's owner verdict.
For an authenticated person window, take `accountId` and `proofDeviceId` from
the verified `account-grant` client. Check its current `isClientUsable` verdict,
including account membership and the issuer. A hub, an anonymous local window
or an unproven device cannot supply this identity. `node-self` reads `serverId`.
The supervisor must independently bind that machine's current runtime instance
and space. Empty `space` requires proof of a launch outside a space. The web
`insideSpace` flag identifies a restriction but does not identify a space.
The sync device used for `ownsScheduledTask` is a separate scheduling check.

Use the authenticated identity with the project registry, canonical directory,
and live session `id`, `projectID` and `directory`. A project-only action must
be authorized separately from a later session send. Resolve the effective
model and canonical action before admission. Empty optional values match only
the same empty values. The host checks settings, fresh folder trust, membership
and isolated-space restrictions independently. A read failure yields unknown.
None of these checks issues a grant. No existing web issuer binds every field
of this scope. Without a trusted issuance source leave the registry closed.

## Serialization

After confirming exclusive profile ownership, open one native registry on the
stable, owner-verified private directory. Serialize every policy change and
effect admission with the supervisor. `open` and each trusted change atomically
advance `.ocauthority-generation`. No grants survive restart. Each opening
adds fresh entropy so an old revision cannot be used after storage loss. An
unexpected generation or a failed write closes the instance. The supervisor
must fence stale writers and discard every copy of a retired registry.

Call `admit_snapshot` with fresh evidence before the first read. Release the
lock during an upstream GET. Reacquire it and call `current_snapshot` with the
original lease and the actual effect scope after every wait and immediately
before every effect. Keep it through the effect's admission. `admit` and
`current` use the same checks through `Live`. A known refusal or changed
revision invalidates the lease. Unknown permits no write, send or replay.
If the issuer loses its event stream, close the registry and require new grants.

`wait.import` needs an original lease for the project followed by one per
distinct session. The project revision covers only the project. Compare all
leases with `current_all` on the final `lookup_all` result in the original
order. Use one lock through commit. The channel accepts up to 32 targets,
32768 bytes of targets and 65534 bytes of response. Reject the entire import
if it does not fit. `open_serialized` is only for a supervisor that revokes
every affected grant on each evidence change under that same lock, including
an immediate change back. Ordinary `open` refuses batch lookup.
