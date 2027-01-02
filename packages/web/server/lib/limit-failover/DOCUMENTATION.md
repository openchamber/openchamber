# Limit failover

## Ownership

What happens when a provider's usage limit stops a session: moving the
provider to its next stored account, and moving the session to the fallback
model. An account of the OpenCode Console (the `opencode` integration, which
serves OpenCode Zen and OpenCode Go) is borrowed until the limit resets, and
the active account stays; any other provider's next account is made active. Two settings drive it, both off by default:

- `accountSwitchProviders`: provider ids the user opted in on the provider's
  page in Settings → Providers (`ProviderAccountSwitchToggle.tsx`).
- `fallbackModel`: `provider/model`, Settings → Sessions → Session defaults,
  with its thinking level in `fallbackVariant` (the select beside the picker,
  shown when the model has levels; cleared when the model changes).

The module owns the managed OpenCode plugin that reports limit failures
(`runtime.ts`, `PLUGIN_SOURCE`) and sends requests with a borrowed account,
the decision (`decide`), the queue that orders decisions with every account
switch the server knows of (`withAccountWrite`), and the
`openchamber:limit-failover` event the clients turn into a toast
(`packages/ui/src/hooks/useLimitFailoverNotices.ts`). The managed config layer
(`../opencode/managed-config-file.js`) lists the plugin; the plugin reaches the
server through the agent tool's callback address and token
(`../agent-tool/DOCUMENTATION.md`, *Runtime flow*), and the route checks the
same token.

## Flow

1. OpenCode calls the plugin's `session.retry` hook on every failed attempt,
   including failures it would not retry (`provider.quota`).
2. For `provider.quota`, `provider.free-limit` (OpenCode's own free tier, a
   separate type since OpenCode 2.1.2), `provider.go-active` (the same free
   limit for an account that has OpenCode Go), `provider.budget-limit` and
   `provider.model-budget-limit` (an OpenCode Console spend limit of the
   workspace or of one model, separate types since 2.2),
   `provider.go-limit`, `provider.chatgpt-limit` and
   `provider.chatgpt-workspace-limit` (OpenCode Go and ChatGPT plan limits,
   separate types since 2.2.2; before that they arrived as quota or rate
   limits) and `provider.rate-limit` the plugin
   posts the error with OpenCode's `retryAfterMs`,
   OpenCode's proposed decision, the provider's stored accounts and the active
   one to `POST /api/openchamber/limit-failover`.
3. `decide` answers `use-credential`, `switch-model`, `retry` or `none`.
   Either move carries a ticket and holds the account queue until it settles,
   at most `ACCOUNT_LEASE_MS`.
4. The plugin reads the active account again. If it is no longer the one it
   reported, someone else switched in between: it changes nothing, settles the
   ticket as not applied and retries on the new account. Otherwise it applies
   the answer. For `use-credential` on a Console provider it checks that the
   named account can be borrowed (`borrowedSecrets`) and remembers it for the
   provider until `resetAt`, the reset of the limit just reported. For
   `use-credential` elsewhere it calls `credential.activate`, unless half of
   `ACCOUNT_LEASE_MS` has passed since it read the accounts. For a model
   switch it calls `session.switchModel`. Any success sets the decision to
   retry now, except for a compaction summary, where only a borrowed account
   does: any other move leaves OpenCode's decision. For a turn's step, OpenCode repeats the same step, and every
   attempt resolves the active credential and the session's model and builds
   its request again (`core/src/model-resolver.ts`, `session/model-request.ts`
   in OpenCode), so the next attempt runs on the new account or model and no
   tool call repeats. A compaction summary is different: it is built once, with
   its model and credential, and every attempt sends that again
   (`session/compaction.ts`, `deliver`).
   On `none`, or any failure on the way, OpenCode's own decision stands.
5. While an account is borrowed, the plugin's `http.request` hook for that
   provider puts the borrowed account's secret (a key, or a sign-in's access
   token) wherever the active account's stands in the request headers, and
   the borrowed account's workspace in place of the active one's. The
   borrow ends at `resetAt`, as soon as another account is active, or when the
   borrowed account runs out too and the server has nothing else to offer; the
   next request then goes out as OpenCode built it.
6. The plugin reports the ticket's outcome, and whether it borrowed, to
   `POST .../limit-failover/settle`. An applied move is broadcast as
   `openchamber:limit-failover` with `borrowed`, which picks the toast's
   wording; a failed one is forgotten, so its account does not count as just
   moved to. An applied model move of a session another session runs
   (`operator-child` with a local owner) also leaves that owner a note with
   both models (`owner-notice.ts`, attached to the broadcast in
   `wiring.ts`, admitted without a wake): a lead once
   found its children on another model hours later and took it for a
   substitution.

