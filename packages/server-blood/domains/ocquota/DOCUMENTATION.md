# Quota registry

Use one serialized `Registry` per private profile and OpenCode runtime. The host authenticates the request and owns credential discovery, guest approval, transport, deadlines and provider-specific normalization. No credentials, filesystem access or network capabilities are needed by the registry.

The owner's `GET /api/quota/{provider}` and `usage.read` use the same provider reader in `server/quota_reads.blood`. The agent also needs the usage tool switch. Discovery uses a fresh snapshot from Core and this profile's managed credentials. Reads use fixed HTTPS endpoints. Private destinations, redirects and enterprise policy errors fail closed. Enterprise mode blocks these reads. The host checks cancellation, profile and policy before each transfer and before returning. A provider failure leaves the other results intact.

The two routes use the same digest of the active Core entries to join an in-flight balance read. The reader verifies the digest again before releasing the answer to waiters. An abandoned read gives `usage.read` an unavailable row for that provider. The next request starts a fresh read. DeepSeek formats the reported amount directly with `money`. DeepInfra rounds the signed balance to cents before formatting it.

`normalize` turns finished exchanges into a `Response` for `local_sample` or `Registry.finish`. Pass one `Read` per request in the order below, using `Skipped` for an optional read the host did not make. A `Read` holds only a status and a body. The host owns endpoints, credentials, redirects, size limits and deadlines. A failed optional read removes its detail and keeps the main usage.

| Adapter | Reads in order |
|---|---|
| `openrouter`, `nano-gpt`, `wafer`, `neuralwatt`, `hyper`, `cline-pass`, `github-copilot`, `github-copilot-addon`, `kilo`, `zenmux`, `exe-dev`, `zhipuai-coding-plan` | usage |
| `zai-coding-plan` | quota limits, optional gift resets |
| `kimi-for-coding` | plan usage, optional Moonshot balance after a 401 or 403 |
| `minimax-coding-plan`, `minimax-cn-coding-plan` | token plan, coding plan when the first is unusable |
| `ollama-cloud` | balance, optional account plan |
| `mistral` | budget, optional subscription |
| `claude` | usage. The host adds the plan, label and source of the login, and settles 401 and local expiry itself |
| `codex` | usage. The host replaces `Sample.account` with a matching stored label and handles an expired token or the Codex CLI fallback itself |
| `cursor` | period usage, plan, credits. Without plan usage, append request counts, hard limit, team spend, current user and optional usage summary |
| `opencode-go` with `Grant.Console` | Console status, optional billing balance |
| `opencode-go` with `Grant.Key` or `Grant.ConsoleKey` | optional Console status, key usage. `ConsoleKey` means the key belongs to the `opencode` integration |

For OpenCode Zen call `normalize_zen` with all pages of each range. `zen_pages` reads the page count from the first response and never asks for more than 200. An incomplete range is omitted because its sum would look like lower usage. Trying several Kimi keys or falling back between OpenCode Go logins stays with the host.

Cursor uses the managed profile login. The refresh token identifies the session across access token renewals. The host checks both tokens before replacing the file. The summary fallback uses a cookie only at Cursor's summary endpoint. For xAI pass the HTTP status, optional gRPC status and original bytes to `xai_usage`. Core owns renewal. An expired login requires a Grok message or reauthorization.

`server/quota_credentials.blood` owns the saved exe.dev, Cursor and ZenMux logins in `<profile>/quota`, with web's file format, a 0600 file and a 0700 folder. A login is checked with its provider before it replaces the old file. Status answers say only that a login exists. A paired hub cannot read or change these logins. The same file spends one Z.ai gift reset per request and never repeats it, because a lost answer may hide a spent gift.

For a Zhipu key without a personal plan (`team_wanted`) the host reads the project list with `team_scopes` and the team plan with `team_usage`. `Registry.team` and `Registry.keep_team` remember one result under a digest of the key, never the key. The host settles several projects itself.

`settle` applies the web's rules for several stored logins to finished attempts and returns one `Response`. An `Attempt` holds reads, a grant and public labels, never a secret or an address. Set `bound` only after confirming that the reads came from the login's approved destination and describe its selected account or organization. An unbound attempt ends as unavailable, so a personal balance cannot stand in for an organization's. A Kimi or MiniMax China refusal is final because the web's next read is on another domain. No host route supplies attempts yet.

