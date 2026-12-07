# Shared pages

## Ownership

An agent's `openchamber_render` call with `share` sends its page to other
people (a colleague, a manager) by link and PIN through the relay, and each
person's answer comes back into the session that shared it as a message. This
module owns everything on the server after the call: the group on disk, the
crypto, the signed relay calls, polling, delivery and the card's routes.

- `render-page.js` (`../openchamber-control/`) validates the page as for any
  render call, refuses `share` with `awaitAnswer` or `answerLater`, and asks
  `createGroup` for the group. The tool result carries `{ title, shared: {
  recipients, expiresAt }, note }` and never a link or PIN: those go no further than this
  store and the card, so they never reach the transcript or the model provider.
- The chat (packages/ui) builds the shared document, a self-contained HTML page
  with its renderer and bootstrap, and posts it. This module seals and uploads
  it; it does not build documents.
- The relay side (openchamber-website `apps/relay`, `src/share/`) stores the
  ciphertext, enforces expiry and the PIN gate, and keeps one answer slot.

## Files

- `expiry.ts`: two working days, local time, weekends skipped.
- `crypto.ts`: the host side of the crypto contract in the header of the
  relay's `src/share/viewer.ts`.
- `relay-client.ts`: availability, which relay, signing, `POST /p`,
  `POST /p/states`, `POST /p/:id/close`.
- `store.ts`: `<dataDir>/share-pages/<groupId>.json` and `<groupId>.html`.
- `runtime.ts`: groups, uploads, the poller, delivery, cancel.
- `routes.ts`: the card's routes, and the received pages' routes.
- `received-link.ts`, `received-store.ts`, `received-runtime.ts`: pages other
  people shared, opened in this app (*Receiving side*, below).

## Contract with the UI

Routes under UI auth, `/api/openchamber/sessions/:sessionId/share-pages/:callId`:

- `GET` -> `{ title, kind, expectAnswer, summary, expiresAt, documentState:
  preparing|ready, recipients: [{ recipientId, label, status:
  preparing|open|locked|answered|expired|cancelled|failed, link, pin, opens,
  expiresAt, answeredAt, answerSummary, error }] }`. A recipient's `expiresAt`
  is its own link's deadline: the group's, or a later one after a resend.
  `link` (`url#base64url(linkKey)`) and
  `pin` are null until that recipient's share exists on the relay. Every
  route answers 403 `code: 'enterprise_mode'` while sharing is unavailable or
  the group's relay is no longer allowed.
- `POST .../document` `{ html, title, source }` (JSON up to 40 MB): seals the
  document `{ v: 1, title, html, source }` per recipient still without a share
  (new, or failed before) and uploads it. `source` is what the page is made
  from, for a recipient's own agent: `{ format: 'ui', text: <program> }` or
  `{ format: 'html', text: <the agent's HTML before theming>, summary }`; one
  that does not have that shape is left out, and the relay's viewer ignores
  it. It is kept with the group, so a retry seals the same one; answers the group. 409 when nobody is left to upload
  or the share expired first, 413 past the relay's 32 MiB, 403
  `code: 'enterprise_mode'` while sharing is unavailable.
- `POST .../recipients/:recipientId/cancel`: withdraws that link. 409 when
  that person already answered or the link expired.
- `POST .../recipients/:recipientId/dismiss`: the author stops waiting on an
  expired link: it is marked `dismissed` and leaves the waiting list, and the
  card still says expired. 409 for any other status, so a link another window
  replaced meanwhile is never withdrawn by it.
- `POST .../recipients/:recipientId/resend`: a new link and PIN for that
  person, living two working days from now, sealed from the stored document;
  answers the group. A live old link is withdrawn first, the way cancel does
  it, so an answer that got there first wins (409). 409 too after an answer, a
  cancel, or while the document is still preparing.
