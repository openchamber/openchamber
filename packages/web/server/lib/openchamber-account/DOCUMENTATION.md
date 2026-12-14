# OpenChamber account

## Ownership

Signs this OpenChamber server in to OpenChamber accounts and keeps the
credentials: the device-flow sign-in against the account API
(openchamber-website `apps/api`), the token file, the cached avatar, the check
that notices a device revoked on the website, and the revoke on sign-out. It
owns the routes under `/api/openchamber-account` and the
`openchamber:account.changed` UI event. The UI side is
`packages/ui/src/lib/account` and `stores/useOpenChamberAccountStore.ts`; the
phone app keeps its own account there (`phoneAccount.ts`) and does not use
these routes. Account storage (`account-keys`, `account-sync`) gets the stored
credentials through `credentials()`, which is server-side only and empty while
accounts are unavailable, and hears about every sign-out through `onSignedOut`
so the account's keys and sync state leave the machine with it.

It also runs this machine as an account instance: the owner's heartbeat and
relay claim (`machine.ts`), the endpoints the heartbeat advertises
(`host-endpoints.ts`), the "My machines" list (`machine-list.ts`), connect
grants, the account login to this server (`accountLoginFor` in `server.ts`)
and account push targets (`push.ts`). Client tokens, their revocation and the
grant redeem route belong to `client-auth`; push sealing and sending belong to
`notifications`; the login routes and session claims belong to `ui-auth`.
`server.ts` is the only place that wires these modules to each other.

## Invariants

- The UI never receives a token or a device code. Routes and the event carry
  the public status only; the device code stays in memory on the server.
- `endpoint.ts` decides whether accounts exist: `OPENCHAMBER_ACCOUNT_API_URL`
  names an API, else `ACCOUNTS_LAUNCHED` decides, and it is `false`. With no
  API the status is `not_launched`, every action answers 404, and no timer
  touches the network. The phone app reads the same function at build time
  (`vite.config.ts`), and a link can set it on the device
  (`packages/ui/src/lib/account/DOCUMENTATION.md`).
- `OPENCHAMBER_ACCOUNT_RELAY_URL` configures the HTTPS relay for pages for
  the resolved account API. Only the production API has a default relay.
  Without a usable relay, account pages are unavailable and other account
  features still use the API. Phone builds read both addresses together.
- Enterprise mode wins over everything and is read at use time, before every
  call to the account API, so a check already running stops when the mode
  turns on: status `enterprise_mode`, actions 403 `code: 'enterprise_mode'`,
  and no call at all, neither checks nor queued revokes. Stored credentials stay
  on disk, unused. The runtime watches the policy file itself and announces
  the new status when it changes.
- Account API calls refuse redirects (`redirect: 'error'`, the phone's
  `disableRedirects`): a redirect would carry the device code or the token to
  another host. A sign-in polls only the origin that issued its code.
- An approval that arrives after its sign-in was cancelled, replaced or the
  server stopped has already created a device on the account: its token is
  queued for revocation and revoked, never dropped. A start answer that lost
  to a newer start or a stop is discarded before its code is shown.
- The credential is written before anything else happens after an approval; a
  failed write ends the sign-in as `failed` and revokes the issued token. The
  avatar is fetched afterwards and never blocks sign-in.
- A 401 removes the exact credential it was sent with, never "the account":
  the same account may have signed in again while the answer travelled.
- `openchamber-account.json` in the data dir is 0600 and holds one entry per
  account and API origin. A token is only ever sent to the origin it came from,
  so a staging token never reaches production. An install signed in to several
  accounts keeps a token each, and every action names the account.
- A file this version cannot parse is renamed aside
  (`openchamber-account.json.unreadable-<time>`) before the next write, never
  overwritten: it may hold live tokens.
- Sign-out removes the credential locally at once and queues the token for
  revocation (`DELETE /v1/devices/self`). The queue is retried on every check
  and drops a token once the API accepts the revoke or no longer knows it
  (401), or after 30 days.
- Only a 401 from `GET /v1/account` signs an account out. An unreachable API,
  a 5xx or a 404 `auth_not_enabled` keeps the account and marks the status
  `reachable: false`.
- Signing in again to an account this server already holds replaces its entry
  and queues the old token for revocation, so the website never lists a dead
  device for this machine.