`At.offset` is the host's current offset from UTC in minutes. It affects display text and provider dates without a zone. It does not follow a clock change between the read and the reset. `resetAt` is always epoch milliseconds, percentages run from 0 to 100, and Wafer overage, Mistral, Codex, Z.ai, Zhipu and ClinePass keep the provider's own value. An unreported number is `null`, never zero.

`providers` mirrors `quota/routes.ts` and `quota/providers/index.ts`. Supply a fresh `discovery` for each list. Pass the active and inactive entries from `credential.list()` and IDs from `projectEnvironmentKeys`; active stored entries win. A failed credential or environment read is `Discovery.Failed` with a safe public message. Local flags represent successful independent probes. Claude needs a connected integration even with a local login, selected config directory or context error. Zhipu's fallback needs a resolved global key. Mark a throwing probe in `Local.failed`. Only configured IDs leave the process.

`reconcile` takes the full approved guest catalog. Preserve the previous registration on read failure with `.None`. `extensions` needs no credential discovery. Before a guest call, read the current grant and provider scope again after credential discovery. A pending request captures display metadata only. Never authorize a credential transfer from the cached registration. Use the SDK response schema before converting a guest result to `Sample`.

`accounts` turns active and inactive credentials into rows in web's order. `readable` counts supported Claude and Codex logins for Work Status. `server/quota_accounts.blood` reads each stored login directly, without CLI fallback or switching the active login. The cache key binds its credential ID, integration, method, account and access token by digest. A failed refresh retains only that identity's last successful reading. Manual refresh bypasses the three-minute freshness and 15-second failure windows, but respects provider cooldowns. `limit_resets` settles only what the credential list proves and never returns a list.

Take `look` before reading the logins, then pass it to `choose` with a digest of everything the read takes from them. `choose` returns the turn for `Identity.turn`, or None when a request that looked later has seen another login: read the logins again. A turn ends with every change, so the first login chosen again gets a new one, and the kept Claude sample goes with it. `begin` joins only a read of the same turn. `stale` says that a running read has lost its turn, `holds` whether a joiner still has its own. Before `finish`, read the logins again and `choose`. With another turn call `abandon` instead. A change nobody saw between two looks, there and back, cannot be told apart.

`begin` returns an immediate reply, a ticket to join or a single adapter request. A joiner polls `joined` until it returns the reply, or calls `leave` when it gives up. The last one drops the reply. `late` is the reply for a joiner whose own time ran out. A reply with status 0 means the read was dropped with `abandon`, because the request that ran it ended: call `begin` again. `alone` says whether nobody has joined a read. Abandon such a read only after its request has stopped, so that a new one never runs beside it. Otherwise call `finish` once on every exit including timeout and cancellation, supplying the current Claude selection. Pass only normalized `ProviderUsage` window and model objects, safe labels and public errors. Raw provider payloads are outside this interface. `Missing` is an unconfigured adapter. `Failed` represents a configured failure. `Route` preserves explicit route errors. A malformed guest answer uses `Malformed`.

Supply opaque nonzero token IDs stable across compact and expanded reads, and a separate Claude fingerprint ID for the access and refresh pair. Use the public Claude selection digest for the home/error context. Check local expiry first and use a zero token ID on a renewable access failure to bypass cooldown, then finish with `Renewable`. Pass normalized Retry-After deadlines in Unix milliseconds to `RateLimited` or `throttle`; `None` uses the provider fallback. Use `cooldown` before expanded reads. Claude can reuse a matching sample during cooldown. Other completed reads have no registry cache. Dispose of the registry on profile change.

For Claude, pass the current public account, source and plan in `Identity` even without cached usage. For an expired session or a 401, finish with `LoginExpired(.OpenCode)` for OpenCode auth, `LoginExpired(.ClaudeCode)` for a default Claude Code file or keychain, and `LoginExpired(.Unspecified)` for an environment token or an explicitly selected config directory. Use a zero token ID for local expiry. The login target is independent of the public account label.

Call `forget_claude` when the host invalidates Claude usage. It clears the sample and Claude cooldowns, and prevents outstanding requests from repopulating them. Return the resulting account-change response to existing waiters.