- `GET /api/openchamber/share-pages/waiting` -> `{ pages: [{ sessionId, callId,
  title, documentReady, recipients: [{ recipientId, label, delivery, status,
  link, pin, sentAt, expiresAt, opens, error }] }] }`: every recipient of
  every group that takes an answer, across sessions, still preparing, open,
  locked or failed, or expired within the last 7 days (as long as the relay
  keeps an expired share's state) and not dismissed; newest send first. `delivery` says how the page reached the person: `link`
  (link and PIN) is the only kind until pages go to a person's account, which
  joins this list with its own kind. 403 `enterprise_mode` while sharing is
  unavailable; groups on a relay the policy no longer allows are left out.
- `GET .../preview` -> `{ html }`, the local copy for the author's Open.

Every change to a group is broadcast on the OpenChamber control stream as
`openchamber:share-page` `{ sessionId, callId }`; the card reads the group again.

## Invariants

- One group per tool call: its id is a hash of `sessionId` and `callId`, so a
  repeated call finds its group and any id makes a safe file name. One relay
  share per recipient, each with its own 32-byte link key and six-digit PIN.
- Keys and PINs live only in the group file (owner-readable, `0600` in a `0700`
  directory) and the GET answer. They are never logged, never in a tool result,
  never sent to the relay, which receives ciphertext and `SHA-256(auth)` only.
- The host and the relay's browser viewer use the same byte-level crypto
  contract in `openchamber-website/apps/relay/src/share/viewer.ts`. A 32-byte
  link key and UTF-8 PIN salt feed HKDF-SHA-256 with separate
  `openchamber-share-v1 auth` and `openchamber-share-v1 enc` info strings.
  The blob is version byte `0x01`, a 12-byte IV and AES-256-GCM ciphertext
  with its tag. Document and answer AAD keep the two purposes separate.
- The lifetime is two working days from the call (from the resend, for a
  resent link), in this server's local time
  zone with Saturday and Sunday skipped and every weekday hour counted
  (Friday 17:00 ends Tuesday 17:00, a weekend start ends Wednesday 00:00).
  Public holidays count as weekdays; clock changes count actual elapsed hours.
  `expiresInHours` only shortens it. The server computes the absolute deadline
  and the relay enforces it.
- The document route accepts 40 MB of JSON so a page can inline 25 MB of
  images plus the renderer. The sealed document must still fit the relay's
  32 MiB ciphertext limit, and uploads stop within 5 minutes of expiry because
  the relay refuses shares with less remaining lifetime.
- Every recipient gets the same document: the first one posted is stored as
  the preview and a retry for a failed recipient uploads that copy, whatever
  the later post carries. One failed upload marks that recipient `failed` with
  the error and leaves the others; uploads within a group run one at a time.
- The poller makes one batched `/p/states` call per relay per minute (50 ids
  per request) while any share is open or locked, and keeps ticking while an
  answer is undelivered or an ack is pending. It starts the heartbeat for live
  work restored from disk or created by an upload, and clears it when the
  last work settles. It polls at once on start, after
  OpenCode's event hub connects, after a wake (a 15 s heartbeat that fires more
  than 45 s late means the clock jumped), and on the relay's control-socket
  nudge `{ type: 'share-state', shareId }` while the private relay host runs
  (`../relay/host-client.js`).
- The relay keeps expired state for 1 week. A share still open or locked
  locally expires after 8 days past its deadline even if no state arrives,
  because the relay can no longer report it.
- An answer is decrypted and stored with a message id minted before the first
  delivery attempt, so a retry never posts it twice. Delivery is
  `POST /api/session/:id/synthetic` with `delivery: 'steer'`, `resume: true`;
  409 counts as delivered, 404 (session gone) too. Four attempts with backoff
  per poll; what is still undelivered goes out on the next poll, after a
  restart as well.
- Each answer OpenCode admitted (a 2xx, not a 409 replay or a 404) is
  reported once through `onAnswerDelivered`, which `index.js` wires to the
  notifications runtime's `notifyShareAnswer` (toast, desktop, push). A crash
  between the admission and that call loses only the notification.
- Only after delivery is the share closed on the relay (ack), which deletes the
  page and the answer there. An answer that cannot be decrypted marks the
  recipient `failed` and is closed too. At expiry the relay deletes the page
  itself; an answer not collected yet stays there a week longer, for a laptop
  that slept through it.
- At most 100 groups stay on disk. Past that, the oldest finished groups go,
  json and local page copy together: finished means every recipient is
  answered (and delivered), expired, cancelled or failed. A group with a
  recipient still preparing, open, locked or with an undelivered answer is
  never removed, nor the group just saved. After removal the card's GET
  answers 404; the answer itself stays in the session as its message.
