# Quota Module Documentation

## Purpose
This module fetches quota and usage signals for supported providers in the web server runtime.

## Invariants

- Every managed credential normalizer has a validator under the same provider ID, so normalization cannot bypass validation before storage.
- Credential writes restrict permissions only on directories they create. Existing directories retain administrator-set permissions and ACLs.
- Legacy Go and Ollama browser cookies are deleted without reading them. Ollama cleanup runs before credential discovery, including when no API key is readable, so cookie-only installations also remove the obsolete secret. Cleanup failures warn while the ignored Ollama credential stays unused.
- An unreadable extension catalog leaves the registered providers unchanged. A failed read cannot establish that every extension was removed.
- Extension eligibility and the approved provider list are read again after credential discovery. Approval withdrawn or narrowed during that read must take effect before credentials reach the service.
- Replacing an extension provider preserves its registry position. Reads already in flight complete through the registry's existing request coalescing.
- Registry lookup accepts own keys only, so names such as `constructor` cannot resolve to prototype members.
- A provider-specific configuration failure leaves other configured providers listable. Failure to read OpenCode credentials still fails the whole list.
- Claude and Cline rolling windows carry durations because consumers rank limits by how soon they run out. Calendar-month limits and Claude extra-usage spend caps have no fixed rolling duration.
- Decoded Codex CLI profile claims identify the displayed account only. The claims are unverified and grant no authority.
- Codex usage requests reject redirects because the bearer credential belongs to the fixed usage origin.
- The Codex usage read never renews the stored OpenAI login. A plain 401 for a login whose stored `expires` has passed says the access token expired and that a Codex message renews it; any other plain 401 reads as an expired session.
- Expanded Work Status usage reads stored credentials without activating or refreshing them. Only normalized account rows cross the HTTP boundary. Credential values, home paths, and provider payloads stay on the server.
- A Claude or Codex 429 starts one cooldown for that access token. The compact read and the expanded account read both check it before any request, so neither view asks the provider again with that token before the deadline.
- Unreadable API-key file or environment references resolve to no credential. Sending the unresolved reference as a bearer token would misreport missing configuration as an authentication failure.

Node server entrypoints apply `../network-defaults.js` before serving requests,
including the daemon launched directly through `server/index.js`. Connection
attempts get 5 seconds without changing address-family selection. The VS Code
extension applies the same policy in its own process at activation, and the
bundled OpenCode server in its own (`packages/web/opencode-server/serve.mjs`).

## Entrypoints and structure
- `packages/web/server/lib/quota/index.ts`: public entrypoint loaded by the runtime and feature-route composition through its `.js` specifier.
- `packages/web/server/lib/quota/usage-display-settings.ts`: validation for the persisted usage display preferences (percent basis and reset-time display) that the settings sanitizer accepts.
- `packages/web/server/lib/quota/routes.ts`: Express route registration for quota endpoints.
- `packages/web/server/lib/quota/providers/index.js`: provider registry, configured-provider list, and provider dispatcher.
- `packages/web/server/lib/quota/providers/claude/`: Claude credential discovery, usage transforms, and rate-limit handling.
- `packages/web/server/lib/quota/utils/`: shared auth, transform, and formatting helpers.

## Supported provider IDs (dispatcher)

These provider IDs are currently dispatchable via `fetchQuotaForProvider(providerId)` in `packages/web/server/lib/quota/providers/index.js`.

Where this table says "OpenCode `auth.json`", the credential is the one the
running OpenCode uses (stored, or from an environment variable when
OpenChamber launched OpenCode), read through `../opencode/auth.js` (`GET
/api/credential`, see the opencode module docs); the name is the legacy shape
the entries keep. The provider list reads it once and hands it to every
`isConfigured(auth)`; each `fetchQuota` reads it again. When OpenCode cannot be
asked, `/api/quota/providers` answers 500 instead of an empty list.

The UI fetches quota only for what that list names, and treats a failed list as
"ask every provider", never as "none". So a provider's `isConfigured` must say
true whenever its `fetchQuota` would find a credential: a provider missing from
the list loses its usage card with no error.

| Provider ID | Display name | Module | Auth aliases/keys |
| --- | --- | --- | --- |
| `claude` | Claude | `providers/claude/` | Connected in OpenCode as `anthropic`, `claude`, `claude-agent` or `claude-code`; then the Claude Code Keychain entry, Claude Code credentials file, the OpenCode `anthropic`/`claude` login, `CLAUDE_CODE_OAUTH_TOKEN` |
| `cline-pass` | ClinePass | `providers/cline-pass.js` | `cline-pass` (API key under `key` or `token`) |
| `codex` | Codex | `providers/codex.js` | `openai`, `codex`, `chatgpt` |
| `cursor` | Cursor | `providers/cursor.js` | Environment/token files, OpenChamber-managed credentials, or explicit one-time Cursor import |
| `deepinfra` | DeepInfra | `providers/deepinfra.js` | `deepinfra`, `deep-infra`, `deep_infra` (API key under `key` or `token`) |
| `deepseek` | DeepSeek | `providers/deepseek.js` | `deepseek` (API key under `key` or `token`) |
| `exe-dev` | exe.dev | `providers/exe-dev.js` | Usage API token stored under `~/.config/openchamber/quota/` |
| `hyper` | Charm Hyper | `providers/hyper.js` | `hyper` (API key under `key` or `token`) |
| `github-copilot` | GitHub Copilot | `providers/copilot.js` | `github-copilot`, `copilot` |
| `github-copilot-addon` | GitHub Copilot Add-on | `providers/copilot.js` | `github-copilot`, `copilot` |
| `mistral` | Mistral | `providers/mistral.js` / `providers/mistral-billing.js` | `mistral` (API key under `key` or `token`) |
| `kimi-for-coding` | Kimi for Coding | `providers/kimi.js` | `kimi-code-plan-cn`, `kimi-for-coding`, `kimi`, `kimi-code-plan-global` (preference order; fallback after 401/403 only) |
| `nano-gpt` | NanoGPT | `providers/nanogpt.js` | `nano-gpt`, `nanogpt`, `nano_gpt` |
| `openrouter` | OpenRouter | `providers/openrouter.js` | `openrouter` |
| `zai-coding-plan` | z.ai | `providers/zai.js` | `zai-coding-plan`, `zai`, `z.ai` |
| `zhipuai-coding-plan` | Zhipu AI Coding Plan | `providers/zhipuai-coding-plan.js` | `zhipuai-coding-plan`, `zhipuai`, `zhipu`; falls back to `provider.<alias>.options.apiKey` in opencode.json, resolving `{file:...}` (including `~/`) and `{env:...}` with `resolveConfigApiKey` (`utils/auth.js`) |
| `minimax-coding-plan` | MiniMax Coding Plan (minimax.io) | `providers/minimax-coding-plan.js` / `providers/minimax-shared.js` | `minimax-coding-plan` |
| `minimax-cn-coding-plan` | MiniMax Coding Plan (minimaxi.com) | `providers/minimax-cn-coding-plan.js` / `providers/minimax-shared.js` | `minimax-cn-coding-plan` |
| `ollama-cloud` | Ollama Cloud | `providers/ollama-cloud.js` | `ollama-cloud` / `ollamacloud` API key from OpenCode's credential store |
| `wafer` | Wafer.ai | `providers/wafer.js` | `wafer`, `wafer-ai`, `wafer_ai`, `wafer.ai` |
| `opencode-go` | OpenCode Go | `providers/opencode-go.js` | The active credential on the shared `opencode` integration (API key or OpenCode Console OAuth sign-in) first; the API key on the `opencode-go` integration when there is none, when the sign-in's read fails, or when the Console refuses the `opencode` key |
| `opencode` | OpenCode Zen | `providers/opencode.js` | API key on the shared `opencode` integration, or an OpenCode Console OAuth sign-in on `opencode` |
| `neuralwatt` | NeuralWatt | `providers/neuralwatt.js` | `neuralwatt` (API key under `key` or `token`) |
| `kilo` | Kilo Code | `providers/kilo.js` | `kilo`, `kilocode`, `kilo-code` (API key under `key`, `token`, or OAuth `access`; organization id under `kilocodeOrganizationId`, `organizationId`, or OAuth `accountId`, else OpenCode `provider.kilo.options.kilocodeOrganizationId`) |
| `zenmux` | ZenMux | `providers/zenmux.js` | Optional Platform API key stored under `~/.config/openchamber/quota/zenmux.json` (`platformApiKey`). The OpenCode chat key is not used. |
| `xai` | xAI | `providers/xai.js` | `xai` OAuth entry in OpenCode `auth.json` |

## Who reads quota

- The Usage page and the work status panel, through `GET /api/quota/providers` and `GET /api/quota/:providerId` (`routes.js`).
- Expanded Work Status uses `GET /api/quota/accounts/usage?providers=…` on web and Electron. `refresh=1` asks for a new sample, subject to retry cooldowns. `GET /api/quota/accounts/readable?providers=…` counts, per provider, the stored logins that read supports, without asking any provider; Work Status offers the account view only when one provider has two or more. Both paths have two segments, so a paired machine's route policy refuses them like the usage read. VS Code and both mobile Work Status surfaces do not call them.
- The `openchamber_usage` agent tool (`../openchamber-control/usage-read.js`), which calls the same `listConfiguredQuotaProviders` and `fetchQuotaForProvider` in-process, with the page's deadlines and fallback. It asks only `listUsagePageProviders()`: every registry entry except `github-copilot-addon`, which the page never reads, then the attached extensions. The UI's built-in list (`QUOTA_PROVIDERS` in `packages/ui/src/lib/quota/providers/index.ts`) and this one are kept equal by a test in `usage-read.test.js`, so a new provider is added to both, and a registry entry the page does not show joins `NOT_ON_USAGE_PAGE`.

## Internal-only provider module
- `providers/openai.ts` exists for logic parity/reuse but is intentionally not registered for dispatcher ID routing.

## Response contract
All providers should return results via shared helpers to preserve API shape:
- Required fields: `providerId`, `providerName`, `ok`, `configured`, `usage`, `fetchedAt`
- Optional field: `error`
- Unsupported provider requests should return `ok: false`, `configured: false`, `error: Unsupported provider`

Provider modules must export `providerId`, `providerName`, `aliases`, `isConfigured(auth?)`, and `fetchQuota()`.
`fetchQuota()` should return a quota result with `usage.windows` keyed by window name (for example `5h`, `7d`, `daily`) and optional provider-specific `usage.models` data.

exe.dev, Cursor, and ZenMux credentials are explicitly managed through Settings. exe.dev usage uses a separately generated HTTPS API token restricted to `billing credits usage` and aggregates every `exe-*` model provider into one monthly credit window. Generate the token with `ssh exe.dev "ssh-key generate-api-key --label=openchamber --exp=30d --cmds='billing credits usage'"`. ZenMux usage uses an optional Platform API key pasted on the Usage page; the OpenCode chat key is never used, and a missing Platform API key means ZenMux quota is not fetched. The server validates managed credentials before atomic `0600` writes and never returns secrets through its API. OpenChamber never scans browser cookie stores or automatically reads Cursor storage; Cursor import is an explicit one-time user action and never modifies Cursor's database.

## Extension usage providers

An installed extension with `provides: ["quota"]` and `contributes.quota` (the SDK role, `packages/sdk/GUEST_SERVICES.md`, *Usage provider*) is one more registry entry, `ext-<guestId>`, attached after the built-ins by `extension-quotas.js` and answered by `extension-quota.js`.

