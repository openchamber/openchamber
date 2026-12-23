# Client Auth Module Documentation

## Purpose

This module owns the two stores behind trusted-device access to an OpenChamber server: remote client bearer tokens (`remote-clients.json`) and short-lived Pairing v2 sessions (`client-pairing-sessions.json`). The routes that issue and redeem them, and password/passkey access, belong to `../ui-auth/` (`../ui-auth/DOCUMENTATION.md`); the relay dispatcher that stamps `x-openchamber-relay-connection` and the relay proof belongs to `../relay/`.

`remote-clients.js` mints, lists, revokes and authenticates `oc_client_...` bearer tokens. `pairing.js` creates a one-time session that a device redeems for that same token, marks the session used and records the created client id. Both stores keep only hashes, are normalized on every read and write, and are mutated under one serialized queue per runtime.

`account-grant.ts` turns an OpenChamber account connect grant (`oc_grant_...`) into the same client token: `POST /api/client-auth/account-grant/redeem` asks an injected `verifyAccountGrant` whether the account service vouches for the grant, and mints a client that records the verified `accountId` and `accountDeviceId`; `account-grant-routes.ts` registers that route. `pairing-redemption-route.ts` registers `POST /api/client-auth/pairing/redeem` and answers with the newly paired client's token. `redeem-rate-limit.ts` is the attempt limiter pairing redeem and grant redeem share. It tracks at most 4096 keys: every check scans all of them for expired entries, because insertion order stops matching expiry order when the clock steps back, and a new key at the cap evicts the oldest tracked key. Rejecting new keys instead would let one caller lock other devices out. Pairing ids over 128 characters share one key per address, so a caller-chosen id cannot grow the limiter's memory without bound. `client-revoker.ts` is the one place a client is revoked. `client-connections.ts` knows which open streams belong to which client, so a revocation can close them.

## Invariants

- A machine's account grant and its manually issued bearer are independent. They share the `hub:<serverId>` identity for routing, but a mint replaces only a credential from the same access path. The Settings list reflects the authorization checks and hides records that can no longer authenticate. A pairing session with an explicit client name uses it for the receiving computer's row; legacy and CLI links still use the redeeming computer's own name.

