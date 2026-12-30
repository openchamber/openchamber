# UI Auth Module Documentation

## Purpose
This module owns OpenChamber UI authentication for browser access, including password session auth, WebAuthn passkeys, and trusted-device session handling.

Trusted-device access has one durable credential model: a remote client bearer token stored by `packages/web/server/lib/client-auth/remote-clients.js`. Password, passkey, and Pairing v2 are issuance methods for that credential, not separate credential systems. Issued client tokens are returned once, stored server-side only as hashes, and are later authenticated via `Authorization: Bearer oc_client_...`.

Pairing v2 is implemented by `packages/web/server/lib/client-auth/pairing.js`. It stores short-lived one-time pairing sessions with hashed secrets, exposes create/cancel/redeem routes under `/api/client-auth/pairing/*`, and redeems a valid pairing secret into the same remote client token used by password/passkey trusted-device flows.

## Entrypoints and structure
- `packages/web/server/lib/ui-auth/ui-auth.ts`: UI auth controller runtime, cookie/session issuance, rate limiting, and auth route handlers.
- `packages/web/server/lib/ui-auth/session-answer.ts`: the answer of a password or passkey sign-in, with the client token it issued.
- `packages/web/server/lib/ui-auth/login-rate-limit.ts`: the shared password and passkey attempt budget (`admitLoginAttempt`, `recordFailedAttempt`, `clearRateLimit`).
- `packages/web/server/lib/ui-auth/account-login.ts`: `GET /auth/account/start` and `GET /auth/account/callback`, sign-in with the OpenChamber account the server itself is signed in to (*Account sign-in*, below). Registered by `server-frame/bootstrap-runtime.ts` when an `AccountLogin` (`openchamber-account/server.ts`) is wired.
- `packages/web/server/lib/ui-auth/account-browser.ts`: the browser step of account sign-in under `/auth/account/browser` (*Account sign-in*, below): the browser's keys, its enrolment and the signed challenge that issues the session.
- `packages/web/server/lib/ui-auth/account-session.ts`: the account claims of a session JWT, their check (lease, epoch, browser membership) and the `oc_account_ended` notice for a browser that was removed.
- `packages/web/server/lib/ui-auth/url-auth-paths.ts`: which paths and methods a URL token may open.
- `packages/web/server/lib/ui-auth/url-auth-tokens.ts`: the issued URL tokens, who each was issued to (client, hub server id, account claim), and dropping a revoked client's tokens.
- `packages/web/server/lib/ui-auth/ui-passkeys.ts`: passkey store and WebAuthn registration/authentication verification helpers. Source imports retain `.js` specifiers.
- `packages/web/server/lib/ui-auth/ui-password-hash.ts`: salted scrypt (and PHC PBKDF2) UI password hash parsing, generation, and verification.
- `packages/web/server/lib/ui-auth/session-cookie.ts`: resolves the session cookie name from a request's `Host` port; shared by session issuance and validation in `ui-auth.js` and notification/session identity extraction in `packages/web/server/lib/security/request-security.js`. Source imports retain the `.js` specifier.
- `packages/web/server/lib/client-auth/remote-clients.js`: trusted-device client token storage, bearer authentication, last-used tracking, and revocation. Revoking also stops the device's push notifications (`../notifications/DOCUMENTATION.md`, *Revoked and expired clients*).
- `packages/web/server/lib/client-auth/pairing.js`: short-lived Pairing v2 sessions and one-time secret redemption into trusted-device client tokens.

## Invariants

- Password and passkey sign-in share one attempt budget per client
  (`../security/client-address.ts`). `X-Forwarded-For` names the client only
  through a chain of trusted proxies: a loopback peer (a reverse proxy or tunnel
  on this machine) or an address listed in `OPENCHAMBER_TRUSTED_PROXIES`. Every
  other peer, link-local and private ones included, is keyed on its own socket
  address, because Express's broader `trust proxy` would let any LAN host choose
  a new bucket for each attempt. A proxy on another host or container that is not
  listed shares one budget among all its clients. Requests the relay host
  dispatches carry the remote client's headers, so they share one relay budget,
  chosen by the relay proof the dispatcher adds (`relay/provenance.ts`, checked with `hasRelayProvenance`); the
  `x-openchamber-relay-connection` header alone does not select it. Only rejected
  passkey assertions spend that budget; failures after accepted authentication do
  not.
- Explicit bearer authentication decides session status on its own. Falling
  back to an ambient session cookie would hide a revoked native-client token
  while bearer-only API requests fail.
