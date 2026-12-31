# Managed Pages authorization

The Account Pages contract at `cc3aa12a9` uses one device token for the
Account API and its paired Pages service. See `packages/web/server/lib/`
in `openchamber-account/api-client.ts` and `share-pages/account-client.ts`,
and `packages/account-core/src/pages/relay.ts`. The login owner sends
the credential directly to the supported `/a` operations. It never follows
a redirect or exposes the token to a lease holder.

The production pair is `https://api.openchamber.dev` with
`https://relay.openchamber.dev`. The isolated loopback image pairs
`http://127.0.0.1:28705` with `https://relay.test`. Other pairs fail
closed. Neither the link relay nor profile settings select a Pages origin.
Pages permission is independent of login. A Relay refusal cannot trigger
a retry on another service. An Account API 401 or revocation on the live
channel ends the session.

`integration/account-relay/run.sh` isolates the device login and TLS Relay
in a private network. `contract.ts` checks the wire contract including
recipient policy and rejection of signed-out or revoked sessions on both
services. `proof.ts` exercises two native profiles, restart and Account OFF.
The fixture models the observable authorization decisions using shared
session state. It does not specify how deployed services exchange state.

Electron with local Core has no supervisor registration. Its live login
publishes separate Sync and Pages leases. Pages can read delivery settings
and the people directory, pin contacts and use Relay, but cannot read the
Sync key or attest a remote client. Sync cannot use Relay. Neither lease
admits a client or publishes supervisor authority. Both end with the same
owner, channel, policy and heartbeat checks. Restart requires fresh live
confirmation. Account OFF includes neither lease.

An outbound draft checks all email bindings and signed chains without
writing contacts. Only confirmation of that execution under its original
live lease and owner or grant can enroll recipients. The writer rechecks
the whole selection against the latest book and replaces it once.

An ordinary account ID lookup requires an existing contact. The inbox
may enroll a new sender through `PagePinReceived` only after checking the
directory chain, verifying the signature and opening a valid page. Its
signed display name supplies a label, never an email binding. Subsequent
pages must extend or match the pinned identity and head.