- A bearer token, pairing secret or client token is persisted only as its SHA-256 hex digest. The plaintext value leaves the module once, in the creation or redemption answer.
- Token and secret comparison is constant-time over decoded hex buffers of equal length.
- Store writes create their directory `0o700` and write the file `0o600`; the mode is applied again after every write.
- Every store read-modify-write runs through `withStoreMutation`, so two concurrent requests cannot drop each other's client or resurrect a revoked record.
- A pairing session is redeemable only when it is not used, not cancelled, not expired, allows the redeeming client kind, and its secret matches. Every failed check answers the same generic `Invalid or expired pairing session`, so a caller cannot learn which check failed.
- A stored label of `null` means the operator did not name the device, and the stored value stays `null` until someone does. Labels are capped at 80 characters.
- A request is relay-carried only when it carries this server's relay proof (`x-openchamber-relay-proof`, checked by `hasRelayProvenance` in `../relay/provenance.js`): a random secret that exists only in this process's memory and that only the relay tunnel dispatcher stamps on what it forwards. `x-openchamber-relay-connection` alone, the client's address and the peer being loopback prove nothing, so a header a client sends on a LAN request or through a same-host proxy or tunnel daemon stays direct and never changes `usesRelay` or `localOnly`. A relay request must never be classified as direct.
- `usesRelay` is true when a device is known to use the relay, and once true stays true for the record's lifetime. `lastTransport` is the transport of the last authenticated request and may be `direct` after a relay request.
- `localOnly` is true when every candidate in the device's pairing link was a plain `http` address (LAN or loopback): no relay and no `https` tunnel URL. It is set only at pairing and cleared, together with setting `usesRelay`, by the first request that arrives through the relay. A record without the field reads as `false`.
- `isClientUsable(id)` answers whether a client may still connect: active, and for a client with an `accountId` while its account holds the lease. `ui-auth` asks it every time a URL token minted by that client is used, so a URL token dies with its client.
- `authMethod` records how the client's creator got in, set only by the server: `pairing` (redeem), `password` and `passkey` (login with a client token, or `POST /api/client-auth/clients` from a UI session on a server with a password), `desktop` (that route from this computer's desktop window), `open` (that route on a server with no UI password), `account-grant`; a hub exchanged by a device takes that device's method (`desktop` when the owner's window asks). Records written before it read as `null`. `../machine-work/account-consent.ts` reads it to decide whether a hub needs a person's Allow before account setup.
- `accountId` and `accountDeviceId` are set only by an account grant redeem, from what `verifyAccountGrant` returned, never from the request body. Records without them read as `null`, and so does every paired or password-minted client.
- `verifyAccountGrant(grant, proof)` answers `ok` only after it checked the redeem's device proof (`proof` in the body, parsed with account-core's `connectProofSchema`; anything else is passed as `null`). A client minted from it records `proofDeviceId`. An `account-grant` client without `proofDeviceId` was minted before the proof existed: `revokeUnprovenAccountClients` revokes those at server start (`attachServerAccount`).
- A client with an `accountId` authenticates only while the injected `accountAccessHolds(accountId, proofDeviceId)` says that account holds this server (the account module's lease) and its proving device is still a live member of this machine's pinned key chain (`openchamber-account/live-members.ts`; before the machine has read its members once, the lease alone decides). A runtime created without it, the CLI and tests, accepts them. The verifier, not the redeemer, rechecks the lease after the account service answers (`openchamber-account/server.ts`), so a sign-out during verification leaves no fresh token behind.
- When `accountHubsAllowed()` is false, account grants cannot mint hubs or credentials for account devices other than desktop, mobile and browser. Redeem answers 403 `machine_access_off`. Authentication applies the same rule to saved account clients, and switching off revokes them and closes their streams. Paired clients and person-device window credentials do not depend on this setting.
- Every revocation goes through `createClientRevoker`: mark the record revoked, close the client's open streams, remove its push registrations, then reconcile the relay. The `DELETE /api/client-auth/clients/:id` route and the account module use the same `revoke`, so no path revokes a token and leaves its streams or push registrations alive.
- Revoking account access in Settings also blocks new grants for that account and proving device in the selected access category: hub or window. New revocations persist that category. A denial with no recognized category blocks both, as older versions did. An exchanged account hub uses its window's proving identity for that check and records it permanently on the revoked hub, so it still blocks an exchange after the window renews its token. A denied exchange answers `403 account_access_revoked`. Previously revoked tokens stay revoked, and hubs issued by an ended window credential still end with their issuer.
- An owner revoking a hub also blocks issuance of new hub credentials for its server ID. This applies to every hub, including one paired by link. A successful hub pairing clears that denial for the ID; it does not clear account denials or restore revoked tokens.
- `agentsOff` on a hub's record says this machine refuses that hub's agents. It is false until the owner turns it on with `PATCH /api/client-auth/clients/:id { agentsOff }`, which no client token but the desktop window's may call, so a hub cannot turn itself back on. It is set on every record with the hub's dedupe key, and a new record with that key takes it over, so pairing again does not reset it. `../node-self/routes.ts` enforces it.
- A stream is tracked under a client only when that request or upgrade authenticated as a client (a bearer token, or a URL token issued for a client). A stream of a browser or tunnel session with an account claim, or of a URL token issued from one, is tracked under `account:<accountId>:<accessEpoch>` (`rememberRequestAccount`) and closed by `closeAccount` when that account ends or its epoch moves past it. When the session names its browser device, the stream is also tracked under `browser:<accountId>:<browserDeviceId>` and closed by `closeBrowsersExcept` once that browser is no longer a live member of the machine's key chain. Other browser-session streams are never tracked and never closed by a revocation.
- Relay demand counts any active (not revoked, not expired) client with `usesRelay === true` or `lastTransport === 'relay'`, and any still-redeemable pairing session with `usesRelay === true`.

## Decisions

### Why an account device's type is recorded separately from its client kind

The account service verifies the device behind the grant and supplies its kind. The caller's requested kind describes the client it wants and cannot identify the device. An unclassified account credential is treated as machine access until its device is known. A hub credential always counts as machine access, even when its grant came from a desktop device.

### Why a hub is a client kind with a dedupe key the machine makes

Another OpenChamber that adds this server as one of its machines holds an `oc_client_` token of kind `hub` (`hub-clients.ts`). Its dedupe key is `hub:<hub serverId>`, made here from the `hubServerId` the hub names, so adding the same hub again replaces its record instead of piling up tokens. No other kind may use a key starting with `hub:`, because a caller-supplied dedupe key replaces any record holding it, and a phone could otherwise revoke a hub. A redeem that names a kind this server does not know, or one the pairing session does not allow, is refused; only a redeem that names no kind is still taken as a phone, for apps that predate kinds. A hub's record takes the hub's own label, since the pairing session's label names this server. The policy decides which client kinds may exist here (`client-policy.ts`, `refusesClientKindByPolicy`), at every point a client is made or used: a pairing link (a link whose every kind is refused is not created, 403 `enterprise_mode`; otherwise it carries only the permitted kinds), its redemption, a password or passkey sign-in that asks for a token (403 `enterprise_mode`), and every request with a token the client already holds.

- `remoteMachines` off refuses another computer's OpenChamber (`isMachineClientKind`): a `hub`, and a `desktop` app on another computer that opens this server as a window.
- In enterprise mode with neither network access nor a usable relay pin (`areDevicesBlocked`), no device has a way in, so phones (`mobile`), browsers and other computers' `desktop` windows are refused too. There is no key of its own: allowing a route allows devices, and a device refused this way works again once a route is allowed, since nothing is revoked.
- Neither touches this computer's own desktop window (`desktop-local`) or a client without a kind, which only a sign-in through an SSH forward to this computer's loopback creates; that route belongs to the desktop's remote instances.

### Why a device token may be exchanged for a hub token

A computer that already has a desktop or phone client of this server can ask for a `hub` client with that bearer (`POST /api/client-auth/clients/hub-exchange`, `hub-exchange-route.ts`), so a machine saved for switching a window gains the hub's functions without pairing again. A hub client is weaker than the device client that asks for it: no transit, and it authenticates nothing while the policy's `remoteMachines` is off, so the exchange grants nothing the bearer did not already have. The route accepts only a client bearer, never a session cookie or a URL token; a `hub` bearer is refused (a hub cannot mint itself more hubs); the new record gets the dedupe key `hub:<hubServerId>` and the hub's label like any other hub client; and `remoteMachines` off refuses it with `enterprise_mode`. The hub client is bound to the device client that asked for it (`issuedBy`): it expires no later than that device, revoking the device revokes it, and it authenticates nothing once that device is gone or inactive, and when the device's record is replaced (the same desktop pairs again) the hub clients it issued are revoked with it, so the new device record can exchange for a new hub. Authentication and the replacement check use the same rule for whether a hub credential is still in force. Only the same device, or the owner (a UI session, pairing, or this computer's desktop window), may replace an active hub credential for that hub; another device gets 403 `hub_held_by_another_device`.

### Why the desktop window's token is not a trusted device

The desktop main process starts this server and opens a window on it. Main mints
one random token at launch (`createDesktopLocalClientToken`) and hands it to the
server (`trustDesktopLocalClientToken`), as a start option or, when the server runs
in its own process, over the control channel. `desktop-local-token.ts` keeps the
token the server trusts; it lives only in memory, is replaced when main hands over
a new one, and `authenticateBearerToken`
accepts it from a loopback peer outside the relay without touching the store. It authenticates as an in-memory `desktop-local` record, the kind the management routes treat as the owner, so the window can pair, list and revoke devices. A
device record would put the window in the trusted-device list, where revoking it
would lock the owner's own window out, and would have to exist before the server
starts so the window can paint without waiting. The decision and the window side
are in `packages/electron/DOCUMENTATION.md`.

### Why raw inputs and stored records have separate types

HTTP routes pass unparsed body fields to creation and redemption, and both stores
read JSON written by older versions. Input fields remain unknown until the local
guards parse them. Non-string metadata, malformed records, missing values and
invalid timestamps retain their existing fallback behavior. Stored and public
records use normalized types; a stored pairing label can be null while its public
label is always the display placeholder or a supplied name. A newly minted client
has no `lastTransport` until normalization or authentication supplies it.

The injected filesystem requires read, write and directory creation. `chmod`
remains an optional capability checked at runtime, preserving adapters that omit
it. The mutation queue initializes its release callback before constructing the
promise; the synchronous executor always replaces it before the first await.

### Why the pending-device placeholder is display-only

`publicSession` shows `Pair new device` when the stored label is null, but `createPairingSession` keeps the label null. Storing the placeholder would make it indistinguishable from a typed name, and redeem would then pass it to `createClient` as an explicit label, replacing the device's own reported name with the placeholder. Null also lets redemption fall back to the device's reported name.

### Why an unset label is null and not an empty string

`normalizeStoredLabel` returns null for an absent or blank name, so callers can tell "the operator gave no name" from a real name and let the device-reported fallback apply. An empty string would be treated as a name and would either overwrite a device label or produce an unnamed entry.

### Why a dedupe-keyed mint keeps the replaced record's label

A dedupe-keyed mint replaces the previous record for the same device. Keeping the replaced label when the caller passes none means a re-pair or rescan from an already-named device does not reset it to the app's default name. An explicit label still wins, and only a first-ever mint falls back to the client-reported label. `pairing.js` therefore passes the operator's typed pairing label as `label` and the device's self-reported name as `fallbackLabel`.

### Why a kind-tagged dedupe mint also drops legacy same-label records

Pre-`clientKind` desktop tokens identify a client by label alone: no kind, no dedupe key. Their tokens can no longer pass the desktop-local client-create gate, so they are unreachable but would remain in the store forever. A deduped mint that carries a kind removes same-label records that have neither a kind nor a dedupe key, because the new record supersedes them.

### Why observed transport, not only the pairing flag, decides relay demand

A pairing QR can omit the relay candidate, and records written before `usesRelay` existed carry no relay flag. A request that arrives through the relay tunnel is direct proof that the device uses it, so `hasActiveRelayClients` also reads `lastTransport`. Without that, the relay host could shut down while a device is still connected through it. A client minted from an account grant never counts, whatever its transport: its relay access comes from the account wake window (`../openchamber-account/wake.ts`), so one connect through the account does not keep the relay running for good.

### Why `usesRelay` heals and stays sticky

`authenticateBearerToken` sets `usesRelay` when a request arrives through the relay. The pairing-time snapshot is not authoritative; the tunnel is. It is sticky because a later request over LAN, or a paired device that is currently reachable directly, is not evidence that the device stopped using the relay. Clearing it on a direct request would make relay demand flap with every transport switch.

### Why relay provenance is a per-process secret and not the connection header

The device flags are a restriction the user chose at pairing, so what lifts them must be something a device cannot produce. Every header a client sends reaches the server unchanged on a direct request, and a same-host tunnel daemon or reverse proxy makes that request come from loopback, the same address the dispatcher dials. The dispatcher runs in this server's process, so it stamps a secret minted at process start and never stored or sent to a client; the server takes it out of the headers before any handler runs, so no proxy forwards it. Matching the stamp against the relay host's live connection ids was the other option, but those ids come from the relay service, not from this server, and couple this module to the relay host's connection state.

### Why `lastUsedAt` is throttled but a transport change writes immediately

`lastUsedAt` is display data and would otherwise write the store on every request, so it is written at most once per 60 seconds. A changed transport is not display-only: it feeds relay demand and the device's transport column, so it is written at once and a LAN/relay switch is visible without waiting for the next interval.

### Why expired-but-never-inactive sessions are purged by `expiresAt`

The sweep keeps a session for `ttlMs` after it is used or cancelled, which preserves a short audit window. A session that was never used or cancelled has no such timestamp, so it is dropped once its own `expiresAt` passes; nothing can redeem it, and keeping it would leave it in the store forever.

### Why `localOnly` is stored at pairing and not derived from `usesRelay`

`usesRelay` is false for every device paired before Pairing v2 and for a device paired through a public `https` tunnel, and neither of those stays inside the home network. Only the pairing link knows that the device was given nothing but LAN addresses, so the flag is taken from it once and kept on the client record, where `../notifications/client-push-access.js` reads it to send the device no push and `/api/client-auth/connection/candidates` reads it to leave the relay out. A device that reaches the server through the relay anyway is not local-only, so the relay request clears the flag. Devices paired before the flag existed keep their notifications; to stop them, the user pairs the device again. A phone that pairs again for the home network only replaces its old record through the dedupe key; `createClient` returns the ids it replaced so the redeem route can remove their push registrations, which would otherwise keep delivering under the old key.

### Why candidate URL normalization checks for a string

The pairing route passes the unchecked `serverUrl` body field. The normalizer ignores non-strings so the route can fall back to the request origin. URL parsing alone would coerce some non-string values into URLs.

### Why account grant redeem answers each refusal differently

Pairing redeem hides which check failed because a pairing secret is guessable input. A connect grant is checked by the account service, and the device needs to know what to do next: `409 account_required` means this server is not signed in to an account, `401` means the grant is bad or expired, `403 no_access` means the account's access to this server is not owner, and `502 account_service_unreachable` means the check could not be made and may succeed later (a thrown `verifyAccountGrant` counts as unreachable). A malformed grant gets `400` before the account service is asked. A grant the service vouches for but whose device proof fails gets `403 { error: 'device_proof_refused', code }` with `code` `machine_not_enrolled`, `device_not_member` or `bad_proof`, and mints nothing. Redeem shares the pairing redeem rate limit, keyed by the caller address and a fixed `account-grant` subject. Without an injected `verifyAccountGrant` the route behaves as not signed in.

A grant mint is dedupe-keyed by `account:<accountId>:<deviceId>` unless the device sends its own key, so connecting the same account device again replaces its record. The device's reported name is a fallback label, as in pairing, so a name the user gave the device survives a reconnect. Only `owner` access mints a client for now; other access levels are refused until the server can enforce them.

### Why account revocation compares against the live device list

`revokeAccountClients({ accountId, liveDeviceIds })` revokes every active client of that account whose device is not in the list the account service returned, and `revokeAllAccountClients` revokes all of them when the server signs out of the account. `closeAccountClientStreams` only closes the open streams of an account's clients, for a lease that lapsed while the account still owns the server; their records stay active. The account service's list is one way a removal arrives; it cannot keep a device in. The machine's own pinned key chain is the authority on membership: whenever its head changes, `revokeRemovedMemberClients(accountId, liveDeviceIds)` revokes every active client of that account whose `proofDeviceId` is not a live member, so a device removed on the site loses its token even while a compromised service would still list it. Neither path revokes a client of another account or a paired one.

### Why open streams are closed on revocation

Authentication runs once, when an SSE request or WebSocket upgrade starts, so a revoked token would keep receiving events until the device disconnected on its own. `ui-auth` notes the client id on the request object whenever a request authenticates as a client (`rememberRequestClient`, a `WeakMap`). The places that hold a request open register a close callback under that id (`trackRequestClientConnection`) and drop it when the stream ends: the API gate for `GET /api/event`, `/api/global/event`, `/api/openchamber/events` and `/api/notifications/stream` (in every form Express routes to them: any letter case and a trailing slash), the message-stream, terminal, dictation, dev-tunnel and space WebSocket upgrades, and the desktop realtime proxy (SSE and WebSocket). `closeClient` runs those callbacks once. Ordinary requests are not tracked; they finish on their own and the next one is refused. When no UI password is set the server does not authenticate streams, so nothing is tracked there and a revocation only refuses the token.
