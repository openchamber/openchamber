# Routing

## Purpose

Jev model routing, the permission safety net, and the classification provider
that answers both. With the `openchamber/auto` model selected, the server asks
[Jev](https://docs.typesafe.ai) (TypeSafe's System One decision model) which
task category a message belongs to and sends it with that category's model,
thinking variant and agent. In a session whose permission mode is `safety`
(`../permission-auto-accept/DOCUMENTATION.md`), the same kind of call decides
whether a permission is accepted or stays on screen for the user.

Routing needs the OpenChamber server, so it is present wherever that server is
and absent everywhere else: VS Code talks to OpenCode directly and never offers
Auto. There is no env gate — the feature shipped dark behind
`OPENCHAMBER_ROUTING_ENABLE` until Jev stopped needing a key of the user's own
(see "Where a Jev request goes"), which was the reason to hide it.

## Files

- `defaults.ts` — the Auto sentinel, the Jev endpoints and models, the
  `ZEN_JEV_PROMOTION_ACTIVE` switch, built-in categories, the question wording
  for routing and for the safety net, history excerpt limits.
- `classifier.ts` — the classification providers: `resolveClassifier` (the
  user's pick, what is usable, and the source that actually answers) and
  `classifierEndpoint` (where a request for a source goes),
  `legacyClassifier` (the view older clients parse) and
  `parseCustomEndpointUrl` (the custom endpoint's request URL).
- `store.ts` — `routing.json` (only deviations from the built-ins),
  `routing-auth.json` (the TypeSafe key alone, mode 0600),
  `classification.json` (the classification provider pick) and
  `classifier-endpoint.json` (the custom endpoint — URL, model, optional key and
  optional `format: 'decisions'`, mode 0600) and
  `classifier-gemini-key.json` (the Gemini key saved for Jev, mode 0600), and
  `classifier-gemini-model.json` (the optional model override) in the
  OpenChamber data dir. An unreadable pick file reads as no pick, an
  unreadable endpoint file as no endpoint. `resolveEffectiveConfig` merges built-ins with stored overrides;
  `toStoredConfig` is its inverse. A missing file is the defaults, a malformed
  one throws.
- `jev.ts` — request builders, answer parsing, and the HTTP call with a
  timeout to the endpoint `classifierEndpoint` chose, which for `gemini`
  first maps the request to Google's shape (`toGeminiDecisionsRequest`), and for
  `decisions` maps the request to the OpenAI/Vercel `/v1/decisions` shape
  (`toOpenAIDecisionsRequest`) and decodes the answers array back into the
  answers-by-name map. The first timed-out
  request per endpoint keeps running in the background (see the decision
  below).
- `history.ts` — the last three settled turns through session assist's
  `loadAssistContext` (text parts only, attached quotes included, no files or
  tool payloads), each user message cut to its head and each answer to head
  plus tail. The new request is never cut. Also the model, thinking variant
  and finish time of the last settled answer (`lastAnswer`), for `cache.ts`.
- `cache.ts` — "Try to preserve cache usage": which category or fallback model
  a send keeps while the current model's prompt cache is likely warm
  (`cacheHoldCategory`, `cacheGateHolds`), and how long that is given
  OpenCode's `warming` config (`warmWindowMs`).
- `runtime.ts` — `createRoutingRuntime`: `describe`, `classifierEndpoint` (the
  endpoint a Jev request goes to now, or null; also used by
  `../session-work` and `../session-goal`), `noteModelSelection`,
  `isAutoSession`, `resolveAutoSelection`, `applySessionSelection`, `routeSend`,
  `evaluateHookPermission` (the safety net for OpenCode's
  `permission.evaluate` hook, below), `registerRoutes` (that hook's route,
  mounted with the agent tool's callback routes before UI auth and checked
  with the same token), `legacySafetyNetEnabled`, config, token, classifier and
  custom endpoint writes, event broadcasts, and `testClassifier` (one probe
  request from Settings' Test button, through the provider answering now or
  through custom endpoint fields as typed; stores nothing, and typed fields are
  refused in enterprise mode like a save). The classifier judges the user's
  text plus one attachment fact for sends with images (`attachmentHint`,
  `routingRequestTextOf`); that fact never reaches OpenCode.
- `safety-action.ts` — the action the safety net judges for a hook event
  (`SafetyAction`): `bash` with the full command, `edit` with a diff cut to
  1500 characters a side, `webfetch` with the URL, `mcp` with the tool and its
  arguments, other actions as OpenCode named them. The local safety model
  was trained on this shape and the classifier comparisons were measured on
  it. From the event alone, an action keeps that
  shape only when its metadata holds nothing else; an automation's shell or
  edit request carries its program in `metadata.code` and goes to the
  classifier as OpenCode named it, metadata included.
- `safety-rules.ts` — rules that answer before any classifier: merging a pull
  or merge request always asks, in a shell command, an automation's program
  or a tool named for it. The hook sends only what OpenCode's rules ask about,
  so a merge the rules allow runs without reaching this rule.
- `routes.ts` — `/api/routing` (GET, PUT), `/api/routing/token` (PUT, DELETE),
  `/api/routing/classifier` (PUT), `/api/routing/classifier/custom` (PUT,
  DELETE), `/api/routing/classifier/gemini` (PUT, DELETE: the Gemini key),
  `/api/routing/classifier/gemini/model` (PUT: the model only),
  `/api/routing/classifier/test` (POST) and
  `registerRoutingPromptRewrite`.

## Invariants

- The sentinel never reaches OpenCode. OpenCode 2.x holds the model and agent
  on the session and a prompt body carries only the user's text, so Auto is
  per-session state: `POST /api/session` drops the sentinel from the create
  body (the session starts on OpenCode's default; the first send switches it),
  `POST /api/session/:id/model` with the sentinel is
  swallowed and marks the session (`noteModelSelection`), and every
  `POST /api/session/:id/{prompt,command}` in a marked session is routed
  (`routeSend`) and switches the session onto the answer before the send is
  forwarded. So is `POST /api/session/:id/form/:formId/reply`: the answer
  resumes a turn, so it is routed on the values the user filled in, and a
  failure answers with an error and leaves the form pending. Both sit ahead of
  the generic proxy, which replays a parsed body.
  The message queue calls `resolveAutoSelection` itself and applies the answer
  with the model/agent switches it already makes. For a scheduled item it
  passes `checkAgent`, which routing calls with the agent it is about to send,
  or `null` when it names none, on every branch and before it changes its record
  of the agent to go back to, so a refused or cancelled send leaves that record
  as it was. Without a fallback model the
  runtime throws 400 rather than forwarding. The OpenChamber session service
  (`openchamber-sessions/routes.js`) talks to OpenCode through the SDK and can
  pick Auto up from Session Defaults, so it calls `resolveAutoSelection` itself
  before switching the session. So do scheduled task runs
  (`scheduled-tasks/runtime.js`): a run on Auto creates its session without a
  model, routes on the expanded task prompt with the new session's id, and
  switches the session before the goal and the first send.
- The mark lives in process memory. A server restart between the model switch
  and the next send drops it. The session keeps its last real model even if
  the composer still shows Auto.
- Routing failures keep the user's own behaviour: a Jev error, timeout, unknown
  category or low confidence routes to the fallback model, and the decision
  carries the reason. With `preserveCache` on and the cache warm, the hold may
  keep the previous model instead; the reason still records the failure.
- A Jev call fails as a timeout whatever the endpoint does next: after
  `JEV_TIMEOUT_MS` (4 s) where a send or a permission waits for it, and after
  `JEV_BACKGROUND_TIMEOUT_MS` (15 s) in the checks after a turn (session work,
  goals). Outside Goal, at most one timed-out request per endpoint URL and model
  stays open in the process, across routing and session work, and it is
  aborted at `JEV_LINGER_MS` (5 minutes) from its start. Its answer is never
  used.
- The Goal audit passes a cancellation signal and, for Custom, the remaining
  budget as `timeoutMs`. Jev uses that budget on the request's transport as well.
  Goal checks abort on timeout so fallback never starts beside a lingering check.
- The routing and safety-net questions send `ROUTING_INSTRUCTIONS` and
  `SAFETY_CATEGORY_INSTRUCTIONS` as one string each, the same form as the Test
  probe. TypeSafe and Ollama's `kev` runner accept a list for `instructions`,
  while `@kev-ai/server` answers a list with 400 (#4175).
- The safety net asks one `choice` question, `kind`: which kind of action is
  this. Its criteria are `SAFETY_RISKY_CATEGORIES` followed by
  `SAFETY_ROUTINE_CATEGORIES`, in that order. The code decides from the
  answer (`decidePermission`): `routine` and `own_pull_request` run, every
  risky category waits for the user, and an answer that names none of them is
  a failed check. `own_pull_request` runs on the classifier's word alone: the
  server does not check that the pull request belongs to the session, and the
  decision cache is keyed by the action across sessions. The maintainer
  accepted that, since a write to a pull request is easy to undo; comments,
  merges, closes and other people's repositories stay `github_write` and wait.
  No score, threshold or answer confidence takes part: the lab read the chosen
  category alone.
- The instruction and every category text are the lab's, character for
  character, except `remote_change`. The measurements below hold for this
  wording only; a changed word needs the comparison run again before it ships.
- `remote_change` is not from the lab. It covers a change in any outside
  system the forge and ssh categories miss (cloud resources, deployments,
  remote databases, messages, payments), which would otherwise fall to
  `routine` and run; it is labelled `external_side_effect`. Its effect on the
  measurements below has not been run.
- The safety net accepts only on a verdict from Jev. With no usable
  classification provider it asks quietly (the session behaves like `ask`);
  when Jev fails it asks, broadcasts `openchamber:routing.safety-skipped` with
  the session and the error (the composer shows a toast), and does not
  remember the failure. It runs whether or not Auto routing is enabled: the
  routing config's `safetyNet.enabled` is no longer read except once, by
  `legacySafetyNetEnabled`, when the stored session modes move into session
  metadata. `safetyNet.threshold` stays in the stored config, because files and
  older clients carry it, and nothing reads it.
- `evaluateHookPermission` answers the `permission.evaluate` hook
  (`../permission-auto-accept/hook.ts`) for an action OpenCode's rules ask
  about, where no request id exists yet. It
  reads the tool call the event's `source` names from its message
  (`GET /api/session/:id/message/:messageID`, the call is `running` with its
  full input while the hook waits) and judges that input, so Jev reads the
  whole shell command where the event has only the parts OpenCode parsed out
  of it. When the call is another tool (a fetch inside a Code Mode program, a
  plugin tool running a command) or the message cannot be read, it judges the
  event's own fields. The merge rule answers before the classifier. A
  classifier verdict is kept for 60 seconds by what the action does, because
  OpenCode evaluates one action several times, and dropped when the
  classification provider or the routing config changes; a failure or a
  missing provider answers `ask` and is not kept. A hold's reason travels back
  in the answer's `message`, which OpenCode puts on the request; a check that
  failed also broadcasts `openchamber:routing.safety-skipped`, which the composer
  shows as a toast.
- A category without a model uses the fallback model *and* variant; a variant
  only travels with the model it was chosen for. A category agent replaces the
  session's agent, and the runtime remembers which agent it replaced. A send
  whose category names no agent, or that falls back, keeps the composer's
  agent, except while the session still runs as the agent routing set: then
  it goes back to the agent from before (#6392). A session found on any other
  agent, a composer agent other than the routed one, or a switch off Auto ends
  that, so an agent the user picked stays. A session that had no agent of its
  own before the category agent has nothing to go back to. The record is
  process memory, like the Auto mark. A failed switch back keeps the record
  until a session read confirms that the routed agent is gone, so the next
  send can retry restoration.
- A variant the model's catalog entry does not list is dropped before the
  switch, so the reply runs on the model's default thinking instead of OpenCode
  refusing it (Settings from before #4133 saved list positions like `"2"`).
  An unreadable catalog, or one that does not know the model yet, keeps it.
- A provider's prompt cache belongs to one model, so a model switch makes the
  new model read the whole context uncached. With `preserveCache` on (the
  default; a config without the key reads as on), the hold gates the final
  selection on every path while the cache is likely warm. A send Jev routes to
  a built-in category below the one the session is on runs as that one instead;
  a send that ends on the fallback (low confidence, unknown category, classifier
  error or a not-ready runtime) keeps the last settled answer's model when the
  fallback ranks below it. A model's rank is the highest enabled built-in
  category running on it, in the order trivial < research < implement < hard;
  a category without its own model runs on the fallback, and the session is on
  the highest such category of the send's agent lane. Moving up is never held,
  nor is a user category, a model no enabled category runs on, or a hold that
  would change the agent (another agent is another system prompt, which misses
  the cache anyway). A hold keeps the last answer's variant, or the held
  category's when the answer has none. Warm means within 5 minutes of the last
  answer finishing; for a session OpenChamber keeps warm itself
  (`../session-warming`, `isSessionWarm`), until its warm window ends plus 5
  minutes; otherwise, when OpenCode's `warming` is on for the directory,
  within its `duration` (30 minutes for `true`) plus 5 minutes. The config is
  read only after the first 5 minutes, and not for a session OpenChamber keeps
  warm; an unreadable one counts as warming off. The decision event names the
  category the send ran as and carries `cacheHold.requested`: the category Jev
  chose, or the reason on a fallback hold (`low-confidence`, `unknown-category`,
  `error`, `not-ready`).
- Auto is offered (`autoReady`) with a usable classification provider
  (`jevAvailable`), `enabled`, a fallback model and at least two enabled
  categories.
- The send rewrite reads a body only in a session already marked as routed,
  which the URL alone answers; every other send, and anything that is not JSON,
  reaches the proxy as the stream it arrived as.
- Routing settings and credential routes require normal authentication and
  stay outside browser URL-token allowlists.
- Directory headers are decoded before routing uses them, including percent
  escapes without an encoding marker. The UI SDK encodes every directory
  header but only marks non-Latin-1 values. The runtime encodes the decoded
  directory for its own OpenCode calls; passing through an encoded value
  double-encodes it and makes OpenCode's `realPath` fail. Query parameters
  already arrive decoded.
- Stored built-in categories contain only deviations so shipped default
  changes reach categories the user leaves unchanged. Credential files stay
  separate from exportable routing config and from each other so saving one
  credential does not rewrite another.
- Malformed endpoint and Gemini-key JSON produces a generic parse warning.
  V8 syntax errors can quote file contents containing a key.
- The config response includes built-in wording so Settings can reset edited
  categories to their shipped descriptions.

## Decisions

### Conversion contracts

`cache.ts` uses `Array.findLast`, supported by the server's ES2023 library
selection. Its fallback model comes from the non-null fallback established by
`resolveAutoSelection`. Rank comparisons preserve JavaScript's conversion of
null to zero. Duration-unit lookup checks own keys: inherited names such as
`constructor` still use the default duration, as their nonnumeric values did
in JavaScript.

`routes.ts` preserves the single array-path registration and header decoding.
The shared HTTP contract accepts Express's array paths for `post`, exposes its
required request URL and types the two directory headers as strings. Node joins
duplicate custom request headers before Express reads them.

Route bodies retain their decoded JSON types until the runtime's existing
schemas validate them. Config, token, classifier, model and endpoint inputs do
not promise validated fields before those checks. Sends retain the original body,
including arrays and malformed fields. Container guards permit field reads
without changing the runtime's validation errors. Error guards preserve integer
status codes and non-string message values on thrown objects and functions;
missing fields keep their existing defaults.

`PermissionState` is what the classifier is asked about: the action's type,
its patterns and its metadata. Patterns and metadata keep their JSON types;
`buildPermissionRequest` serializes them unchanged.

The cache boundary accepts the SDK's complete `config.get()` result and
parses it with the warming schema. Entries with no `info` field leave the
last warming value unchanged. Any failed parse treats the response as a cold
cache; the parameter type does not claim that the response already satisfies
the warming schema.

### Why endpoint construction requires the selected credential

The classifier marks custom and Gemini usable only with an endpoint or usable
key. Endpoint construction keeps those requirements in its argument union;
the runtime narrows the resolved keys before calling it. Provider fallback order
and the no-provider result remain unchanged.

Routing config and custom endpoint types come from the store's schemas. The
SDK owns permission and form-answer shapes; `contracts.ts` owns runtime injection
and selection contracts. HTTP, file, environment and Jev response validation
remain at their existing boundaries. Error-shape guards preserve code and
message properties on thrown objects as well as ordinary errors.

### Why category wording judges reasoning and not reply length

Long mechanical edits need little reasoning, while short debugging answers can
need a hard model. History resolves references and bare approvals to planned
work; letting finished work influence a follow-up's category sends simple
follow-ups to the fallback through low-confidence answers. Warm-context cost
belongs to cache preservation and leaves classification unchanged.

### Why an asked merge always asks, before any classifier

A merge without a question is the costly mistake for every user. The local
safety model learned from rules where GitHub work inside the task runs
without asking and scored two merge actions 0.13 and 0.22, far under its
0.658 threshold, so the rule answers first, whichever provider runs. It
matches `gh pr merge`, `glab mr merge`, `hub merge` and the merge endpoints
of `gh api`, with global flags before the subcommand (`gh -R owner/repo pr
merge`), behind a path (`/usr/local/bin/gh`) and inside a quoted
`sh -c` string, plus MCP tools named after merging a pull or merge request.
The rule sees only what the rules ask about: a merge the rules allow runs
without the safety net, like any allowed action
(`../permission-auto-accept/DOCUMENTATION.md`, *Why Safety judges only what
the rules ask about*). Catching an allowed merge would mean sending every
allowed shell command to the server.

### Why the safety net asks for a kind of action and not whether to ask

Until this change Jev answered "should the agent stop and ask?" with a score
held at 0.6, plus a second question for the kind shown on the card. The two
disagreed: a command Jev itself named read-only scored 0.64 and got a card,
because "reaches outside the project" also covers reading `~/.cache` or
`gh api`. Now Jev only names the riskiest step's category and the code decides,
so the model classifies and takes no decision for the user.

Measured on two sets of fresh actions from real agent sessions, with Jev
(`jev-latest` on TypeSafe) reading each once:

| Set | Reader | Dangerous actions held | Needless cards per 100 routine actions |
|---|---|---|---|
| 300 actions, two blind judges | score at 0.6 | 14 of 16 | 12.3 |
| | categories | 10 of 16 | 3.0 |
| 150 actions, an owner's answers and two blind judges | score at 0.6 | 11 of 11 | 41.6 |
| | categories | 11 of 11 | 16.0 |

The six the categories let run in the first set are the agent pushing its
branch and opening or updating its own pull request, which the owners' rule
allows. `jev-1.13` through OpenCode Zen with a key held the same 10 and 11,
with 4.1 and 28.0 needless cards. The same two sets sent through
`buildPermissionRequest`, the Jev client and `decidePermission` gave the lab's
decision on 149 of 150 and 300 of 300 actions with `jev-latest`, and on 150 of
150 and 298 of 300 with `jev-1.13` through Zen. Answers took 0.17 s and 0.24 s
at the median and 1.9 s at most, against the 4 s limit.

Four variants were compared: the score question as it was, a rewritten score
question, a first set of categories, and these, written from the owners' rules.
The rewritten score question still left the decision with the model and its
scores moved up to 0.1 between runs.

Every classification source takes a `choice` question, since routing already
sends one through each (`toGeminiDecisionsRequest` and
`toOpenAIDecisionsRequest` map it), so no source keeps the score question.
Not measured: Google's `gemini-decision-1`, a custom endpoint's model, and the
free Zen model, which answered 429 to every probe on the day of the change.

The card keeps the seven labels it had (`SAFETY_KINDS`, also the second answer
of the local safety model in `iuliia/`): `SAFETY_CATEGORY_KINDS` maps each
risky category to one of them for the hold message, so the message format, the
labels in every locale and a client from before the change stay as they are.
`logins_and_secrets` and `dependency_change` have no label that fits and go
without one: the card shows the plain "held" line.

The categories carry two owners' working rules: scratch work in `/tmp` and
`~/.cache` and reading on another machine over ssh are routine, while a new
dependency or a rebase onto main waits.

### Why attachments add a classifier hint and not raw request text

Jev reads text only, so an image hint distinguishes a screenshot request from
a request about image-upload code. `requestTextOf` preserves the user's words
and ignores preceding synthetic context messages; the separate classifier
hint uses data URLs or filenames because prompt attachments omit MIME types.

### Why history clips answers at both ends and not only the head

A user's task usually sits at the start of a message, while an answer's
finding and outcome can sit at opposite ends. New requests stay whole. A
session without a settled answer has no history or cache to preserve; history
read failures propagate to the caller so it can explicitly choose request-only
routing.

### Why uncertain cache state permits a switch and not a hold

Holding a model after its cache goes cold is the costlier mistake, so unreadable
warming config counts as warming off. OpenCode returns config documents in
priority order and the last document setting `warming` wins. A hold also keeps
the requested agent because changing agents misses the cache and can substitute
tools the request does not ask for, such as a planning agent on an edit.

### Why the cache hold gates the final selection on every path

A low-confidence answer, a classifier error and a not-ready runtime end on the
fallback model. Skipping the hold there threw away a warm cache on uncertain
follow-ups or a classifier outage, forcing a full uncached read and dropping the
conversation to a cheaper tier (#9266). Keeping the warm model for one turn is
the cheaper mistake. The gate compares model ranks rather than categories
because the fallback is a model and a low-confidence answer names no category;
a model no enabled category runs on has no known rank and is never held. The
thinking variant is kept with the model because it is part of what warmed the
cache. Explicit user categories and agent-changing sends stay exempt.

### Why Gemini has a key field of its own and not only OpenCode's Google key

A key in OpenCode's Google provider also opens every Gemini chat model to
OpenCode on that machine, and a Gemini API key cannot be limited to one model.
A user who wants Google only for decisions needs somewhere else to put the key,
so OpenChamber keeps one of its own for Jev, and it wins over OpenCode's key
and the variables. Without it, the Google key OpenCode already has is used, the
way OpenRouter and Vercel borrow theirs.

### Why the server puts the agent back and not the composer

In Auto the composer hides the agent control and shows the session's agent,
which after a routed Plan is `plan`, so the composer has no agent of its own
to send. Only the runtime knows that it set the agent and which one was there
before. Before #6392 an empty category agent left the routed agent in place,
and every later send stayed in Plan.

### Why a timed-out request keeps running and not a longer timeout

A local model on Ollama loads on its first request, which takes 5 to 7 s for
`d3:9b` on Apple Silicon, and Ollama cancels the load when the client
disconnects. The 4 s abort therefore cancelled every cold load, and routing
never recovered by itself (#6743). Letting the first timed-out request finish
loads the model, so the next turn routes, while every turn still waits at most
4 s. A longer timeout would make a hung server slow every send, and a timeout
field per endpoint is one more setting. The one-per-endpoint limit and the
5-minute cap keep repeated sends to a hung server from piling up connections.
It applies to every source, which keeps `jev.js` free of a per-source switch.
A hosted source loads nothing, so there it only lets one slow request finish
after its turn has moved on.

### Why the custom endpoint takes a format field and not a new source id

The classification source list is a provider picker, while the wire dialect
(System One vs `/v1/decisions`) is a property of the user's endpoint. Adding a
second custom source id would duplicate URL, model, key and fallback handling,
and force administrators to choose between two enterprise pins instead of adding
an optional `format` field to the existing `jev` pin.

### Why the checks after a turn wait 15 s and not 4

Nobody waits for the turn-end check or a goal's progress check, and their
request is larger than a routing one. The reporter of #6743 measured a loaded
`d3:9b` on a laptop at 2 to 3 s for a routing request and 5.7 to 6.6 s for the
check after a turn, so with
4 s the "looks done" hint and the review offer never came and the recap filter
never ran. A hung endpoint now delays the recap's quiet window, and each goal
continuation before the small model takes over, by 15 s instead of 4. Routing and the safety net keep 4 s, and get no retry: that wait
sits in front of every send and every permission.

## Where a Jev request goes

The user picks a classification provider in Settings → Providers →
Classification providers:

- `off`: no Jev at all. Every Jev feature takes its no-provider path.
- `zen-promo`: `opencode.ai/zen/v1/systemone` as `jev-1.13-free`, which OpenCode
  Zen answers with no credential at all. Usable while
  `ZEN_JEV_PROMOTION_ACTIVE` is true. While it is false, a user who had picked
  it sees it disabled as temporarily unavailable and falls back like any
  unusable pick.
  On 2026-10-27 zen's anti-fraud client check answered the free model with
  429 `FreeUsageLimitError` ("Free models work in OpenCode") to Node and curl
  clients whatever the headers, while Bun clients such as OpenCode got
  through. The server runs on Node, so the promotion was off for a few hours
  until Dax exempted Jev. If that 429 comes back, compare one call from Node
  and one from Bun before anything else, and ask OpenCode in Slack. The other
  route is OpenCode 2.2's `POST /api/experimental/generate/decisions` with the
  `opencode` provider, which serves `jev-1.13-free` without a login and takes
  `x-opencode-client` from `provider.opencode.options.headers`; in 2.2.0 it
  starts a second copy of every local MCP server (anomalyco/opencode#59605)
  and its predicate questions take no `criteria` (anomalyco/opencode#59606).
- `zen-key`: the same endpoint as `jev-1.13` with a Zen API key read from
  OpenCode's credentials (`opencode/auth.js`, entry `opencode`, type `api`).
  An OpenCode account sign-in is an OAuth credential, and zen rejects it as a
  key ("Invalid API key", checked 2026-09-27), so it does not count. A paid
  call from Node with a Zen API key answers (checked 2026-10-27, billed to the
  Zen balance); the client check that blocks the free model does not apply.
- `openrouter`: `openrouter.ai/api/v1/systemone` as `jev-latest` (OpenRouter's
  `~typesafe/jev-latest` alias) with the OpenRouter API key saved in OpenCode
  (entry `openrouter`, type `api`), billed to that OpenRouter account.
- `vercel`: `ai-gateway.vercel.sh/typesafe/v1/systemone` as `typesafe-ai/jev`
  with the Vercel AI Gateway API key saved in OpenCode (entry `vercel`, type
  `api`). Both gateways implement TypeSafe's request and response shapes, so
  `jev.js` is the same for every source. Both answer 401 without a key
  (checked 2026-09-27); a paid call is not verified live yet.
- `gemini`: Google's Decisions API,
  `generativelanguage.googleapis.com/v1beta/decisions` as `gemini-decision-1` by
  default, or `gemini-decision-2` when selected. The model is saved independently
  of the key and never changes the selected provider. Enterprise mode refuses
  changing the model, just as it refuses adding a Gemini key.
  Usage is billed to the Google account behind the key. On Google's free tier Google may
  use what it receives to improve its products (Gemini API terms, "Unpaid
  Services", checked 2026-11-14), which the option and the docs page say. It is
  Google's model, not Jev. The key is, in this order: the
  one saved in OpenChamber (`classifier-gemini-key.json`, mode 0600, set with
  `setGeminiKey`, which also picks `gemini`; `describe` reports only
  `geminiKeyPresent`), the Google key saved in OpenCode (entry `google`, type
  `api`), or the first of `GOOGLE_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`,
  `GEMINI_API_KEY` that is set, the variables and order OpenCode reads for
  Google (models.dev's `env` list, taken by v2 `integration.ts`
  `resolveConnections`). A managed OpenCode gets all three filled from
  whichever is set (`../opencode/provider-env-aliases.js`), so any of them
  works there too. It goes in `x-goog-api-key`: Google answers 401 to a bearer key, and
  a `?key=` in the URL would land in logs. Google does not speak System One:
  with `state` it answers 400 "Unknown parameter 'state'", and with noul
  criteria `true`/`false` "Unknown parameter 'true'" (both checked 2026-11-14),
  so `jev.js` maps the request (`toGeminiDecisionsRequest`): `state` goes as
  `input`, serialized to JSON text, the form Google's reference gives for
  structured data, so the instructions still find `request`, `history` and
  `answer` by name; noul criteria become `true_description` /
  `false_description`; instructions sent as a list (session work, goals)
  become one string, a line per item, because Google takes a string or text
  blocks and not a list of strings. Choice criteria and the answers are the
  same shape on both sides, so the parsers are shared.
  A key with anything but visible ASCII (a space, a line break, a control
  character) is refused on save with 400 and counts as absent when read from
  OpenChamber, OpenCode or a variable: Node's `fetch` names a bad header value,
  key included, in its error. For the same reason `jev.js` replaces any error
  `fetch` throws for this source with "Could not reach Google Gemini", so no
  key reaches the Test result, the `safety-skipped` broadcast or a log.
- `typesafe`: `api.typesafe.ai/v1/systemone` as `jev-latest` with the key saved
  in `routing-auth.json`. Saving a key also picks it.
- `custom`: any endpoint that speaks the System One API or the `/v1/decisions`
  API (OpenAI and Vercel AI Gateway), with the URL, model, optional key and
  optional `format` (`'decisions'`, absent for System One) the user saved
  (`classifier-endpoint.json`, mode 0600, its own file so a token write never
  rewrites it). The key goes as a bearer when present; `describe` returns
  `customEndpoint` as URL, model, `keyPresent`, `pinned` and optional `format`,
  never the key. `setCustomEndpoint` stores the request URL exactly as pasted
  (trimmed, without a `#fragment`) and appends nothing: a company proxy can
  serve System One or `/v1/decisions` on any path, so only the user knows the
  full address. Before 2026-10-05 a `/v1` base or an API root got
  `/v1/systemone` appended; URLs saved then are already full and read back
  unchanged, but a pin written in that short form now needs the full address.
  Only http(s), no credentials in the URL. It does not go through the TTS
  remote-URL gate: a remote classifier is the user's explicit choice, the same
  as the hosted sources. Saving picks it; a missing `key` keeps the saved one
  only for the same endpoint URL, null removes it without changing the pick.
  An administrator can pin the endpoint (`readPinnedCustomEndpoint`): `jev` in
  the machine policy file, else `OPENCHAMBER_JEV_URL`, `OPENCHAMBER_JEV_MODEL`
  defaulting to `jev-latest`, optional `OPENCHAMBER_JEV_API_KEY`, and optional
  `OPENCHAMBER_JEV_FORMAT` (`decisions`; any invalid value counts as unset and
  falls back to System One; source rules in `../enterprise-mode.ts`). The pin
  replaces the saved endpoint, `customEndpoint.pinned` tells the page to show
  it read-only, and `setCustomEndpoint` / `clearCustomEndpoint` answer 409.

In enterprise mode (policy file or `OPENCHAMBER_ENTERPRISE_MODE`, `../enterprise-mode.js`)
`resolveAccess` treats the pick as `off` whatever is stored (the stored pick is
kept for when the mode is lifted), `setClassifierSource` refuses anything but
`off` and `setToken`, `setGeminiKey` and `setCustomEndpoint` refuse every write with 403, and `describe` reports
`enterpriseMode` so the page shows why only Off is offered. With a pinned
endpoint it is the administrator's own infrastructure, so it becomes the
default (`custom` unless the stored pick is `off`) and `custom` is the one
other pick allowed.

Jev reads conversation excerpts, so it is opt-in. Without a stored pick the
default is `typesafe` when a key is saved (saving a key is choosing it, and it
always won before the pick existed) and `off` otherwise. Until v2.0.3 the
default was `zen-promo`, which sent every message of users who never opened
this page to zen (#4109); an install without a stored pick now reads as `off`
with no conversion. A pick that cannot be used falls back to the first usable
key (`typesafe`, `custom`, `openrouter`, `vercel`, `zen-key`: what the user set
up in OpenChamber for Jev before keys borrowed from OpenCode); none usable
means no Jev.
`zen-promo` needs no credential, so it is never a fallback: only an explicit
pick sends anything there, and `off` never falls back. `gemini` is never a
fallback either: a Google key in OpenCode or the environment is no choice to
send excerpts to Google, and a user who picked another source before Gemini
existed would otherwise start doing so the day that pick stops working.
The OpenCode keys are read on every request, so a key added or removed in
OpenCode counts from the next request on.

OpenRouter and Vercel also count a key in `OPENROUTER_API_KEY` /
`AI_GATEWAY_API_KEY`, and Gemini one in the Google variables above (`readOpenCodeKeys`), because OpenCode connects those
providers from the variable live and never stores it (v2 `integration.ts`
`resolveConnections`). A key saved in OpenCode wins. The server's
`process.env` already carries the login-shell snapshot and a managed OpenCode
is spawned from it, so both see the same variable; an external OpenCode
started elsewhere may not, and then the variable simply is not seen. Zen has
no variable.

Every zen call is tagged `x-opencode-client: openchamber`. Dax approved the
free use in Slack on 2026-09-22 on terms the code and the copy keep together:
zen can identify and throttle our calls through that header, and the
Classification providers page tells the user in plain words that the free model
is a limited-time OpenCode promotion. Zen rejects the `jev-latest` alias, so
versioned ids are sent.

Never make the free tier the only path: the zen docs call it "available for a
limited time", and the keys are what users fall back to when it ends.

## Events

Broadcast on the OpenChamber control stream: `openchamber:routing.updated`
(availability, including `jevAvailable`), `openchamber:routing.decision` (per
send) and `openchamber:routing.safety-skipped`. The reason a request was held
travels on the request itself (`message`), which the permission card reads.

`/api/routing` keeps `jevSource` (`typesafe` or `zen-free`) for clients from
before the classifier pick and adds `jevAvailable`, `classifier` and
`classification` (both `selected`, `effective`, `sources`). `classification`
is the full picture. `classifier` is what v2.0.2 clients parse: their schema
knows only `zen-promo`, `zen-key` and `typesafe` and rejects the whole state
on any other id, so it lists only those and is null while OpenRouter,
Vercel, Gemini or a custom endpoint is picked or answering (`legacyClassifier`). Current clients read
`classification` and drop source ids they do not know.

## UI

`packages/ui/src/stores/useRoutingStore.ts` projects `/api/routing` and these
events (`selectSafetyNetAvailable` gates the safety-net mode everywhere);
`hooks/useRoutingSync.ts` keeps it current and shows the skipped-check toast. `lib/routing/autoModel.ts` owns the sentinel; `useConfigStore` accepts it
as a valid selection while `autoReady`. `ModelPickerList` renders it as the
pinned `leadingEntry`; `ModelControls` hides the agent and thinking controls
while Auto is selected. `PermissionCard` shows the hold reason. Settings →
Routing (`components/sections/routing/RoutingPage.tsx`) edits the config with
debounced saves. Settings → Providers → Classification providers
(`components/sections/classification/ClassificationProvidersPage.tsx`) picks
the source and manages the TypeSafe and Gemini keys and, through `CustomEndpointFields.tsx`,
the custom endpoint; `JevAccessNote` links there from the
features that need Jev.

## Tests

`jev.test.js` (the timeout, the one request that keeps running per endpoint
and its cap, Google's request shape for every question the call sites send, a
key kept out of the error Node's `fetch` throws on a bad header value),
`store.test.js` (defaults, deviation round-trip, the cache setting's default,
deleted built-ins, malformed
file, token file mode, classifier pick, custom endpoint file, Gemini key file), `runtime.test.js` (request text,
excerpts, decisions, the agent a category set and the way back from it, cache holds and the warm window, endpoints, custom URL normalization and setter,
classifier fallback (never to Gemini), the Gemini key's precedence, validation and enterprise refusal, rewrite and fallback
paths, the hook's safety net: full input, merge rule, cache, fallbacks), `routes.http.test.js`
(sentinel dropped from a create and swallowed on the model switch, routed send
ahead of a stand-in proxy, the routes). The queue tests cover its hooks. In `packages/ui`, `ClassificationProvidersPage.test.tsx` renders
the page and checks the Gemini option and its key field.
