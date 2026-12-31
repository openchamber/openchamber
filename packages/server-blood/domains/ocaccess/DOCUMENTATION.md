# Access policy

The caller authenticates one credential and supplies server time in milliseconds.
Use `Session` only for a verified cookie or client, never for a URL token. A client
may lack a deadline. Use `authorized` for session validity. `may_register_credential`
also applies the account-session ban on creating lasting credentials. Individual
routes still enforce their own client, origin and other restrictions.

Build `Context` for every check, including each use of a `Grant`. `relay` comes
from verified relay provenance. Use `Denied` for missing, revoked or unavailable
authority. `Local` means a non-account UI session with a current signing generation.
For `Member`, supply the current owner's live lease epoch and the browser ID
confirmed by membership. `UsableClient` requires the current `isClientUsable`
verdict including issuer, expiry, account access and client policy. Carry the
authenticated identity and hub information separately for downstream checks.

Keep the grant in a single authoritative server entry keyed by the verified URL
credential. Revoke or delete all affected entries on revocation and clear them on
reset. Discard expired entries on lookup. As in `ui-auth/url-auth-tokens.ts`, a
grant has its own 60 second lifetime, independent of cookie expiry. A removed
browser, changed lease or revoked client still loses access immediately.

Map the validated scope to `General` or `Guest(id)`. Reject unknown scopes before
issuance. `Read` means GET, `Upgrade` a WebSocket upgrade, all else `Other`.
Pass the canonical URL pathname used for routing, without query or fragment.
Do not decode or normalize it again after authorization. The upload allowlist
reflects the web provider descriptors with upload support.