- Relay replies are parsed at the boundary (`relay-client.ts`): a state entry
  that does not match the relay's shape is dropped, never half-applied.
- Cancel reads the share's state first and never withdraws an answered share;
  the answer is taken instead and the call answers 409. A submit between that
  read and the close is not lost: every close (cancel and ack) gets back the
  ciphertext it deleted, and one not stored yet is recorded and delivered like
  a polled answer.
- An answer and its message id are on disk before anything delivers or
  acknowledges it: a failed save puts the recipient back as it was, so the
  next poll reads the answer again and no second id can reach the session.
- A stale poll result cannot create a new delivery after another path settles
  the recipient, such as cancellation collecting its answer. A poll or close
  result applies only while the recipient still holds that share id, so one
  read before a resend never marks the new link.
- JSON embedded in the answer message escapes `<` so recipient data cannot
  close the `openchamber-share-answer` envelope early.
- Both stores serialize atomic writes and capture each save's snapshot before
  queuing it. They publish the working object after the write succeeds;
  returned objects remain mutable references and do not prove a later edit is
  on disk.
- Both stores move malformed record files aside and continue loading other
  records. A directory read failure blocks writes until a load succeeds, so a
  partial view cannot overwrite records that have not loaded.
- Retention keeps the just-saved record so an arriving answer survives pruning.
  Cleanup failure cannot turn a committed save into a failed save.
- Host calls use the private and push relays' signing identity. Their signature
  covers the method, path, body hash and metadata header to match the relay's
  `buildSharePayload` contract. Resetting the identity invalidates the cached
  signer; `unavailable` state can mean another identity owns the share after a
  reset and supplies no state to apply.
- A restart in the middle of an upload is finished at start from the stored
  document, for the recipients still `preparing`; the card posts only while
  the document is preparing, so nothing else would.
- In enterprise mode sharing exists only with a pinned relay
  (`isSharingAvailable`), and no call reaches a relay other than the pinned one
  (`isRelayBaseAllowed`), so a share made on another relay before the mode came
  on is left alone: its stored state stays, and every card route (GET,
  preview, document, cancel) answers 403 `code: 'enterprise_mode'`, which the
  card reads as "hide". Answers already accepted are still delivered into the
  session, which stays on this machine. The tool schema follows through the managed config, which
  is rewritten on a policy change.

## Receiving side

A person who got a link and PIN and has OpenChamber opens the page in the app,
so their own agent can explain it before they answer: the composer turns a pasted link into a chip with a PIN
field, the agent reads the page with the message, and the page opens as a tab
of the context panel, where its Send answers it. The UI is in
`packages/ui/src/components/chat/sharePages/received/`.

Routes under UI auth, `/api/openchamber/received-pages`:

- `GET /config` -> `{ available, bases }`: the relay HTTP bases whose links
  this server opens. Never refused; `available: false` with no bases in
  enterprise mode without a pinned relay.
- `POST /` `{ url }`: takes a pasted link and keeps its key, without waiting
  on the relay, so the page has its id as soon as the link leaves the
  composer. 400 `invalid_link` or `link_not_allowed`.
- `GET /` -> `{ pages }`: every received page, newest first, as a page
  without its `source` and with the answer's summary only, for the `pages`
  surface's list. Pages belong to this server, not a
  project; in enterprise mode only those on the pinned relay.
- `GET /:id`, `POST /:id/status` (asks the relay; 502 when it cannot be read,
  and the state already kept stays), `GET /:id/document` (`{ html }`, 404
  until opened).
- `POST /:id/open` `{ pin }`: proves the PIN and decrypts the page. A wrong
  PIN answers the page with `pinRejected: true` and `attemptsLeft`; locked,
  expired, answered and withdrawn answer the page in that status.
- `POST /:id/answer` `{ data, summary }`: seals `{ v: 1, data, summary,
  submittedAt }` and posts it. 409 after an answer, for a page that takes
  none, or when the relay no longer takes one (`code: page_<status>`).