- A password or passkey sign-in that issues a client token,
  `POST /api/client-auth/clients` and a redeemed pairing link answer with this
  server's `serverId` once it is known. A tunnel's local port can pass to another machine between two
  requests, so an id asked for separately may name a server that did not issue
  the token. The desktop apps save the token by the id in the answer and ask
  `/health` only when the answer has none.
- An empty passkey label restores its registration-time generated name, so
  clearing a custom name does not erase the device's identifiable label.

## Mounted UI password

The web server reads a configured password file before startup work or binding.
The file takes precedence over a supplied password or the environment.
An explicitly blank path, blank contents or a failed read aborts startup even
when passwordless LAN is allowed. The file value stays in the server, so the
ordinary auth controller can use it without exposing it in process arguments,
inherited environment or the CLI instance record. The embedded desktop server
still uses its own startup credential, and VS Code has a separate host.

## Hashed UI password

Any configured UI password (`--ui-password`, `OPENCHAMBER_UI_PASSWORD`,
`OPENCHAMBER_UI_PASSWORD_FILE`, or desktop settings) can be a self-describing
salted hash instead of plaintext. The canonical form is the PHC scrypt string
produced by `openchamber hash-password`:

```text
$scrypt$ln=14,r=8,p=1$<salt>$<hash>
```

`ln` is log2(N) for scrypt; `N=...`, positional `N$r$p`, standard, URL-safe or
PHC adapted base64, padding, and hex fields are also accepted, as are PHC
`pbkdf2-sha256` and `pbkdf2-sha512` hashes. Sign-in candidates are normalized the same way as
plaintext passwords (Unicode NFC, outer whitespace trimmed) and verified in
constant time against the configured hash. The configured hash string itself
does not sign in. Malformed hashes fail startup instead of falling back to
plaintext, and scrypt parameters are bounded to avoid unreasonable memory use.

The passkey binding remains an HMAC of the configured string, so switching
between plaintext and a hash, or generating a new hash for the same password,
clears existing passkeys. CLI commands that need to sign in to a running
server skip stored hash values as credentials; pass the plaintext password
with `--ui-password` when a command needs its own session.

## Account sign-in

A browser that has no session can open the server by signing in with the OpenChamber account that owns it. `/auth/account/start` answers 404 while `AccountLogin.target()` is null (no owner account with a live lease, no instance yet, or enterprise mode), and 400 when the request's own origin (`getCurrentRequestOrigin`, the passkey rule) is not one of the origins the host advertises to the account service: `publicOrigin`, the tunnel URL, the server's LAN URLs and `http://localhost:<port>`. The account service redirects only to an exact advertised callback, so another origin could only end on its error page. The heartbeat advertises one LAN URL while this check accepts every LAN address of the server, so a request on a second network interface still ends on that error page. Otherwise it keeps a transaction (state, PKCE verifier, return path) in memory under a random id, sets the HttpOnly `oc_account_login` cookie (path `/auth/account`, `SameSite=Lax` so the top-level redirect back from the account service carries it) and redirects to `${apiUrl}/v1/auth/instance-login` with the S256 challenge.

`/auth/account/start` also takes `browser`, up to four key ids (base64url SHA-256 of a raw signing public key) of the keys this browser already holds for this origin. They only pick a stored browser device to reuse; nothing is trusted on their word.

`/auth/account/callback` takes the transaction named by the cookie (one use; it is gone whether the callback succeeds or not), compares `state` in constant time, redeems the code with the verifier, and accepts only `access === 'owner'` for the account this server is signed in to. The redemption opens nothing by itself. When a stored browser device matches one of the hinted key ids (`openchamber-account/browser-devices.ts`), the code is redeemed without asking for a new one; otherwise the redeem carries `browserDevice: { name, platform }` (from the User-Agent) and the account service answers a new `browserDevice: { id, token }`, a device of kind `browser` owned by the account and tied to this instance. The token stays on the server. The callback then keeps a browser step in memory (15 minutes, at most 64) under the HttpOnly `oc_account_browser` cookie (path `/auth/account/browser`, `SameSite=Strict`) and redirects to the return path with `account_login=browser`. With no UI password on a local request it only redirects, as the UI is already open.

The browser step (`account-browser.ts`) answers `{ state, accountId, ... }` on every call:

- `GET /auth/account/browser`: `keys` until the browser sent its public keys.
- `POST .../keys { encPub, signPub }` (raw P-256 points, base64url): the browser's own non-extractable keys (`packages/ui/src/lib/account/browserKeys.ts`). The browser sends them only after it stored them in IndexedDB; when that write fails (site storage blocked) it cancels the step and says so, because keys that live only in the page would need a new approval at the next sign-in. A new browser device is stored under the signing key's id; a reused one must present the key it was stored with. WebCrypto exists only on secure origins (HTTPS, localhost), so on plain HTTP the locked screen says account sign-in needs one instead of offering the button, and the password form works as before.
- When the device is a live member of the account storage with that signing key (`keys.members(accountId, true)`), the answer is `prove` with `keyspace`, `incarnation`, `instanceId`, `deviceId` and a fresh 32-byte `challenge`. `POST .../prove { at, sig }` checks `sig` with `verifyBrowserLogin` (`account-core`, `connect.ts`) over SHA-256 of `aad("openchamber-account-v1 browser login", keyspace, incarnation, instanceId, browserDeviceId, challenge, at)`, `at` as decimal text and within five minutes. The first attempt spends the challenge. Only then is the session issued: the UI session JWT with `accountId`, `accessEpoch` and `browserDeviceId`, or the tunnel session on the tunnel host. A refused proof ends the step.
- When it is not a member yet, the answer is `enrol` with `keyspace` and `deviceId`. The browser makes the 12-character code, the enrolment id, nonce, tag and commitment with the `account-core` enrolment functions and sends `POST .../enrolment { id, enrolNonce, tag, commit }`; the server posts `POST /v1/keys/enrolments` with the browser device's token and the browser's public keys. The code never leaves the browser. The person approves on an enrolled device with the typed code, the QR (`openchamber://add-device`) or the match code; for the match code the step reports the approver's challenge and the browser reveals its secret through `POST .../enrolment/reveal`. `waiting` repeats until the device shows up among the members, then `prove` follows.
- `ended` with `removed` (the device is revoked, or listed with another key: the stored record is dropped and the browser forgets its keys), `refused`, `expired`, `cancelled` (`DELETE /auth/account/browser`, which also cancels the enrolment) or `signed_out`. Every call first checks the account lease (`AccountLogin.isCurrent` for the step's account and epoch); once the server is signed out of the account, the owner changed or enterprise mode turned accounts off, the step ends with `signed_out` before it uses the browser device token again. `prove` checks again right before it issues the session, after its awaits: a step that Cancel removed meanwhile answers `cancelled`, a lease that lapsed meanwhile `signed_out`, and a newer pinned head that no longer lists the browser (the membership revision of `browsers` moved since the read and its latest live set lacks the device) `removed`; none of them issues a session or caches the browser as live. An enrolment POST that comes back after Cancel ended the step, the step expired or the lease lapsed cancels that enrolment at the account service and answers `ended`, so no approval request is left on the approving devices. The client drops an answer that arrives after Cancel, so a late poll can neither navigate nor replace the canceled state. `unavailable` with `needs_setup` or `not_ready` when this server's own keys cannot answer (no storage yet, not enrolled, unreadable), and `unknown` when the account service cannot be reached; the step stays for a retry.

Every outcome of start and callback clears the transaction cookie, answers `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, and redirects to the stored return path. Failures carry `?account_login_error=<expired|cancelled|not_owner|rejected|unavailable>`, which the locked screen shows and then removes from the address bar.

A session bound to an account (a JWT with `accountId`, a tunnel session issued here) is valid only while `AccountLogin.isCurrent(accountId, accessEpoch)` holds: the server keeps its lease, the account is still the owner and its access epoch has not moved past the one signed in. A session that carries `browserDeviceId` is also valid only while that browser device is a live member of the account storage (`AccountLogin.browserLive`). The answer is cached for three minutes per device and then asked again with a fresh `/v1/keys` read, so a browser removed on the site is refused once the rotation that locks it out has happened and the cache ran out. While the account service cannot be asked (the host's keys are `checking` or `offline`) the last answer stands; with none, the session is refused. The tunnel session asks the same cache without waiting and refreshes it in the background. A refused browser session clears the session cookie and sets `oc_account_ended=browser_removed` (path `/auth/session`, ten minutes), so the next `/auth/session` 401 reports `accountLogin.ended: 'browser_removed'` once and the locked screen says why; the browser then forgets its keys for this origin. Sessions without `accountId` behave as before. A passkey registered in an account-bound session stores `accountId` and `accessEpoch`, signs in only while the same check holds, and the session it issues carries the same claims without `browserDeviceId`; passkeys from older stores read as unbound. Account sessions issued before browser keys existed carry no `browserDeviceId` and stay valid until they expire. `/auth/session` reports `accountLogin: { available }` in its 401 bodies, tunnel ones included, so the locked screen knows whether to offer the button.

When a session with an account claim authenticates (`isSessionValid` here, `getTunnelSessionFromRequest` in `tunnels/tunnel-auth.ts`), the request is remembered under that account (`rememberRequestAccount`), so the stream routes track it and the account module closes it when the account is gone, its epoch moves on, or its browser device leaves the machine's pinned key chain (`openchamber-account/live-members.ts`: the head changed and the device is no longer a live member; the browser's cached verdict turns false at the same moment, so its next request is refused without waiting for the three-minute check). A URL token minted from such a session keeps the claim, browser device included, and stops working when the session would (`checkAccountClaims`).

An account session cannot add a way in that outlives it. `POST /api/client-auth/clients` and `POST /api/client-auth/pairing/sessions` answer 403 `{ error, code: 'account_session' }` to a request remembered under an account (a UI or tunnel session with an account claim), the same rule as passkey registration; the settings page shows the error text. Listing and cancelling pairings and reading the transports stay open, and so do password sessions and the desktop window's own token.

Streams also close when the lease lapses (enterprise mode, seven days without a heartbeat), see `openchamber-account/DOCUMENTATION.md`. A desktop client token issued alongside a passkey sign-in is not bound to the account.

## Relay-carried requests

A request that carries the relay proof (`hasRelayProvenance`, `relay/provenance.ts`) authenticates only with a client bearer token or a URL token, whether or not a UI password is set: session cookies are not read for it (`getTokenFromRequest`, and `clientAuthRequired` in the passwordless controller), and the WebSocket upgrade handlers take the authenticated path for it (`needsSocketAuth` in `security/request-security.ts`) instead of the passwordless origin check. The relay dispatcher sets the loopback origin on everything it forwards, so without this a server with no password would let any relay peer in, and a revoked device could keep using a remembered relay route. `/health`, `/auth/*`, pairing redeem and grant redeem stay reachable because they are registered outside the `/api` gate.

### Why relay requests ignore the UI password setting

No password means "everyone who can reach this machine's ports is trusted", which is a statement about the local network. The relay reaches the machine from anywhere, so its trust has to come from the device's own client token, the credential every relay client already sends.

## Session cookie scoping
Browsers key a cookie jar on the host only, never the port (RFC 6265). Two OpenChamber instances reached through the same hostname on different ports therefore shared a single `oc_ui_session` cookie. Logging into the second overwrote the first instance's session cookie (issue #2377). This affects LAN and loopback hosts alike.

`sessionCookieNameForRequest(req, base)` folds the request `Host` port into the cookie name: `oc_ui_session_<port>` when the host carries an explicit port (including a port from `x-forwarded-host`), or the bare `oc_ui_session` when it does not. `localhost:3000` and `localhost:3001` use separate names, just like two ports on one LAN address. Password and browser passkey login both call `issueSession` and receive this cookie. Session validation, clearing, and notification identity extraction use the same resolver; identity extraction does not provide a CSRF token. Bearer-token validation is unchanged.

Compatibility: upgrading renames the cookie for any explicit-port host, so already-signed-in browser sessions must log in once again. No on-disk format changes.

## URL auth tokens
`POST /auth/url-token` returns `{ token, expiresAt, expiresIn }`. `expiresAt` is on the server's clock; `expiresIn` is the remaining lifetime in milliseconds. The shared UI places the expiry on its own clock from `expiresIn` (`packages/ui/src/lib/runtime-auth.ts`), because a phone whose clock is a minute ahead of the server otherwise treats every fresh token as expired and opens the terminal and event sockets without one (issue #5614). `expiresAt` stays for clients older than `expiresIn`.

A URL token minted by a client carries that client's id and is accepted only while `isClientUsable` (`client-auth`) still says yes, so revoking the client, or for a grant client the lapse of its account's lease or its device leaving the machine's key chain, ends its URL tokens too. A request that carries the relay proof accepts only URL tokens minted by a client; one minted from a browser session is refused there, because the relay takes client credentials only. `urlAuthClientOf` only reads whom a token was issued to, without these checks, because the machines' no-transit guard asks it synchronously and refuses a hub's token there whether or not it would still authenticate.

## Decisions

### Why the account sign-in transaction stays on the server

The state and the PKCE verifier never reach the browser: the cookie holds only a random transaction id, and the map holds the rest for ten minutes, at most 64 at once. A verifier in a cookie or in the page would let anyone who can read the browser's storage or the redirect URL redeem an intercepted code; kept server-side, a stolen code is useless without the server's own device token and verifier. Consuming the transaction on the first callback, failed or not, makes a replayed callback land on `expired`. Losing the map on a restart costs one more click.

### Why the instance login alone no longer opens the server

The instance login is the account service's word that the owner signed in. If the service or its database were taken over, that word could be forged for any instance, and every server open to account sign-in would open with it. Asking for a browser that is a member of the account's key storage moves the decision to keys the service never holds: a new browser gets in only after an enrolled device of the person approves it with a code bound to the browser's public keys, and every later sign-in signs a challenge of this server with a key that cannot leave the browser. The approver's grant for the browser is not opened: a sign-in needs membership, not the storage key, so the browser keeps no account data key. The UI password and passkeys stay the local ways in.

### Why account sessions and passkeys need the browser's key

An account-claimed session is valid only when it names a browser device that
is still a live member of the account's key chain; sessions issued before
browser logins proved device keys carry no device and are refused. A passkey
is a local way in like the password: it cannot be registered from an account
session (it would turn account access into a credential the account cannot
revoke), and passkeys registered that way earlier no longer open a session.
A tunnel connect link started from an account session carries that account
and browser device (`issueBootstrapToken({ account })`): the link and the
tunnel session it opens hold only while the browser is a live member
(`setAccountAuthorizer`, fed by `registerAccountLoginRoutes`).
Client tokens and pairing links follow the same rule: they carry no account
or browser, so a removed browser could otherwise keep a paired phone or a
token it made for itself. Binding those tokens to the browser was the other
option; refusing keeps one rule for every lasting credential and leaves
device management to the person who knows the password.

### Why a browser device belongs to the server that created it

The browser has no account token of its own and must not get one, so this server's redemption creates the browser device and keeps its token, and posts the enrolment and reads its status on the browser's behalf. Keeping one record per browser key and reusing it across sign-ins avoids a new device on the account for every sign-in; the device ends with the instance on the account service's side, and sign-out removes the records here.

### Why the tunnel accepts account sign-in while it refuses the password

The tunnel host is public, and a password typed there could be guessed from anywhere, so the tunnel takes only the one-time `/connect` link. Account sign-in brings more than that link: the account service checks a fresh sign-in of the owner and redirects only to the tunnel callback this host advertised, the code is redeemed with the server's device token and the verifier only this server holds, and the session goes only to a browser that is a member of the account storage and signs this server's challenge. Nothing an outsider can try against the tunnel host turns into a session.

### Why upgrade authentication accepts a missing response

Token lookup accepts Node upgrade requests as well as Express requests. Only
headers and optional URL, method, path, query and secure fields are read.
An existing cookie or accepted bearer token needs no response. With password
auth disabled, a missing cookie still attempts to set a cookie; a null response
retains the JavaScript TypeError instead of silently issuing an unsent token.

### Why authentication dependencies and password hashing wait for use

JOSE loads on the first session check and WebAuthn's large dependency tree loads
on the first passkey operation. Password hashing waits for the first sign-in
attempt because doing it during server creation blocks the embedding host's
main thread on every startup.

### Why WebAuthn has a local declaration augmentation

The passkey store accepts every string transport and filters out only nonstrings.
WebAuthn option generation preserves those strings, including values outside
`@simplewebauthn/server`'s `AuthenticatorTransportFuture` union. Version 13.3.3
copies these descriptors into registration and authentication options without
checking transports, and authentication verification does not read credential
transports. `webauthn.d.ts` adds overloads for these runtime contracts, including
the generated option results. Filtering strings or declaring the stored values
as the library's union would change accepted files or misrepresent their contents.

The verification overloads accept unchecked HTTP responses. The library owns
cryptographic and response validation, including its existing rejection messages.
Registration verification copies `response.response.transports` into its result
without checking it, so that field stays `unknown` until the existing array and
string filters run. A successful verification does not establish a transport
union or even a transport array.

### Why external fields keep their runtime checks

Request headers, query values, request bodies, persisted passkeys, settings and
error properties remain unchecked at their boundaries. String, number, object
and array predicates preserve the original acceptance rules, including arrays
as stored record objects and arbitrary string transports. Property-bearing input
guards exclude only null and undefined: JavaScript permits optional property
reads on primitives, arrays and functions too. Their optional fields remain
unknown until individually checked.

Internally constructed cookie ages, controller methods, client identifiers and
Node timer methods use their owner types. URL, path and method fields use the
HTTP request contract. Their redundant `typeof` checks are removed. Cookie
dictionary lookups retain their original truthiness checks.

The renamed passkey remains in the mapped list because the map preserves its
ID and relying-party ID. The already-found record supplies the type checker's
fallback for that guaranteed lookup; it cannot be selected for a valid store.

### Why guest URL token scopes only open guest files

A guest iframe can read its own URL token. Its `guest:<id>` scope therefore
accepts only GET requests beneath that guest's package path, and rejects
WebSocket upgrades and every other guest or system path. An absent scope remains
null; an invalid scope remains undefined.

### Why cookie headers retain runtime string checks

`Host` and `x-forwarded-host` come from HTTP requests. `SessionCookieRequest`
accepts Node's header representation and permits a missing request or headers.
The string guard preserves the existing rejection of array-valued forwarded
hosts and the fallback to `Host`. No internal value needs a `typeof` check.

### Why the session status answer has no validator

`GET /auth/session` checks the credentials on each request. The UI auth
controllers and the tunnel and unknown-public branches in `core-routes.ts`
share `sendSessionStatus`. It writes the 200 or 401 JSON with `res.end` and
`Cache-Control: no-store`. Express's `res.json` would generate an ETag and
could answer a conditional request with a bodyless 304, which some browsers
and WebViews treat as a failed session check. Pending account access still
returns 503 with `Retry-After: 2`.

## Public exports (ui-password-hash.js)
- `normalizeUiPassword(value)`: String Unicode NFC normalization with outer whitespace trimmed, else an empty string.
- `isUiPasswordHash(value)`: whether a string has a supported self-describing hash prefix.
- `parseUiPasswordHash(value)`: parses scrypt or PBKDF2 hash strings; throws on a malformed recognized hash.
- `hashUiPassword(password, options?)`: creates a salted `$scrypt$` PHC string with a fresh random salt by default.
- `verifyParsedUiPasswordHash(candidate, parsed)`: normalizes the candidate and compares it in constant time against a parsed hash.
- `verifyUiPasswordHash(candidate, hash)`: parses a serialized hash and verifies the candidate against it.
- `createConfiguredUiPasswordVerifier(configuredPassword)`: returns the candidate verifier for a plaintext or hashed UI password configuration.

## Public exports (ui-auth.js)
- `readSessionTtlMs(raw, unitMs, fallbackMs)`: parses a positive session lifetime from an environment value, else the fallback. Defaults come from `OPENCHAMBER_UI_SESSION_TTL_HOURS` (12) and `OPENCHAMBER_UI_TRUSTED_SESSION_TTL_DAYS` (7, used when the user ticks "trust this device").
- `createUiAuth({ password, cookieName, sessionTtlMs, trustedSessionTtlMs, readSettingsFromDiskMigrated, accountLogin, getServerId })`: creates UI auth controller with methods:
  - `enabled`
  - `requireAuth(req, res, next)`
  - `accountLoginStatus()`: `{ available }`, whether account sign-in can start.
  - `issueAccountSession(req, res, { accountId, accessEpoch, browserDeviceId? })`: sets an account-bound session cookie; false when no UI password is configured.
  - `handleSessionStatus(req, res)`
  - `handleSessionCreate(req, res)`
  - `handlePasskeyStatus(req, res)`
  - `handlePasskeyRegistrationOptions(req, res)`
  - `handlePasskeyRegistrationVerify(req, res)`
  - `handlePasskeyAuthenticationOptions(req, res)`
  - `handlePasskeyAuthenticationVerify(req, res)`
  - `handlePasskeyList(req, res)`
  - `handlePasskeyRevoke(req, res)`
  - `handlePasskeyRename(req, res)`
  - `handleResetAuth(req, res)`
  - `ensureSessionToken(req, res)`
  - `dispose()`

## Public exports (ui-passkeys.js)
- `createUiPasskeys({ passwordBinding, readSettingsFromDiskMigrated, storeFile })`: creates passkey runtime with methods:
  - `enabled`
  - `getStatus(req)`
  - `listPasskeys(req)`
  - `revokePasskey(req, passkeyId)`
  - `renamePasskey(req, passkeyId, label)`
  - `clearAllPasskeys()`
  - `beginRegistration(req, { label })`
  - `finishRegistration(payload)`
  - `beginAuthentication(req)`
  - `finishAuthentication(payload)`
  - `dispose()`