- The catalog is the authority, never an event: a guest reports usage while it is enabled, fully approved with an effective `service` grant, provides `quota` and has a parsed `contributes.quota`. Pause, removal, withdrawn approval and a grant whose scope changed (the provider list is part of it, `guests/grant-scope.js`) detach it. `extension-quotas.js` reconciles at start, on `onGuestActivated` and on `onGuestDeactivated`, one run at a time, and announces a change as `openchamber:quota-providers-changed`, which the UI answers by reading `GET /api/quota/extensions` again. The quota module stays unloaded on a host with no such extension.
- `isConfigured(auth)` is true when OpenCode holds at least one listed credential, and always when the list is empty, so `listConfiguredQuotaProviders` and the UI's configured state work unchanged.
- `fetchQuota` reads the credentials through `../opencode/auth.js` like every built-in, picks the listed entries (`pickCredentials`, own keys only) and answers `Not configured` without a call when none is present; it re-reads the guest's catalog row (enterprise policy applies on each read) and refuses a guest no longer eligible; then it posts one `usage.read` to the service with those entries and nothing else of the map — without the row's `label`, whose account naming is OpenChamber-internal — under the SDK's deadline, response cap and idle stop. A service not reached is a failed result with `configured: true`, as a built-in's API outage reads; an answer that does not parse (`quotaProviderSchemasV1`) is `502 MALFORMED_PROVIDER_RESPONSE` (`QuotaRouteError`, the only error `GET /api/quota/:providerId` answers with its own status), never an empty result. The host sets `providerId`, `providerName` and `fetchedAt` and runs `toUsageWindow`, so the result matches a built-in's field for field.
- `GET /api/quota/extensions` answers `extensions: [{ id, name, icon, guestId, providers }]` from memory (`extension-registry.ts`), with no provider module loaded and no call to OpenCode, because every client reads it on each stream connect and an unreachable OpenCode must not hide the cards. `providers` is the guest's declared `contributes.quota.providers` (`[]` when a registered provider carries none) and is how the UI's headline picker resolves a composer model provider to an `ext-<guestId>` entry, which no id match can reach; only a single-provider list counts there, because the reply does not say which credential its windows cover. `GET /api/quota/providers` lists configured ids and stays the route that reads credentials. The UI draws the card with the extension's name and icon and merges the list after its built-in one.
- No host cache for the extension role; a built-in keeps its own in-module state where its provider needs it (the Zhipu team-scope cache below), and concurrent refreshes coalesce per id in `fetchQuotaForProvider` as they do for a built-in.
- The role keeps nothing on the server: a pause and a removal both only detach. The user's Usage settings for the card (shown in Work Status, selected models) are instance settings keyed by provider id and are kept like a built-in's; the UI narrows its saved list to the providers known now.
- Runtimes: web and desktop serve the role; hosted mobile draws the card and sets nothing up; VS Code keeps its own provider copy and loads no extensions, so it shows none; a session inside an isolated space has `/api/quota` forwarded to the space's own server (`spaces/dispatcher.js` does not list it as host-only), so it sees that server's built-ins and no extension layer.
- Enterprise mode: the `service` capability is gated by `allowedExtensions` through the catalog and re-read on every call; an allowed extension receives the listed credentials and no conversation content (`enterprise-mode.js`).

### Why the credential is handed to the service and not proxied

The other service roles keep the token in OpenChamber and give the service a per-call handle, because a forge or a tracker is one origin OpenChamber can pin. A usage API is the extension's own knowledge, a different one per provider, and the credential is OpenCode's, held for the model calls already; a proxy would have to know every provider's API to pin anything. The ticket settled the hand-over instead: the manifest names the providers, the approval dialog shows them, and the server hands only those entries, read through `../opencode/auth.js` like a built-in reads them, never the whole store.

### Why the extension layer answers `Not configured` before calling the service

A built-in answers it from the presence of its key without a request. Calling the service for a provider OpenCode holds no credential for would start a process to learn nothing, and would hand it an empty map it could mistake for a revoked key; the host knows the answer from the same read it hands every built-in.

## OpenCode Go credential and quota semantics

OpenCode Go has two credential shapes and they are not interchangeable. An API key is a bearer token for `GET https://opencode.ai/console/api/go/status` without `x-org-id`, since the key belongs to one workspace, and for `GET https://opencode.ai/zen/go/v1/usage` with the stable `x-opencode-session: openchamber-usage` workload id. A Console sign-in lives on the shared `opencode` integration as OAuth; its access token is a user session, not that key, and it is sent to `GET https://opencode.ai/console/api/go/status` with `x-org-id: <selected organization ID>`. That status endpoint is what the current Console Go page itself reads; it is not publicly documented, so re-check it against the live Console page before assuming it is still current. The credit balance the Go page shows alongside the meters comes from a second Console endpoint, `GET https://opencode.ai/console/api/billing/status`, read with the same token and organization.