- The install id sent at sign-in is the one the update check sends: the
  desktop window passes its own while it runs the local server, otherwise the
  server's `install-id-web`. It is stored with the entry for the heartbeat.
- The owner of the machine is the signed-in account with the earliest
  `signedInAt` for the active API. Signing in again keeps that time. Only the
  owner heartbeats and claims the relay; other accounts keep the five-minute
  `GET /v1/account` check. When the owner signs out the next account becomes
  owner; the API still reserves the old relay server id to the old account, so
  the claim reports `conflict` until that is released.
- A heartbeat 401 removes the owner's credential and emits `gone`; every client
  token that came from that account is revoked. A heartbeat that lists live
  devices emits `reconcile`, and clients whose account device is no longer
  live are revoked with their push bindings and open sockets.
- Account-derived access (UI sessions with an account claim, grant redeem,
  client tokens minted from a grant, account push) is a lease: it holds only
  while the last accepted heartbeat is younger than seven days (`LEASE_MS`) and
  enterprise mode is off. An offline machine keeps local access through
  passwords and paired clients, never through the account. A grant-minted
  client authenticates only while its `accountId` is the account holding the
  lease and its proving device is in the pinned chain (`accountAccessHolds`,
  wired in `server/runtime.ts`); `accountPushFor`
  has no targets and sends nothing without a lease; `accountGrantVerifier`
  checks the owner and the lease before and again after the account service
  answers, so a sign-out while the check is pending refuses the grant.
- The account service's word on a grant is an address book and a rate limit,
  never the authority. After the service verifies a grant, `accountGrantVerifier`
  reads this machine's account-storage members (`keys.members(owner, true)`,
  the head chain this machine pinned) and checks the redeem's `proof` with
  `verifyConnectProof` against this machine's instance id and its own device
  id. It refuses `machine_not_enrolled` while this machine holds no unlocked
  keys, `device_not_member` when the proving device is not in the head or is
  revoked there, and `bad_proof` for a missing, stale (more than five minutes
  off), replayed (nonce seen in the last ten minutes, kept in memory) or wrongly
  signed proof, or one whose device is not the device the grant was issued to.
- The account login to this server is the same: the instance login only says
  the owner signed in. The session goes to a browser that is a live member of
  this machine's pinned members and signs this server's challenge
  (`../ui-auth/DOCUMENTATION.md`, *Account sign-in*). The redeem asks the
  service for a browser device (`browserDevice: { name, platform }` in,
  `browserDevice: { id, token }` out, both only in `api-client.ts`) unless
  this browser already has one here. `browser-devices.ts` keeps those devices in
  `<data>/account-browser-devices.json` (mode 0600 from the temporary file on,
  written with `privateFile`): per account, per browser
  key id, `{ deviceId, token, apiUrl, encPub, signPub }`. Their tokens never
  reach a browser; enrolments and their status go to `/v1/keys` with them.
  Sign-out removes the account's records, and a record whose device the
  members list as revoked is dropped. The same module answers whether a
  browser session's device is still live (`isLive`, three-minute cache,
  `wasLive` for the tunnel's synchronous check).
- Membership is followed from the pinned chain, not from the service's device
  list. `live-members.ts` (created in `../account-keys/server.ts`) reads
  `keys.members(accountId)` after every `openchamber:account-keys.changed`
  announcement and, when the head digest differs from the last one seen, tells
  its listeners the live (non-revoked) device ids; a new listener hears the
  current snapshot at once, so a start-time head counts too. `browser-devices.ts`
  turns the cached verdict of every browser outside that set to not live
  (`settle`), and `endRemovedMembers` (wired by `attachServerAccount`) closes
  those browsers' open streams and revokes every grant client of the account
  whose `proofDeviceId` is outside it. `holds(accountId, deviceId)` backs the
  device half of `accountAccessHolds`, so a removed device is refused at
  authentication even before its revocation is written. When a keys change is
  announced but the members cannot be read (a rotation pinned a newer head and
  the new key wrap failed to load, storage locked), the snapshot is dropped and
  account-grant clients are refused until the members read again: the old list
  may still hold a device the newer head removed. Nothing is revoked on that
  path, so the clients come back once the chain reads. Before the
  first snapshot `holds` refuses every account-grant client: the disk keeps only
  the pinned head's seq and digest, not its device list, so after a restart the
  machine knows its members only once the keys runtime has unlocked and
  verified the chain against that pin (the first refresh after start, which
  needs the account service). A removed device whose client was not revoked yet
  therefore cannot slip in between a restart and that refresh; paired and
  password clients are unaffected. While that first check is still running (no
  snapshot yet and the keys state unknown or `checking`,
  `pending(accountId)`, for the leased account or, after a lapsed lease, the
  saved owner), an account-grant client is answered 503
  `{ error: 'not_ready', code: 'account_access_loading', retryable: true }` with
  `Retry-After: 2` instead of 401 (`answerPendingAccountAccess` in
  `client-auth/client-connections.ts`), so the phone waits rather than reading
  a restart as a sign-out; once the check settles or fails the answer is the
  usual one. `settle` also counts a membership revision
  per account and keeps the live set it was given, so a browser login that read
  the members before a newer head removed the browser is refused instead of
  vouched live (`revision`, `vouch(accountId, deviceId, since)`).
