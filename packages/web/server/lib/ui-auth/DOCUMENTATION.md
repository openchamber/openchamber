# UI Auth Module Documentation

## Purpose
This module owns OpenChamber UI authentication for browser access, including password session auth, WebAuthn passkeys, and trusted-device session handling.

Trusted-device access has one durable credential model: a remote client bearer token stored by `packages/web/server/lib/client-auth/remote-clients.js`. Password, passkey, and Pairing v2 are issuance methods for that credential, not separate credential systems. Issued client tokens are returned once, stored server-side only as hashes, and are later authenticated via `Authorization: Bearer oc_client_...`.

Pairing v2 is implemented by `packages/web/server/lib/client-auth/pairing.js`. It stores short-lived one-time pairing sessions with hashed secrets, exposes create/cancel/redeem routes under `/api/client-auth/pairing/*`, and redeems a valid pairing secret into the same remote client token used by password/passkey trusted-device flows.

## Entrypoints and structure
- `packages/web/server/lib/ui-auth/ui-auth.ts`: UI auth controller runtime, cookie/session issuance, rate limiting, and auth route handlers.
- `packages/web/server/lib/ui-auth/login-rate-limit.ts`: the shared password and passkey attempt budget (`admitLoginAttempt`, `recordFailedAttempt`, `clearRateLimit`).
- `packages/web/server/lib/ui-auth/account-login.ts`: `GET /auth/account/start` and `GET /auth/account/callback`, sign-in with the OpenChamber account the server itself is signed in to (*Account sign-in*, below). Registered by `server-frame/bootstrap-runtime.ts` when an `AccountLogin` (`openchamber-account/server.ts`) is wired.
- `packages/web/server/lib/ui-auth/ui-passkeys.ts`: passkey store and WebAuthn registration/authentication verification helpers. Source imports retain `.js` specifiers.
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
- An empty passkey label restores its registration-time generated name, so
  clearing a custom name does not erase the device's identifiable label.

## Account sign-in

A browser that has no session can open the server by signing in with the OpenChamber account that owns it. `/auth/account/start` answers 404 while `AccountLogin.target()` is null (no owner account with a live lease, no instance yet, or enterprise mode), and 400 when the request's own origin (`getCurrentRequestOrigin`, the passkey rule) is not one of the origins the host advertises to the account service: `publicOrigin`, the tunnel URL, the server's LAN URLs and `http://localhost:<port>`. The account service redirects only to an exact advertised callback, so another origin could only end on its error page. The heartbeat advertises one LAN URL while this check accepts every LAN address of the server, so a request on a second network interface still ends on that error page. Otherwise it keeps a transaction (state, PKCE verifier, return path) in memory under a random id, sets the HttpOnly `oc_account_login` cookie (path `/auth/account`, `SameSite=Lax` so the top-level redirect back from the account service carries it) and redirects to `${apiUrl}/v1/auth/instance-login` with the S256 challenge.

`/auth/account/callback` takes the transaction named by the cookie (one use; it is gone whether the callback succeeds or not), compares `state` in constant time, redeems the code with the verifier, and accepts only `access === 'owner'`. On the tunnel host it issues the same in-memory tunnel session `/connect` issues; on a local scope with a UI password it issues the UI session JWT with `accountId` and `accessEpoch` claims; without a password the UI is already open and it only redirects. Every outcome clears the cookie, answers `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, and redirects to the stored return path. Failures carry `?account_login_error=<expired|cancelled|not_owner|rejected|unavailable>`, which the locked screen shows and then removes from the address bar.

A session bound to an account (a JWT with `accountId`, a tunnel session issued here) is valid only while `AccountLogin.isCurrent(accountId, accessEpoch)` holds: the server keeps its lease, the account is still the owner and its access epoch has not moved past the one signed in. Sessions without `accountId` behave as before. A passkey registered in an account-bound session stores `accountId` and `accessEpoch`, signs in only while the same check holds, and the session it issues carries the same claims; passkeys from older stores read as unbound. `/auth/session` reports `accountLogin: { available }` in its 401 bodies, tunnel ones included, so the locked screen knows whether to offer the button.

When a session with an account claim authenticates (`isSessionValid` here, `getTunnelSessionFromRequest` in `tunnels/tunnel-auth.ts`), the request is remembered under that account (`rememberRequestAccount`), so the stream routes track it and the account module closes it when the account is gone or its epoch moves on. A URL token minted from such a session keeps the claim and stops working, like the session, once `isCurrent` fails.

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

A URL token minted by a client carries that client's id and is accepted only while `isClientUsable` (`client-auth`) still says yes, so revoking the client, or the lapse of its account's lease for a grant client, ends its URL tokens too. A request that carries the relay proof accepts only URL tokens minted by a client; one minted from a browser session is refused there, because the relay takes client credentials only.

## Decisions

### Why the account sign-in transaction stays on the server

The state and the PKCE verifier never reach the browser: the cookie holds only a random transaction id, and the map holds the rest for ten minutes, at most 64 at once. A verifier in a cookie or in the page would let anyone who can read the browser's storage or the redirect URL redeem an intercepted code; kept server-side, a stolen code is useless without the server's own device token and verifier. Consuming the transaction on the first callback, failed or not, makes a replayed callback land on `expired`. Losing the map on a restart costs one more click.

### Why the tunnel accepts account sign-in while it refuses the password

The tunnel host is public, and a password typed there could be guessed from anywhere, so the tunnel takes only the one-time `/connect` link. Account sign-in brings the same strength as that link: the account service checks a fresh sign-in of the owner and redirects only to the tunnel callback this host advertised, and the code is redeemed with the server's device token and the verifier only this server holds. Nothing an outsider can try against the tunnel host turns into a session.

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

## Public exports (ui-auth.js)
- `readSessionTtlMs(raw, unitMs, fallbackMs)`: parses a positive session lifetime from an environment value, else the fallback. Defaults come from `OPENCHAMBER_UI_SESSION_TTL_HOURS` (12) and `OPENCHAMBER_UI_TRUSTED_SESSION_TTL_DAYS` (7, used when the user ticks "trust this device").
- `createUiAuth({ password, cookieName, sessionTtlMs, trustedSessionTtlMs, readSettingsFromDiskMigrated, accountLogin })`: creates UI auth controller with methods:
  - `enabled`
  - `requireAuth(req, res, next)`
  - `accountLoginStatus()`: `{ available }`, whether account sign-in can start.
  - `issueAccountSession(req, res, { accountId, accessEpoch })`: sets an account-bound session cookie; false when no UI password is configured.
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
- `createUiPasskeys({ passwordBinding, readSettingsFromDiskMigrated, storeFile, rpName, challengeTtlMs })`: creates passkey runtime with methods:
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