- **Credential selection**: OpenCode marks exactly one credential active per integration and credentials are global, so the active `opencode` OAuth credential is the selected account and organization. The reader carries only the Console `server` and `orgID` metadata; a credential whose `server` is not `https://opencode.ai/console`, whose `orgID` is missing or malformed, or that is an API key does not count as a Console sign-in. When both exist, the `opencode` credential (sign-in or API key) serves Go and the `opencode-go` key is the fallback: when there is no `opencode` credential, when the sign-in's read fails, and when the Console refuses the `opencode` key (no Go subscription, expired, rejected). A temporary failure of the `opencode` key (network, HTTP 5xx, unreadable answer) is reported as that key's failure and never falls back, because OpenCode keeps Go on that key through it. The sign-in's error surfaces only when there is no key.
- **API key meters**: an API key reads the Console Go status first and uses its meters exactly like a sign-in does. The usage API reports each window as a floored integer `percent`, so with it the rows sat up to a point below the Console page, which rounds `used / limit` (#5278); rounding on our side cannot recover the lost fraction. The Console read is best-effort for a key: any failure (HTTP error, a `product` other than Go, no usable meter, network) falls through to the usage API, which owns every API-key error message below. A key that fails both ways costs two requests per refresh. Verified live on 2026-10-22 with an `oc_sk_` key: the status answers 200 with the same meters as the sign-in, and an expired `sk-` key gets 401 `api_key_expired` there too. The billing status answers a key with 403, so the key path never shows a credits row.
- **API key on `opencode`**: an API key on the shared `opencode` integration is read the same way as an `opencode-go` key, and ahead of it. OpenCode loads the Console workspace's providers with that key and binds OpenCode Go to the `opencode` integration when the workspace has Go (the Console config lists `opencode-go`, and `ConfigProviderPlugin.integrate` gives it the document's integration ID), so requests to Go models carry that key and an `opencode-go` key beside it is never used. When the Console refuses the key, its config carries no `opencode-go` and OpenCode keeps Go on its own integration, which the fallback to the `opencode-go` key mirrors; after that fallback the `opencode-go` key's own error is shown, since that is the key OpenCode uses. Verified live with OpenCode 2.3.2 on 2026-11-21 (#6679): a working `opencode` key with an invalid `opencode-go` key answers Go prompts, and the swap does too. The usage API accepts any key of a Console workspace and answers 403 when the workspace has no Go subscription; for this key a 403 is the absent subscription, the same as on the Console sign-in path. That 403 meaning comes from the Console's own handler for legacy `sk-` keys; new `oc_sk_` keys and keys of migrated workspaces are proxied to a separate inference service, so re-check its answer there when the endpoint changes. An API key and a Console sign-in never coexist on `opencode`, since OpenCode keeps one active credential per integration.
- **Read-only and per-call**: the access token is read through `../opencode/auth.js` on every fetch, so switching accounts drops the previous account instead of showing stale numbers. OpenChamber never refreshes the token itself: OpenCode owns that, and an expired access token (local `expires`, or a 401/403) is surfaced as "sign in again" rather than a competing refresh.
- **Account name**: a successful Go usage read carries `accountLabel` when the credential has a display label in OpenCode. The label comes from the sign-in or key that supplied the meters, including a fallback key. A failed Go read or an unnamed credential has no account label. The shared response parser (`packages/ui/src/lib/quota/fetchQuota.ts`) keeps the field for all surfaces.
- **Meters**: the response's `product` must be `go`, `go-plus` or `go-teams`, the plan ids OpenCode's Go page and docs use; anything else is an absent subscription. The same holds for a Go product with no `access` object: a subscription that ended, was refunded, or was never active keeps `product: "go"` and sends `access: null`, which is the absent subscription and not a body we failed to read (#6779). Only an `access` that is present and carries no usable meter is the malformed response. `access.meters.fiveHour` / `week` / `month` map to the existing `5h` / `weekly` / `monthly` windows. `limitMicroCents` and `usedMicroCents` are decimal strings; the percentage is `used / limit`, never a hardcoded plan limit. A missing meter, a non-positive or unparseable limit, or an invalid reset timestamp skips that window alone; no usable window is a failed refresh, not zero usage.
- **Credits balance**: the Go status response carries no credit balance. Alongside the Console read (never with a locally expired sign-in), the provider also reads the billing status, so a slow billing endpoint adds no time beyond the slower of the two requests. When the Go read succeeds, it surfaces its `availableMicroCents` (integer micro-cents as a decimal string; the Console counts `1_000_000` micro-cents per cent, so `100_000_000` is one USD) as a `credits_balance` window with a money `valueLabel` and no percent or reset. This read is best-effort: any failure (network, HTTP, malformed, or an absent amount) drops the row rather than failing the refresh or reporting a `$0.00` balance, and it never runs on the API-key path.
- **Trusted origin**: Console requests, with a sign-in token or an API key, go only to the fixed Console URLs with `redirect: 'error'`, so the bearer token is never forwarded to another origin.
- **Failure classes stay distinct**: not configured (no credential), expired sign-in (expired local token or 401/403), expired API key, absent subscription (unexpected `product`, a Go product without `access`, or a 403 for an `opencode` API key), malformed response, and temporary request failure each return their own configured flag and message.
- **No Go means not configured**: when the `opencode` credential reports an absent subscription and there is no `opencode-go` key, the result is `configured: false` with `Not configured`, so no surface draws a Go card for a Zen-only account (#6663). With an `opencode-go` key the absent subscription stays a configured failure: the fallback key's own error, or the Console's when that key expired.
- **Expired API key**: Console keys carry an expiry and nothing renews them; the usage API answers an expired one with 401 and `error.code: 'api_key_expired'`. The message points to the "OpenCode Console account" row on the OpenCode card in Providers, because that sign-in serves Go and OpenCode renews it. When a Console sign-in exists and its own read failed before the key fallback, the Console error is shown instead, so the advice never asks for an account that is already connected. Any other 401 stays "authentication failed".
- Keep `packages/web/server/lib/quota/providers/opencode-go.js` and `packages/vscode/src/opencodeGoQuota.ts` in sync — the VS Code extension duplicates this logic rather than importing the web provider.

### Why an ended subscription is the absent-subscription class and not its own

A refunded or cancelled Go subscription keeps `product: "go"` and sends `access: null` (#6779). A dedicated class would name the state more precisely, but every other way a workspace can lack Go (an unexpected `product`, a 403 on the shared key) is already the absent subscription, and "it ended" is that same fact with a date on it. The ended-at date lives in the status response, not in a quota window we would have to render.

### Why an absent subscription hides the card and is not an error

Everyone signed in to the Console for Zen holds an `opencode` credential, so `isConfigured` lists Go for them, and a red "No active OpenCode Go subscription" on every refresh told them about a product they never bought (#6663). Nothing is broken there, so the result says Go is not configured and the UI hides the card the way it hides any provider without a credential. `isConfigured` still answers from the credential alone, because knowing the subscription costs a request and the list is read without network calls.

### Why the `opencode` credential comes before the `opencode-go` key

The card has to show the quota of the account OpenCode bills, and OpenCode puts OpenCode Go on whatever credential is active on `opencode` whenever that workspace has Go (#6679). Reading the `opencode-go` key first looked natural, since it is the card named after the product, but it showed one account's meters while requests went out on another. Asking OpenCode for the provider's integration ID on every refresh would be exact, but it costs a request and a second path for VS Code. Falling back to the `opencode-go` key only when the Console refuses the `opencode` key covers the case where OpenCode does the same: a key or workspace the Console config does not answer for. A temporary failure does not move OpenCode off the Console key, so it does not move the card either.

### OpenCode Console budgets

The OpenCode Go result also carries the active Console sign-in's monthly spend budgets as `usage.consoleBudgets` (`console-budgets.ts`, shared with the VS Code extension host). They come from the running OpenCode (`GET /api/experimental/usage/limits`, OpenCode 2.2, read in the default directory through `../opencode/auth.js`), which resolves the active `opencode` sign-in itself and answers `null` without one. The read runs beside the Go read and is best-effort: any failure drops the budgets, never the meters. When Go falls back to a key, `accountLabel` still names the Go credential and `consoleBudgets.workspace` names the workspace that supplied the budgets.

- **Only the usage page shows them.** They sit outside `usage.windows`, so the work status panel, which reads windows and models, never lists them.
- **Order**: the budget with the least left comes first. `kind`, `sharing` and `perModel` carry what the Console names a budget by; the UI words them.
- **Go meters stay ours.** The same route also reports the Go allowance, but only for a Console sign-in; the provider above also covers API keys and the credit balance, so it keeps reading the Console itself.

### Invariants

- A failed Go read for a subscribed workspace stays failed so the page retains its last meters. Budgets turn that failure into a sample only when the workspace has no Go subscription. A not-configured Go result becomes the budgets alone, without an error; a configured failure keeps its Go error alongside them.
- A malformed budget is dropped independently, so it cannot hide other valid budgets.

On the first OpenCode Go usage refresh after upgrading, OpenChamber deletes the obsolete `quota/opencode-go.json` credential file without reading its cookie value.

### Why the budget decorator infers its return type

Attaching budgets can replace null usage with an empty window map and turn a failed result into a configured success. Its return type includes those replacements; promising the input's exact generic type would preserve literal false flags or null usage that the returned object no longer has. The budget types live in the implementation, while Zod still parses each external budget independently.

## TypeScript conversion boundaries

The extension adapter is TypeScript. `extensionProviderId` returns a nullable ID
that the adapter passes unchanged to `buildResult`. The formatter copies that ID
without validation, so its result and input contracts carry the caller's ID type;
their default remains string for built-in providers. Registration still validates
the adapter's ID before storing it. Wire windows use the SDK schema's inferred
type, and the adapter retains their optional structured `value` beside the
formatter's derived fields.

The registry and catalog reconciler are TypeScript. The registry validates an
adapter's nullable ID before storing the original provider object. Catalog rows
use `GuestRecord` from the catalog's owning module; the eligibility predicate
establishes the service, quota contribution and capability grants using the
existing adapter check. The registry stays independent of the adapter at runtime,
so listing extensions does not load credentials or provider modules.

The credential routes accept a provider only when it is an own key of the
fixed-key `normalizers` object exported by `credentials/providers.ts`. Any other
path segment, including names every object inherits such as `constructor` and
`__proto__`, answers 404 before a normalizer, validator or the credential store
is reached.

### Why routes retain unchecked-input guards

Express bodies stay unknown until checked. The credential JSON predicate checks
the parsed body without cloning or changing its values, including numeric
overflow accepted by JSON parsing. The gift-reset field predicate permits
property reads on every non-nullish value, preserving JavaScript's primitive
property access. Reset types still require membership in the provider's list.

Thrown messages remain unchecked values, including inherited or non-string
messages. Nullish thrown values still cause a TypeError when their message is
read. Credential and gift-reset errors retain their existing Error-instance
checks and fallback messages.

### Why the adapter keeps catalog and thrown-value checks

The catalog reader is injectable, so its capability-grant array check remains.
Credential selection retains its own-key and truthiness tests to exclude
prototype members and absent credentials. Thrown values may be primitives or
objects with inherited `message` and `code` properties. The error-field predicate
excludes only null and undefined, preserving optional property access and nullish
fallbacks without promising string fields.

`persistPath` names the extension store whose enabled flag the service proxy
reads. `reconcile` refreshes the registered set when a call finds an ineligible
guest.

### Why reconciliation keeps the catalog and error checks

The catalog array check remains unchanged at the injected reader boundary.
Thrown values are unchecked. The optional-message predicate establishes only that
property access is legal by excluding null and undefined. JavaScript also allows
property access on primitives, including inherited messages, so an object-only
guard would change that behavior. The optional message remains unknown, and a
nullish message still falls back to the thrown value.

Node tests that load the provider registry directly must preload
`packages/web/scripts/register-server-sources.mjs`, since the registry imports
converted helpers through `.js` specifiers without the server entrypoint.

## Mistral quota semantics

Mistral documents usage only in its Admin API, which takes an Enterprise admin key. Its open-source Vibe CLI reads two other routes with the plain API key OpenCode holds, and the provider reads the same ones: `GET https://api.mistral.ai/v1/billing/budget` and `GET https://api.mistral.ai/v1/billing/subscription`. They are not in the public docs; the payload shape comes from the Vibe CLI's billing tests (`tests/app_server/test_billing.py` in `mistralai/mistral-vibe`), so re-check it there when Mistral answers differently.

- **Windows**: `vibe_budget` becomes the `vibe` window and `api_budget` the `api` window, each a monthly allowance with `usage_percentage`, the amount spent of `initial_budget` in the response's `currency`, and `reset_at`. A budget without a positive `initial_budget` means the plan has no allowance of that kind and gets no row. No row at all is a failed refresh, never zero usage.
- **Past 100%**: usage is not capped. With pay-as-you-go on, Mistral bills the overage from credits and Vibe keeps working, so the `vibe` row says `PAYG`; `payg_enabled` on the budget wins, `vibe_payg_enabled` on the subscription is the fallback, as the Vibe CLI reads them.
- **Plan name**: the subscription read is best-effort and only names the plan (`INDIVIDUAL` is Pro, `EDU` is Student, as Vibe titles them). Its failure never fails the refresh, and it has its own 3-second deadline beside the budget's 15, so a hanging plan read neither aborts the budget body nor holds the card for long.
- **Failure classes**: 401 is a rejected key, 403 a member without the permission to see the organization usage, 404 an account Mistral reports no usage for; each has its own message.
- `providers/mistral-billing.js` owns the requests and parsing for both web and VS Code; the runtime wrappers own credential discovery and the result envelope.

## OpenCode Zen credential and quota semantics

OpenCode Zen is the Console workspace behind the shared `opencode` integration: the free models plus pay-as-you-go spend on the credits the account holds. A Console workspace can also serve OpenCode Go, which has its own card and meters. The Zen card counts only the workspace's `opencode` model rows; Go rows stay on the `opencode-go` provider.

Zen has no request meters, so the Console exposes counters instead: per-model request counts, the spend of the current billing cycle, and the models that served those requests. The provider reads `GET https://opencode.ai/console/api/usage/models?range=24h|7d|30d&page=1&pageSize=50` and `GET https://opencode.ai/console/api/budgets/service-accounts/status`. It does not read `/usage/summary`: that endpoint counts the whole Console workspace, has no provider breakdown, and ignores provider filters. These endpoints are not publicly documented, so re-check them against the live Console page before assuming they are still current.

- **Credential selection**: an API key on the shared `opencode` integration serves Zen, and so does an OpenCode Console OAuth sign-in on the same integration (`server` is `https://opencode.ai/console` and `orgID` matches `^(?:org|wrk)_[A-Za-z0-9]+$`). The sign-in wins when both exist. The credential is read through `../opencode/auth.js` on every fetch, so switching accounts drops the previous account instead of showing stale numbers, and OpenChamber never refreshes it: OpenCode owns that.
- **Counters**: the `daily`, `weekly` and `monthly` windows sum the `totalRequests` of rows whose `provider` is `opencode` for the 24h, 7d and 30d ranges. Rows for other providers, such as `opencode-go`, are ignored. A well-formed range with no Zen rows reports zero; a range with an unreadable page or an un-attributable row is omitted. The windows carry no percent. Request counts and USD spend travel as structured `value` data; shared UI formats them in the active locale, so changing language needs no quota refresh. Every count and amount is decoded at the HTTP boundary; a blank or invalid count on a Zen row makes its range unusable, while zero remains valid.
- **Spend**: every usable service-account budget carries its account ID and name, current-cycle spend (`spentMicroCents`), optional cap (`limitMicroCents`) and reset (`resetsAt`). Each becomes its own window, titled `name (serviceAccountId)`, or just the ID when unnamed. Rows without an account ID are omitted because their ownership is unknown. The Zen `monthly` window reports its 30-day request count; an account budget never replaces it. Capped accounts report their share and spend; uncapped accounts report spend alone. The Console counts `100_000_000` micro-cents per USD. The budget read remains best-effort.
- **Models**: the 30-day Zen rows become `usage.models`, one window per model. All pages declared by `pageInfo.pageCount` are read sequentially for each range, with one request per page and no unbounded parallel fan-out. A row without a provider cannot be attributed and makes that range unusable. A malformed HTTP-200 page omits that range rather than showing a partial total. HTTP and network failures of the usage endpoints still fail the refresh.
- **Trusted origin**: requests go only to the fixed Console API base URL with `redirect: 'error'`, so the bearer token is never forwarded to another origin.
- **Failure classes stay distinct**: not configured (no credential), rejected credential (401/403), and a malformed or failed response each return their own configured flag and message.
- **Partial responses**: an unusable successful response drops only that range's window, and the 30-day model rows when the 30-day range is the one that failed. Other ranges still report. No usable window and no budget is a failed refresh. HTTP and network failures of the usage endpoints still fail the refresh; the budget read remains best-effort.
- `providers/opencode-zen.js` owns the Console HTTP requests, boundary parsing and window construction for both web and VS Code. Runtime wrappers own credential discovery and result envelopes.

### Invariants

- A full Zen model page without pagination metadata is unusable because it may be the first of several pages. Treating it as complete would undercount the range.

### Why one shared Zen reader

Both runtimes read the same Console contract. Sharing the reader keeps provider scoping, budget ownership, pagination and numeric validation identical without maintaining two parsers. Account budgets use the existing named-window contract so every usage surface retains account identity without treating an account's spend as a workspace total.

## Codex credit balance semantics

Codex `credits.balance` is an OpenAI credit count, not a dollar amount. Web/Electron and VS Code expose it as a `credits_balance.valueLabel` under the UI's localized Credits Balance title, rendered the way Copilot credits are: at most one decimal, thousands separated, no currency symbol. The endpoint's float tail is rounded away instead of printed. Numeric strings are accepted; zero, unlimited, and unavailable balances retain their existing handling. Keep `providers/codex.js` and `packages/vscode/src/quotaProviders.ts` in sync.

For `spend_control.individual_limit`, an explicit `unit: "usd"` produces a `usage` window with dollar signs and cents, using the existing localized Usage label. Other or missing units keep the `credits` window and its integer formatting. The unit comes from the response; no plan, organization or credit conversion is inferred.

A Codex usage 401 whose body has `error.type: "rejected_by_access_enforcement"` is OpenCode's `chatgpt-token-sharing` sign-in ("Sign in with ChatGPT"). Its token is minted for `https://api.openai.com/v1` with the `chatgpt.tokens.use.direct` scope, which OpenAI admits only on the Responses route, and OpenAI publishes no usage endpoint for that sign-in. The numbers then come from the Codex CLI's own sign-in on the same machine (`providers/codex-cli.js`): `$CODEX_HOME/auth.json` (`~/.codex` by default), `tokens.access_token` and `tokens.account_id`, which the usage endpoint accepts because the CLI signs in with OpenAI's app client. Without that file, with an API-key CLI sign-in, or when the endpoint refuses the CLI token as well, both runtimes say that OpenAI shows usage for this sign-in only at `chatgpt.com/settings/usage` and name the legacy Codex sign-ins as the ones that show it in the app. Any other 401 reads as an expired access token when the stored login's `expires` has passed, and as an expired session otherwise. The CLI read is tried only after that exact refusal: a legacy sign-in never consults the CLI, and `isConfigured` still answers from OpenCode alone. Web and VS Code keep this branch identical.

- **The CLI file is read-only and read fresh per request.** OpenChamber never refreshes or writes the CLI's tokens; the CLI renews them on its own runs, and an expired CLI token is just a refused retry.
- **The result names the login it read.** A direct read carries that stored login's label unless the response contradicts its workspace ID; without a usable label it falls back to the response's `email`. A CLI read carries `accountSource: 'codex-cli'` and its own email from the usage response or, if absent, from the CLI token's display claim. Work Status shows the source even when neither contains an email. The compact reader never assigns the OpenCode login's label to a CLI response. Every surface that lists usage by provider shows `accountLabel` next to the provider name: compact Work Status, the Usage page header and the mobile popover cards, in every runtime. Compact Work Status also shows the source when there is no label. The shared response parser (`packages/ui/src/lib/quota/fetchQuota.ts`) must keep both fields or no surface can show them. VS Code's bridge (`packages/vscode/src/quotaProviders.ts`) sets the same fields for Codex and Claude.
- **A CLI read that fails leaves the message.** Signed-out CLI, API-key CLI, a refused or expired CLI token, or a network failure on that second request all end in the usage-page message; the CLI never turns a refusal into "Session expired" or a transport error.

### Why no `ChatGPT-Account-Id` for the token-sharing sign-in

The token-sharing credential carries `{ clientID, scopes }` and no account id, so the request goes without the `ChatGPT-Account-Id` header the legacy sign-ins send. Adding the header was weighed and dropped: the refusal comes from scope enforcement (`no_matching_rule`) on a route the token is not admitted to, and OpenAI documents the Responses route as the only one this token may use. If OpenAI ships a usage endpoint for this sign-in, it replaces the CLI read.

### Why the label is always shown for the CLI read

Showing the email only when the CLI account differs from the one OpenChamber chats as was the first design. It cannot be done from OpenChamber's data: the token-sharing access token carries no email and no `chatgpt_account_id` (its `https://api.openai.com/auth` claim is `encrypted_auth_metadata`), its `sub` differs from the CLI token's for the same person, and OpenCode keeps neither the id token nor an email in the credential's metadata. With no way to tell "same account", the label is shown every time the numbers come from the CLI; a label that names the right account is the cheaper mistake.

### Why the Codex CLI sign-in and not a sign-in of its own

The Claude provider already reads Claude Code's credentials the same way: a tool the user runs anyway holds a token that the provider's usage endpoint accepts. A second OpenAI sign-in inside OpenChamber for usage alone would double the logins to keep fresh, and a usage-only setting was dropped because the label already says whose numbers they are.

### Why the Codex usage read reports an expired login and does not renew it

OpenCode renews a stored login only when a request goes through that provider, so a parked Codex login keeps an expired access token until the user chats with it, and the usage read gets a 401. Renewing the login from the usage read would spare the user that step, but OpenAI rotates the refresh token on every exchange, so a background quota read racing OpenCode's own refresh can spend the token OpenCode still holds and sign the chat out. The read reports the expired token instead, and renewal happens only on an action the user starts: a Codex request through OpenCode. The xAI provider makes the same choice for the same reason. `providers/codex-unauthorized.js` holds the check both runtimes use.

## Expanded Work Status

The account list uses the global OpenCode `credential.list` response, including parked rows. It groups known built-in integration aliases under the existing provider pick. OpenCode Zen and Go can share an integration; neither borrows the other's compact reading. Providers whose only usage source is outside the OpenCode account store stay in compact Usage.

### Why account readings do not use the compact quota lookup

The compact lookup may use a separate CLI login, a default home, an environment variable, an active credential, or a provider-specific fallback. Expanded usage reads only the exact stored credential for that row and issues read-only requests to the same provider usage APIs. It sends no telemetry or conversation content and does not add providers or external destinations. Other built-ins list accounts with an unavailable status until their usage source supports per-account attribution.

OpenCode 2.3.2 registers legacy Codex logins as `chatgpt-browser` and `chatgpt-headless` on `openai`. Their request uses the stored bearer and workspace ID when present, rejects a conflicting response account ID, and shows the plan only when the response reports it. `chatgpt-token-sharing` lacks both the quota scope and a usable ID for matching the CLI fallback, so it has no account reading.

A stored Anthropic OAuth login can supply its own usage, with the plan left blank when the API does not report it. The [OpenCode 2.3.2 Claude Agent contract](https://github.com/anomalyco/opencode/blob/v2.3.2/specs/v2/claude-agent-provider.md) registers `claude-login` as an external connection. The record says the user chose Claude Code. It has no Claude account UUID, organization UUID, or home. The active record therefore cannot identify the account in OpenChamber's compact Claude sample, which follows a local credential source. Claude Code can report rate limits while a turn runs, but the pinned OpenCode step data carries no stable link from that sample to an external credential row.

Claude's OAuth profile read can identify a known token's account and organization. That identity can validate a reading for a known home, but there is no matching identity in the OpenCode 2.3.2 external row. [OpenCode 2.4.2](https://github.com/anomalyco/opencode/blob/v2.4.2/specs/v2/claude-agent-provider.md) supports `settings.configDir`, including lists and model overrides. This makes it possible to identify the configured Claude Code homes on that release. Those homes still have no link to stored external credentials.

The token-sharing plugin validates an ID token during sign-in. It stores the issued client ID and scopes, but no verified subject or workspace ID. OpenAI's [sign-in contract](https://developers.openai.com/siwc/token-sharing-open-source/sign-in#4-validate-the-id-token-and-chatgpt-plan-permission) says email and the validated subject do not identify a workspace. OpenID discovery advertises a UserInfo endpoint, but token-sharing docs do not specify a workspace identifier from it. [Codex's native rate-limit reader](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/request_processors/account_processor.rs) checks both workspace and user IDs before showing account-bound actions. The token-sharing registration lacks the documented identifiers needed for that comparison. A future quota read authorized by the same registration could use the exact stored credential.

### Why a failed refresh keeps the previous sample time

Every cache entry belongs to the same provider, credential ID, integration, method, and token version. An edited credential can keep its OpenCode ID, and a shared ChatGPT workspace ID does not prove individual ownership. Replacing the token therefore drops the old sample. Reads coalesce by that identity, reuse a fresh sample for three minutes, and are bounded by a 256-entry in-memory cache. Expiry, missing or unsupported logins, and transient failures are distinct. A failed provider read never replaces another account's sample or advances the time of its own last success. A failed inventory returns an error, never a successful empty list.

The snapshot carries the credential's integration ID for navigation to Providers.
Claude and Codex rate limits report a cooldown, with a retry deadline only when
the provider supplies a usable `Retry-After`. Local backoff and generic failures
do not report a retry time.

A successful response whose meter value is blank, or not a number, is a
transient failure, so the account keeps its last sample and that sample's time.
`toNumber` reads a blank string as 0, and the other providers keep that
behavior; the account readers check meters with `reportedNumber` first.

### Why one cooldown per token and not per view

Compact and expanded Usage can hold the same stored login. With a cooldown per
view, a 429 in one view left the other free to ask again before the provider's
deadline. `utils/cooldown.js` keeps one
deadline per provider and access-token hash, so a replaced token starts clean.
It parses all three HTTP-date forms of `Retry-After` (IMF-fixdate, RFC 850 and
asctime), so a valid date never falls back to a shorter default wait. Codex
keeps the full deadline the provider gives, however long, because retry timing
stays the provider's: a request before `Retry-After` is the one the provider
told us not to make. Claude keeps its older one-hour cap (below). Without a
usable header Claude waits five minutes and Codex 15 seconds.

The Codex CLI fallback is part of the same cooldown. When the stored login is
refused with `rejected_by_access_enforcement`, compact Usage asks with the Codex
CLI's token instead; that request checks and starts the cooldown of the CLI
token, so a 429 there holds an expanded read of the same login stored in
OpenCode, and the other way round. Unrelated tokens keep their own deadlines.

## Claude credential and limit semantics

Claude quota reports the subscription limits Claude Code itself is bound by, read from `GET https://api.anthropic.com/api/oauth/usage`.

- **Connected in OpenCode first**: Claude is configured only while OpenCode has an active credential or environment key for `anthropic`, `claude`, `claude-agent` (the built-in Claude Agent provider, which records the choice of the Claude Code login and holds no token) or `claude-code`. Until then no credential source is read, the Keychain included, and the provider answers "Not configured", whatever `CLAUDE_CONFIG_DIR` or the Settings store say.
- **Credential sources**: without `CLAUDE_CONFIG_DIR`, the macOS Keychain entry `Claude Code-credentials`, then `~/.claude/.credentials.json`, then the OpenCode `auth.json` entry, then `CLAUDE_CODE_OAUTH_TOKEN`. With an explicit home, only that home's Keychain service and `.credentials.json` are read. The service suffix is the first eight hex characters of SHA-256 of the literal override, including a trailing slash. Verified against Claude Code 2.1.325 on macOS. The Keychain wins over the credentials file because the macOS file can be stale.
- **Environment source**: server composition injects a live reader from the existing environment runtime. Settings user variables override OpenCode service variables, then the inherited environment; project variables never apply. Enterprise mode suppresses the Settings/service overlay before reading either source. With Claude connected, an unreadable Settings store or an explicit home without usable credentials keeps the Claude card visible with a failed result, never another account's quota. VS Code uses the same discovery, connection guard and unreadable-home failure; it reads the home from its process environment only. When `openchamber.apiUrl` points at another machine, the extension host's Claude Code login, home and environment token belong to a different account, so VS Code reads only the login stored in that OpenCode (`packages/vscode/src/claudeLogin.ts`); a Claude Agent there holds no token and reads "Not configured". A loopback address counts as this machine.
- **All sources are read-only.** OpenChamber never writes to Claude Code's credential store and never refreshes the OAuth token, because Anthropic does not support two live refresh tokens for one `client_id` — refreshing here would sign the user out of Claude Code. Credentials are read fresh per request so a Claude Code refresh is picked up immediately.
- **An expired access token is not an expired login.** A credential whose `expiresAt` has passed and that holds a refresh token is renewed by Claude Code (or OpenCode, for its own Anthropic login) on the next Claude request, so the read answers "Claude access token expired. Send a Claude message to renew it." without asking Anthropic, carrying the last numbers this credential read and that read's `fetchedAt` when there are any; the UI marks them stale. Only a login that cannot be renewed (no refresh token) or that Anthropic refuses with 401 is expired: the result carries `loginExpired`, naming the login at fault (`'claude-code'` or `'opencode'`), and the "open Claude Code to sign in again" text, and the UI offers Providers. A refused `CLAUDE_CODE_OAUTH_TOKEN` stays a plain failure, since Providers cannot replace it, and so does a login in an explicit Claude home: Providers names the command for the default home. A client that keeps earlier numbers after a failed refresh still takes the latest `loginExpired` from it (`useQuotaStore`), so the verdict appears and clears with the next answer and its login is never confused with the one the kept numbers came from (`accountSource`). A revoked refresh token behind an expired access token cannot be told apart without spending it, so it reads as renewable until a Claude request fails or Claude Code drops it. A 403 is not an expired token: Anthropic answers it for a valid token without the `user:profile` scope, which every `claude setup-token` token (the usual `CLAUDE_CODE_OAUTH_TOKEN`) lacks, so it reads as "this token cannot read usage" and names the Claude Code sign-in that can. Both runtimes keep the two apart.
- **Limits come from the `limits` array**, keyed by `kind`: `session` maps to the `5h` window, `weekly_all` to `7d`, and `weekly_scoped` to a per-model `7d` window named by `scope.model.display_name`. The legacy `five_hour`/`seven_day` fields are only a fallback; `seven_day_sonnet`/`seven_day_opus` are no longer populated by Anthropic. Unrecognized limit kinds and Anthropic's rotating internal code names (`nimbus_quill`, `tangelo`, ...) are ignored rather than guessed at.
- **Extra usage** is reported as the `extra_usage` window from `spend`, only while `spend.enabled` is true, with a money `valueLabel`.
- **The usage read stays Claude Code-free.** It asks `GET /api/oauth/usage` with the token and the OAuth beta header only, in both runtimes, and never for limit resets. Polling, the tray, the phone and the agent tool all go through it.
- **Rate limiting**: Anthropic returns 429 aggressively. The last successful usage payload is cached in memory and served, with that read's `fetchedAt`, during a cooldown (`Retry-After`, else five minutes, capped at one hour). The expanded account read of the same token honors that cooldown, and its own 429 starts it. `Retry-After: 0` sets no cooldown, so the next refresh asks Anthropic again; a missing, unparseable or negative header, or an HTTP date that is not in the future, gets the five-minute default. The cache is keyed by a hash of the access and refresh tokens, so switching accounts drops it instead of showing the previous account's numbers. The cooldown belongs to the access token, so a Claude Code refresh or another account is tried immediately, even when no payload was cached yet. A credential whose `expiresAt` has already passed is answered before the request and never starts a cooldown.
- **Runtime parity**: Web/Electron and VS Code preserve the last successful Claude values during the same bounded 429 cooldown, and both check the token's expiry before the request, so an expired token reads as expired instead of a rate limit. Both find the credential with the shared `providers/claude/auth.ts` (VS Code reads `CLAUDE_CONFIG_DIR` from its own process environment, without the Settings overlay) and give the same renewable or expired verdicts. Quota dispatchers also coalesce concurrent refreshes for the same provider in each runtime, while requests for different providers remain parallel.
- **Request deadline**: the usage request, body included, gets 15 seconds and then reads as "Request timed out". Without it a request Anthropic never answers would hold the coalesced refresh open, and every later refresh would join it instead of asking again. Codex usage requests, the Codex CLI fallback included, have the same deadline in both runtimes. A deadline missed while reading a Codex 401 body or the CLI fallback is a timeout too, never an expired session or the usage-page message. VS Code's Node 18 host rejects a body read cut by the deadline with a generic `AbortError`, so `packages/vscode/src/usageRequest.ts` rethrows the deadline signal's own `TimeoutError` instead.

### Why an expired Claude access token keeps the last numbers

Claude Code's access token lasts hours and is renewed only when Claude Code runs, so a parked login always looks expired to a reader that cannot renew it. Reporting that as "session expired" told people with working chats to sign in again (the Claude Agent sessions renew it on their next turn). Renewing it here was the alternative and is ruled out above. A stored refresh token is the evidence that the login can still be renewed; a 401 on a token that has not expired, or no refresh token, is the evidence that it cannot.

### Why a Claude Code sign-in alone does not show Claude usage

Claude Code signed in on the machine says nothing about OpenCode: a person who chats only through GitHub Copilot saw a Claude card with a subscription no session could spend, read from their Keychain without being asked. Usage lists what sessions can use, so the OpenCode connection decides and the Claude Code login is only where the token comes from. A switch for reading the Claude Code login was the alternative; it would add a setting for something the Providers page already answers.

### Why an explicit Claude home stops credential fallback

The home selects an account. Falling back to an unrelated OpenCode login or the default Keychain entry displays another account's allowance. A missing or unreadable credential therefore fails the selected home instead. No credential is copied, written or refreshed.

### Why Claude owns its in-flight quota requests

A Settings change can select a new home while an Anthropic request is pending. Claude coalesces only requests for the same selection, and rejects a completion before it updates its cache or reaches the caller when a newer request replaced it or the live selection no longer matches, even if nothing started a replacement read. Each result carries `selection`, a truncated SHA-256 of the home and its read error, so clients tell a different home from a failed refresh of the same one. The outer registry skips its provider-ID-only coalescing for Claude, so it cannot reuse the previous home's request, but Claude still goes through the registry's error normalization.

### Why a pinned Claude Code version and not the installed one

Asking the installed `claude --version` would follow releases without a code change, but it starts a process on every usage read, and the credential can come from OpenCode or an environment variable on a machine with no Claude Code at all, so a fallback version would still live in code. A constant plus the `cli_version` warning keeps the read to one request and makes a stale version show up in the log.

### Why the Claude Agent SDK is not the source

OpenCode's `claude-agent` provider runs the Claude Agent SDK, and the SDK has a usage read of its own (`usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`, checked in 0.3.334). It answers with the utilization windows only, no reset grants, and only inside a live session of OpenCode's, while the usage card is read without one.

## Limit resets

`GET /api/quota/:providerId/limit-resets` (`claude` and `codex`) answers `{ limitResets, account }` (`UsageLimitResets` in `utils/contracts.ts`). `limitResets` lists the resets the account holds and has not spent, `[{ kind, model?, count, expiresAt, spendable? }]`, one entry per kind, soonest to end first. `spendable` marks the kind a reset can be spent from right now. `kind` is `session` (the 5-hour window), `weekly`, `model` (one model's weekly limit, named in `model`) or `general` (a reset the provider does not narrow down). `expiresAt` is when the first reset of that kind ends, or null when the provider gives no date. `account` marks the sign-in the list was read with (see *Spending a reset*). A failed read answers an error status, never an empty list.

The list is its own read, apart from the usage read, and the UI asks for it only while the work status usage section is open, when the user refreshes it, and after a spend (`packages/ui/src/components/chat/work-status/DOCUMENTATION.md`, *Limit resets*). Usage polling, the tray, the phone and the `openchamber_usage` agent tool never carry it.

- **Claude** (`providers/claude/limit-reset-claim.ts`, `listClaudeLimitResets`): `GET https://api.anthropic.com/api/oauth/usage?cedar_ember=1` as Claude Code. The `cedar_ember` block's `grants` are the resets claude.ai lists under "Limit resets". A grant counts while `resets_left` is at least 1, it has started, has not ended and is not `paused`; `usable_now` is not asked, because a grant that waits for a limit to be reached is still held. What a grant restores is read from `clears`, in this order: `seven_day` is a weekly reset; `seven_day_overage_included` is the model-scoped weekly limit (its `percent_used` equals the `weekly_scoped` entry's percent), a `model` reset named by that model when the payload's `limits` name exactly one `weekly_scoped` model (counted from the payload, so both runtimes name it alike, whether or not that limit has a percent to show) and a reset of no stated kind otherwise; `five_hour` without either is a session reset. The five-hour window comes last because Anthropic's help says its weekly and model resets refill that window too on accounts that have one; the live account these names were read from has no five-hour limit, so that case is covered by a test and not by a capture. Anything else is a reset of no stated kind. The grant's `type` field is not used: on a live Max account it said `weekly` for the grant Anthropic labels a full reset and `full` for the Fable ones.
- **Claude rate limiting.** The list read asks the same `/api/oauth/usage` endpoint as the usage read with the same token, so it shares that token's 429 cooldown (`utils/cooldown.ts`, `CLAUDE_COOLDOWN`): during it, and when its own read gets a 429, it answers the last list it read for that sign-in, without resets that have ended since, and only with no such list does it fail. A claim drops the kept list together with the cooldown, so a spent reset is never served from it.
- **Client identity**: only the reset list read and the claim name themselves `claude-cli/<CLAUDE_CODE_CLIENT_VERSION> (external, cli)`; the version lives in one constant (`providers/claude/limit-resets.ts`). Anthropic lists grants only for Claude Code: any other `User-Agent` gets `eligible: false`, `ineligible_reason: "surface"` and an empty list, and a Claude Code version older than the release that added resets gets `"cli_version"` (verified live on 2026-12-02: `2.1.330` lists them, `1.0.0` and a `User-Agent` without the `(external, cli)` suffix do not). When the answer says `cli_version` the runtime logs one warning per process that names the constant. Both requests set `redirect: 'error'`.
- **Codex** (`providers/codex-limit-reset-claim.ts`, `listCodexLimitResets`): the sign-in is settled by a usage read, exactly as the quota read settles it (OpenCode's when the usage endpoint admits it, the Codex CLI's only after the access-enforcement refusal). The count is `rate_limit_reset_credits.available_count` of that answer, the number Codex shows as "N resets available", reported as one `general` entry. Only when it is at least 1, a second read of `GET https://chatgpt.com/backend-api/wham/rate-limit-reset-credits` (same token and account header, `redirect: 'error'`, 5-second deadline) dates it: the earliest `expires_at` in the future among credits whose `status` is `available`. An error, a timeout or an unreadable credit list leaves the count with no date. The shapes are the ones OpenAI's own client decodes (`openai/codex`, `codex-rs/backend-client/src/types.rs`); neither endpoint is documented.
- **One reader for both runtimes.** `providers/claude/limit-resets.ts` and `providers/codex-limit-resets.ts` hold the grouping, counting and dating; the web server and the VS Code extension host (`packages/vscode/src/usageLimitResets.ts`, bridge message `api:quota:limitResets:get`) both call them and bring only their own requests. VS Code answers an empty `account`, because it draws no spend button.
- **A paired machine** answers both limit reset routes for its own sign-ins; the hub forwards them like the gift reset (`../nodes/DOCUMENTATION.md`).

### Spending a reset

`POST /api/quota/:providerId/limit-reset/use` with `{ kind, model?, account }` spends one reset of that kind, for `claude` and `codex` only. It is the user's action from the work status panel, behind a confirmation there; no agent tool calls it. A spent reset cannot be given back, so every step that can refuse does so before the provider is asked to spend.

- **JSON only.** The route answers 415 to any body that is not `application/json`. The server parses form bodies on every request, and a browser sends a form across origins without a preflight, so without this check any web page could spend a reset on an instance that runs without a UI password. A JSON request from another origin needs a preflight, which only the client origins pass.
- **The account the user saw.** The reset list carries `account`, a marker of the sign-in it was read with: an HMAC of the token pair (Claude) or of the token and account id (Codex) under a key made at process start (`utils/account-marker.ts`), so it names nothing and means nothing to another process. The client sends it back as `account`, and the claim is refused with 409 before any spend unless the sign-in it is about to use has that marker. A sign-in changed after the panel was drawn, a refresh that failed and left the old rows on screen, a second window, and a server restart all end in "refresh usage and try again", never in another account's reset. A provider's token refresh changes the marker too; the next list read brings the new one.
- **One at a time.** While a claim for a provider is running, a second one for it is answered 409 without asking the provider, which would not recognise it as a repeat of the first.
- **Three outcomes besides success.** `RESET_REFUSED` (409) and `RESET_FAILED` (502) both mean no reset was used: the provider said no, the request stopped before the provider was asked to spend, or the provider turned the spend request away with a 4xx. `RESET_UNCONFIRMED` (502) means the spend was asked for and ended without a verdict, so the reset may have been used; the message sends the user to read usage. The UI words the toast by this code.

- **Claude** (`providers/claude/limit-reset-claim.ts`): the user picks the kind, as in Claude Code, whose own menu offers each kind that has a usable grant. The route reads the reset list again, as Claude Code, and takes a held, `usable_now` grant of the kind the user confirmed: `cedar_ember.next_grant_id` when it is of that kind, else the first such grant in the answer's order, which is the one Claude Code 2.1.332 picks. Without one it answers 409 and nothing is sent. A grant whose kind is `general` is never spent and never marked `spendable`: the dialog could not say truthfully what it restores. The organization comes from `GET /api/oauth/profile` with the same token, then `POST https://api.anthropic.com/api/organizations/<uuid>/reset_rate_limits` with `{ program: "cedar_ember", grant_id, request_id }`, as Claude Code 2.1.332 sends it. `result: "reset"` is success; `already_used`, `not_limited`, `cooldown` and `ineligible` are answered as 409 with what Anthropic said. A claim that ends without a verdict is `RESET_UNCONFIRMED`: an `unavailable` answer (Claude Code reads every one as a reset that may have gone through; `reset_unconfirmed` and `stamp_indeterminate` are among its reasons), no answer within 25 seconds, a status other than 401, 403 and 429, or a body that cannot be read. Such a claim is kept in memory for 10 minutes under the account and organization of the profile answer and the grant, with its `request_id`, and the next claim of that grant by that account sends the same `request_id`, as Claude Code does, so a second press asks Anthropic about the first attempt. A renewed token keeps it, and a claim of another grant leaves it alone. On that repeat `reset` and `already_used` are success, `cooldown` keeps the claim unsettled, a 429 is `RESET_UNCONFIRMED` as well, and any other answer is `RESET_UNCONFIRMED` and forgets the claim, because it is about the repeat and says nothing of the first attempt. A verdict on a first attempt, or a restart, forgets it too; every other claim gets a fresh UUID. Once the claim request has gone out the cached usage payload, the 429 cooldown and any usage read still in flight are dropped, whatever the answer, so a spent reset is never served from the cache or from a read that started before the spend, and the next read asks Anthropic.
- **Codex** (`providers/codex-limit-reset-claim.ts`): `POST https://chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume` with `{ redeem_request_id }` and no credit id, so OpenAI picks the credit. The body must be `{ kind: "general" }`. The sign-in is settled first by a usage read, exactly as the quota read settles it: OpenCode's when the usage endpoint admits it, the Codex CLI's only after the access-enforcement refusal. Its marker must be the one the client sent. The spend is then asked once with that sign-in and never retried with another. `code: "reset"` is success; `nothing_to_reset` (no reset is used), `no_credit` and `already_redeemed` are 409. No answer, a 5xx and an answer that cannot be read are `RESET_UNCONFIRMED`; a 4xx is `RESET_FAILED`. The id is not repeated here: OpenAI uses a reset only while a limit it covers has less than 80% left, so a second press after a reset that went through is answered `nothing_to_reset`. The request and answer are the ones OpenAI's own client uses (`codex-rs/backend-client/src/client/rate_limit_resets.rs`).
- **`spendable`** is what the readers know before asking: for Claude every kind with a held grant Anthropic marks `usable_now`, for Codex every held reset. The provider can still refuse.
- **Run against the providers.** A Claude Fable reset was spent live from the panel on 2026-12-08: the route sent `grant_id` of a Fable grant while `next_grant_id` named the weekly one, Anthropic answered `{ result: "reset", reset: true, resets_left: 0, cleared: ["seven_day_overage_included"], cooldown_until: <two minutes on> }`, and the next usage read showed the Fable limit at 0%, the shared weekly back by what Fable had used, and every grant `usable_now: false` until the cooldown ended. The Codex spend was not run against OpenAI; its request was compared on the wire with the one Codex CLI 0.174.0 sends, and the route was run against a captured live answer (`aaamosh/codex-reset`). The tests pin the requests and each refusal against stubbed answers.
- **VS Code** shows the count without the action: the webview has no bridge message for the spend route, and the button is not drawn there.
- **Enterprise mode** refuses both limit reset routes when a hub asks, with 403 `enterprise_mode`, like the gift reset.

### Why an unsettled Claude claim repeats its request id

Giving every attempt an id of its own was the first design. Anthropic lets a reset be used before a limit is reached, so after a claim whose answer never arrived a second press with a new id could spend a second reset on limits the first had already refilled, and a spent reset cannot be given back. Claude Code 2.1.332 keeps the grant and request id of a claim that ended in `unavailable` or an error for ten minutes and sends the same id for that grant again; the route does the same in process memory, with one kept claim per account and grant where Claude Code has a single slot, so a claim of another grant in between does not lose it. Whether Anthropic honours the repeat is read from Claude Code's handling of `already_used` on a repeated id and was not seen live.

### Why the route takes a kind and not a grant id

A grant or credit id in the usage result would also reach the agent's usage tool and, through it, another model provider. It would be stale by the time the user confirms as well. The route takes what the user saw and agreed to, a kind, and resolves the grant from a fresh read on the server; when no grant of that kind can be used any more the route refuses.

### Why the organization comes from the profile read

Claude Code keeps the organization id in its own `.claude.json`. Reading it from there would tie the claim to a file that may belong to another sign-in than the token in use (an OpenCode login, an environment token, an explicit Claude home). The profile answer is about the token itself.

### Why the reset list is a read of its own

The Claude list is only given to a request that names itself Claude Code. Riding on the usage read would send that name from every background poll, the tray and the agent tool, for a list only the work status panel draws. Kept apart, the Claude Code name goes out only when the user is looking at the resets or spends one, and the Codex credit list is not read on every poll either.

### Why the Codex count comes from the summary and not from the credits list

Counting the `available` credits of the list would give the count and the dates from one place, but it would make the count depend on the second request, and a failed list would then read as "no resets". The summary arrives with the limits themselves, so the count is as reliable as they are and the list only adds the date.

## xAI credential and quota semantics

xAI quota reports the SuperGrok billing cycle from `POST https://grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig` (gRPC-web, an empty-body request), authenticated with the `xai` OAuth entry's access token read from OpenCode.

- **Credentials are read-only.** OpenChamber never refreshes the xAI OAuth token. xAI rotates (and rejects the previous) refresh token on every exchange, and OpenCode 2.x owns the credential store without exposing a refresh route, so a quota-side refresh would consume the token OpenCode still holds and force the user to re-authorize ("Grok expired every morning"). The provider uses the stored access token while it is valid and returns an explicit expired error (no `auth.x.ai` call) once it is stale, matching the Claude provider's "sign in again" handling; OpenCode's own refresh persists the rotated pair.
- **Skipping the standalone refresh also required OpenCode 2.x**: the pre-2.x `auth.json` write path no longer exists (`packages/web/server/lib/opencode/auth.js` is read-only), so there is nowhere correct to persist a rotated pair.
- Keep `packages/web/server/lib/quota/providers/xai.js` and `packages/vscode/src/quotaProviders.ts` (`fetchXaiQuota`) in sync — the VS Code extension duplicates this logic rather than importing the web provider.

## Add a new provider (quick steps)
1. Choose module shape based on complexity:
   - Simple providers: create `packages/web/server/lib/quota/providers/<provider>.js`.
   - Complex providers (multi-source auth, multiple API calls, non-trivial transforms): create `packages/web/server/lib/quota/providers/<provider>/` with split modules like Claude (`index.js`, `transforms.js`).
2. Export `providerId`, `providerName`, `aliases`, `isConfigured`, and `fetchQuota`.
3. Use shared helpers from `packages/web/server/lib/quota/utils/index.js` (`buildResult`, `toUsageWindow`, auth/conversion helpers) to keep payload shape consistent.
4. Register the provider in `packages/web/server/lib/quota/providers/index.js`.
5. Update this file with the new provider ID, module path, and alias/auth details.
6. Validate with `bun run type-check`, `bun run lint`, and `bun run build`.

## Why there is no Google or Antigravity quota

Google publishes no quota API for Gemini or Antigravity sign-ins. The only
numbers sit behind `cloudcode-pa.googleapis.com/v1internal`
(`retrieveUserQuota`, `retrieveUserQuotaSummary`, `fetchAvailableModels`),
which Google's own clients call with their own OAuth clients and headers.
Reading them from here meant borrowing the Antigravity OAuth client and
sending an `antigravity/<version>` User-Agent. Section 6 of the
[Google Antigravity Additional Terms of Service](https://antigravity.google/terms/)
makes third-party software using the user's Antigravity sign-in grounds for
suspending their Antigravity and Gemini CLI accounts. A usage card is not worth
that risk to someone's account, so both providers were removed from web and
VS Code.

## MiniMax M3 / Token Plan migration

In 2025/2026 MiniMax rebranded "Coding Plan" to "Token Plan" alongside the M3 model release. The API underwent breaking changes:

- **Endpoint fallback**: The provider tries `/v1/token_plan/remains` (M3) first, falling back to legacy `/v1/api/openplatform/coding_plan/remains`.
- **Field semantics**: On the `token_plan/remains` endpoint, `current_interval_usage_count` returns **remaining** quota (not consumed). The provider computes `used = total - remaining` for this endpoint. The legacy `coding_plan/remains` endpoint retains the old semantics (`usage_count = consumed`).
- **Percentage-based plans**: Legacy Coding Plan accounts return `current_interval_total_count: 0` but include `current_interval_remaining_percent`. The provider prefers this field when count fields are absent.
- **model_remains array**: Now contains entries for multiple model categories (chat, speech, video, image). The provider selects the chat-model entry by matching `MiniMax-M*`, then `general`/`chat`/`text` by name, then any entry with a remaining percent.
- **Window status**: The `current_interval_status` and `current_weekly_status` fields indicate whether a window is active. Status `3` means the window is not applicable for the current plan tier (e.g. legacy plans without weekly limits). The provider omits inactive windows.
- **Business failures**: both endpoints answer HTTP 200 with a non-zero `base_resp.status_code` on failure. The card shows that failure, never the generic "no usable quota data": code `1004` ("cookie is missing, log in again") comes back for valid Subscription Keys because MiniMax shares usage only with a web login (#5839), so it reads "MiniMax doesn't share limits for this key"; other codes show `status_msg`. A business failure on the token plan endpoint still falls back to the legacy one. `providers/minimax-status.js` holds this mapping for Web/Electron and VS Code (`fetchMiniMaxQuota`).

### Invariants

- MiniMax `remains_time` is in milliseconds. Window duration conversion preserves that unit when timestamps are unavailable.

## ClinePass quota semantics

ClinePass reads `data.limits` from its usage-limits endpoint. Web/Electron and
VS Code accept only known window types with finite numeric or non-empty numeric
string percentages. Invalid windows are skipped independently; no usable windows
is a failed refresh, not zero usage. Both implementations choose a non-empty
`key`, then `token`, and expose auth/fetch dependencies for focused tests.
Saved UI provider-visibility lists remain authoritative; installations without a
saved list include ClinePass through the provider registry.

## DeepInfra balance semantics

DeepInfra reports the spendable credit through `GET https://api.deepinfra.com/v1/me?checklist=true` (bearer API key). The documented `checklist.stripe_balance` is **negative when funds are ready to spend** and **positive when money is owed**, and `checklist.recent` is the usage since the most recent invoice, which that balance does not include yet. The spendable credit is `-(stripe_balance + recent)`, the figure DeepInfra's billing page shows as prepaid credits; a missing or blank `recent` counts as 0, and one that is present but not a number is missing data, like a blank `stripe_balance`. The sum is rounded to cents before its sign is read, so a remainder under half a cent shows `$0.00`. The provider renders it as the `credits_balance` money label (`-$X.XX` when a balance is owed). The API key is read from the OpenCode `auth.json` entry (`deepinfra`, `deep-infra`, `deep_infra`). Keep `packages/web/server/lib/quota/providers/deepinfra.ts` and `packages/vscode/src/quotaProviders.ts` (`fetchDeepinfraQuota`) in sync — the VS Code extension duplicates this parsing logic rather than importing the web provider.

## Charm Hyper balance semantics

`GET https://hyper.charm.land/v1/credits` returns a team's current Hypercredit balance, not a percentage or reset timestamp. The [Hyper FAQ](https://hyper.charm.land/faq) defines one Hypercredit as $0.05. Both runtimes expose `credits_balance` in dollars and `credits` as a numeric label under the UI's localized window title. Keep English unit text out of that numeric label.

Web and VS Code accept finite numeric balances and non-empty numeric strings. Missing, blank, or malformed balances remain explicit failures; zero is valid. Credential lookup uses a non-empty string `key`, then `token`, so malformed or blank keys cannot mark the provider configured or hide a valid fallback token. Hyper fetchers accept `readAuth` and `fetchImpl` dependencies for tests without replacing filesystem or auth modules.

## ZenMux PAYG balance semantics

`GET https://zenmux.ai/api/v1/management/payg/balance` returns prepaid Pay As You Go credits, not a percentage or reset timestamp. The documented payload nests `data.total_credits` in USD (1 credit = $1). Both runtimes expose that as `credits_balance`. Usage is optional and uses a ZenMux Platform API key stored as a managed quota credential (`platformApiKey`). The OpenCode `auth.json` chat key is never sent. If that Platform API key is missing, ZenMux is not configured and the balance endpoint is not called. Missing, blank, or malformed totals remain explicit failures; zero is valid. Keep `packages/web/server/lib/quota/providers/zenmux.js` and `packages/vscode/src/quotaProviders.ts` (`fetchZenmuxQuota`) in sync.

## Kilo Code balance semantics

`GET https://api.kilo.ai/api/profile/balance` returns `{ balance }` in USD. Both runtimes expose that as `credits_balance`. Credentials come from OpenCode `auth.json` (`kilo`, `kilocode`, `kilo-code`): API `key`/`token` or OAuth `access`. The optional `x-kilocode-organizationid` header is sent when an organization id is present on the auth entry (`kilocodeOrganizationId`, `organizationId`, or OAuth `accountId`) or, when that is missing, from OpenCode `provider.kilo.options.kilocodeOrganizationId`. Personal accounts omit the header. Missing, blank, or malformed balances remain explicit failures; zero is valid. Keep `packages/web/server/lib/quota/providers/kilo.js` and `packages/vscode/src/quotaProviders.ts` (`fetchKiloQuota`) in sync.

## Kimi for Coding field semantics

`GET https://api.kimi.com/coding/v1/usages` has two payload shapes and the provider supports both. Which one arrives depends on whether the account's plan has been migrated; in 2026-10 Kimi moved its newer plans from a weekly allowance to a monthly one. The endpoint is not in Kimi's public Open Platform reference. Its contract is defined by Kimi's own CLI, `MoonshotAI/kimi-code`, in `packages/oauth/src/managed-usage.ts` and `apps/kimi-code/src/utils/usage/usage-format.ts`.

**Ratio payload.** A top-level `usages` object keyed by limit name, each entry `{ used_ratio, reset_time }`, where `used_ratio` is a 0-1 fraction and `reset_time` is RFC3339. Kimi documents its client as rendering whichever entries are served, so an absent key means the plan has no such window rather than missing data. An entry with no finite `used_ratio` is skipped instead of shown as an unknown percentage.

| `usages` key | Window | Notes |
| --- | --- | --- |
| `limit_5h` | `5h` | Rolling five-hour frequency window |
| `limit_7d` | `weekly` | Served only by plans that still have a weekly allowance |
| `limit_month_total` | `monthly` | The plan's monthly allowance; `reset_time` is the subscription anchor, not a calendar month boundary |
| `limit_month_code` | not shown | The code-typed share of `limit_month_total`, not a second allowance |

`limit_month_code` is not surfaced. As its own row it would read as a second monthly allowance. As a `valueLabel` on the monthly row it would replace the row's percent with fixed used figures, so the row would ignore the used/remaining display setting that every other row follows.

When `usages` is present its ratios decide which rows exist and what they show. The 300-minute `limits[]` entry describes the same five-hour window as `limit_5h`, rounded to a whole percentage against a fixed `limit` of `100`, and Kimi's own client ignores `limits[]` altogether. The provider reads that entry in one case: it replaces a `limit_5h` row whose ratio is zero, with its percentage and reset time, when all of these hold:

- its usage is positive;
- its `resetTime` is in the future;
- it matches the ratio's `reset_time` to within a second, when the ratio has one. The ratio's reset has no fractional seconds.

A missing `limit_5h` ratio stays a missing row, because the plan may not have that window. A positive ratio is never replaced.

### Why a zero ratio can yield to the counted window

Some accounts get `used_ratio: 0` while the counted entry for the same window reports real usage, so trusting the ratio alone showed 0% all the time ([#8808](https://github.com/openchamber/openchamber/issues/8808)). Always preferring the counted entry would lose the ratio's precision on healthy accounts, and accepting one without a current reset could show the previous window's usage after the limit renewed.

The payload may also carry `boosterWallet`, the pay-as-you-go top-up wallet that Kimi's client reads as `extraUsage`. OpenChamber does not surface it.

**Counted payload.** Plans that have not migrated return a single weekly `usage` block plus `limits[]` rate-limit entries. This shape is inconsistent about which field carries consumption: the `usage` block returns `used` (consumed) with no `remaining` field, while each `limits[].detail` block returns `remaining` (available) with no `used` field. The provider computes `usedPercent` from whichever of the two is present, `used` taking precedence when both exist, rather than assuming one field name. A `limits[]` entry whose window is exactly five hours is labeled `Rate Limit (<raw duration>)` to set it apart from a plain duration.

Credentials resolve in preference order: `kimi-code-plan-cn`, `kimi-for-coding`, `kimi`, then `kimi-code-plan-global`. A non-empty `key` or `token` supplies each candidate. Global credentials use `https://api.kimi.ai/coding/v1/usages`; the other aliases use `api.kimi.com`. Candidates are deduplicated by endpoint and key, preserving a repeated key's opportunity to work at the other regional endpoint.

### Why fallback only follows an authentication rejection

A stale alias must not hide a working credential. After a usage 401/403 and an unsuccessful Moonshot balance probe, the next candidate is tried. Other HTTP errors, transport failures, timeouts and unreadable usage JSON end the refresh with an error, because switching accounts on a temporary failure could display another account's quota. When every candidate is rejected, the first candidate's status is reported. A successful Moonshot balance returns immediately, preserving the existing preference order.

Usage requests and balance probes each have a 5-second deadline, including body reads, and share a 25-second budget below the UI's 30-second timeout. A failed or timed-out balance probe remains best-effort after the usage authentication rejection; an expired shared budget stops further candidates.

Many Kimi users hold a pay-as-you-go Moonshot platform key (prepaid vouchers, no Kimi Code subscription) under `KIMI_API_KEY`. The Kimi Code usage address refuses such a key with 401. On a 401 or 403 the provider therefore asks the regional Moonshot balance endpoint with the same key and, when that answers with a numeric `data.available_balance`, reports it as a `credits_balance` window (remaining only): `GET https://api.moonshot.cn/v1/users/me/balance` in CNY (`¥`) when the alias's configured `baseURL` uses `api.moonshot.cn` or the alias is `kimi-code-plan-cn` (without an `api.moonshot.ai` override), and `GET https://api.moonshot.ai/v1/users/me/balance` in USD (`$`) otherwise. Unrecognized custom `baseURL` hosts are ignored so bearer tokens are only sent to official Moonshot balance hosts. Other usage HTTP errors never try the balance address.

`providers/kimi-windows.ts` turns a usage response of either shape into windows, the zero-ratio exception included, and resolves the Moonshot balance target (`resolveMoonshotBalanceTarget`). `providers/kimi.ts` and the VS Code extension's `fetchKimiQuota` (`packages/vscode/src/quotaProviders.ts`) both call it; each keeps its own credentials, config read, requests and balance probe, which must stay in sync.

### Why both readers share one window parser

Both read the same account. With a copy in each reader, a rule changed in one alone would make VS Code and the other apps show different usage for the same window.

## Ollama Cloud balance semantics

`GET https://ollama.com/api/balance` (documented at
https://docs.ollama.com/api/balance, bearer `ollama-cloud` key from OpenCode's
credential store) carries two documented `included` shapes. A credits plan
reports the month's pool: `included.allowance_usd` and `included.balance_usd`
give the `monthly` window at `(allowance - balance) / allowance`, clamped to
100, resetting at `included.period.until`; a pool without a positive allowance
yields no window rather than a guessed percentage. A legacy plan reports
`included.session` and `included.weekly`, each a `remaining_percent` with a
`resets_at`, mapped to the `session` and `weekly` windows at
`100 - remaining_percent`. Whichever shape the account serves is rendered.
`purchased.balance_usd` is a `purchased_credits` money row shown only while
positive. `POST /api/me` gives the plan tier, read best-effort as `planLabel`; a
failure drops the label, never the reading. `/api/usage` is usage analytics with
no allowance, so it is not the quota source; obsolete cookie cleanup follows
the module invariants. Keep
`providers/ollama-cloud.js` and `packages/vscode/src/quotaProviders.ts`
(`fetchOllamaCloudQuota`) in sync.

The balance endpoint allows 10 requests per minute per user, shared across keys
and devices, with `Retry-After` on a 429. A refresh makes two calls here now
(balance and plan tier) on top of the other providers'.

## GitHub Copilot quota semantics

GitHub Copilot usage exposes only the `premium_interactions` snapshot as the
`premium_interactions` window. Shared UI labels that window **AI Credits** and treats it as
the provider's primary usage marker. Legacy chat-request quota and unlimited
completion quota are intentionally omitted. Keep
`packages/web/server/lib/quota/providers/copilot.js` and
`packages/vscode/src/quotaProviders.ts` in sync.

For github.com, the quota request uses `https://api.github.com/copilot_internal/user`.
For GitHub Enterprise, it uses `https://api.<enterprise-host>/copilot_internal/user`,
with the host taken from the `enterpriseUrl` on the active OpenCode Copilot login, so
the request and the login token only ever reach that server. The accepted value is a
bare origin whose hostname is a DNS name: credentials, a port, a path, a query, a
fragment, a non-HTTP scheme, or a hostname that is not a DNS name fail before the
request is made, and the token is never sent.

The `/copilot_internal/user` endpoint is undocumented; its quota semantics mirror
what `microsoft/vscode-copilot-chat` consumes (`CopilotUserQuotaInfo`). Each
snapshot carries `entitlement`, `remaining`, `unlimited`, and
`percent_remaining`. Providers must honor these rules:

- `unlimited: true` renders a percent-less window. When `credits_used` is a finite non-negative number and `has_quota !== false`, both runtimes carry it as numeric `creditsUsed`; shared UI renders the complete localized credits-used message. Otherwise the value label remains "Unlimited".
- `copilot_plan` / `access_type_sku` / `can_signup_for_limited` are parsed to resolve `planLabel` (`Copilot Free`, `Copilot Pro`, `Copilot Pro+`, `Copilot Max`, `Copilot Business`, `Copilot Enterprise`, `Copilot Student`), matching VS Code's entitlement mapping. Unknown or unmapped combinations resolve to null (no badge).
- Percent math requires a positive `entitlement`; entitlements of `0`, `-1`, or null are unusable.
- When entitlement/remaining are unusable, fall back to `100 - percent_remaining`.
- Snapshots other than `premium_interactions` (legacy annual plans) yield zero windows.

**The value label reports credits used, not requests, and uses the same axis as
VS Code.** Premium interactions are a fractional credit pool, not an integer
request count: a Business plan mid-cycle reports `entitlement: 60000` with
`percent_remaining: 65.1` and both `remaining: 39078` and `quota_remaining:
39078.5`. `remaining` is the integer twin of `quota_remaining`, so it drops the
half credit the account actually still holds; `quota_remaining` wins when both
are present. The consumed figure is `entitlement - quota_remaining`, the same
derivation GitHub's own Copilot panel uses, which for those live numbers gives
20,921.5 credits spent and a `20,921.5 / 60,000 used` label. An entitlement that is
unusable for the percent also yields no label, since the label and the percent share
one derivation.

Reporting the remaining axis instead (`39078 / 60000 left`) contradicted what the
row's own percent, progress bar, and the used/remaining display toggle reported,
and stated the opposite of VS Code for the same account at the same moment.
For metered plans with an entitlement, `credits_used` (20,910 live) is monotonic
consumption since the last reset and is deliberately not used as the label: it
lags `percent_remaining` and would not sum to the entitlement. For unlimited plans
where entitlement is unbounded (`-1` or null), `credits_used` provides the only
meaningful consumption indicator. It crosses the quota response as numeric
`creditsUsed` so changing the UI locale translates the message without refetching.

The window also carries the two numbers behind the label as `credits: { used,
limit }`. Shared UI formats them itself, so the figure follows the used/remaining
display preference like a percent does: `4,074.9 / 20,000` while showing usage,
`15,925.1 / 20,000` while showing what is left, with no axis word, since the
preference already names the axis. The fixed `… used` label stays on the wire for
clients built before `credits` existed (their quota schema drops the unknown
field and keeps showing the label) and for the agent's usage tool.

### Why structured credits and not a new `value` kind

`value` is a discriminated union that every client parses with a closed list of
kinds, so a new kind would fail the whole quota response on an older mobile or
VS Code build. An extra optional field is stripped by those parsers instead.

## OpenRouter key semantics

OpenRouter quota reads `GET <base>/key`, where `<base>` is the provider's configured `baseURL` (`settings.baseURL`, legacy `options.baseURL`, or legacy `api`, folded by `toProviderEntity`; the v2 `providers.openrouter` entry wins, and the v1 `provider.openrouter` entry is read when the v2 one sets no address) read from the merged opencode config layers; with nothing configured or a config read failure, `<base>` falls back to `https://openrouter.ai/api/v1`. A gateway user's key is only valid against that gateway, so the usage lookup must ride the same base as chat. The default endpoint `GET https://openrouter.ai/api/v1/key` is documented as callable with any valid API key. `GET /api/v1/credits` is documented as "Management key required" and is not used. Calling `/credits` with a normal inference key has been observed to return HTTP 200 with `{total_credits:0, total_usage:0}` rather than an error; this behavior is not documented and is why the old implementation silently rendered "$0.00 left · $0.00 spent". A `/credits` fallback for unlimited keys would render the same zeros, so unlimited keys report `usage_monthly` instead.

The documented `limit`, `limit_remaining`, and `limit_reset` fields are present and null on unlimited keys; null means unlimited, never missing data. For a limited key, cap usage is `limit - limit_remaining`, not `usage`: `usage` is all-time and measures a different axis from the current reset window. Pairing `usage` with the current limit produces a wrong number. `limit_remaining` is server-computed and already honors `include_byok_in_limit`, so the cap never adds BYOK usage again.

`usage_monthly` and `byok_usage_monthly` are USD counters for the current UTC calendar month, scoped to the active key including usage from other apps. They are reported as three separate windows beside any cap window: `monthly_total` (the raw sum of both counters), `monthly_credits` (`usage_monthly`), and `monthly_byok` (`byok_usage_monthly`). The total is summed from the raw amounts before any display rounding, so individually rounded cents can differ from the total's cents. The distinct `monthly_*` keys keep spending windows apart from a `monthly` cap window. Categories carry the structured spend value and no preformatted label, so the shared UI formats money and labels through the active locale.

Missing or invalid counters, including blank strings, are unknown, never zero: an unknown category remains visible with `value.spent: null` and the total withholds its numeric amount when either counter is unknown. A category is omitted only when its reported amount is exactly zero; when both are zero the total remains as `$0.00`. A set `limit` with an unreadable `limit_remaining` keeps its cap window with no percentage and `value: { kind: 'spend', spent: null, limit }`, so Usage and both compact summaries read "Unknown of $30.00" instead of losing the cap; a null `limit` is uncapped and adds no cap window. A malformed counter leaves a usable cap visible; a response with neither a readable cap nor a usable counter is "No quota data in response".

`limit_reset` is a period string (`daily`, `weekly`, `monthly`, or null), not a timestamp; `resetAt` is derived from the documented midnight-UTC boundaries, with weeks starting Monday. A set `limit` with a null `limit_reset` is a lifetime cap and maps to the `key_limit` window with no reset, which the UI titles Key Limit. The monthly spend total carries the monthly reset; category rows are details of that same month. `limit` is the spending cap set on the API key, not the account balance; the balance is only readable with a management key through `/credits`, so it is not shown.

Keep `packages/web/server/lib/quota/providers/openrouter.ts` and `packages/vscode/src/quotaProviders.ts` in sync, as with the Kimi and Copilot providers; the VS Code extension duplicates this parsing logic rather than importing the web provider.

## Zhipu AI Coding Plan semantics

`GET https://open.bigmodel.cn/api/monitor/usage/quota/limit` reports business failures inside HTTP 200 bodies (`{code, msg, success: false}`; an invalid token yields code 401 with `msg` "令牌已过期或验证不正确"). Providers must validate the envelope (`success === false` or a `code` other than 200) and return the failure with `msg` instead of parsing an empty `data.limits`; a missing envelope is treated as legacy success.

The limit type was renamed from `TOKENS_LIMIT` to `CREDIT_LIMIT` with unchanged `unit`/`number` window semantics: unit 3 marks hourly blocks (`5h`), unit 6 weekly. `CREDIT_LIMIT` entries carry `usage` (total), `currentValue` (consumed), and `remaining`, surfaced as a credit `valueLabel`; when `percentage` is absent the used percent is derived from `currentValue/usage`. `data.level` (for example `lite`) becomes `planLabel`. `TIME_LIMIT` stays the monthly `MCP Tools` window. Keep `packages/web/server/lib/quota/providers/zhipuai-coding-plan.js` and `packages/vscode/src/quotaProviders.ts` (`fetchZhipuaiCodingPlanQuota`) in sync.

A key with a team plan but no personal plan answers the personal query with `code` 500 and the message 当前用户不存在coding plan (or the English wording). Only that failure starts the team lookup in `providers/zhipuai-team-quota.ts`, which web and VS Code share: `GET /api/biz/customer/getCustomerInfo` (same bearer) lists the organizations, their `projectType: 2` entries are the team projects, and the same limit query with `?type=2` plus the `bigmodel-organization` / `bigmodel-project` headers answers with the team plan's limits and level.

- The team quota is used only when the key has exactly one team project across all its organizations. With several, the personal error stays and says so: picking one would show another project's usage as the user's own.
- Both team requests need an explicit `code` 200; the legacy missing-envelope tolerance applies to the personal query alone. A project list that is malformed anywhere proves no count, and a team quota with a blank amount or without one finite percentage is no success, because the shared parser reads a blank as 0. Each of these surfaces the personal error unchanged.
- One scope is remembered, under the SHA-256 of its key, so a rotated key never inherits it and no raw key is retained. It is stored after a successful team quota for 30 minutes from discovery; use does not extend it, so a second team project is noticed. A failed read of a remembered scope keeps it.
- A verified empty project list is remembered for 15 minutes. HTTP, business, JSON and team quota failures are never remembered, so the next refresh looks again.

## Cursor quota semantics

The primary path reads `GetCurrentPeriodUsage` `planUsage` (Pro/Ultra). Enterprise team members get a sparse payload without `planUsage`, and the provider falls back to the endpoints the Cursor dashboard uses:

1. `GET /auth/full_stripe_profile` resolves the member's `teamId`.
2. `GET /auth/usage` provides included request counts. Buckets use legacy names (`gpt-4`, `gpt-4o`, ...); the provider scans them dynamically, skips `startOfMonth`, and picks the bucket with the highest `maxRequestUsage`, mapped to the `billing_cycle` window.
3. `POST GetHardLimit` with `{ teamId }` returns `hardLimitPerUser` (dollars) for the `on_demand` window. Without `teamId` the response omits the per-user cap and only carries the team pool (`hardLimit`), which is not the user's limit.
4. `POST GetMe` resolves the current `userId` from the access token, and `POST GetTeamSpend` with `{ teamId }` returns per-member spend; the member whose `userId` matches supplies the `on_demand` window's used value (`spendCents`). There is no per-user spend endpoint and no email dependency; if either call fails the `on_demand` window is omitted rather than shown as `$0` used.

`GetAggregatedUsageEvents` dollar totals are deliberately not used for the UI; they reflect internal token cost, not the dashboard request/on-demand meters. `spendCents` from `GetTeamSpend` is the member's on-demand spend and matches the dashboard meter; `includedSpendCents` from the same response is the internal included-pool usage and is not shown. `packages/web/server/lib/quota/providers/cursor.js` and `packages/vscode/src/quotaProviders.ts` implement the same fallback chain and verified-meter semantics — keep them in sync.

#### Cursor individual dollar allowance fallback

When the legacy Enterprise readers produce no billing-cycle meter, the server
and VS Code both call `providers/cursor-summary.js`. It reads the fixed
`https://cursor.com/api/usage-summary` endpoint using the existing access token
in the dashboard's `WorkosCursorSessionToken` cookie. Redirects are refused and
the request has a 15-second deadline. There is at most one additional request
per refresh; Pro and usable request-based Enterprise meters do not call it.

`individualUsage.overall` supplies the individual's used and limit amounts in
cents. Only an explicitly enabled bucket with nonnegative usage and a positive
limit becomes a billing-cycle window, with the summary's billing-cycle end. A
blank or whitespace-only `used` or `limit` is missing data, never zero.
Team pools and team on-demand spending are never substituted for this personal
allowance. An absent bucket or a failed request leaves the legacy result intact.

#### Why the dashboard fallback is shared

Both runtimes need the same cookie construction, cents conversion and personal
scope. Sharing this reader keeps those rules equal without changing the older
provider-specific request and on-demand meters.

## Notes for contributors

- Keep provider IDs stable; clients use them directly.
- Avoid adding alias-based dispatch in `fetchQuotaForProvider`; dispatch currently expects exact provider IDs.
- Z.ai Coding Plan exposes separate 5-hour and weekly token/credit limit entries plus a monthly `TIME_LIMIT` for MCP tools. The API renamed the limit type from `TOKENS_LIMIT` to `CREDIT_LIMIT` (same `unit`/`number` window semantics); `CREDIT_LIMIT` entries additionally carry `usage` (total), `currentValue` (consumed), and `remaining`, surfaced as a credit `valueLabel`, and the payload's `data.level` becomes `planLabel`. Web and VS Code must preserve these windows and stay in sync.
- Z.ai gift (bonus) resets come from a supplementary `GET https://api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL` with the same bearer token, fetched after a successful quota fetch. `expireTime` strings (`YYYY-MM-DD HH:mm:ss`) are parsed as UTC+8. Only `available: true` records with a numeric `recordId` and a parseable, non-expired `expireTime` are considered; the nearest expiry wins and is attached as `giftReset` (`{recordId, expireAt, grantType?}`) on the window matching `windowSeconds` (`fiveHourResets` → 5h, `weekResets` → weekly). `grantType` is a server-side enum delivered per record (the z.ai frontend threads the record's value into its activation request; no literal values are hardcoded client-side); when present as a non-empty string it is kept on `giftReset`. Expired records are never shown. The request is supplementary: any failure, non-ok response, or malformed payload leaves the quota result untouched with no `giftReset`. Activation goes through `POST /api/quota/:providerId/gift-reset/use` (z.ai aliases only), which posts `{targetType: 'PERSONAL', resetType, recordId, requestId: <uuid>, grantType}` to `https://api.z.ai/api/biz/customer-package-reset/use` (`resetType` is `'FIVE_HOUR'` for the 5h window and `'WEEK'` for the weekly window — the weekly value was verified live against a real weekly reset). `grantType` is threaded unchanged from the list record the user activates; `'GLOBAL'` — the only value observed so far, verified live in late October 2026, when z.ai made the field required — is the fallback when a record carries none. An explicitly supplied value that is not a non-empty string is rejected before the upstream request. Activation fails without the field. Both runtimes must keep this in sync.

## NanoGPT subscription quota semantics

`GET https://nano-gpt.com/api/subscription/v1/usage` returns `dailyInputTokens`
and `weeklyInputTokens`, with fractional `percentUsed`, millisecond `resetAt`,
and total limits under `limits.dailyInputTokens` / `limits.weeklyInputTokens`.
The daily cap is optional. A null quota is omitted; a degraded quota remains
visible with unknown percentages. Legacy `daily` / `monthly` request windows
remain supported when current fields are absent. Keep the web provider and
`fetchNanoGptQuota` in `packages/vscode/src/quotaProviders.ts` in sync.

## NeuralWatt invariants

- Display durations approximate a month as 30 days and a year as 365 days. These durations label progress bars and carry no billing authority.
- Subscription kWh limits reset monthly even on annual plans. Their window duration remains null because the API supplies no window start from which to derive it.
- Period spending reduces the credit wallet before the allowance cap applies, so the effective ceiling is the smaller of the allowance and remaining credits plus spending.
- Allowance windows retain a percentage value and use the localized period title. A fixed value label would prevent the UI's used/remaining display setting from applying.
