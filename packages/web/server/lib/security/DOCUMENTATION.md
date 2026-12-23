# Request security

## Ownership

This module owns bind-address helpers and browser-origin decisions shared by
HTTP and WebSocket consumers. `../ui-auth` owns credentials and session cookies;
`../enterprise-mode.js` owns administrator policy.

## Invariants

- Without a UI password the server answers only a `Host` that no public DNS
  zone can hand out: an IP address, a single-label name, a name under
  `.localhost`, `.local`, `.internal`, `.home.arpa` or `.lan`, or the
  hostname of `OPENCHAMBER_LAN_URL` (`host-guard.js`). Anything else gets
  403, for HTTP requests and WebSocket upgrades alike. A request without
  `Host` passes: browsers always send one. With a password the check is off
  and sign-in decides.
- `Origin: null` is refused even without a UI password. Sandboxed untrusted
  previews and extension frames produce it, and no OpenChamber client needs it.
- Passwordless sockets still validate a supplied browser origin. A browser
  supplies Origin and can send ambient cookies; a non-browser client can omit
  it, so omission and an untrusted browser origin have different meanings.
- Only development servers trust arbitrary loopback UI ports. Released servers
  cannot let another local dev server or preview act with the user's cookie.
  The same list holds `openchamber-preview.localhost`, the host the built-in
  browser loads a dev page from; no other `*.localhost` name is trusted.
- Packaged origins include desktop, iOS `capacitor://localhost` and Android
  `https://localhost`. Omitting one breaks that client's socket upgrades while
  its SSE traffic can continue.
- Session identity uses the same host-port cookie resolver as issuance and
  validation. Extracted notification identity is not a CSRF token.
- Preflights from the desktop origin (`openchamber-ui://app`) get the
  requested header names reflected, because the desktop sends the remote
  host's saved request headers. The Capacitor origins (`capacitor://localhost`,
  `https://localhost`), `http://localhost` and development origins keep the
  fixed list: reflecting on a local origin would let any local page send
  arbitrary request headers, including headers with server-side meaning.
  (Relay provenance is selected by the dispatcher-stamped
  `x-openchamber-relay-proof`, never by a client-sent
  `x-openchamber-relay-connection`; see `../client-auth/DOCUMENTATION.md`.)
  A requested list is reflected only when every entry is an HTTP field-name
  token separated by commas with optional space or tab; anything else, and a
  standalone `*` that would act as a wildcard, falls back to the fixed list.
- Frame ancestors contain the app and packaged shells plus development origins
  only in development. Configured additions must be plain origins or the
  explicit wildcard; untrusted documents supply their own response policy.
- `OPENCHAMBER_LAN_URL` is an HTTP(S) origin override for hosts whose reachable
  LAN address is invisible inside a container. An invalid value is ignored.
- Bind helpers receive strings already resolved by server startup or the CLI.
  HTTP headers and the stored `publicOrigin` retain string validation at use.
- A network-exposed bind without a UI password is refused unless
  `OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN=true`. Server startup checks the
  resolved host before binding and still enforces enterprise network policy.
- Origin decisions always return a promise, including the packaged-origin and same-host fast paths, and `RequestOriginChecker` says so. A consumer awaits the decision; reading the return value directly would treat a pending lookup as allowed, which is the regression the contract exists to prevent; the `openchamber/origin-check-awaited` lint rule rejects an unawaited check in a condition. Malformed headers reject the promise instead of throwing.
- Forwarded-host and host arrays use their first entry. Empty arrays still fail
  instead of becoming an absent header. Malformed cookie escapes return their
  raw value.
- A failed settings read preserves request-derived origins. Upgrade rejection
  still destroys the socket after a failed write and ignores destruction errors.
- `isSecureOrLocalConnection` (`client-address.ts`) says whether the browser's
  hop to this server protects what it sends: TLS that ends here, the relay
  (encrypted end to end), or a loopback peer with no forwarding headers whose
  Host names this computer (`isLoopbackHostHeader`, which
  `../nodes/preview-listeners.ts` uses too). A proxy's `X-Forwarded-Proto`
  and RFC 7239 `Forwarded` count only from a loopback peer or one named in
  `OPENCHAMBER_TRUSTED_PROXIES`, the trust `rateLimitKey` gives
  `X-Forwarded-For`, and only when every hop of both headers says https, because
  appending proxies put theirs after the client's own claim. `Forwarded` is split
  on `,` and `;` outside quoted strings, so a `proto=https` inside a quoted value
  counts for nothing; a hop with no `proto` or with two, and a header with an
  unclosed quote, count as plain. Any other peer that claims HTTPS is plain HTTP. Express's
  `trust proxy` setting is not used here because it also trusts private LAN
  addresses, from which any computer on the network could claim HTTPS.

## Decisions

### Why a passwordless server checks the Host header and not only the Origin

DNS rebinding re-points a public name the attacker owns at `127.0.0.1` after
the page loaded. The page is then same-origin with the server: it needs no
CORS preflight, and its `Origin` equals its `Host`, so the origin checks and
the passwordless socket check all pass and the terminal socket opens. The
attacker's name is the one thing the browser cannot hide, so the server
refuses names a public zone could serve. A list of allowed names was rejected
because Docker service names, `.local` machines and LAN IPs would each need
configuring; the reserved-name rule covers them all.

### Why the Host check wraps `server.emit` and not an Express middleware

Seven modules attach their own `upgrade` listeners, and a middleware sees none
of them. Wrapping `request` and `upgrade` at the server puts every current and
future listener behind the check. The decision is synchronous: once Node
emits `upgrade` it has removed its own socket error handler, so a socket held
across an await would raise an uncaught error if the client reset it.

### Why the stored `publicOrigin` is not a trusted Host

A passwordless server accepts writes to `publicOrigin` from the push
subscription route, so trusting it would let a request choose the name the
guard admits. Only `OPENCHAMBER_LAN_URL`, which comes from the environment the
server was started with, adds a name. A domain behind a reverse proxy needs a
UI password, as the reverse proxy docs already say.

### Why origin checks compare the external host and not the upstream protocol

TLS can end at a cloud edge before a plain HTTP reverse-proxy hop. The browser's
HTTPS origin remains valid when its external host matches, even if that hop
does not preserve the original protocol.

### Why stored origins retain runtime validation

The settings reader is an unconverted JavaScript dependency. Its expected
`publicOrigin` contract is optional text, but file contents still need validation
before URL parsing. Invalid or unreadable settings leave request-derived
candidates intact.