- The relay route this machine heartbeats carries `sig`, the owner device's
  signature over `relayRouteMessage` (keyspace, incarnation, instance id, this
  device id, relay server id, relay URL, host encryption key). Without unlocked
  keys or before the API assigned an instance id the route is left out, so
  the first heartbeat that learns the instance id beats once more, and a keys
  transition (`keys.onKeys`) beats again. The machine list
  (`GET /accounts/:accountId/machines`) runs `checkRoutes` against this
  device's own members: a route stays only when its signature verifies with
  that machine's key. The LAN address is signed the same way (`lanSig`, over
  `directRouteMessage`: keyspace, incarnation, instance id, device id, URL),
  because a grant, its device proof and later the client token go to whatever
  address is dialled; an unsigned LAN address is dropped quietly (an older
  machine), a signed one that fails is dropped and the machine is marked
  `routeCheck: 'refused'` so the list can say so instead of hiding it. With no
  keys here the routes are listed as `unchecked` and none of them is dialled
  (`dialableRoutes`); the connect flow re-reads the machine once keys exist.
- When the lease stops holding without the account being removed (enterprise
  mode turns on, seven days pass without an accepted heartbeat, the owner
  changes), the runtime emits `lapsed` for the account that held it. It checks
  after every heartbeat run, when the policy file changes, at start, and with
  a timer at the lease's `expiresAt`. `endAccountAccess` then closes the open
  streams of that account's sessions and of its grant clients, and revokes
  nothing: the clients work again once the lease returns.
- When the account is gone (`gone`) its client tokens are revoked and every
  open stream of a browser or tunnel session that carries its claim is closed;
  when a heartbeat reports a raised access epoch (`reconcile`), the streams of
  sessions signed in at an older epoch are closed (`endAccountAccess`).
- `POST /accounts/:accountId/connect-grant` spends this machine's account
  device credential, so it answers only the desktop window's own token
  (`isDesktopLocalClientRequest`) or a request whose UI or tunnel session
  carries a current claim for that same account (`requestAccountOf`, set by
  `ui-auth` and `tunnel-auth` when the session authenticates). Everyone else,
  paired devices and password sessions included, gets 403
  `code: 'account_session_required'`. Reading the machine list stays open to
  any authenticated caller. The body is `{ instanceId, machineDeviceId }`; this
  server is the requesting device, so before spending a grant it checks its own
  keys (`connectReadiness`) and answers `{ status: 'needs_setup' }` when the
  account has no storage keys yet or `{ status: 'needs_enrolment' }` when this
  device holds none, without asking the API. A granted answer is
  `{ status: 'ok', grant, expiresIn, proof }`, the proof signed by this
  device's storage key for that grant, instance and machine device.
- The relay claim is skipped only after the account service confirmed it
  (`claimed`) for this server id. A `conflict` is asked again at most once per
  five minutes for the same owner token, so beat bursts do not repeat it, and
  once after every restart.
- The heartbeat runs one at a time. A request for a beat while one is in
  flight queues exactly one more beat after it; a beat whose owner changed
  while it was in flight (signed out, replaced) neither reconciles nor
  schedules, and beats again for the new owner. A beat in enterprise mode or
  without an owner does nothing and schedules nothing; the policy watch beats
  again when the policy file changes, so turning enterprise mode off restarts
  the heartbeat.