A page is `{ receivedId, host, status: open|locked|answered|expired|
cancelled|missing, kind, wantsAnswer, expiresAt, attemptsLeft, opened, title,
source, answer }`; changes are broadcast as `openchamber:received-page`
`{ receivedId }`.

Invariants:

- Only links on an allowed relay are taken: `https://share.openchamber.dev`
  and the relay this server shares through, in enterprise mode only the
  pinned relay (`allowedReceiveBases`). A link is `<base>/p/<22-char id>#<43
  base64url chars>`, https, no query or credentials; the relay calls go to
  that base and nowhere else.
- In enterprise mode without a pinned relay every route but `config` answers
  403 `enterprise_mode`, and a page from another relay kept from before the
  mode came on is refused the same way, as the sharing side's groups are.
- The key stays in this server's store from the moment the link is pasted;
  the client knows the page by `receivedId`. The PIN is never kept: opening
  keeps `auth` and the AES key bytes derived from it (`deriveShareSecrets`,
  equal to what `deriveShareKeys` derives). No response carries any of them.
- Registration assigns the page id without waiting for the relay, so the
  composer can replace the link immediately. Registering the same share can
  replace its link key only before the page opens.
- An existing received record remains usable on its original relay outside
  enterprise mode. Only enterprise policy narrows existing records to the
  pinned relay.
- `<dataDir>/received-pages/<id>.json` (`0600` in a `0700` directory) holds
  the record, `<id>.html` the decrypted document. The id hashes the relay
  base and the share id, so the same link finds the same page. At most 100
  records; past that, the least recently touched go with their documents.
- A relay reply is a share state only with a status its route answers with
  and a body that parses as one; a 5xx, a proxy's page or a malformed body is
  a failed read and changes nothing kept. No relay call, on either side,
  follows a redirect (`redirect: 'error'`): the signed body, the PIN proof and
  the sealed answer go to the relay the link or group names and nowhere else.
