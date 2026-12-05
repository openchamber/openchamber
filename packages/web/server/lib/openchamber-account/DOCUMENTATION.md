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

## Invariants

- The UI never receives a token or a device code. Routes and the event carry
  the public status only; the device code stays in memory on the server.
- `endpoint.ts` decides whether accounts exist: `OPENCHAMBER_ACCOUNT_API_URL`
  names an API (our team's builds point it at staging), else
  `ACCOUNTS_LAUNCHED` decides, and it is `false` until the public launch. With
  no API the status is `not_launched`, every action answers 404, and no timer
  touches the network. The phone app reads the same function at build time
  (`vite.config.ts`, `__OPENCHAMBER_ACCOUNT_API__`).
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

## Decisions

### Why the install id goes with every sign-in, not only with usage reporting on

The account links its devices to the update check's install id so per-person
usage can be counted; an opt-in would leave it mostly empty. Signing in is the
person's own choice to be known to the service, so the id is sent at sign-in
(and, from OPE-385, with each heartbeat) whatever the usage-reporting switch
says. Enterprise mode still sends nothing.

### Why the server keeps the token and not the window

Every window of a server (desktop, a browser on the LAN, a phone through the
relay) is the same device to the account, and later account features run on
the server without a window open. The browser would also have to hold a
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
API to reach the relay, which phase 1 does not change; the instance heartbeat
(OPE-385) replaces this check with the same rule.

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