- The heartbeat replaces its endpoints every time; it sends the relay route
  (relay URL and host encryption key) whenever enterprise mode does not block
  the relay, running or asleep (`endpoints.relay` says whether it is connected
  now), and the
  login callbacks only for origins this server actually answers on (public
  origin, tunnel, `localhost` and `127.0.0.1`, LAN), at most eight, with the
  configured `OPENCHAMBER_BASE_PATH` before the callback path. The
  tunnel URL is advertised but never offered as a connect route: the tunnel
  gate wants its own session cookie, so a client token redeemed over it
  would not open anything.
- A signed-in machine keeps no relay connection while idle. The account
  channel to `{api}/v1/account/channel` is one shared socket per device:
  `channel.ts` `createAccountChannels()` is a hub, created once in
  `startServerAccounts` (`../account-keys/server.ts`) and handed to both
  `attachServerAccount` and the account-keys runtime. `subscribe({ apiUrl,
  token }, { onMessage, onOpen })` opens the socket for that credential on the
  first subscriber and closes it after the last one leaves; every subscriber
  gets every message as parsed JSON and decides what it reads, and `onOpen`
  fires on each (re)open (a subscriber joining an open socket gets it on the
  next microtask). The API keeps one socket per device and closes the older
  one with `4002`, so two sockets for one token on this server would replace
  each other forever; the relay wake (owner credential) and account storage
  (every signed-in credential) therefore subscribe to the same hub. The hub
  offers the subprotocols `openchamber.channel` and `token.<device token>`
  (the API reads the token from there because a WebView cannot send headers;
  the token is never logged). It sends `ping` every 60 s, which the API's
  Durable Object answers without waking (an auto-response). Staging closed a
  silent socket after 270 s with 1006, and one pinged every 60 s stayed open,
  so 60 s it is. A close or failed dial reconnects after 1 s, doubling to
  10 minutes; the count resets only after a socket stayed open a minute, so
  two processes sharing one data dir settle on the long delay instead of
  trading the socket every second. Close code `4001` (revoked) or a 401/403
  upgrade stops that credential's socket for good: the hub remembers the
  token and never dials it again, so only a new token (a new sign-in) opens
  one. An upgrade that has not opened within 15 s (`CHANNEL_HANDSHAKE_MS`) is
  terminated, and an open socket that delivered no message for 2.5 ping
  intervals (two missed answers) is terminated at the next ping; both
  reconnect with the backoff above.
- The wake subscribes for the owner's credential while the owner holds a
  lease and re-checks that on every account access event: a sign-out or a new
  owner moves or drops its subscription. A lease that only ages out keeps the
  subscription until the next access event; connect notices are ignored then,
  because they need the lease's instance id.
- A notice `{ "t": "connect", "instanceId" }` for this machine's instance
  (the API sends it when it issues a connect grant for it) opens a wake window
  (`wake.ts`): relay demand becomes true, the relay reconciles at once and the
  heartbeat beats so the machine list shows the relay. Every 30 s the window
  reads the relay status; it ends when `connectedClients` has been 0 for
  five minutes (`RELAY_IDLE_RETIRE_MS`, also counted from the notice when
  nobody connects), and a new notice extends it. The end reconciles the relay,
  which stops the host through `stop()`, the host closing its own sockets.
  No timer runs while no window is open.
- A notice `{ "t": "hook", "instanceId" }` for this machine's instance means
  the relay's webhook mailbox holds an event for it and no relay host was
  connected to hear the relay's own nudge (the hosted relay asks the API, which
  sends it to the machine that claimed the relay id). It runs the webhook
  collect at once (`onHookEvent`) without opening the relay; the minute poll
  stays as the fallback. Other notice types (storage notices) are ignored here.
- `attachServerAccount` and `attachAccountWake` return a `dispose` that drops
  the wake's channel subscription, drops their access and relay-state subscriptions and disposes
  the wake window, after which `open` and `end` never reconcile the relay.
  Graceful shutdown calls it before it stops the relay, so a notice that
  arrives during a shutdown without process exit cannot start the relay
  again.