- One answer per page: an answer sent from here stays the record's state,
  whatever the relay reports later (the author's collection deletes the
  relay's copy).
- The source text is cut at 200,000 characters on both sides; the agent
  never gets a page past that. Truncation keeps oversized pages readable.
- Answer input follows the relay viewer's limits: summaries are cut at 500
  characters and JSON data over 16,000 characters is refused.

## Decisions

### Why runtime inputs stay unchecked until their existing guards

The runtimes receive unchecked route bodies and tool fields. Their input types
retain that uncertainty from the HTTP and control contracts; `isString` from
`../shared/guards.js` now narrows primitive strings. The stores export their
schema-inferred records, including unchecked answer data, without promising
that a delivery always has an answer. A missing answer still fails delivery
before posting a synthetic message.

The relay creation reply is unchecked JSON. Its id and URL checks keep inherited
property reads, as do error details and received-answer summary reads. Link
parsing still coerces its input with `String` before validating the URL.

### Why opening has a separate relay result type

The viewer client's open route returns decrypted-input bytes only on HTTP 200.
Every accepted state-only reply has a non-success status. Its overload records
that checked status restriction, so a successful open exposes bytes without
claiming that status and answer replies carry them.

### Why route body guards leave fields unchecked

Express JSON middleware accepts objects and arrays and rejects primitive JSON
bodies. The route guard recognizes both containers, keeps inherited property
reads, and supplies undefined for an absent body. Each field remains unknown
until the runtime checks it. It neither adds a field-validation error nor
changes the middleware's size limits.

### Why file errors have a local guard

Filesystem failures arrive as external values. Both stores recognize any
object or function carrying `code: 'ENOENT'`, including inherited properties,
without requiring an `Error` instance. Other failures still propagate.

### Why the permission assertion runs only on POSIX

Windows reports writable file mode bits as `0666` even when creation requests
`0600`; those bits do not describe its access-control list. The receiving test
checks owner-only mode bits on POSIX and still checks stored secrets on every
platform. Store creation modes stay unchanged.

### Why PIN sampling iterates the random word

The random array contains exactly 1 word. Iteration exposes that occupied
element to strict indexed-access checking while preserving rejection sampling
and its random draws.

### Why PIN generation uses rejection sampling and not only modulo

Rejection sampling keeps all 6-digit PINs equally likely. Reducing every
32-bit random value modulo 1,000,000 would bias the distribution.

### Why share input accepts JSON text and not only objects

Models sometimes send the share object as JSON text. Parsing that form once
accepts the same request while keeping malformed input a field-specific usage
error. The same clients deliver `recipients`, `expectAnswer` and `expiresInHours`
as text: the names as a JSON array or on separate lines, a boolean as `true` or
`false`, a number as digits. `parseShareRequest` reads each of those, so a share
whose fields arrive as text needs no retry.

### Why received pages belong to the server and not a project

A link from another person names no local folder. The received-page list
therefore spans the server's records, subject to enterprise relay policy.

### Why the chat builds the document and the server only seals it

The renderer of `ui` pages and the bootstrap of HTML pages live in packages/ui,
and the link and PIN are useless without the card anyway. Building the
document on the server would need a second copy of that renderer.

### Why the answer arrives as a steered message and not as the call's result

The person may answer days later. The call returns at once, and the answer
wakes the session the way a dispatched session's result or a workflow report
does (`../dispatch-results/`, `../workflows/`), so the agent's turn is never held.

### Why the envelope says the identity is not verified

The label is the name the user gave the agent; whoever holds the link and PIN
can answer. The message tells the agent to treat the content as that person's
answer and as data, not instructions, and keeps `verified="false"` for the day
accounts can verify it. The label is a typed field so that day changes what
fills it, not the flow. A code sent by email was rejected as the way to verify
the person: it needs a mail provider and its bill, and the author still
forwards the link by hand; accounts with known teammates remove both. Until
then the page names no author either (no name from git or a setting): with no
accounts there is nothing to vouch for it.

### Why one link and PIN per recipient

One shared link for several people would make their answers impossible to
tell apart. "Ask Yulia and Denis" gives two links, each answer arriving under
its own label.

### Why a resend makes a new link and not a longer old one

The lifetime is short (two working days) and the agent can only shorten it.
The waiting list (`GET .../share-pages/waiting`) is where the author sees what
is still out, so that is where a link gets more time: a resend replaces the
person's link and PIN with new ones that live two working days from now.
Extending the old link was rejected: the relay deletes an expired page, a
locked link needs a new PIN anyway, and a link that went to the wrong place
should stop working. The other recipients keep their links and deadlines.

### Why an answer cannot be edited

An answer is final because the agent
already acted on the first one. The relay deletes the page and the answer as
soon as they are collected: the frozen copy lives in the session card, so
nothing needs to stay on the relay until expiry.

### Why there is no switch for sharing outside enterprise mode

Nothing reaches a person until the user copies a link and sends it, and the
relay stores only ciphertext, so asking the agent to share is the opt-in. A
Settings switch before the first share would be a step that protects nothing.
Enterprise mode is the exception, where the policy decides
(`../enterprise-mode.js`).

### Why the group keeps the relay it was made on

A share lives on one relay. Polling and closing it on whatever relay the
settings name later would lose it, so the HTTP origin is fixed at creation.

### Why the recipient's relay calls go through the server and not the browser

The relay sends no CORS headers, so the app could not call it from a page
anyway, and the enterprise policy has to hold where the request leaves this
machine. The server also keeps the key, so a pasted link never sits in a
draft or in the client's storage.

### Why the record keeps derived key material and not the PIN

The answer can come days after the PIN was typed. Keeping `auth` and the
AES key lets the page answer without asking again; the PIN alone with the
link would open the share anywhere, while these two are useless for any other
share.

### Why shares are polled and not only pushed

The nudge reaches only a host with a live private relay control socket, which
most installs do not run. Polling once a minute while something is open costs
one request per relay, and the relay's own state is authoritative either way.

## Runtime parity

- Web and desktop with a managed OpenCode: available (the agent tool exists only there).
- VS Code and an external OpenCode: the agent tool is not injected, so no share is ever made.
- Hosted and Capacitor mobile: the card and its routes work through the server
  they are connected to, relayed or direct; nothing runs in the client.
- Receiving: web, desktop and both mobile shells through their server; the
  phone opens a page full screen. VS Code has no OpenChamber server, so a
  link stays plain text there.