Verified end to end on OpenCode 2.4.4 with a fake Console and Go endpoint
(two sign-ins out of quota in one workspace and a key of another, the
endpoint refusing a credential sent with a foreign workspace id): the turn that hit the limit finished on
the key while the first sign-in stayed active, the next session went out with
the key at once, requests returned to the active account after the reset, and
with every account out the session ended in OpenCode's limit error. The
activating path and the fallback model were verified on 2.0.32 with a fake
provider: an exhausted account switched to the next one and the turn finished
there, with only a fallback set the session moved to it, and with every
account out it switched accounts first.

## Invariants

- A session with `metadata.openchamber.poolId` or `metadata.openchamber.roundId` keeps its owner-approved model.
  A model switch ticket is settled as unapplied before changing the session.
- A request is a compaction summary only when the retry event says so
  (`event.kind`), never because of the model it ran on.
- A refused summary moves the session only when the session's own model ran
  out, at most once, and is not resent for that move. It leaves the session
  alone when the summary ran on another model than the session does
  (`event.sessionModel`), or when the session is already on the fallback model.
- A refused summary counts only against the account it was built with. Once
  that account is no longer the active one, the plugin leaves later refusals
  of the same summary (`event.attempt` goes on) to OpenCode and reports none
  of them. The next summary starts at a lower attempt and is judged again. A
  borrowed account is different: the request hook puts it into every attempt.
- A refused turn of a session already on the fallback model is retried at once
  with no second move or notice, whatever `event.attempt` says: the count
  includes failures that have nothing to do with the limit.
- Without `event.kind` (an OpenCode other than the bundled one) every refused
  request moves the session and is retried.

- The plugin's error filter is generated from `LIMIT_ERROR_TYPES` in
  `policy.ts`, the list `classifyLimitFailure` checks. When OpenCode gives a
  limit its own error type, it goes there, or failover silently stops for it.
- Nothing changes unless the user opted in: a provider not in
  `accountSwitchProviders` keeps its account, and an empty `fallbackModel`
  never moves a session.
- A rate limit counts only when the wait is at least `LONG_WAIT_MS`, from
  OpenCode's proposed delay, the error's `retryAfterMs` or the reset hint in
  the body. Short throttles stay
  OpenCode's backoff.
- An account that hit its limit is skipped until the error's `retryAfterMs`
  runs out, else until the reset the body names (at its root, under `error`,
  or under `response.error` for a streamed `response.failed` frame), else for the wait OpenCode
  proposed, else for
  `DEFAULT_EXHAUSTION_MS`. The marks live in memory, so a server restart
  forgets them and the next failure marks the account again.
