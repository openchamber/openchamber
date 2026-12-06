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
  recipients, expiresAt }, note }`. Each recipient carries its label and
  status when the tool returns; an account share is `sent` only after the
  relay accepts it, and a relay link is `link-ready` for the author to forward.
  The tool omits links, PINs and safety codes; those stay in the card.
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
- `share-input.ts`: the tool's `share` field: parsing and its JSON schema.
- `tool-result.ts`: the agent's snapshot of each recipient's send state.
- `answer-message.ts`: the `<openchamber-share-answer>` message per kind.
- `account-client.ts`, `contacts.ts`, `account-send.ts`, `account-inbox.ts`,
  `server.ts`: pages to a person's account (*Pages to a person's account*,
  below).
- `test-support/live-pages.ts`: the live test of account pages against
  staging, run by hand (macOS). Set `OPENCHAMBER_ACCOUNT_API_URL`,
  `OPENCHAMBER_ACCOUNT_RELAY_URL` and `OPENCHAMBER_ACCOUNT_SITE_URL`, then run
  `bun server/lib/share-pages/test-support/live-pages.ts --backend
  <openchamber-website>/apps/api` from `packages/web`. It provisions three
  accounts through wrangler D1, starts three servers with a managed OpenCode
  each, calls the render tool as the agent does (the bearer token is read from
  the managed OpenCode's launch environment with the bundled
  `opencode-process-probe`, as adoption does, since the process renames its
  title), and deletes the accounts at the end. The OpenCode config allows only
  `opencode-go` with no key, so the turn a delivered answer resumes fails
  without reaching a model.

## Contract with the UI

Routes under UI auth, `/api/openchamber/sessions/:sessionId/share-pages/:callId`:

- `GET` -> `{ title, kind: page|questionnaire|message|plan, expectAnswer,
  summary, expiresAt, documentState: preparing|ready, message, plan,
  recipients: [{ recipientId, label, delivery: link|account, email, contact:
  confirmed|unconfirmed|null, contactCode: { accountId, root, safetyCode, status:
  current|superseded|blocked }|null (read from the sealed context of a share
  the relay took; superseded once the pin moved to another root, blocked in
  enterprise mode), confirm: { reason: first-contact|keys-changed,
  accountId, root, safetyCode, previousSafetyCode }|null, status:
  draft|preparing|confirm|no-account|open|locked|answered|expired|cancelled|failed,
  link, pin, opens, expiresAt, answeredAt, answerSummary, error }] }`. A recipient's `expiresAt`
  is its own link's deadline: the group's, or a later one after a resend.
  `link` (`url#base64url(linkKey)`) and
  `pin` are null until that recipient's share exists on the relay, and always
  for `delivery: account`. Every
  route answers 403 `code: 'enterprise_mode'` while sharing is unavailable or
  the group's relay is no longer allowed; a group route adds `sent: true` when
  a relay ever acknowledged a share of the group (the recipient's `reached`
  marker, set on a link created or an account page posted and kept across a
  resend or a withdrawal), so the card can tell "sharing is off
  now" from "never sent".