- `POST /api/openchamber-account/wake {instanceId}` asks the account API to
  send that notice to another machine (`POST /v1/instances/:id/wake`), trying
  each signed-in account of this server until one answers 202. It answers 202
  when one did, 429 when the API rate-limited it, 404 when no account here is
  signed in or reaches the machine, and the usual refusals for enterprise mode
  or an unreachable service. Any authenticated caller may use it: a wake
  grants nothing, it only lets a client that already holds its own token
  (a phone or a desktop that connected once) reach an idle machine through the
  relay. The desktop window calls it on its own local server before a relay
  dial; the phone calls the API itself.
- The machine list is shaped as `source: 'account'` rows keyed by device id and
  carrying `serverId`, so a later merge with the hub's machine registry can
  match rows without importing either side.

## Decisions

### Why accounts are off unless an account API is configured

`accountsEnabled()` (`endpoint.ts`) is true only when `resolveAccountApiUrl` returns an address: `OPENCHAMBER_ACCOUNT_API_URL`, or the production address when `ACCOUNTS_LAUNCHED` is true. When it is false, the server starts none of the account machinery and registers none of its routes, checked where each part starts rather than in `runtime.ts`:

- the account runtime and the account keys runtime are created but never started (no timers, no policy watch, no heartbeat, no announcement broadcast);
- `/api/openchamber-account`, `/api/client-auth/account-grant` and `/auth/account` answer 404 `{ code: 'not_launched' }` from `answerAccountsOff` (`off-switch.ts`), so no request falls through to the OpenCode proxy, and the UI reads that answer as accounts not available;
- account sync registers no routes and starts no engine (the separate `OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG` still works);
- the page inbox is not attached, a share recipient written as an email is an ordinary link recipient, and the agent's share tool texts do not mention accounts;
- the machines hub creates no account machines source and answers its account routes, a machine's account provisioning routes and the "Let my other machines use this computer" route, 404, and Settings shows no such switch.
- machines the account added earlier (`source: 'account'` in the hub's registry) stay on disk but are left out of the hub's list, probes and routing (`hiddenSources` of the machines extension), so they return when accounts are turned on again;
- the page sender for accounts is not created, so saved account recipients start no background work, and the account-only contact routes of shared and received pages answer 404 like the rest;
- push notifications go only to clients the server would still authenticate (`isClientUsable` in `client-push-access.ts`), so a phone whose account access lapsed gets none through an old account grant;
- `openchamber host` is not in the CLI's help and answers like an unknown command.

`off-switch.test.js` holds this: no timer, no request and no broadcast from the account runtimes, and every account path answers 404. The web test suite runs with `OPENCHAMBER_ACCOUNT_API_URL=http://127.0.0.1:9` so the other tests exercise the account code without reaching a network.

### Why connect grants need the desktop window or an account session

A grant lets its holder mint a client token on the owner's other machines.
Anyone who reached this server (a shared UI password, a paired phone) would
otherwise get that reach across every machine of the account. The desktop
window is the owner at their own machine, and an account session proves a
fresh sign-in of the same account; nothing else proves that the person is the
account. A server without a UI password has no session claims, so there only
the desktop window can ask for a grant.

### Why machine access rests on device keys and not on the account service

A connect grant only says the account service thinks the caller is a device of
the account. A compromised or coerced service could mint one for a device it
invented and point a phone at a relay route it chose. The machine therefore
trusts the membership chain it pinned itself (the head that only enrolled
devices sign) and lets in only a device that signs for this grant with a key in
that chain; the requester in turn takes a relay route only when the machine's
own key in the requester's chain signed it. The grant keeps its job as an
address book and a rate limit. A machine without keys refuses every account
connection instead of falling back to the service's word, because a fallback
is exactly what a hostile service would arrange.

### Why removals follow the head digest from the keys announcement

The keys runtime's `onKeys` fires only when storage access appears, disappears
or changes incarnation, which is what account sync needs; a removal moves the
head without any of those. Every refresh that could move the head already ends
in the `account-keys.changed` announcement, so `live-members.ts` compares the
head digest there and fires only when it moved. A head-change listener inside
the keys runtime was the other option; it would add a second event for the
same moment to a module that every other device kind shares.

### Why a signed-in machine does not hold the relay open

The relay bills each server's Durable Object for the time it stays awake, and
a host control socket keeps it awake. Every signed-in machine holding the
relay open all day would cost that for machines nobody is reaching. The
account channel's Durable Object hibernates between messages, and its ping is
auto-answered, so the machine waits on it almost for free and opens the relay
only when a connect grant says someone is coming. Paired devices keep the
older always-on rule: they have no account channel to wake the machine
through.

### Why a returning client wakes the machine before it dials, and not the relay holding it open

A phone or desktop that connected once dials the relay with its own token and
no grant, so nothing tells the machine someone is coming. It asks for a wake
first and then dials: the relay's Durable Object holds a waiting client for
about 15 s and hands it over as soon as the host connects, so the wake and the
dial need no tighter coordination than "wake, then dial". The client waits at
most 3 s for the wake answer and dials whatever it says, because a wake that
fails (offline API, rate limit) must not cost a connection that might still
work.

### Why only the first account owns the machine

One machine has one relay identity and one place on the website. Letting a
second account take it over would silently move a machine someone else uses.
The second account still works for its own things; it takes over only after
the owner signs out, and the page names the owner.

### Why revoking other devices and signing out everywhere happen on the website

Both need a fresh sign-in, which the website does with the person's passkey or
email. The app links to `{site}/account/` and revokes only itself.

### Why the install id goes with every sign-in, not only with usage reporting on

The account links its devices to the update check's install id so per-person
usage can be counted; an opt-in would leave it mostly empty. Signing in is the
person's own choice to be known to the service, so the id is sent at sign-in
(and with each heartbeat) whatever the usage-reporting switch
says. Enterprise mode still sends nothing.

### Why the server keeps the token and not the window

Every window of a server (desktop, a browser on the LAN, a phone through the
relay) is the same device to the account, and account work runs on the
server without a window open. The browser would also have to hold a
bearer token in page storage. The UI asks the server; the server calls the
API.

### Why the server runs the device flow and not the window

The window could poll with the device code, as the GitHub sign-in does. Here
the server polls and broadcasts the result: the device code never leaves the
server, a reload of the page does not lose the sign-in, and every window sees
it finish.

### Why revocation is noticed by polling and not pushed

The account API tells a device it was revoked only by answering its token with
401. The server checks every five minutes, ten seconds after start, and when
the Account page opens. A push through the relay control socket would need the
API to reach the relay, which it does not; the instance heartbeat applies the
same rule.

### Why the UI reads the status again when the event stream reconnects

The server announces a remote sign-out once. A window whose stream was down at
that moment would keep showing the account, and nothing later re-announces an
account that is gone. The server account client reloads the status on every
`event-stream-ready`.

### Why the phone asks for the policy before each account call

The phone's enterprise flag comes from the server it is connected to, and the
app's copy is reset to "off" during a server switch until the new server
answers. Before a check, a sign-in or a revoke the phone reads the policy
again and calls the API only when the server answered that enterprise mode is
off; an unreadable policy allows nothing.

A phone connected to no server has no policy to obey: enterprise mode is a
server's setting, and a phone outside every deployment is not under one. It may
then sign in, list its machines and ask for connect grants, which is how a new
phone reaches its machines in one tap. The moment it connects to a server, that
server's policy rules again: in enterprise mode the account page says accounts
are off there and no account call leaves the phone while that server is active
(maintainer decision).

### Why a reinstalled phone starts signed out

The phone's account file lives in the Keychain, which survives an uninstall on
iOS, while everything else of the app is gone. A reinstall would come back
signed in with a device the person may already have removed, or with keys that
no longer match. The first launch after an install (no marker in the web view's
local storage, which an uninstall clears) moves every stored account into the
revocation queue and starts signed out; the old devices are revoked on the next
check. An unreadable local storage counts as "not a fresh install", so a storage
fault never signs anyone out.

### Why the phone keeps unreadable account data aside

The Keychain item may hold tokens a newer app version wrote. A write based on
a snapshot this version cannot parse first copies the raw item to
`openchamber.mobile.openchamber-account.unreadable`, the same rule the server
applies to its file.

### Why the phone holds its own account and not the server's

A phone is a device of the account by itself (push and connect grants are
addressed to it), and the server it is connected to may be someone else's or
change. The phone stores its token in the Keychain or Keystore and calls the
API with native HTTP, which the API's CORS rules for credentialed routes would
refuse from the WebView. A browser on hosted mobile has no such storage and
uses its server's account like any other window.