- Clients hear about a move only after the plugin made it.
- The failover plugin is the only failover writer of the active account, in
  the managed plugin and the external bridge alike, and it never writes one of
  a Console provider. An extension switch and any client's switch through the
  server, the one in Settings → Providers included
  (`../guests/provider-accounts.ts`, `activate` and `activateForUser`, which
  answers OpenCode's own `POST /api/credential/:id/activate`), run in
  `withAccountWrite`, so neither lands between a decision and the plugin's
  write, and no decision runs while their read, comparison, write and
  confirmation are in progress.
- For OpenCode Go served by a Console account, the stored accounts include
  the Go keys still under Go's own `opencode-go` integration, after the
  Console's own. OpenCode never reads those keys then, and they open the same
  gateway, so they are borrowed like any Console account.
- A borrowed account belongs to the account that was active when it was
  borrowed. Once another account is active the borrow is dropped, so the
  user's pick in Settings always wins.
- A borrowed account that runs out too, with no other account or model left
  (`none` with `exhausted`, which `decide` answers only for a failure it
  counted), ends the borrow, and the plugin retries the request once on the
  active account. A short throttle of the borrowed account is a plain `none`
  and keeps the borrow. The turn then ends with the active account's own limit error, and
  later requests go out as the active account. Otherwise the turn would show
  the borrowed account's error, naming its workspace, and every request would
  keep going out as that exhausted account until the active one's reset, which
  a user who just switched to a fresh account reads as stuck on the old one.
- The plugin reports the account in use when the hook runs: the borrowed one
  while a borrow holds, else the active one. A request that went out before
  the move reports the new account, which the one-retry grace below covers.
- An account is borrowed only when both it and the active account resolve to
  a secret and to the same Console server (`metadata.server`, as OpenCode's
  `console-access.ts` reads it). Otherwise nothing is borrowed or announced
  and OpenCode's decision stands: the request goes to the active account's
  Console, and another Console's secret must not.
- A borrowed account never goes out with the active account's workspace. The
  Console's config pins the active sign-in's workspace (`metadata.orgID`) in
  a header on every model request, `x-opencode-org-id`, and the gateway
  answers 403 "Workspace access denied" to a credential of another workspace
  sent with it (checked against the real gateway: a key with a sign-in's
  workspace header is refused, the same key without the header answers). The
  hook removes any header holding the active account's workspace id, then
  sets `x-opencode-org-id` to the borrowed account's own when it has one. An
  account without a workspace, which a key is, sends none. The config's base
  URL and body carry no workspace (read from a live config on 2.4.4).
- The secret of a borrowed account is read inside OpenCode at request time
  (`integration.connection.resolve`) and goes only into that request's
  headers. It never reaches the OpenChamber server, a log or the plugin's
  state.
- The `http.request` hook is registered per provider, on the first borrow,
  so requests to providers that never borrowed skip OpenCode's HTTP hook path.
- Borrowed accounts and their hooks live in one plugin instance, and OpenCode
  runs one per project directory. A session in another directory, or after a
  plugin reload (a settings change rewrites the managed config), fails once
  on the active account and borrows on its own; the server names the same
  account and announces it again only after `SWITCH_GRACE_MS`.
- A confirmed extension or client switch calls `noteAccountSwitch`, which
  gives the new account the same one-retry grace as a failover switch.
- A report whose plugin left before the answer settles its ticket at once, so
  the queue does not wait out the lease for a write that will never come.
- A ticket settled as failed forgets only the switch marker it set itself, so
  a late failure never erases the grace of a newer switch to that account.
- An extension or client switch that waited `QUEUED_WRITE_GIVE_UP_MS` (15 s)
  for the queue fails without writing, so it never lands after the SDK call
  (30 s) has already reported a failure to the extension. A client switch
  also writes nothing once its client has left. Settings shows a failure as
  its usual switch-failed toast.
- With no stored account active (an environment key serves the provider),
  every stored account is a candidate.
- The fallback model is never chosen for a session already on it, so a limit
  on the fallback ends in OpenCode's own error and not in a loop.
- Decisions, extension switches and client switches run one at a time, in
  one queue. A writer that bypasses this server (OpenCode's own CLI or TUI,
  or VS Code, which has no failover to race) writes the account directly; the
  plugin's reread is the only guard against it.
- `policy.ts` derives report input and parsed output types from the existing
  Zod schema. HTTP reports and provider error bodies still pass through those
  schemas; stored model selections still use the shared string parser.
- Optional fallback settings accept explicit `undefined` because the settings
  normalizer writes it when a stored selection is empty.
- Concurrent failures on the same account share one move and produce no
  second announcement: the later decision waits for the first ticket, then
  names the same account. Its plugin's reread turns that into a plain retry
  where the account was made active, and into the same borrow again where it
  was borrowed. An unsettled ticket expires silently; a plugin that stops
  midway cannot claim that a move happened.
- Works only while the OpenChamber server runs: the decision state lives
  there, and a plugin without a callback address, or whose server does not
  answer, leaves OpenCode's own decision and writes nothing. OpenChamber
  starts the managed plugin; a local external OpenCode needs the configured
  external plugin bridge. VS Code loads neither and hides both controls.

## Decisions

### Runtime conversion contracts

`createLimitFailoverRuntime` and `registerRoutes` use the request, application
and handler types from `../shared/http-contracts.js`. The shared Express
declaration connects `express.json` to those contracts. Authorization still
checks the request at runtime. The route parses its unchecked request body with
the policy's exported Zod schema; only its result supplies the decision's
report type. The settings reader can return unchecked stored fields, so the
runtime keeps the array check and narrows string selections before calling the
model parser. Other selection values still produce no model or variant.
Ticket announcements and decision results use the
runtime's exported contracts.

### Why the retry event names the request kind

A turn's retry resolves the session's model again. A compaction summary is
built once and keeps its model, so moving the session and retrying at once
sends the refused model again, up to OpenCode's ten retries, and can take the
session off a model that still works. OpenCode gives the `session.retry` hook
the session's agent and the failed model, but not which of the two it was, so
the bundled server adds the kind (`../../../opencode-server/DOCUMENTATION.md`,
*Why the retry hook gets the request kind*).

Comparing the failed model with the `compaction` agent's was rejected: a router
(GitHub Copilot's `auto`) can run a turn on that same model, and the turn must
still move. A limit on `event.attempt` was rejected too: a turn with earlier
unrelated failures would stop although its session already moved.

For a summary the bundled server also names the model the session resolved to
(`event.sessionModel`). The plugin compares it with the failed model by
provider and id. Reading the `compaction` agent's setting and the session's
stored model instead was rejected: a session can have no stored model, a
router's stored model never matches the one that ran, and OpenCode uses the
session's model when the configured one is unavailable. A summary event with
`kind` but no `sessionModel` moves the session.

What remains: a router set as the fallback model fails under the routed
model's id, which looks like a turn sent before the move, so it is retried
until OpenCode's own limit, without further notices.

### Why the generated plugin has no imports and not shared server dependencies

OpenCode loads the plugin from its own directory, where those dependencies are
not installed. The callback address and token supply the server boundary.

### Why the plugin asks the server, and not the settings baked into the plugin

The settings could be written into the generated plugin the way the agent
tools are. The account choice also needs state only the server keeps (which
accounts ran out and when they reset), so the decision lives there and the
plugin stays a reporter that executes the answer.

### Why a Console account is borrowed, and not made active

`credential.activate` on the next account leaves it active for good, and for
a Console provider three things are wrong with that. A person who keeps a
colleague's key for emergencies goes on spending it after their own limit
resets. Switching the Console account drops its providers until the new
account's config loads (`plugin/provider/opencode.ts` binds them to the
connection), so the retry finds no model and the turn fails with "Model
unavailable". And the active account changes for everything else it gives:
Console policies, skills, web search.

OpenCode has no per-request credential, but its `http.request` hook hands a
plugin the request as it is sent. Swapping the secret there keeps the active
account, needs no reload of anything, and ends by itself at the reset.

### Why only Console accounts are borrowed

The swap is right only where an account differs from the next by nothing but
a secret in a header of an HTTP request to the same server. That holds for
the Console's gateway. It does not hold in general: OpenAI, xAI and Azure
send over a WebSocket, which the hook never sees; a ChatGPT sign-in adds the
account's id as its own header; Bedrock signs the request; Copilot and Azure
accounts can point at different hosts. For those the next account is made
active as before, which OpenCode resolves in full.

### Why the plugin writes the account under a server lease, and not the server

Failover and an extension can both switch accounts, and OpenCode's
`credential.activate` takes no expected-current account, so two writers can
undo each other. The server could make every failover write itself, in one
queue with extension writes. It cannot for the external bridge: the bridge
can run in an OpenCode process the server does not talk to, so the server
would need a second path there, and a write over HTTP after the plugin
disconnected needs its own cancellation rules. Instead the plugin stays the
one failover writer everywhere, and the server's queue covers the window
between a decision and that write: no extension write runs until the ticket
settles, and the plugin's reread inside that window catches a switch made
before the decision. The lease expires so a plugin that dies mid-switch blocks
extension switches for at most `ACCOUNT_LEASE_MS`. The plugin starts its write
only within the first half of the lease, leaving the other half for the
in-process write to finish before the queue moves on. A borrow writes nothing
and takes the same ticket, so one path settles and announces both.

A client's switch, the one in Settings → Providers among them, joins the
queue for the same reason: written straight to OpenCode it could land after a
decision and be undone by the plugin's write, or undo the plugin's switch. The
server takes over OpenCode's activation route for it rather than adding its
own (`../guests/DOCUMENTATION.md`, *Why the server answers OpenCode's own
activation route*).

### Why the plugin loads only while an option is on

With both options off every limit error would cost the plugin three OpenCode
reads and a round trip to the server, only to hear `none`. The managed config
lists the plugin only while `isLimitFailoverConfigured` holds, and both
settings are in `MANAGED_PLUGIN_SETTINGS_KEYS` (`../settings/settings-runtime.js`),
so turning one on rewrites the watched config and OpenCode loads the plugin
without a restart (checked live on 2.0.32). Installs where the user's own
environment sets `OPENCODE_CONFIG` need a restart: their config is fixed until
OpenCode restarts and cannot list a new plugin.

### Why a move is for the provider, and not one session

An account's limit belongs to the account, and leaving any session on the
exhausted account would only fail it again. OpenCode keeps one active
credential per integration, and a borrow is kept per provider, so the other
sessions of that plugin instance go out with the new account too.

### Why a report on an account moved to a minute ago gets one plain retry

The plugin reads the account in use when the hook runs, not the account the
failed request used. Sessions on one account fail together: after the first
report moves A to B, a second session's request that went out with A reports
B as in use. Marking B as exhausted then would be wrong, so within
`SWITCH_GRACE_MS` of a switch, by failover or an extension, each session gets
one retry on the new account without a mark. A second failure from that session on that account is real.