- `POST .../document` `{ html, title, source }` (JSON up to 40 MB): seals the
  document `{ v: 1, title, html, source }` per recipient still without a share
  (new, or failed before) and uploads it. `source` is what the page is made
  from, for a recipient's own agent: `{ format: 'ui', text: <program> }` or
  `{ format: 'html', text: <the agent's HTML before theming>, summary }`; one
  that does not have that shape is left out, and the relay's viewer ignores
  it. The first document's title and source are kept with the group, so
  a retry seals the same title and source. Answers the group. 409 when nobody is left to upload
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
  title, documentReady, recipients: [{ recipientId, label, delivery, email,
  contact, confirm, status, link, pin, sentAt, expiresAt, opens, error }] }]
  }`: every recipient of every group that takes an answer, across sessions,
  still a draft, preparing, waiting for a choice (`confirm`, `no-account`),
  open, locked or failed, or expired within the last 7 days (as long as the
  relay keeps an expired share's state) and not dismissed; of a group that
  takes no answer, only recipients waiting for a choice; newest send first.
  `delivery` says how the page reached the person: `link` (link and PIN) or
  `account`. 403 `enterprise_mode` while sharing is
  unavailable; groups on a relay the policy no longer allows are left out.
- `POST .../recipients/:recipientId/contact` `{ action: send-anyway|compared|
  use-link, accountId, root }`: the person's choice for an account recipient,
  with the `accountId` and `root` of the safety code they were shown
  (`confirm`, or the contact for a `compared` after the send). `send-anyway`
  (first contact only) pins their keys unconfirmed, `compared` pins them
  confirmed (or, after the send, confirms the contact only when the shown
  account and root equal both the page's sealed context and the current
  pin), `use-link`
  needs no root and turns the recipient into a link recipient before
  anything reached their account. A choice uploads at once when the document
  is ready. 409 `compare_required` for `send-anyway` on changed keys, 409
  `safety_code_changed` when the shown code is not the pending one, or the
  directory's answer no longer matches it. With `also: [{ callId, recipientId
  }]` (at most 20, `send-anyway` or `compared` only) the same choice covers
  those pages of the session too (`contact-bundle.ts`): every page, the route's
  own first, must hold its recipient in `confirm` for a first contact with
  exactly that `accountId` and `root`, else nothing is applied (409
  `safety_code_changed`, or `compare_required` for changed keys); then each is
  applied in turn through the single choice, which checks it again under its
  group's lock. Answers `{ pages: [{ callId, page }] }`.
- `POST .../send` `{ message? }`: sends a message draft; `message` replaces
  the text. The recipients go from `draft` to `preparing` with a new deadline,
  and the chat then posts the document built from the text.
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
- A plan answer with no comment on any step tells the agent the plan was
  approved without changes; with comments it lists them by step.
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

## Pages to a person's account

A recipient written with an email (`yulia@example.com`, `Yulia
<yulia@example.com>`) gets the page in their OpenChamber account instead of a
link and PIN. The crypto is `@openchamber/account-core` (`page.ts`,
`people.ts`); the contract is the plan's *Pages to people in another account*
section. `message` (markdown, free-form reply `{ reply }`) and `plan` (steps,
answer `{ comments: [{ stepId, text }] }`) replace ui and html in the call;
the chat still builds and posts the document, with `source: { format:
message|plan, text, steps? }` built here from the group, not from the post.
The relay gets the group's kind as is, `message` included, because the outer
kind must match the signed context.

- `account-client.ts` is the server's account client. The sender's wire
  shapes live here (`GET /v1/people?email=`, `POST /a`, `POST /a/states`,
  `POST /a/:id/close` with or without `{ ifUnanswered: true }`); the
  recipient's (`GET /v1/people/:id/heads?after=0`, `GET /a/inbox`,
  `GET /a/:id`, `POST /a/:id/answer`) and the opening and answering of a
  received page live in `@openchamber/account-core` (`src/pages/`), so the
  phone runs the same code with its own fetch and device keys. It authenticates with the account device token,
  never follows a redirect, parses every reply at the boundary, and refuses
  in enterprise mode before each request. `409 share_exists` on `POST /a` is
  success (the same sealed share is already there); `404` and `410` on
  `GET /a/:id` mean the share is gone.
- Set `OPENCHAMBER_ACCOUNT_RELAY_URL` to the HTTPS origin that serves account
  pages for the API selected by `OPENCHAMBER_ACCOUNT_API_URL`. The only default
  is `api.openchamber.dev` with `relay.openchamber.dev`. The staging API and
  other custom APIs need an explicit relay URL. Account pages without a usable
  relay fail with `no_account_relay`. Link sharing has separate relay settings
  and never uses the account token.
- `contacts.ts` keeps `<dataDir>/share-pages/contacts.json` (`0600`) per own
  account: contacts by account id with email bindings, label, directory name,
  root, incarnation, pinned head, `confirmed`. It serves both directions.
  Every check and change is one read-check-write step queued on the file
  (`json-file.ts`): a chain is verified against the pin as it is inside that
  step, and the devices returned come from that verification; a pin refuses a
  record whose root is neither the chosen one nor the one the person saw
  replaced, moves an email from another account only when the person saw it
  bound there, and keeps the account's own email bindings when its root is
  replaced; a head moves only along a chain that extends the current pin;
  confirming refuses another root.
- `account-send.ts` resolves the contact, seals, wraps for every active
  device of the newest head, signs the manifest, persists the share and posts
  it, and accepts answers. `runtime.ts` calls it where a recipient is
  `via: 'account'`.
- `account-inbox.ts` lists the inbox at attach, on the channel's `inbox` (and
  reconnect) messages and every 5 minutes, verifies and opens new pages into
  the received store as `via: 'account'`, and seals and signs their answers.
  `<dataDir>/share-pages/account-inbox.json` records every share it imported,
  refused or found gone, per receiving account and device, until 8 days past its
  deadline (at most 2,000).
- `server.ts` builds both runtimes and attaches the accounts once they exist:
  the keys runtime, the account status (for the sender's name) and sign-out,
  which removes that account's received pages and seen record. A
  `share-state` channel message polls the sender side.

Invariants:

- Nothing is sealed or posted before a person's choice. An email binds to a
  contact only through a choice: an email with no binding is a first contact
  even when the directory points it at an account pinned under another
  email, and the choice adds the binding. Changed keys (another root, or
  another account for a bound email) hold the recipient in `confirm` with old
  and new code and need `compared`; a rollback, fork or broken chain fails
  it; no account holds it in `no-account`. The choice names the root the
  person saw, and applies only while that is still the pending candidate.
  Turning to a link is only `use-link`, which withdraws any account share
  first and starts the link with a fresh relay lifecycle (no share id, not
  closed), so cancelling the link closes it on the link relay.
- A sealed share is on disk before it is posted: its id, key, context,
  wraps and signature in the group, the document ciphertext in
  `<groupId>.<recipientId>.sealed`, removed only after `posted` is saved. A
  post that fails is retried with the same sealed share, never a new id.
  Until then the share is "maybe posted": it is polled by its id (`missing`
  means not posted; anything else marks it posted and applies), never closed
  by the poller, and it keeps the heartbeat until its deadline passes.
- Every withdraw path (cancel, resend, use-link, before discarding a failed
  share) uses the atomic close; the destructive close is only the ack after
  an answer was delivered.
- A 404 when withdrawing a maybe posted share proves nothing: the relay
  answers 404 while an upload is still being finalized, and a timed-out post
  can land later. The person's action goes ahead at once (the card says
  withdrawn, a replacement gets a new id), and the share's keys move to the
  recipient's `withdrawing` list. The poller checks each entry by id until
  its deadline: when it appears it is closed with `ifUnanswered`; an answer
  that got there first goes through the normal checks and reaches the
  session, since the person did answer (the first accepted answer still
  wins). Only a share still missing after its deadline is forgotten.
- Later sends need the directory's chain to extend the pinned head; the pin
  then moves forward to it.
- An answer is accepted only while the recipient is live locally, from a
  device the key was wrapped for that is still active in the newest head
  that extends the pin (heads are fetched again), with a signature that
  verifies over the manifest, and that opens with the page key. The first one
  accepted is final; any other is dropped. Only a definitive failure (a
  foreign device, a bad signature, an answer that does not open) fails the
  recipient; a check that could not run (the directory unreachable, keys not
  ready, the sender's own pin changed) rolls the whole state change back, so
  the share stays pollable and is never closed with its answer unread.
  `commit` restores the recipient whenever a mutation throws.
- The atomic close (`ifUnanswered`) never deletes an answer that landed
  first: it goes through the same checks and is recorded before the route
  answers 409.
- Account delivery reports no opens: the recipient's device fetches the page
  in the background, so a fetch is not a person opening it. The recipient
  stays open until answered.
- The answer message says `verified="true"`, `delivery="account"` and
  `contact="confirmed|unconfirmed"`, under the label the user gave.
- The recipient opens a page only when its context names this account and
  root, the sender's chain verifies (against the pin kept for them, or from
  its first head when there is none), the manifest is signed by an active
  device of that chain, and the wrap opens with this device's key. Nothing is
  pinned on receipt: the page keeps the sender's candidate (account, root,
  head) and shows the name from the signed context (`from.name`) as
  `unconfirmed`; only the recipient's "codes match" for that root pins the
  sender, confirmed.
- An imported, refused or gone share is never fetched again, across
  restarts. A share whose fields do not decode is refused, not retried. Account pages have their own 100-page retention, so they never
  push out link pages.
- A received account page belongs to the account and device that received
  it: list, detail, document, answer and compare serve it only while that
  account is signed in with ready keys on this device under the same device
  id, and a comparison changes only that account's pages.
- Enterprise mode turns account pages off altogether, even with a pinned
  relay: creating a group with an email, uploading, polling, withdrawing, the
  inbox, opening and answering refuse with `enterprise_mode` or skip, and the
  client checks the mode again before every request.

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

- `POST /:id/contact` `{ root }`: the person compared the sender's safety
  code shown for `root`; the sender is pinned confirmed and their pages with
  that root say so. 409 `safety_code_changed` for another root or when the
  sender's keys no longer lead to it. Account pages only.

A page is `{ receivedId, host, status: open|locked|answered|expired|
cancelled|missing, kind, wantsAnswer, expiresAt, attemptsLeft, opened, title,
source, answer, via: link|account, sender: { label, accountId, root, contact:
confirmed|unconfirmed|keys-changed, safetyCode, previousSafetyCode }|null }`;
changes are broadcast as `openchamber:received-page` `{ receivedId }`. An
account page is open from the moment it arrives; its answer goes through the
same route.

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
  the record, `<id>.html` the decrypted document. A link page's id
  (`rp_`) hashes the relay base and the share id, so the same link finds the
  same page; an account page's id (`ra_`) also hashes the receiving account
  and device, so the two never share an id and registering a link never
  returns or changes an account page. At most 100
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
- Answer input follows the relay viewer's limits: a summary over 500
  characters or JSON data over 16,000 characters is refused, never cut, so
  what is sealed and signed is exactly what the person reviewed.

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
error.

### Why share fields beside the page are gathered into share

Models call the render tool with action `share` and put `recipients`,
`message` and the other share fields next to `ui` or `html`. With a strict
parameters schema OpenCode dropped them, the page showed as an ordinary one
and the agent told the user it was sent. While sharing is available the render
tool's parameters take extra fields and the tool gathers the share fields into
`share` when it is missing (`agent-tool/render-tool.ts`); `render.page` refuses
`recipients` outside `share` for any other caller.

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

### Why a link answer says the identity is not verified

For a link recipient the label is the name the user gave the agent, and
whoever holds the link and PIN can answer, so the message keeps
`verified="false"` and tells the agent to treat the content as that person's
answer and as data. An account recipient's answer is signed by their
account's device and says `verified="true"`; that, not a code sent by email,
is how identity is verified. Email codes were rejected: they need a mail
provider and its bill, and the author still forwards the link by hand. A link
page names no author either (no name from git or a setting): nothing vouches
for it.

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

### Why a message waits as a draft and a plan does not

A message is text sent as the user, so it goes out only from the card's Send,
with the user's edits. A plan or a page is the agent's work shown for
comment, and goes out like any shared page.

### Why account recipients keep a PIN and link key they never use

`use-link` turns the recipient into a link recipient in place; generating the
link secrets up front keeps that a status change. They never leave the group
file, and the view returns `link` and `pin` as null for account delivery.

### Why the contacts and inbox files sit in the groups directory

They are share-pages state with the same permissions, so the store reads only
`sp_*.json` there and leaves `contacts.json` and `account-inbox.json` alone.
The received-pages directory would not do: its store reads every `.json` in
it as a page.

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
- Account pages: sent and received by the server with the account's device
  keys, so wherever that server runs; the shells only show the card and the
  received list.
