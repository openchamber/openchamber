# GitHub Module Documentation

## Purpose

- This module owns GitHub auth, Octokit access, repo resolution, and Pull Request status resolution for OpenChamber.
- From user perspective, this is the layer that lets the app know which PR belongs to a local branch and keeps that UI feeling current.

## Entrypoints and structure

GitHub sits on the shared source-control route shell (`../source-control/provider-routes.js`), which owns every `/api/source-control/github/*` route, read-context validation, the change request status cache, the durable mutation executor and error mapping. This module has no Express code of its own.

- `descriptor.js`: GitHub's static, SDK-free source-control descriptor (host-form instances, capabilities, transport username, client presentation, the declarative `/api/github` alias list in `routeAliases`).
- `provider.js`: the implementation the shell loads lazily through the provider registry (`createProvider(hostServices)`). It composes the parts below, resolves sessions (`auth.resolveAccount`: the exact stored credential or gh login, its Octokit kept here, never in the JSON the shell sees), answers the neutral transport credential (a stored credential, else the gh login the user switched to), the current account per instance, enterprise instances, connected accounts for identity backfill and binding repair, and the tracked-items live summaries. Octokit and the libraries that use it load on first use.
- `accounts.ts`: auth per instance in the neutral `SourceControlAuthStatus` shape: github.com's device flow and Settings gh switch, an enterprise host's PATs and own gh switch, activation, removal.
- `gh-cli-logins.js`: a host's gh logins, each with the GitHub account it belongs to (`<host>#cli:<id>`), and the exact login a `#cli:` account id names.
- `references.ts`: the cross-reference read behind an item's activity (`timelineItems(itemTypes: [CROSS_REFERENCED_EVENT], last: 20)`), its own query beside the detail, each node checked on its own, and the mapping to the neutral link shape.
- `resources.js`: the bound reads (status, lists, context, issues, upstream, branches, labels, reviewer candidates), the reference picker reads, and the change-request head and source behind worktrees, all answering neutral DTOs. It keeps the short PR context cache. `pull-context-reads.js` holds the PR context reads that run together after `pulls.get`.
- `media.ts`: reads a picture or clip named by a Markdown body in the reference preview. The body's URL is carried as the uploads route's opaque secret; repository `blob`/`raw` and `raw.githubusercontent.com` links are read through the Contents API with the bound account's token, and a `user-attachments/assets` link is fetched from github.com with the same token. Only the bound instance's hosts are accepted, so the token never reaches another host, and a repository link must name the preview's repository (`owner`/`repo`), which `provider.ts` checks against the checkout's repository network unless the read is for a linked item. A response with a generic type (a Contents read always has one) is typed from its first bytes and refused when they are not a raster image or video; a repository file is therefore read whole, without the request's `Range`.
- `mutations.ts`: the durable mutations: `prepare` (GitHub's kinds and digests, byte-identical to the records already stored), `resolveTarget` (preflight against GitHub), `perform`, `reconcile`, `afterSuccess` (drops the target's pull context and the repository's pull lists; the shell calls it best effort after the record is durable, so a cache failure never turns a landed write into `outcome-unknown`), and how failures are classified and worded. `mutations-change-request.ts` holds the three branch writes: `/pr/base` retargets through `pulls.update` and reads the answered base back, `/pr/update-branch` calls `pulls.updateBranch` with `expected_head_sha`, and `/pr/rebase` uses GraphQL `updatePullRequestBranch(updateMethod: REBASE)` with `expectedHeadOid` because REST has no rebase. Both branch writes are asynchronous on GitHub: reconciliation re-reads the pull request and stays `outcome-unknown` even when the head moved, because a moved head alone does not prove which operation moved it. Unlike GitLab and Gitea, both branch writes carry the head precondition to GitHub itself (`expected_head_sha`, `expectedHeadOid`), so a head that moves after the preflight is still refused by GitHub. The pull request detail carries `branchWriteAccess` from `viewerPermission` (Admin, Maintain or Write): Triage can edit an item's labels and assignees, so it counts for `writeAccess`, but it cannot write branches. `mutations-items.ts` holds the assignee set, the issue close reason and its state writes; `people.ts` reads the assignable people of a repository; `record-kinds.ts` holds the record-kind sets and the kind-name helpers every route shares.
- `mappers.js`: strict checks of GitHub REST payloads and the mappers to neutral DTOs (`Project`, `ChangeRequest`, `Issue`, `IssueComment`, `CI`, users, accounts).
- `auth.ts`: auth storage, multi-account support, client id, scope config.
- `device-flow.js`: OAuth device flow.
- `octokit.js`: Octokit factories for a host's current credential and for exact account IDs.
- `repo/index.js`: remote URL parsing and directory-to-repo resolution.
- `pr-status.js`: PR lookup across remotes, forks, and upstreams.
- `pr-summaries.js`: batched live state for PRs already known by number.
- `reference-search.js`: issue, PR and discussion pages for the reference picker, and an item's detail.
- `pull-stack.js`: a PR's stack, read beside its detail with its own query so a host whose schema has no stacks (an older GitHub Enterprise Server) fails that read alone.
- `checks-summary.js`: the one checks summarizer shared by every PR read.
- `review-draft.js`: a pull request's review as the diff draws it: the viewer's pending review and the open threads with their lines.
- `change-request-patch.js`: a pull request's diff and one file's two sides for walkthroughs and the comparison view.

## Public exports

### Auth

- `getGitHubAuth()`: current auth entry for github.com.
- `getGitHubAuthAccounts()`: all configured accounts.
- `getGitHubAuthForHost(host)`: the active credential of one instance — github.com's account from `github-auth.json`, a named enterprise host's personal access token from the shared server token store (`source-control-auth.json`) — caller-scoped per host, so github.com's OAuth token is never a candidate for another host.
- `getGitHubAuthByAccountId(credentialId, revision?)`: exact valid persisted credential lookup with optional revision pinning and no current-account or CLI fallback. The returned record keeps `credentialId` separate from `providerUserId`. The entry may live under any instance; the record carries its `host`.
- `setGitHubAuthForHost(host, credential)`: save or update one instance's credential (a named enterprise host's PAT into `source-control-auth.json`, or github.com's account); the new account becomes that instance's active one and the instance's gh switch is cleared when saved on github.com.
- `isGhCliActiveForHost(host)` / `setGhCliActiveForHost(host, active, login?)`: the per-instance gh switch. `github.com` reads and writes the Settings switch in `settings.json`; a non-github.com host has its own switch, the same consent rule GitLab uses. `login` names the gh login the instance uses as its current account: omitted keeps the login it already had, and `null` follows gh's own active account, which is what earlier releases used. `getGhCliLoginForHost(host)` answers that pinned login (null when the switch is off or gh's active account is the one in use). `isGhCliDisabledForHost(host)` reads that same per-instance switch: github.com's own flag from `settings.json`, every other host's own flag from the auth store — one instance's kill switch never affects another. `POST /auth/cli` (per-instance) toggles a GitHub Enterprise host, `POST /auth/gh-cli` toggles github.com.
- `setGitHubAuth({ accessToken, scope, tokenType, user, accountId })`: save or update a github.com account; the new account becomes current and gh CLI activation is cleared.
- `activateGitHubAuth(accountId)`: switch active account; switching to a saved account clears gh CLI activation.
- `clearGitHubAuth()`: clear current account.
- `markGitHubAuthAccountInvalid(accountId)`: retain exact account metadata but make its credential unavailable.
- `removeGitHubAuthAccount(accountId)`: remove exactly one persisted account.
- `getGitHubClientId()`: resolve client id.
- `getGitHubScopes()`: resolve scopes.
- `GITHUB_AUTH_FILE`: auth file path.

### Device flow

- `startDeviceFlow({ clientId, scope, fetch, timeoutMs })`: request and validate the provider grant with a bounded request that rejects redirects.
- `exchangeDeviceCode({ clientId, deviceCode, fetch, timeoutMs })`: server-internal access-token polling. The provider device code never crosses the OpenChamber HTTP boundary.

### Octokit

- `getOctokitOrNull(host)`: current Octokit, targeting the given Enterprise host when provided, or `null`. Caches and rate-limit cooldowns key off this host so one instance never leaks data or failures into another. Refuses (returns `null`) a host the server never authenticated with before any token lookup — see "Host trust" below.
- `getOctokitForAccountId(accountId)`: exact persisted or verified CLI Octokit context with credential revision and provider-user identity. It never falls back to another account. A `github.com#cli:` id resolves only while the user has switched to the gh account (`isGhCliActive()`), a `<host>#cli:` id only while that enterprise instance's gh login is active, and either only while gh holds the login that id names; otherwise both resolve to nothing, never to a credential stored for the host, so a canonical mutation answers 401 `SOURCE_CONTROL_ACCOUNT_UNAVAILABLE` instead of running as someone else. The gh token is otherwise read only to list the gh accounts in Settings.
- `getGitHubCliCredential(accountId, revision?)`: the same gh account as a credential record shaped like a persisted one (`credentialId`, `credentialRevision: 1`, `providerUserId`, `accessToken`, `status: 'valid'`), under the same consent rule; the exact id names the login, so a host with several gh accounts hands out the one asked for. The server's source-control account resolver falls back to it after `getGitHubAuthByAccountId`, so Git transport (fork PR worktrees, managed clones, the credential helper) accepts the gh account that reads already use.
- `getGhCliToken(host, login?)` (`gh-cli-credential.js`): the gh token for a host and, when named, that gh login (`gh auth token --user <login>`, the login handed to gh exactly as stored because gh, not this module, decides whose token answers), `GH_HOST` pinned to the host. Without a login the answer is gh's active account, exactly as before. gh's answer is reused per host and login (the key folds case, a handle being one account in any case) until gh's `hosts.yml` changes (stat of the file in gh's own config dir, which is part of the cache key), 5 minutes pass for a token or 30 seconds for "no token", or GitHub answers `401` to that token (`createOctokit` calls `forgetGhCliToken`, which drops every login's answer carrying it). Concurrent callers share one gh run. A run that gave no answer (gh missing, failed to start, timed out) is never reused; gh exiting non-zero is its answer "no token". `readGhCliToken(host, login?)` is the same lookup with that difference kept (`{ token, answered, missing }`, `missing` when no `gh` is on PATH); `getGhCliToken` returns its token alone.
- `readGhCliLogins(host, { createOctokit })` / `findGhCliLogin(host, accountId, { createOctokit })` (`gh-cli-logins.js`): every login gh holds for a host as `{ id, login, selector, user }`, gh's active one first, and the login an exact `<host>#cli:<id>` account id names. Logins come from `hosts.yml` (`user` and the `users` map); each one's token comes from `getGhCliToken(host, selector)` and only GitHub says which account it belongs to, so the identity is read once per login and reused until `hosts.yml` changes (5 minutes, 30 seconds for a list missing a login). A host gh is signed in for only through `GH_TOKEN` names no login in `hosts.yml`; gh's own token account is then the host's single login. `selector` is how the token was asked for: `null` (no `--user`) for the account gh answers without a name (its active login, or the `GH_TOKEN` account, which overrides it), the stored name for every other login; gh's unnamed answer is asked first, every stored login it did not answer for is then asked by name, and rows are deduplicated by GitHub account id, so a `GH_TOKEN` account neither hides gh's active login nor lists twice. The exact resolvers read the token through `getGhCliLoginToken(host, entry)`, and activation pins `selector`, never the GitHub login: a named lookup reads only gh's per-user storage, so it cannot answer for `GH_TOKEN`, and gh releases before `--user` (2.40) reject the flag. A login gh has no token for, or that GitHub refuses (401), is left out instead of failing the others. A login GitHub failed to identify for another reason (network, rate limit, 5xx) is left out of the listing too, but that list is not cached, and `findGhCliLogin` throws GitHub's error for an id it did not find, so a bound account reads as a provider failure rather than a missing login. `storedGhLogins(host)` in `host-trust.js` answers the same logins from `hosts.yml` alone, without gh or the network.

### Repo

- `parseGitHubRemoteUrl(raw)`: parse an SSH or HTTPS remote URL (for any host, including GitHub Enterprise) into `{ owner, repo, host, url }`.
- `resolveGitHubRepoFromDirectory(directory, remoteName)`: resolve GitHub repo from a local git remote. A remote whose host is not approved — github.com, the server's own `GH_HOST`, a gh `hosts.yml` login, or a host the user stored a per-host PAT for (`isTrustedGitHubHostOrStored`) — resolves to `repo: null` (the same shape as a non-GitHub remote), so every read skips it and no token is minted for that host. An SCP remote on an SSH alias (`git@gh-work:owner/repo`) resolves on the host its effective `HostName` names (`ssh -G`, `../git/ssh-host-alias.js`), and only when that host is trusted by the same rule; the repository's `host` and `url` are then the real host's.

## Host trust

- A non-github.com host is trusted when the server's own `GH_HOST` names it, gh has a `hosts.yml` login for it, or the user already stored a per-host PAT for it (registering the PAT is what trusts a host; the async gates use `isTrustedGitHubHostOrStored(host)`, and the sync `isTrustedGitHubHost(host)` stays gh/env-only for its sync consumers). The trust gate runs before any token lookup, nothing here throws or talks to the network, and nothing here talks to a host.
- `github.com` (and an omitted host) is always trusted. The server's own `GH_HOST` is trusted. A gh login is recorded by a top-level host key in `hosts.yml` with a direct `oauth_token`, a bare `user` for an OS-keyring login, or a non-empty `users` map. Host trust and credential-cache invalidation share `ghConfigDir()` in `gh-config.js`. It selects the first non-empty value in gh's order: `GH_CONFIG_DIR`, `$XDG_CONFIG_HOME/gh`, `%APPDATA%/GitHub CLI` on Windows, then `~/.config/gh`. Only the selected directory is read; an unreadable or malformed file means "not trusted" with no fallback to another directory.
- The gate is two layers. `resolveGitHubRepoFromDirectory` refuses unapproved hosts at the single choke point every remote resolution passes through (so `resolveRemoteCandidates` skips them too, and `/pr/status` reports `project: null` for GitLab-style remotes). `getOctokitOrNull(host)` re-checks before ANY token lookup as defense in depth, so a direct caller with a client-supplied host can never mint a token for an untrusted host.
- Trusted non-github.com hosts are also github instances: `listTrustedGitHubHosts()` in `host-trust.js` enumerates the hosts gh has a stored login for plus the server's `GH_HOST`, and `GET /api/source-control/github/auth/status?instance=<host>` answers for such a host with that host's gh login as the `<host>#cli:<id>` account — a GitHub Enterprise repository can bind and read PRs with a gh login for its host and no github.com OAuth account. This adds instances, it does not relax trust: a host only appears once trusted, and `getOctokitForAccountId` still refuses every `<host>#cli:<id>` the trust gate rejects.

## GitHub Enterprise Cloud (`*.ghe.com`)

An Enterprise Cloud tenant with data residency is an enterprise instance like any other (its own PATs, its own gh switch, its own trust), with three differences GitHub documents and `api-host.ts` owns:

- Its REST and GraphQL API is the separate host `api.<tenant>.ghe.com` (`gitHubApiBaseUrl`), where an Enterprise Server answers `/api/v3` and `/api/graphql` on its web host. Octokit, the Contents API behind uploads, and issue search results all take the API host from there. Rate-limit cooldowns map the API host back to its instance (`gitHubInstanceOfApiHost`), so `api.acme.ghe.com` cools down `acme.ghe.com` only.
- Its SSH user is the tenant subdomain (`acme@acme.ghe.com:owner/repo.git`). Remote parsing and the head repository check accept that user on that tenant only; every other host still requires `git`.
- Git over HTTPS uses the account bound for the tenant, the same managed transport github.com has (`managedHttpsInstances` in the descriptor). The credential resolver still requires the reference's instance to be the endpoint's origin and the account's provider-user id to be on that instance, so a tenant's token never reaches github.com, another tenant or the API host.

### Why a PR context reads its parts together

A pasted PR link in the composer is read through `changeRequestContext`, and a send waits for that read. After `pulls.get`, the issue comments, review comments, files, checks, diff and reviews need only the pull request, and GitHub answers each in about half a second, so `pull-context-reads.ts` starts them together; read one after another they made Enter lag several seconds. Every outcome is collected before any is used, so the reported failure is the first in the order they once ran (issue comments, review comments, files, checks, diff), and CI details (`includeCIDetails`), which take many more requests, start only after all of them succeeded.

### Why managed HTTPS for Enterprise Cloud and not for Enterprise Server

GitHub runs every `*.ghe.com` tenant with Git over HTTPS on the tenant's own origin, so a PR worktree fetches its head with the bound account exactly as on github.com, forks included. An Enterprise Server may disable HTTPS Git or sit behind a proxy the server cannot reach, so its PR worktrees keep fetching a same-repository head through the primary remote's own transport, as they always did.

## Authentication

GitHub Enterprise authenticates per instance, the same model GitLab uses: each instance keeps its own stored credentials and its own gh CLI switch, and github.com's device flow and Settings switch stay as they were.

- `GET /api/source-control/github/capabilities?instance=<host>` reports what an instance accepts. github.com keeps its device flow and can use the gh CLI via its Settings switch; PAT entry is reported `pat: { available: false, reason: 'unsupported' }` there. The device flow is github.com-only (auth/start and the device and access-token URLs are hardcoded to github.com, and a GHE device flow would need a host-pinned operator OAuth app this server does not implement), so a GitHub Enterprise instance always reports `device: { available: false, reason: 'invalid-client' }` and `pat: { available: true }` even for a host no credential names yet: naming a host is the act that makes it a PAT-entry candidate, and the trust gate applies when the token is used or the account removed (`DELETE /auth`), not to this read.
- A GitHub Enterprise PAT is entered through `POST /api/source-control/github/auth/token?instance=<host>`. The route verifies the token against that instance with `users.getAuthenticated()` on an Octokit pinned to the host, stores it per instance in the shared server token store (`source-control-auth.json`), and answers `{ connected: true, user }`. A refusal answers `401` with GitHub's reason under `code: 'INVALID_TOKEN'`. No trust check precedes the verification: naming a host and registering a verified PAT for it is what makes the host trusted, and the trust gate applies when the token is used or the account removed, not to this read. github.com refuses PAT entry outright: its own token entry is its device flow.
- Both signs of a GitHub Enterprise instance's gh login follow the instance switch. A trusted instance's `<host>#cli:` account is not usable until the user activates it (`setGhCliActiveForHost`); `auth/status?instance=<host>` lists the gh login as an account while the instance's switch is not off, so the account's Use offer can turn it on before any account connects, and disconnecting it deactivates it again. While the switch is off the listing is built from the hosts.yml user and the host's token is never consulted: no gh process runs and no request goes to the host, the way GitLab's cliActive gates its login. Its listed id is `0`, which GitHub never assigns, so the offer can never name a real stored account; activating that placeholder turns the switch on, and the next status read lists the real logins. Its token is consulted only once the user activated it.
- Gates and `selectTokenForHost` apply to both kinds of instance with one rule: the stored token is the credential unless the instance is explicitly active. A bound read whose account does not resolve answers `401` (`GitHub account is unavailable`), whichever instance it names; no token is ever minted for a host the trust gate refuses.
- Every auth answer is the neutral `SourceControlAuthStatus` (`{ provider, instance, status, connected, user, scope, accounts, cli }`), for github.com and an enterprise host alike: github.com's gh login appears as `cli` and as its `github.com#cli:<id>` account row. Activating an account answers that instance's status; an enterprise PAT account activates on its own host.
- A host can hold several gh logins (a personal and a work account, for instance). Once that instance's gh switch is on, every login gh holds for the host is a row of its own (`<host>#cli:<id>`, `source: 'cli'`, `usable: true`), not only the active one, so a repository can bind any of them without changing gh's own active account. `current` stays one row per instance: the login the instance is on — the one named when the user activated it (`cliLogin`), else gh's active login. Activating another row switches the instance to that login (`setGhCliActiveForHost(host, true, selector)`) and remembers it, so an unbound use keeps resolving to it; activating gh's active login (or the `GH_TOKEN` account) clears the pin, so the instance follows gh's active account the way earlier releases did. `usable` is what a binding may pick now; `current` is what an unbound use falls back to. While the instance's switch is off no gh row is usable: github.com lists only gh's active login, as the offer row that turns the switch on, and an enterprise host only its hosts.yml placeholder. One gh switch serves every login, so each row's Use switches the instance to that login and the switch-off disconnects gh for the whole instance, whichever login's row it is pressed on - the same row actions a host with one gh login always had.
- github.com's own gh switch is unchanged: its switch lives in Settings (`setGhCliActive` / `isGhCliActive`, stored in `settings.json`), and its `ghCliDisabled` kill switch turns github.com's CLI off. While `ghCliDisabled` is on, the github.com status read never runs gh: `cli.available` then comes from a github.com login in `hosts.yml` or a `GH_TOKEN`/`GITHUB_TOKEN` in the server's environment (the token gh itself would read), so the row that turns gh back on stays without a gh process every few minutes. Each enterprise host's own switch and `cliDisabled` live with that instance, so turning one host off never takes another with it.
## Auth storage and config

- Auth storage: `~/.config/openchamber/github-auth.json` - github.com's device-flow accounts, in the same versions as before: `cliLogin` is written into a version 3 instance only while a login is pinned, so a file this release touches without pinning one stays readable by an older release's strict parser, and a pinned login upgrades the file to version 3. A GitHub Enterprise host's personal access tokens and its gh switch live in `source-control-auth.json`, the server token store GitLab uses, one entry per host; each instance keeps its own `activeCredentialId`, credentials, `cliDisabled`, `cliActive`, and `cliLogin` (the gh login its switch is on for; null or absent means gh's own active login, so older files read unchanged and a switch with no pinned login still writes nothing extra). github.com's gh switch keeps living in `settings.json` (as `ghCliActive`/`ghCliDisabled`, with a pinned login as `ghCliLogin`); a non-github.com host's switch lives with its instance there. Versions 1 and 2 flat files migrate into the `github.com` instance on first write.
- Writes are atomic and file mode is `0o600`.
- Client ID resolution order: `OPENCHAMBER_GITHUB_CLIENT_ID` -> `settings.json` -> default.
- Scope resolution order: `OPENCHAMBER_GITHUB_SCOPES` -> `settings.json` -> default.
- New verified credentials use immutable opaque `occred:v1:github:<uuid>:r1` IDs. Their separate `providerUserId` is `github.com#<numeric-provider-user-id>`, so login changes do not change provider identity. Reading a legacy verified entry preserves its migrated provider-user ID as the credential ID so existing `ocgit:v1` references remain exact; the next explicit transport save writes `ocgit:v2` with the stored credential revision.
- Account inventory contains `valid` and `invalid` records without tokens. A provider `401` marks only the acting account invalid; network failures and resource `403` responses do not invalidate it.

## HTTP routes

- The shared shell serves every route at `/api/source-control/github/*` from the provider's answers; bound reads answer the provider-neutral DTOs every client parses (`ChangeRequestStatus`, `PageResult` with `incompleteProjectIds`, `ChangeRequestContext`, `Issue`, `IssueComment`, `ProjectUpstream`), built server-side in `mappers.js`. Each DTO carries the instance it was read from, so an enterprise host's items name that host.
- `GET /uploads/:secret/:filename` (read context plus `owner`/`repo` in the query) streams a picture or clip named by a Markdown body in a bound project's issue, pull request or comment. The client replaces the body's GitHub URL with the route and keeps the source URL in the secret, so the server reads the private file with the bound account's token while the browser stays outside github.com. The descriptor publishes `absoluteProjectUploads: true` beside `projectUploads`, which is how the shared UI knows this provider's attachments are absolute URLs. `media.ts` accepts only HTTPS URLs on the bound instance's hosts, translates repository links to the Contents API (a ref may hold slashes, so the first segments are tried in turn on 404) and keeps `user-attachments/assets` on github.com. A signed `private-user-images.githubusercontent.com` URL is left to its own signature and is not rewritten. The shell serves only raster images and video, with `nosniff` and a sandboxing CSP, as it does for GitLab uploads. A redirect is followed once without the token, and the request timeout stops at the response headers so a large clip is not truncated while it streams.
- `descriptor.routeAliases` declares what older clients still reach: every account route under `/api/github/*` as well, `/auth/gh-cli` as a second name for `/auth/cli` (without an instance it acts on github.com), `410` `SOURCE_CONTROL_CONTEXT_REQUIRED` for the retired PR, repository, issue and pull-context paths before any account, repository, cache or provider work, and `410` `SOURCE_CONTROL_ACCOUNT_CONTEXT_REQUIRED` for `/api/github/me`, because no production consumer supplies exact account authority. The shell registers them; this module declares them.
- A request without `instance` acts on github.com, the descriptor's legacy instance.
- `/api/source-control/github/auth/accounts` and its legacy alias return token-free persisted account inventory.
- Device-flow start returns an opaque `flowId`, user code, verification URL, expiry, and polling interval. The process-local source-control registry retains the provider device code and starting client ID. Completion accepts only `flowId`; pending and slow-down responses release it for another poll, while success, denial, expiry, and malformed terminal responses consume it. Restart, unknown IDs, and consumed IDs return `410`; concurrent polls return `409`.
- Canonical issue, upstream, branch, and pull reads require the repository read context. They validate the binding before exact credential lookup, repository or fork-network resolution, metadata cache access, or a GitHub call. A server without binding validation returns `501` for these reads.
- Canonical reads use the exact account and primary remote returned by validation. An account that does not resolve answers `401`; a GitHub `401` invalidates only that account and answers `401`. `403` and network failures remain read errors with GitHub's status and do not change account state.
- The PR status cache is the shell's (`../source-control/status-cache.js`): keyed by instance, account, credential revision, repository, binding revision, directory, branch and remote, 90 s fresh, last-known answer on a rate limit or timeout. The PR context cache (30 s, `resources.js`) and the PR discovery and repository metadata caches (`pr-status.js`, `repo/fork-detection.js`) key by account and credential too. Exact accounts and repository bindings are resolved before cache reads, and bound repository validation always precedes fork metadata cache reads.
- Canonical PR create, update, merge, ready, and draft routes validate the complete mutation context before credential, Git, cache, or provider access. They use only the validated account and trusted primary remote, require the target and source to belong to the provider-reported fork network, and return durable mutation receipts. Retired `/api/github/pr/*` mutations never enter this flow.
- Comments and reviews take the same path: `/pr/comment` (a pull request's conversation, through the issues comments API), `/pr/review` (`approve` or `request-changes` for the target's `headSha`, the commit the user read, so a push since refuses it as a changed target; requesting changes needs text, which GitHub posts as the review body) and `/issues/comment` (refuses a number GitHub reports as a pull request). Record kinds are `change-request-comment`, `change-request-review` and `issue-comment`. A comment or review interrupted after dispatch stays `outcome-unknown`: nothing but its private text would tell a lost write from one never sent, and that text is not persisted. A `403`/`404`/`422` refusal answers with GitHub's own reason (`SOURCE_CONTROL_MUTATION_REJECTED`), such as a review of the user's own pull request; it is not stored.
- `/issues/update` and `/discussions/update` replace an item's title and description together (`title` required, `body` optional, an empty body clears it; record kinds `issue-update` and `discussion-update`). The issue route writes through `issues.update` and refuses a number GitHub reports as a pull request; the discussion route reads the node for its id and writes GraphQL `updateDiscussion`, keeping no node id in the record. Both reconcile as `succeeded` only when the item reads back exactly as asked, and `outcome-unknown` otherwise: an edit made during the crash window reads like a write that never landed. The reference detail read now carries the item's whole `body` and `viewerCanUpdate`; the list body stays cut at 20 000 characters.
- `/pr/comment/update|delete`, `/issues/comment/update|delete` and `/discussions/comment/update|delete` edit and remove one conversation comment (record kinds `change-request-comment-update|delete`, `issue-comment-update|delete`, `discussion-comment-update|delete`; update takes `commentId` and `body`, delete `commentId`). Issue and pull request comments are the same REST objects, so preflight reads `issues.getComment` and refuses one whose `issue_url` is not the target; discussion comments are GraphQL nodes, so preflight reads the node and refuses one on another discussion. The detail read names a REST comment by its `databaseId` and a discussion comment by its node id, and emits `canUpdate`/`canDelete` from `viewerCanUpdate`/`viewerCanDelete`; a review-thread comment carries none, since these routes do not act on review comments. Both edits reconcile as `succeeded` only on an exact read-back and `outcome-unknown` otherwise; a delete is `succeeded` when the comment reads 404 (a null node for a discussion), and stays unknown while it still reads.
- Review threads: `/pr/thread/reply` (`threadId`, `body`) answers one through GraphQL `addPullRequestReviewThreadReply`, and `/pr/thread/resolve` (`threadId`, `resolved`) resolves or reopens it through `resolveReviewThread` / `unresolveReviewThread`. A thread id is global on GitHub, so before writing the server reads the node and refuses (`SOURCE_CONTROL_MUTATION_TARGET_INVALID`) a thread that is not on the target pull request. GraphQL refusals arrive as errors with status 200 and are reported as `422` with GitHub's reason. Record kinds are `change-request-thread-reply` (reconciles as `outcome-unknown`, like a comment) and `change-request-thread-resolve` (reconciles by reading the thread's state). The board's detail read (`reference-search.js`) returns each review thread as the comment that opened it, with `thread: { id, resolved, outdated, canResolve, canReply, replies }`, where `outdated` is present when the host says the thread's lines have moved, and `canResolve` is the viewer's permission for the change the thread can take next. Threads are read in their own GraphQL query (`detail-query.js`), so a host that rejects `isOutdated` or a limit on that selection leaves the comments, checks and stack intact. That query is sent beside the detail, but only a pull request waits for it: an issue answers as soon as its own detail does; when that read fails, or answers with a null repository or pull request, the detail carries `threadsUnavailable: true` and the preview says the thread portion is unknown rather than empty. The same split keeps `GET /pr/review/state` honest: a failed thread read sets the surface's `readFailed` instead of answering an empty thread list. Thread writes follow the provider capability and each thread's own `canReply`/`canResolve`, not the pull request's `writeAccess`: GitHub grants Reply to a viewer who can read the repository, and the per-thread flags are the accurate answer, so the board and the diff surfaces offer the same controls to the same account.
- Review roster: the detail also returns `reviews`, one `{ id, state, author, submittedAt }` per submitted review, newest first, with `DISMISSED` included as `dismissed`; `/pulls/context` returns the same list. Both come from the roster read (`review-summaries.ts`), one GraphQL answer separate from the detail query and started beside it (and beside the context's comment, file and check reads), so a slow roster costs only its own wait past theirs: the newest page of `reviews(last: 100)` plus `latestOpinionatedReviews(first: 100)` and `latestReviews(first: 100)`, merged by `databaseId` and newest first, so the host's own answer supplies a standing opinion without a walk over history. Activity keeps its own `reviews(last: 30)` in the detail query, so a roster read that times out or is refused costs the roster and never the reviews already in the conversation. The roster is unknown, and `reviews` and `reviewerStates` are left off while `reviewers`, the body, comments, checks and references still answer, when the read fails, when either per-reviewer connection reports another page (more than 100 reviewers would otherwise pass for a complete roster), or when a non-empty answer holds no review that parses. An empty `reviews` list therefore means GitHub confirmed nobody reviewed. When the roster reads, `reviewerStates` is built from it plus the requests: the newest opinionated review per author decides (`APPROVED`, `CHANGES_REQUESTED`); a later `COMMENTED` or unpublished `PENDING` review never replaces it, so an author with only comments reads `commented`; a dismissed review ends the opinion and its author reads `pending` (the UI turns that into `dismissed` from `reviews[0]`), then every requested user without a review reads `pending`.
- Review dismissal: `/pr/review/dismiss` (`reviewId`, `message`, no `dismissed: false`) calls `pulls.dismissReview` and reconciles by reading that review by id (`pulls.getReview`) as `DISMISSED`: the roster can offer an opinion older than any page of reviews, which a page window would never find again. A message is required. The detail's `pull.canDismissReviews` is true only for `ADMIN`, `MAINTAIN` or `WRITE` on an open pull request; Triage gives `writeAccess` but GitHub refuses it a dismissal, and a null permission leaves the flag unset so the preview offers no action. Record kind `change-request-review-dismiss`. Run on 2026-11-26 against github.com (`gaojunran/me#10`): a `CHANGES_REQUESTED` review left by a second account was dismissed with a reason, the review read back `DISMISSED`, its author's standing opinion ended (`reviewerStates` read `pending`, the UI showed `Dismissed` from the newest review), and the API answers no un-dismiss, which is why the route takes no `dismissed: false` and the row offers no Restore.
- Review drafts: GitHub keeps one pending review per person per pull request, so that review is the draft, and one started on another device, on github.com or by an agent through `gh` reads the same here. `GET /pr/review/state` answers it with the open threads and their lines (`review-draft.js`, every page of threads up to 1000, `truncated` past that; an outdated thread stays on the board with `outdated: true`). `/pr/review/comment` (`path`, and `side` `old`/`new`, `line`, optional `startLine`, or none of them for the whole file) starts a pending review on the target's `headSha` when there is none, then adds the thread; two writes, and asking again after a failure between them adds to the empty review. `/pr/review/comment/update` and `/delete` take `commentId` and refuse anything but the viewer's own pending comment on this pull request. `/pr/review/discard` deletes the pending review. `/pr/review` takes `comment` beside `approve` and `request-changes`, and sends a pending review with the verdict through `submitPullRequestReview`: `createReview` would be refused beside it. All of them reconcile as `outcome-unknown`: nothing tells a lost write from one never sent.
- `/pr/state` and `/issues/state` close or reopen (`state: 'open' | 'closed'`; record kinds `change-request-state`, `issue-state`). The issue route refuses a pull request number with `409`, since GitHub's issue write would otherwise reach the pull request. Closing an issue also takes `reason: 'completed' | 'not_planned' | 'duplicate'` (GitHub's `state_reason`, the same three a discussion offers), and a reason on a reopen or on `/pr/state` is refused with `400`. A close with a reason succeeds only when GitHub's answer carries that same reason; another one leaves the record `outcome-unknown`. Restart reconciliation reads the item: the asked state is success, the other open/closed state a definite not-applied failure, and when a reason was asked the stored close reason must match too. A merged pull request reads `closed` and GitHub refuses to reopen it with its own reason.
- `/issues/assignees` sets an issue's whole assignee set by login through `issues.update` (record kind `issue-assignees`; the digest carries `assignees`). The detail read carries `assignees(first: 30)` from GraphQL and `writeAccess` from the repository's `viewerPermission` (Triage and above; a null or missing permission leaves it unset, since GitHub does not grade that viewer); restart reconciliation reads the assignees back, an exact match is `succeeded`, anything else `outcome-unknown`. `/references/reviewers` takes `role=assignee` or `role=reviewer`; GitHub lists the same assignable people for either, since `issues.listAssignees` is what it reads; the assignee role reads every page, reviewers the first 100.
- `/pr/labels`, `/issues/labels` and `/pr/reviewers` take name lists deduplicated and sorted so a repeat digests the same (record kinds `change-request-labels`, `issue-labels`, `change-request-reviewers`). A label write carries `add` and `remove`, the names the user ticked and unticked, and changes only those: `issues.addLabels` with the added ones, then `issues.removeLabel` for each removed one; its 404 means the item no longer has that label, which is what the user asked for. A name in both lists is refused. A body with neither list is an older app's whole set and goes through `issues.setLabels`. Reconciliation of a change succeeds when every added name is on the item and no removed one is. Reviewers are compared with the requested ones and added, then removed, in two calls: asking again for the same set repairs a failure between them. Reconciliation succeeds only when the current set matches; anything else stays `outcome-unknown`, since another edit may have moved it. `GET /references/labels` and `/references/reviewers` (repository labels, assignable users, one page of 100 each) check the repository against the bound network like `/references/detail`. The detail's `pull.reviewers` lists requested users; team requests are left out. `pull.reviewerStates` gives one entry per person instead, from the same two `latest*` connections: a reviewer's newest opinionated review decides, a later comment does not replace it, an author with only comments reads `commented`, and a dismissed review reads `pending`; every requested user not covered by one reads `pending`, and a team request has no per-person state and is left out. `pull.checks` summarizes the head commit's check contexts with `summarizeCheckContexts`, the same counting as the list statuses, and is null for a closed or merged PR.
- Canonical mutations resolve the exact local credential and its revision before inspecting durable state. The exact credential ID and revision remain in authorization and digest input, while the route derives the provider-user ID from that resolved credential and passes it separately as receipt actor `providerAccountId` and audit identity. A client-supplied provider-user ID is never accepted as authority and cannot affect either value. Terminal records replay their compact result or stored error without provider repository preflight, but only after exact credential resolution. Running records lazily read only the provider state needed for reconciliation and never repeat a write. New keys retain the full strict preflight before claim and the single provider write. Changed credential, revision, input, or binding authority conflicts. Provider `4xx` rejections are definite failures; `5xx` and statusless transport failures after dispatch remain `outcome-unknown`. A `403`/`404`/`405`/`409`/`422` from any GitHub request of the mutation, the preflight reads as much as the write, answers with GitHub's own reason (`SOURCE_CONTROL_MUTATION_REJECTED`), such as an organization restricting OAuth apps or a merge blocked by branch protection; the stored record keeps only its status and code. Any other failure answers the generic `GitHub mutation failed`, and the server log records its status, code, and error name, never its message.
- Cross-process execution exclusion, lock errors, and stopped-writer orphan recovery follow the [source-control lock contract](../source-control/DOCUMENTATION.md#cross-process-locks-and-recovery). A live or crashed owner's execution lock blocks reconciliation; restarting alone does not remove it.
- Durable mutation records keep the exact credential account actor used for replay authorization, binding authority, server-resolved project and PR coordinates, an input digest, and compact public results only. Receipt and audit actor metadata use the separately verified provider-user ID. PR title/body text and raw provider payloads are not persisted or logged.
- A succeeded canonical mutation drops the shell's status entries of its account and repository, and the context entries of its target for every linked-worktree directory sharing its account credential, repository ID, binding revision and primary remote. A read that started before such an invalidation answers its caller but stores nothing, so it cannot refill what was dropped. Other accounts and repositories remain cached. Pull-list, history, and search-miss invalidation is limited to the target repository. Failed, conflicted, and outcome-unknown mutations do not invalidate caches.
- Auth removal requires the exact credential `accountId`. Missing authority returns `400` without consulting or removing the current account. Source-control binding reconciliation completes before that exact auth record is removed.

## PR integration overview

- Provider-neutral UI status reads first resolve the authoritative repository binding, then send its immutable read context to `GET /api/source-control/github/pr/status`.
- The shell validates that context before exact-account credential lookup. `/api/github/pr/status` is retired and returns `SOURCE_CONTROL_CONTEXT_REQUIRED`.
- `resources.changeRequestStatus` calls `resolveGitHubPrStatus(...)` in `packages/web/server/lib/github/pr-status.js`.
- The resolver finds the most likely repo and PR for a local branch. When a pull list could not be read in full it falls back to search, which spans every repository the account sees on the host, so a hit counts only when the PR's repository is a repository of the checkout's network, compared by owner and name. Its head repository is not checked: `gh pr checkout` fetches a fork's head without adding the fork as a remote.
- The provider then enriches that result with checks, mergeability, and permission-related fields, and answers a neutral `ChangeRequestStatus`.
- The client caches and shares the result between sidebar and Git view.

## Stacked pull requests

GitHub keeps a chain of PRs, each targeting the branch of the one below, as a stack (`stack` / `stackEntry` in GraphQL, `/repos/{o}/{r}/stacks` in REST).

- `references/detail` answers a PR's stack beside its detail (`fetchPullStack`, its own query so a host without stacks, such as an older GitHub Enterprise Server, fails it alone): `{ number, base, layers }`, bottom layer first; `null` in none, absent when it could not be read. `pulls/context` adds the same `stack` for a PR GitHub marks as stacked, so an agent given the PR knows its layers.
- Merge goes through `PUT /pulls/{n}/merge-async`, the only endpoint that merges a stacked PR (with its open layers below it) or enters a merge queue. The answer is followed for up to 20 s: `merged` reports `{ merged: true }`, a queue `{ merged: false, outcome: 'queued' }`, one still running `{ merged: false, outcome: 'merging' }` (the PR's live state shows the rest), a failure GitHub's reason as a refused mutation. A host without the endpoint (404) merges through the classic `PUT /merge`. The asynchronous request leaves `bypass_rules` unset, so GitHub enforces the branch rules and merge queue instead of letting OpenChamber bypass them; only a merge the user explicitly sent past the rules sets it (*Why merging past the rules is a separate request*).
- Creating a PR whose base is another open PR's branch in the same repository adds it to that PR's stack (`POST /stacks/{n}/add`, or `POST /stacks` with both when there is none). The create result says `stacked: true`, or `stacked: false` when GitHub refused (the parent is not its stack's top layer, a host without stacks); the PR stands on its base either way. A create interrupted after GitHub made the PR (a dropped connection, a restart) finishes the same way when its PR is found again: a PR already in a stack reads `stacked: true` without another write, one that is not joins its parent's stack as above.
- GitHub has no API for its own Rebase stack, and rebasing layer by layer through `updatePullRequestBranch` can replay a rewritten lower layer's old commits, so the app links to the PR's page for it.

## Bound issues and repository metadata

- Issue lists and upstream detection start at the trusted primary remote. Branch selectors and optional issue detail selectors must match that repository or one of its parent/source repositories.
- Canonical selector reads fail when the fork network cannot be resolved. A selector outside the resolved network returns the existing empty/not-found response without calling GitHub for that selector, unless the read is linked (`../source-control/DOCUMENTATION.md`): a linked `references` read answers only the item a link on the read's instance names (`linked-reference.ts`), never a search, and needs no Git remote.
- Canonical issue lists retain successful sibling repositories and return failed repository selectors in `failedRepos`. They reject if every repository fails.
- Canonical issue search rejects search endpoint failures. It enriches matched issues through their repository, retains successful enrichments with `failedRepos` for failed repositories, and rejects when every matched enrichment fails.
- Canonical issue search rejects malformed or out-of-network `repository_url` values instead of assigning those results to another repository in the fork network.
- Canonical branch, issue, pull-list, and pull-context reads reject malformed provider collections and records, including pull requests, comments, reviews, files, and fork metadata. Head-repository web and clone URLs must resolve to the reported repository on that repository's GitHub host (github.com or an enterprise instance). Pull-list reads may report failed non-primary repositories, but failure of the trusted primary remote fails the read.
- Canonical upstream reads propagate repository metadata, default-branch ref, rate-limit, and network failures. No ambient best-effort upstream route remains.
- Malformed optional check-run or combined-status collections are never summarized as zero checks. A REST read asks for both together. When one of them fails, the other one's failure or pending check still stands and its rows still show, but it never reads as all passed or as no checks: a partial read with loaded checks reports `unknown`, and one with nothing loaded leaves CI unavailable. Failed or malformed workflow-job detail remains non-authoritative and may leave the check run without job details.

## Consumers of PR data

PR list/search failures propagate as errors instead of successful empty lists.
Comparison pickers use these responses to offer retry rather than claiming the
repository has no PRs. A failed repository in a multi-repository listing fails
that page, so callers cannot mistake a partial page for a complete one.

- `packages/ui/src/components/session/SessionSidebar.tsx` reads all PR entries and maps them to `directory::branch`.
- `packages/ui/src/components/session/sidebar/SessionGroupSection.tsx` renders the compact badge, PR number, title, checks summary, and GitHub link.
- `packages/ui/src/components/views/git/PullRequestSection.tsx` uses the same shared entry for the full PR workflow.
- `packages/ui/src/components/ui/MemoryDebugPanel.tsx` reads request counters for debugging.

## How PR resolution works

- It reads local git status and remotes first.
- It ranks remotes in this order: explicit remote, tracking remote, `origin`, `upstream`, then the rest.
- It resolves those remotes into GitHub repos.
- The ranked-first remote is the branch's source unless the worktree was checked out from a contributor's fork PR. Such a worktree deliberately has no upstream, so `/pr/status` reads its contributor provenance (`readContributorProvenance`, supplied by the server runtime) and, when the provenance's source ref is this branch, passes the fork remote as `sourceRemoteName`. That remote, not the primary one, is then the only source, so the open PR from the fork is found. Unreadable provenance resolves as for any other branch.
- **Requests are scoped to one host.** The route pins Octokit to the requested remote's host, so candidate remotes are deduplicated and filtered by host: a same-named repo on another instance is a different repository, not a fork-network member, and is never queried through the wrong host's Octokit. The route threads that host into the resolver, so an explicit remote that fails to resolve cannot drag a differently-hosted repo into the request.
- It expands each repo through `parent` and `source` so PRs in upstream repos can still be found. Parent/source candidates inherit the requesting repo's host.
- It skips PR lookup when the current branch matches that repo's default branch.
- It first searches for **open** PRs by likely source owner plus exact head branch, adding the branch's tracking remote owner (e.g. a fork remote a push goes to) as a matching source owner while keeping the ranked-first remote's network as the PR-source filter.
- If that fails, it falls back to broader GitHub search scoped to the checkout's network repositories (`repo:owner/name` per network member) for open PRs on the branch name, so same-named branches in unrelated repositories do not spend a result or look like matches.
- An **open PR from any candidate repo always wins** over a closed/merged one, so a merged fork PR can never hide an open upstream PR for the same head.
- Only when no target has an open PR does it return the branch's newest closed/merged PR, as history. Its head commit must be an ancestor of the checkout's `HEAD`, or have a patch-equivalent commit there after a rebase. Missing old objects cannot prove that association. History is matched by branch name, and names get reused: a fresh worktree cut from the default branch under a name that was merged before must not inherit the old PR.
- History is looked up only for a non-default branch's own name and the ranked-first remote's fork network: its repository plus its `parent` and `source` targets. This restores merged fork PRs hosted by an upstream repository without querying unrelated contributor remotes, while terminal history never attaches to a target's default branch. A contributor fork PR worktree also asks its ranked-first remote, where that PR merges. The primary network has at most three targets, so history remains bounded instead of fanning out across every configured remote.
- The history answer is remembered per repo, branch, and ordered primary source-owner set so discovery polls do not re-query it: a found closed/merged record for `6h`, and "no history yet" for `10m`. Scoping by ordered source owners prevents cache misses and result confusion when searching the same fork branch from different direct-upstream or fork-origin remotes. A found record only changes if a second PR appears on the same head, and while that one is open the open-PR path wins without ever reading this cache.
- Creating, merging, or closing a PR invalidates both the shared repo pull list and that remembered history.
- The status read skips the checks summary and the merge-permission lookup for a closed/merged PR: neither is actionable, and both cost extra GitHub calls.
- Merge-permission refusals are remembered for five minutes per host, account, credential revision and repository. Rate-limit 403s and other failures are not remembered. Storing a refusal removes expired entries and evicts the oldest entry above 1000; a successful check clears that repository's refusal. A new credential revision bypasses an old refusal, while an in-place permission grant waits for expiry unless capacity eviction removes it sooner.
- A `404` during repo lookups is an expected gap, not a hard error. A `403` skips that remote while another resolves; when none resolves, `/pr/status` answers `403` with GitHub's own message, such as an organization restricting OAuth apps, and the Git view shows it under "Pull request status unavailable". A `404` there keeps the quiet `project: null` answer.

## Rate limiting

- GitHub rate-limit (primary or secondary) surfaces as a thrown `403`/`429`; Octokit is used without the throttling plugin, so the module tracks it explicitly instead.
- The status read's gate (`isGitHubRateLimited(host)`) short-circuits PR-status work on a host until its cooldown passes; it and a rate limit hit during the read answer as a transient failure, which the shell serves from the last-known status (even stale) or a `503`, so a burst does not pile more failing calls onto an instance.
- **Cooldowns are keyed per host** (`rate-limit.js`): an enterprise instance exhausting its quota does not pause `github.com` polling, or vice versa. `github.com` and `api.github.com` share one key.
- **The REST search bucket is not a host cooldown**: GitHub gives search 30 requests per minute, separate from the 5,000 core and GraphQL quotas. An exhausted search bucket (`x-ratelimit-resource: search`, `x-ratelimit-remaining: 0`) answers `403`, which still marks that request as a rate-limit error but never pauses the host from `rate-limit.js`. Otherwise the branch-status search fallback in `pr-status.ts`, which spends search requests whenever a repository has more than one page of open PRs, would pause every GitHub read (PR lists, board, picker) for 20 to 45 seconds even though those use core and GraphQL.
- When the host is not passed explicitly, it is derived from the Octokit error's request URL. An error GraphQL answers in its body carries no URL and would count as `github.com`, so the reference reads in `resources.ts` name the host they asked. A search across repositories answers `503` while any host it covers is paused.

## Batched live summaries

- `fetchPrSummaries` (`pr-summaries.js`) reads the live state of PRs and issues already known by number, up to `100` `{ owner, repo, number }` in total, for the tracked-items service (`../tracked-items/`), which calls it with the account a branch's repository is bound to (a per-instance PAT or gh account on a trusted host, github.com or enterprise; the host's current account when the bound account is absent or no longer resolves) or, for linked items, the host's current account. It has no route of its own. It answers `{ summaries, issueSummaries, discussionSummaries }`. An issue reads `open`, `completed`, `not_planned` or `duplicate` (GitHub's `NOT_PLANNED` and `DUPLICATE` close reasons); a discussion reads `open`, `resolved`, `outdated` or `duplicate` (one closed before GitHub kept reasons reads `resolved`, its default) with `answered`, null outside a category that takes answers; a PR number asked as an issue is simply absent. A document carries only the fragments its refs use, since GitHub refuses an unused one.
- Each ref may carry an optional `host` naming the instance it lives on (missing means github.com); refs are grouped by host and each group answers with its own octokit and its own rate-limit gate. A host with no trustworthy credentials (unapproved, or no stored login) is skipped — its refs are absent, never an error — and `connected` is true as long as at least one group had an octokit.
- It sends one GraphQL document per `25` PRs, one after another. Each alias reads state, draft, title, head sha, head branch and the repository it lives in (`head`, `headRepository`, so `../pr-watch` can tell whether a merged pull request came from the session's own worktree), base branch (`base`, so a PR retargeted on GitHub, such as a stack layer whose lower layer merged, reaches the branch's status and Changes' base within one follow), `mergeable`, `mergeStateStatus` (lowercased, same values as REST `mergeable_state`) and up to `100` check contexts of the head commit. GitHub prices such a document at one point of the GraphQL budget (measured), which is separate from the REST limit.
- Checks go through the same summarizer as the REST routes (`checks-summary.js`), so sidebar, chat and Git view count the same runs. Check runs and commit statuses count together: one pending status keeps the checks pending however many runs passed, and `failedChecks` names a failed status beside the failed runs. The result is calculated here from the contexts each reader fetched, not GitHub's full rollup: this read takes the first `100` contexts and the REST read the first `100` check runs and `100` commit statuses, and a required context that has not reported yet (`EXPECTED`) counts as nothing. Do not switch to the rollup's `state` or `checkRunCountsByState`: both still count a failed run that a later re-run superseded, which paints a green PR as failing. A closed/merged PR gets `checks: null`.
- A PR GitHub cannot resolve (deleted, lost access) is left out of `summaries`: absence means unknown, never closed. Partial GraphQL answers keep the resolved aliases.
- A PR ref with `queueRemoval: true` (only an active PR wait sets it) also gets the latest merge queue removal as `latestQueueRemoval` with `id`, `createdAt`, and `reason` when available; other summaries never read the timeline. The field is `null` when GitHub confirms an empty removal timeline and absent when the timeline is unavailable. A failed `reason` leaves the event's identity and timestamp intact. When GitHub rejects the whole document with GraphQL errors and no data, or answers it with an HTTP 502/504 query timeout, the chunk is read again without the timeline, so the summaries survive.
- A GraphQL `RATE_LIMITED` error (HTTP 200) records the shared rate-limit cooldown like a REST 403/429; while the cooldown runs the tracked-items reader does not call GitHub.
- It never discovers PRs; branch-to-PR resolution stays with `GET /api/source-control/github/pr/status`.

## Reference picker lists

These are the shell's `referencePicker` routes; `resources.js` answers them with the wire below, which the web adapter's `repository-references.ts` parses for any provider that offers them.

- `GET /api/source-control/github/references?<read context>&kind=issue|pull|discussion&state=&people=&query=&cursor=` takes the same bound read context as every canonical read and answers one page (30) of the project's issues or PRs across its repo network, read with that context's account (origin plus fork parent/source): `{ connected, repo, items, cursor, hasMore, total }`. `repo: null` means the project has no GitHub remote.
- `POST /api/source-control/github/references/across` accepts JSON `{ contexts, kind, state?, people?, query?, cursor? }` for at most 100 unique directories. Every context passes the binding validator before exact-account lookup or repository resolution. A repository is read only with its folder's validated account. Searches group by account and never combine repositories from different accounts.
- Across-search deduplicates repository coordinates case-insensitively within each account. The first resolving folder supplies each item's `directory`. The response contains `{ items, cursor, hasMore, total, repositories }`; `repositories` reports every requested folder in request order as `included` with its repository, or `no-repo`, `disconnected`, `invalid-context`, or `error`. Folder and account failures retain successful siblings. A rate limit fails the whole request with `503`.
- Across-search chunks groups at 40 repositories and runs at most 4 searches concurrently. Every page, later ones included, is newest `updatedAt` first across all searches: an item is answered only once it is at least as new as the oldest item read from every search that has more pages, and the rest wait for a later page, which reads the same GitHub page again and skips what was answered. Totals are summed. Paging resumes through a strictly parsed base64url cursor (each search's GitHub cursor, offset, done flag and total) pinned to the ordered account and binding authority and filters, also for a single search; a cursor for another set of searches is a `400`, after which the client reads from the first page. Completed searches retain their totals without another provider call. Number lookups use the same chunks; pasted links only read their own repository, and lookups have no cursor. Web, Electron, hosted mobile, and Capacitor use this web adapter; VS Code leaves the optional across-search method absent.
- One GraphQL `search` document per page, newest activity first. `state` (`open`, the default, `closed`, `merged`, `all`) and `people` (`any`, the default, `assigned` → `assignee:@me`, `created` → `author:@me`, `reviewRequested` → `review-requested:@me`) combine; an issue list reads `merged` as closed and ignores review requests. User text is appended as is, so GitHub qualifiers work; state and sort are added only when the text sets none.
- A label filter is AND: the page carries every label asked for, and none when the set is empty. Each name goes on as a quoted `label:"<name>"` search qualifier, so spaces and colons stay one term and an embedded double quote or backslash is escaped; a name the user's own text already sets through `label:` or `labels:` is not added twice. A discussion search carries none: discussions have categories, not labels, so the filter is dropped rather than sent as a qualifier GitHub would ignore. The issue list without a search reads a REST list instead and sends the same set as one comma-joined `labels` parameter, which GitHub ANDs; the pull list has no label parameter and is described below.
- The pull list behind the pull request picker (`/pulls/list`) honours the board's `state` (`open`, the default, `closed`, `merged`, `all`) and `people` (`any`, the default, `assigned` → `assignee:@me`, `created` → `author:@me`, `reviewRequested` → `review-requested:@me`); a value outside those reads as the default. A plain state — open, closed or all — with no text and no labels reads the REST `pulls.list` once per repository, because that list answers those states itself, reaches past search's first 1,000 results, and search would lag behind a write just made here. GitHub's closed state also holds merged pull requests and Merged is its own choice, so a closed page drops merged rows and keeps the upstream next-page link. Everything else searches: `merged` (`is:merged`), a narrowed `closed` (`is:closed is:unmerged`; a state the search text names itself is left alone), people, text and labels, none of which the REST list can express, keeping the existing one `pulls.get` per hit, the network membership check and the failure rules. The search string comes from `buildReferenceSearchQuery`, the picker's own builder, so a qualifier the user's text already sets wins over the control's: `is:open|closed|merged`, `state:`, `sort:`, `label:`/`labels:`, and `assignee:`, `author:`, `mentions:`, `review-requested:` or `reviewed-by:`. Pagination stays page-based with the same `hasMore` arithmetic, capped at the 1,000 results GitHub search answers.
- A review thread's comments carry `excerpt` (`{ startLine, lines }`): the new-side lines the comment sits on, cut from the end of its `diffHunk` (`reviewCommentExcerpt`; an outdated comment reads its original range). The UI draws a ```` ```suggestion ```` in the comment against them. A hunk that does not cover the range, or a range over 200 lines, leaves it out.
- A pasted `#123`, `123` or issue/PR link on the checkout's GitHub host skips search and reads that number with `issueOrPullRequest` in every network repo (a link: only its own repo), whichever of the two the tab lists. A link counts only when its full hostname is the connected instance's (`reference-links.ts`): `www.github.com` is an alias of public GitHub alone, because on an Enterprise host a `www.` prefix names a different server, and a PR with the same repo and number on another host must never be read from this one. In the All repositories search a recognized link goes only to the account groups on its host; the other groups skip the search, so their text-search pages can neither push the exact PR to a later page nor carry a cursor. The discussions list reads a number or a discussion link with `discussion(number:)` instead, and a link of the other family is searched as text on both, so a discussion never lands in an issues answer an older client would fail to parse.
- Each item carries what a row and the preview show: state (issues `open` / `completed` / `not_planned`, PRs `open` / `closed` / `merged`), author, every label (`labels(first: 100)`, GitHub's own cap per item, so the label editor starts from the whole set), comment count, the body cut at 20 000 characters (`bodyTruncated`), and for a PR draft, head/base and head repo (with `cloneUrl` for fork worktrees).
- `GET /api/source-control/github/references/detail?<read context>&owner=&repo=&number=` answers what the preview adds for one item: the newest 50 comments, oldest first, plus for a PR its reviews (a review's text or verdict, and each line comment with `path`/`line`), its newest 50 commits with `commitTotal`, size and review decision. Its checks come from `references/status`, the same answer that colours it. The repo must be in the project's network. These fields stay off the page query: on a 30-PR page size, review decision and checks together ran past GitHub's 10 s search timeout (measured 2026-10-01), while one item answers in about a second. With `references=1` (only the Source Board asks) the detail also carries `references`: the items that mention it, from `timelineItems(itemTypes: [CROSS_REFERENCED_EVENT], last: 20)`, each with `createdAt`, `willCloseTarget`, the actor and the source's type, number, title and repository. They come from a query of their own, and each node is parsed alone, so a timeline error or a malformed node costs rows and never the detail; a failed or empty timeline leaves the key off. `getIssue` and `changeRequestContext` read the same with `includeReferences`.
- `GET /api/source-control/github/references/status?<read context>&pulls=owner/repo#n,...` answers what colours the PRs a picker page shows, at most 30: `{ connected, statuses: [{ owner, repo, number, checks, mergeable, mergeableState }] }` from `fetchPrSummaries`, the sidebar's summaries, so the picker and the sidebar colour a PR the same way. Every repo must be in the project's network. A PR GitHub could not resolve is left out. Mergeability is most of its cost (30 PRs: about 2 s with checks only, 4 to 7 s with mergeability, measured 2026-10-06), so it is a request after the page, not part of it.
- Failures are errors, never an empty page; GraphQL `RATE_LIMITED` records the shared cooldown and answers `503`. The client cache lives in `packages/ui/src/components/references/`.
- Attaching still reads full context through the canonical `issues/get` + `issues/comments` and `pulls/context`; a discussion through `references/detail?kind=discussion`.

## Discussions

The descriptor declares `capabilities.discussions`, published as `features.discussions` with `urls.discussion` (`/{owner}/{repo}/discussions/{number}`). Discussions live in GitHub's GraphQL API only, so every read and write goes through it. The `repo` scope the app already asks for covers them.

- Lists: `kind=discussion` on `/references` (and `/references/across`) runs `search(type: DISCUSSION)`, answering `discussionCount` as `total`. No kind qualifier is added; `state` is `open`, `closed`, `all` or `unanswered` (`is:open is:unanswered`, which GitHub counts only in categories that take answers), and `people` is `any` or `created` (a discussion has no assignee or reviewer). An item adds `state` (`open`, `resolved`, `outdated`, `duplicate`), `answered` (null outside a category that takes answers), `upvotes`, `locked` and `category { name, emoji, answerable }`, the emoji read out of GitHub's `emojiHTML` and dropped when it is not plain text.
- Detail: `references/detail?kind=discussion` answers the newest 50 comments, oldest first, each as a thread `{ id, resolved: false, canResolve: false, canReply, replies }` of its first 50 replies (the id is the comment's node id), and in a category that takes answers `answer: { chosen, canChange }`. `discussion: { canComment, canClose, canReopen }` says what this account may do; a locked discussion takes comments only from someone who may update it.
- Writes, record kinds as named: `/discussions/comment` (`body`, optional `replyTo` comment id; `addDiscussionComment`; `discussion-comment`), `/discussions/state` (`state: 'closed'` with `reason` `resolved` / `outdated` / `duplicate`, or `state: 'open'`; `closeDiscussion` / `reopenDiscussion`; `discussion-state`), `/discussions/answer` (`commentId`, `answer`; `markDiscussionCommentAsAnswer` / `unmarkDiscussionCommentAsAnswer`; `discussion-answer`) and `/discussions/labels` (`add` and `remove` by name, or an older app's whole set; `discussion-labels`). Every write reads the discussion by number first, so the record keeps no node id; a comment id it names must be a comment of that discussion, and a reply must answer a top-level comment, else `SOURCE_CONTROL_MUTATION_TARGET_INVALID` before anything is written. Added labels the discussion lacks are looked up by name in the repository, one aliased `label(name:)` each, and a name it does not have is refused before any change; then they are added and the removed ones it has are taken off, so asking again repairs a failure between the two. A whole set becomes the same two steps against the labels the discussion has. Reconciliation reads the state, the comment's answer flag or the label names; a comment stays `outcome-unknown`.

## Shared client state

The client's branch PR state is `useGitHubPrStatusStore`, a provider-neutral store with a transitional name; `packages/ui/src/stores/DOCUMENTATION.md` (Source-control stores) owns its contract. What this module relies on:

- Entries are keyed by runtime, provider instance, account, repository, binding revision, directory, branch and primary remote, and requests are deduplicated by that signature, so the sidebar and the Git view share one read.
- Nothing polls. A watched branch is read when watching starts, retried after `2s` and `5s` while no PR is known, and read again when an agent turn finishes in its directory or when the window comes back and the last answer is older than `60s`. Non-forced refreshes, failed ones included, keep a `90s` TTL; forced user actions bypass it.
- Open PRs are followed by the server as tracked items (`../tracked-items/`), so their state and checks arrive pushed.
- The status cache persists in `localStorage` as `openchamber.source-control-status` for 12 hours, bounded, and accepted on hydration only when every authority dimension in its key matches the embedded identity. When that key is empty, the older `openchamber.github-pr-status` is read. A closed or merged PR persists as the branch's history; the first watcher after a reload reads it again, so a newer open PR replaces it.

## Action-based refreshes in Git view

- After `Create PR` -> refresh now, then after `2s` and `5s`.
- After `Merge PR` -> refresh now, then after `2s` and `5s`.
- After `Mark ready for review` -> refresh now, then after `2s` and `5s`.
- After `Update PR` -> refresh now, then after `2s` and `5s`.

## Sidebar behavior

- Sidebar rows are not watched. The tracked set is the worktree branches whose badge is on screen in the current mode: Timeline rows in Timeline; expanded project groups and Recent rows in Projects; In work rows in both. Collapse state from the Projects view never limits Timeline. For that set (at most 50 directories) the sidebar reads each directory's repository binding and runs discovery through `refreshTargets` under the binding's read context: on first resolution, and again for a branch with no PR or only a closed/merged one when an agent turn finishes in its directory (`openchamber:source-control.activity`) or when the user comes back to the window and the last answer is older than `60s`. Nothing polls.
- Open PRs on those rows, and in the Git view, are followed by the server as tracked items read with the bound account (`getBranchTrackedPull`, `../tracked-items/`), which pushes their state and checks when they move; `applyTrackedPulls` lays them on every entry of that PR. A full refresh newer than the pushed state wins.
- A session row shows its worktree branch's PR and the PRs linked to the session (`openchamber.linked_issues` entries of kind `pull`, see `packages/ui/src/lib/linkedIssues.ts`), each once, most urgent first (`blocked`, `open`, `draft`, `merged`, `closed`); the badge names the first and counts the rest, the tooltip lists all. Links come from issues and PRs attached in the composer, a worktree created from a PR, the chat's Linked section, a PR created in the Git view (linked to the open session when it works in that directory), and an agent's `session.link` call through the managed `openchamber` tool.
- Linked change requests and issues take one path whatever their provider: each link's address is read into a repository thread through the served descriptors' URL patterns (`getRepositoryThreadRef` in `linkedIssues.ts`), followed as a tracked item and coloured from its live state. A GitLab or Gitea link with the same `owner/repo#N` as a GitHub one is a different thread. A change whose state has not arrived, or that no provider reads, is listed uncoloured by its reference, so a PR linked after an issue takes the row over at once. The sidebar rules (badge order, issues only when there is no PR, tracker items) are in `packages/ui/src/components/session/sidebar/DOCUMENTATION.md`.
- Agents link through the managed tool's `session.link` (`../openchamber-sessions/session-link.js`, contract in `../openchamber-control/DOCUMENTATION.md`). A GitHub address becomes the same `openchamber.linked_issues` entry the UI writes, through the server's queued metadata update, which decides the list at write time, so concurrent agent links never drop each other, and the metadata broadcast updates every open client. A UI link or unlink goes through the server-decided links route (`../openchamber-sessions/session-linked-issues.js`), which decides the list from the same fresh in-queue read, so an agent link landing while a UI request is in flight survives it. The title comes from the agent; the live summaries above report GitHub's own.
- Linked PRs and issues are tracked items like branch PRs, so they share the server's live-summary batches and cadence (`../tracked-items/DOCUMENTATION.md`): a merged PR is not asked about again, a closed one stays on the cadence because it can reopen.
- Sidebar shows only compact PR state.
- Aggregation is by bound repository authority plus directory and branch, so account or binding changes cannot reuse old status.
- If multiple entries exist, sidebar keeps the strongest visible PR state.
- Visual state is based on PR health, not merge permissions.
- Orange (`blocked`) means something to fix: failed checks or conflicts (`mergeable: false`, `dirty`). The status line names which, in that order: "Conflicts", "Failing". Checks still running keep the open colour, without any extra mark: a second "waiting" signal only raised the question of what is waiting. Their status line reads "Running", never "Ready". A `blocked` merge state alone, which usually means a required review is missing, also keeps the open colour and never reads "Ready". Sidebar, Git view and Git header apply the same rule.

## Git view behavior

- Git view watches one branch directly.
- It supports create, edit, mark ready, and merge.
- It can probe alternate remotes so fork-heavy setups still find the right PR.
- It uses the same shared store as the sidebar.

## Failure handling

- If the bound GitHub account is gone or refused, bound reads answer `401`; the reference picker answers `connected: false` when a host's current credential is refused.
- If a repo is private or inaccessible, resolver calls may quietly return no PR.
- Sidebar stays quiet on missing or inaccessible PR state.
- Git view is where explicit PR-level problems should be shown.

## Notes for contributors

- Keep the UI calm. Do not add noisy diagnostics to the sidebar.
- Prefer shared state over per-component fetches.
- Prefer event-shaped refreshes over blind frequent polling.
- Prefer correctness for fork and multi-remote setups over assuming `origin` is enough.
- A request is scoped to one host at a time: the client probes other hosts via separate requests (the Git view passes a remote). Keep host-wide dedup/keys (`repoCacheKey`, rate-limit cooldowns) host-aware so one instance's data or failure never leaks into another's.
- Device flow handles GitHub `authorization_pending` at caller level.
- Repo parser supports scp, `ssh://`, and `https://` remotes for any host, including GitHub Enterprise; `getOctokitOrNull(host)` pairs each Enterprise host with that host's gh token. Remotes on hosts the server never authenticated with are refused before any token is looked up ("Host trust" above), so a gitlab.com (or arbitrary) remote resolves to `repo: null` instead of receiving an enterprise token.

## Invariants

- Converted implementations retain `.js` import specifiers for source-hook and
  emitted-JavaScript consumers. Tests remain JavaScript.
- `checks-summary` retains its string check for a run's start time. The REST
  collection validator checks the run's identity, name and status, but does not
  validate `started_at`.
- The raw profile retained by the gh-login cache and the pending review's id
  and commit retain their unchecked types. Validating selected profile fields
  or finding `viewerDidAuthor` does not validate the rest of the provider object.
- OAuth and GraphQL envelopes expose only the fields read here, with unknown
  values until the existing field checks or Zod schemas validate them.
- Mutation digest input keeps the same fields and insertion order, and stored operation kinds stay byte-identical. Changing either makes retained running records conflict on replay.
- Host configuration validates each `hosts.yml` entry independently. A malformed entry cannot revoke another host's valid login.
- A transient failure to identify the selected gh account preserves its activation. Only a missing, disabled or refused login clears the choice, so a network failure cannot silently select another account.
- The gh token cache stamp includes the selected config directory. Switching `GH_CONFIG_DIR` cannot reuse another directory's answers, and file identity cannot rely on Windows inode values. Cache keys fold login case, while `--user` receives the stored spelling because gh owns token selection.
- Enterprise auth storage resolves `OPENCHAMBER_DATA_DIR` at call time and shares `source-control-auth.json.lock` with the other server token-store users. The github.com file and Settings paths retain their module-load scope.
- A detail-inclusive cached pull context can serve a detail-free request. Both use the same invalidation boundary.
- Repository cache invalidation compares normalized, whole `::`-delimited repository segments across hosts within the requested credential scope. Mixed-case names must invalidate, and `foo/bar` must not match `xfoo/bar`.
- Independent remote and metadata lookups may run concurrently, but deduplication and priority fold results in candidate order so completion timing cannot change PR selection. Already-fetched metadata serves default-branch checks to avoid another serial request per repository.
- A shared repository pull list proves absence only when its first page contains fewer than 100 entries. Complete lists suppress per-head and search fallback calls; incomplete lists cannot prove a branch has no PR.
- Partial GraphQL lookup data survives per-alias errors. One inaccessible item cannot discard resolved siblings, while an error without data remains a failed read.
- Across-search with an explicit user `sort:` returns the items it reads even when they do not satisfy the newest-first merge frontier. Waiting for that frontier can otherwise stall such a query.
- Review draft text belongs to the pending review, but its diff side comes from the containing thread. An outdated thread remains available on the board.
- A new stack layer never treats the repository's default branch as another PR layer. A release PR out of the default branch must not capture unrelated PRs targeting that branch.
- After an asynchronous merge is accepted, a failed follow-up read leaves the merge pending for live state to resolve. It cannot establish that the accepted write failed.
- Cancellation re-reads waiting state after dequeue because dequeue can also clear auto-merge. The local cancel remains marked in flight until successful follow removal is queued, so an intervening live read cannot emit a removal notification for the user's own action.

## Decisions

### Why account and mutation inputs retain unchecked fields

- Device completion forwards the truthy `access_token` from `exchangeDeviceCode`
  as received. The token is still JSON at that point. The Octokit factory
  passes the original value to `Hash.update`, whose native argument validation
  rejects non-string JSON. A separate email lookup may fail when the token
  lacks the email scope; the account status still uses the profile email.
- A replay record's `number`, `head`, `base` and `headSha` are independently
  optional. Preflight establishes fields for new operations. Reconciliation
  keeps the stored shape and checks a number before a numbered REST read.
  The waiting-merge GraphQL call forwards the stored fields as read. A
  pending review's node ID also reaches GraphQL unchanged; matching the
  viewer does not validate the node ID.

The nested repository-network helper now supplies its host and its
`origin`/`upstream` source union.

### Why version 3 retains unparsed CLI settings

Version 3 validates credentials and the active credential reference. The CLI
flags and login bypass the version 2 instance parser and retain their JSON
values until a reader or writer interprets them. A missing or non-array
credential collection still raises a `TypeError`.

Enterprise invalidation forwards the original instance and account values from
error metadata. The shared store uses the instance as a JavaScript property key
and compares the account by strict equality. It does not normalize either value
before that lookup.

### Why provider invalidation retains unchecked identity fields

Resource errors can supply an unchecked `sourceControlIdentity`. Spreading that
value copies its enumerable fields without validating `instance` or `accountId`.
The provider's invalidation callback retains those fields as unknown, including
an absent identity's undefined fields. Account events forward their payload to
listeners without parsing it. The Octokit callback can also carry a missing
account id. Declaring either path as a complete account identity would overstate
the checks performed.

Provider transport results retain their inferred profile type. Passing through
a stored or gh profile does not establish the stricter `TransportCredential`
profile contract. Patch dependencies admit the explicit undefined callback
already supplied when the provider has no event service. Failure-field reads
preserve inherited properties, proxy getters and primitive boxing.

### Why merge follows distinguish fresh success from replay

The success hook ignores replayed records before reading their result. A fresh
GitHub merge returns a result object on every successful path, including cancel,
classic merge, queued merge and auto-merge. The local callback contract describes
that fresh result separately from the general replay record; it does not claim
that mutation storage validates a result for every successful record. The target
retains its optional `headSha`, as does the snapshot schema.

The tracked-item parser's thread overload describes its existing dispatch:
an explicit pull, issue or discussion kind returns a thread or null, never a
work item. A file entry's unknown item first uses the same plain-record predicate
the parser already applies. Snapshot fields retain the schema's inferred types.

Attaching sets the tracked service before queuing the initial refresh. Its
accessor checks that invariant after loading, while still reading the latest
attached service if attachment changes during the wait. Error-field access
retains unchecked values, inherited and synthesized properties, primitive boxing
and the TypeError for null or undefined thrown values.

### Why patch text is unknown until the existing assertions pass

Octokit's response depends on the requested media type. Diff and raw file
responses enter as unknown values. The local Node declaration lets
`assert.match` express its existing runtime string validation. File text uses
the original `assert.equal(typeof content, 'string', message)` in an assertion
function, preserving its error code, actual value and expected value.
The contents lookup still forwards `entry.data?.sha` directly to the blob
endpoint. A missing SHA and a null contents response retain their existing
failure behavior. The contents API omits content above 1 MB, so binary reads
use the blob's base64 bytes.
Commit references keep the unchecked provider-envelope type: the SHA assertions
validate `String(ref)`, while the contents endpoint still receives the original
value. A string declaration would promise more than those assertions check.
The exact-account lookup retains an absent session's undefined account id.
`RegExp.exec` coerces that value to text at runtime; its local overload admits
the existing call without replacing it or changing the optional session input.

### Why rate-limit fields remain unchecked

Thrown values and header getters have no parsed scalar contract. Rate-limit
field access preserves inherited and synthesized properties, and the callable getter guard
establishes only the function's callability. Its result uses the existing
unchecked GitHub envelope value type until the original equality checks or
numeric conversion consume it. Calling the getter as a method preserves its
receiver and the original property-read count.
The field envelope contains optional unknown-valued properties only. Non-null
values support JavaScript property access, including boxed access on primitives;
the guard establishes neither field presence nor a scalar type. An `in` test
would discard properties supplied only by a proxy's `get` trap.

### Why a null gh hosts document stays unavailable

The hosts schema admits null. A null document returns null before enumeration;
the JavaScript implementation reached the same result by catching the
`Object.entries(null)` exception. Each host entry still passes its own schema,
so one malformed entry cannot remove another host's login.

### Why resource failures retain unchecked fields

Resource reads can catch arbitrary thrown values. Their field accessor retains
inherited properties and leaves each value unchecked. Error-code prefix checks
test callability and use the result's truthiness; a non-callable method still
throws rather than becoming a successful per-folder error answer.
Error messages also remain unchecked. `runtime-boundaries.d.ts` admits the
values JavaScript's `Error` constructor already accepts, without converting the
message retained in an HTTP error body.

The provenance owner exports its validated read shape from its existing
declaration. Resources import that shape for the injected callback, including
the nullable provenance of an unmarked worktree. That boundary requires no new
runtime check.

### Why GraphQL alias envelopes keep unknown values

The alias dictionary validates only its outer collection. Each selected issue,
discussion or pull request still passes its own schema, including partial data
from a failed GraphQL request. The computed activity schema retains its inferred
field types; activity formatting narrows the author and timestamp where it uses
them.

### Why live summaries read queue removal history

A PR can leave the queue between polls without a poll ever seeing it queued. For a PR an active wait follows, the live summary asks GitHub for the last `REMOVED_FROM_MERGE_QUEUE_EVENT`, so the watch can compare event identities with its baseline. Unwatched PRs (the sidebar, the picker) skip that timeline read. The timeline has its own nullable PR alias in the same document. If its non-null `timelineItems` field fails, GitHub can null that alias while the regular PR summary and the rest of the batch survive.

### Why commit statuses count beside check runs

A commit can carry both kinds. GitHub Actions and GitHub Apps report check runs, while an external CI, a coverage service or a workflow that reports through the statuses API posts commit statuses, and branch protection can require either. Counting statuses only on a commit without check runs would read such a commit as passed while a required status is still pending, and `pr.watch` would wake its agent with every check passed. So the REST read asks for the combined status beside the check runs on every read. That is one more request, run alongside the first. The checks dialog lists each counted status as a row with its description and link; job logs and annotations stay with check runs, which are the only kind that has them.

### Why mapper scalar guards remain

Mergeability and review-comment line and position values are provider inputs.
Their boolean and number checks retain the original primitive acceptance rules.
Discovery's string guard also covers provider and Git values. Only the four
number checks on private rank-map results disappear, because those maps contain
numbers inserted by discovery itself.
Collection and record validators preserve their input's inferred fields.
Checking a check run's identity, name and status does not turn an unchecked
`started_at` into a string or validate the rest of an SDK record.

### Why the gh token subprocess retains its stdio option

Node's `ExecFileOptionsWithStringEncoding` does not declare `stdio`. The gh
invocation already supplies the three pipe entries and tests assert them.
`GhTokenOptions` describes that existing object without deleting an option or
casting the subprocess call.

### Why Octokit bounds requests and rejects enterprise redirects

An 8 s fetch deadline prevents one stalled request from consuming the status resolver's full budget and lets the caller use cached state. Named enterprise hosts reject redirects so their credentials stay scoped to that instance; github.com retains its default redirect behavior.

### Why ETag responses are cached by credential digest and URL

Conditional reads reduce REST quota use for unchanged data. The credential digest keeps raw tokens out of cache keys, and the URL separates hosts so a 304 response can only replay that credential's response from that instance.

### Why branch discovery shares repository lists and remembers search misses

Worktrees of one repository share an in-flight pull list and its 45 s answer, avoiding one list call per branch. The separate Search API quota is spent on live status; ten-minute per-branch misses and five-minute refusal backoff suppress repeated searches, while history uses per-head repository queries.

### Why PR file context uses the merge base and provider objects

The comparison view expands the same three-dot diff as the pull request, so its original side uses the merge base; using the base tip introduces unrelated base-branch work. Provider reads also cover unfetched commits and fork heads through the base repository, while the 5 MB full-text limit avoids an unreadable full-context view and its transfer cost.

### Why patch reads resolve the checkout before choosing a client

`sourceRepo` carries only owner and repository, so the local checkout supplies the host first. github.com uses the exact read-context account, while enterprise patch reads use that host's pinned credential; selectors stay inside the bound network unless an explicit linked read names the item.

### Why static descriptors stay independent of Octokit

Git transport, bindings and clients read the descriptor synchronously without loading the GitHub SDK. Hostname normalization checks URL form only; the separate trust gate decides whether a credential may be used.

### Why authentication writes omit an unpinned login

Older releases reject unknown storage keys. A write adds `cliLogin` only while a login is pinned and keeps the flat version 2 shape whenever the state fits it, preserving readability for those releases.

### Why pending review submission reuses its original commit

Approval and change requests must refer to the commit the user read, including the commit a pending review began on. A comment verdict can submit the existing draft on its original commit without asserting approval of a newer head.

### Why reviewer pickers list people only

The board's reviewer control selects individual users. Requested teams stay out of its list so submitting the control's set does not present teams as selectable people.

### Why a refused merge can enable auto-merge

The asynchronous merge runs first without `bypass_rules`, so branch rules and the merge queue apply. After a refusal or a failed asynchronous result, `merge-when-ready.js` reads GitHub's authoritative state. An open, unchanged, non-conflicting PR in `BLOCKED` or `UNSTABLE` enables auto-merge with the selected method and `expectedHeadOid`. A target branch with a merge queue goes the same way, because the queue refuses a PR whose required checks still run: GitHub queues it once they pass, or at once when they already have (`queued`), and ignores the method. That is what `gh pr merge` does too, so there `BEHIND` and settled PRs are also sent, and only conflicts and unknown states keep the refusal. Authentication failures, moved heads, conflicts and unreadable state never become auto-merge requests. GitHub refusing auto-merge, including a repository where it is disabled, remains a visible refusal.

### Why merging past the rules is a separate request

A normal merge follows every branch rule, including for people GitHub lets bypass them. Merging past the rules is its own user action with its own confirmation: `/pr/merge` takes `bypassRules: true`, and only then does the asynchronous merge carry `bypass_rules: true` with `merge_action: 'direct_merge'` (the default action would enter the target branch's merge queue instead of skipping it). The invariants:

- A normal merge never sends either field, and a refused normal merge ends as auto-merge or a refusal, never as a bypass.
- A bypass needs `target.headSha`, cannot be combined with `cancel`, and has its own digest, so its idempotency key cannot replay a normal merge. Normal digests are unchanged.
- A refused bypass answers GitHub's reason. It never enables auto-merge. `enqueued` means the pull request was already in the queue, so it is a refusal too, and restart reconciliation accepts only a merged pull request as success.
- A host without the asynchronous endpoint has only the classic merge, which lets an actor allowed to bypass past the rules without being asked to. A normal merge there first reads the pull request (`classic-merge-rules.ts`) and stays off the classic endpoint when rules hold it (`BLOCKED` or `BEHIND`) or a merge queue would take it, unless GitHub says the viewer cannot bypass them. An older host may not know `viewerCanMergeAsAdmin` or `mergeQueue`: the read is repeated without exactly the fields it named, and `mergeStateStatus` decides, so clean pull requests still merge there. When the state cannot be read or GitHub has not worked it out, the merge is refused with a request to try again, because an unknown state could be a silent bypass.

`merge-bypass.ts` decides when the action is offered. `references/detail` carries `pull.mergeBypass { headSha, holds }` only when GitHub answers `viewerCanMergeAsAdmin: true` for an open, non-draft, `MERGEABLE` pull request outside the queue that rules hold or that a merge queue would take. GitHub computes that permission for the viewer and pull request, ruleset bypass actors included, but it stays true on drafts and conflicts, so the state is checked beside it. It is a query of its own: a host without a field, a timeout or an unknown state leaves the action out and the preview intact. Older servers send no `mergeBypass`, so a newer client never offers a bypass they would ignore.

`holds` names what the confirmation can say is skipped: missing approval, requested changes, required checks, unresolved conversations, a branch behind its base, the queue. It comes from a second read, sent only once a bypass is possible; when that fails or explains nothing the hold is `unknown`. GitHub leaves `reviewDecision` null for some rulesets that require a review, so approvals are then counted against the rule. No agent tool exposes a bypass.

### Why user merge follows share tracked-items

`merge-follow.js` owns user notifications for merges initiated here, independently of the agent's `pr.watch`. A successful `queued`, `auto-merge` or still-`merging` receipt registers server interest, including the acting account. The follow stores the project folder the merge was started from (the primary worktree of `context.directory`, or that folder when git cannot answer), and each notification carries it with the pull request's address, built from the item as `https://<instance>/<owner>/<repo>/pull/<number>` since the tracked state has no address of its own. A file written before the folder existed loads without one. The folder already went through host git in `validateMutationContext`, so resolving its root runs nothing new on a folder of an isolated space. Follows persist atomically in `github-merge-follow.json` with mode `0600`, at most 200 active entries. They survive a server restart and need no client window. Replay receipts do not restart follows. Invalid individual entries are dropped. A malformed file moves to `github-merge-follow.json.corrupt-<timestamp>` before new follows start. A read or backup failure blocks replacement writes. Failed writes restore the prior in-memory snapshot.

Live summaries carry `isInMergeQueue`, `mergeQueueEntry { state, position }` and `autoMergeRequest { enabledAt, mergeMethod }`. The shared PR actions show that waiting state with Cancel, which dequeues and disables any retained auto-merge request through the same durable merge route using `cancel: true`. The cancel digest differs from merging; existing merge digests remain unchanged. Reconciliation reads the waiting state before claiming a lost enable/cancel succeeded.

Follows notify on merged, closed, leaving both queue and auto-merge, and checks becoming failing, including another failure on a new head. A terminal state wins over its simultaneous queue disappearance and ends the follow. Removal and failing checks leave it active until merged or closed. A cancel made from OpenChamber ends the follow without a removal notification: the source-control routes call `onMutationStarting` before the provider write, and removal seen while that cancel runs is not announced. A merged read is accepted even when it began before the follow, since tracked items stop reading a merged PR and no later read would come. Unknown reads and reads begun before the merge request never imply removal. Baselines are saved before best-effort notification delivery, matching session notifications' live delivery contract. Notification settings and enterprise content stripping are owned by `../notifications`.

### Why merge-permission refusals are remembered for five minutes

Non-collaborator permission checks repeatedly return the same 403, producing log noise and an unnecessary request on each status read. A bounded process-local memo suppresses those requests while allowing permission changes to appear after five minutes; rate limits remain transient and are never stored as permission refusals.

### Why host trust and token invalidation share gh's config directory

Both must observe the same login file gh uses. Separate directory rules can trust one file while watching another for login changes. Selecting one directory before reading also keeps a missing or malformed override from trusting a login in a lower-priority directory.

### Why a session's Octokit stays in the provider and not in the session

The shell holds sessions as plain JSON (`instance`, `accountId`, credential revision, provider user), so a later out-of-process provider can forward them. GitHub's Octokit carries hooks that tag a refused request with its account; `provider.js` keeps it in a `WeakMap` keyed by the session it returned, and every read and write takes it from there. Putting the client or the token in the session would hand the shell an SDK object and the secret.

### Why the pull request context cache is GitHub's and not the shell's

The checks view, the comments view and send-to-chat ask for the same pull request context within seconds, and a GitHub context costs five or more REST calls. GitLab's context has no cache and its documentation promises none, so a shell-wide context cache would change GitLab; the 30 s cache lives in `resources.js`, and successful mutations drop their target's entries through `mutations.afterSuccess`. The status cache, which every provider needs the same way, is the shell's.

### Why the gh token is reused until hosts.yml changes

Every Octokit for a gh account, every Settings status read and every Git credential lookup asks for the gh token, and reading it on each use started a `gh` process per request (issue 5482). A plain time limit would keep serving a token for up to its length after `gh auth login`, `logout` or `switch`. gh rewrites `hosts.yml` on each of these, so its stat ends the reuse at once, and the 5 minute limit and the `401` drop cover a token that changed where `hosts.yml` does not show it. A run without an answer is not reused, so installing gh or a passing hang is picked up on the next read. "No token" is kept 30 seconds only: gh exits non-zero for a locked keyring as well as for a logout, and unlocking the keyring leaves `hosts.yml` alone.

### Why only gh's own "no token" turns the gh switch off

The gh switch is the user's choice, and a status read used to clear it whenever the token lookup came back empty, including a gh that timed out or failed to start. One slow `gh auth token`, typically the first one after a server restart, then left the card on "Not connected" until the user pressed Use again (issue 8420). A status read now clears the switch only on an answer: gh exiting with "no token", GitHub refusing the token with `401`, or no `gh` on PATH at all. When gh timed out or failed to start while the switch is on, the read throws `temporarily-unavailable` (the github.com card shows its retry row), and the stored switch and pinned login stay as they were for the next read. A missing gh still clears the switch: keeping it would hold the card on a retry that never succeeds and hide the saved accounts behind it.

The same rule covers the host itself, on github.com (issue 9397) and on an enterprise instance (issue 9005): when the status read's `getAuthenticated()` fails without an answer about the credential — a network failure, a 5xx, or a rate limit — the read throws `temporarily-unavailable` instead of returning a disconnected body, for both the gh CLI account and a saved account. The exception is a github.com read that fails on the saved account's own token: it stays connected with its stored profile. With the gh switch on, the gh account is read first, so its failure is reported even when an account is saved. A disconnected body was cached by the client as definitive, so a transient outage left the instance on "Not Connected" until the webview reloaded; the client likewise no longer serves a cached `temporarily-unavailable` status on an unforced refresh. Only the host's own answer settles the status: a `401` still rejects and clears as before, and other 4xx answers keep the disconnected body with its account rows. An activation saves the selection before it reads the status, so a transient failure of that read answers `temporarily-unavailable` with the new selection kept; failing the request would report a switch that did happen as one that did not.

### Why every gh login of a host is listed, not only the active one

gh can be signed in to several accounts per host, and a repository often belongs to the other one. Listing only gh's active login forced the user to `gh auth switch` — a global change outside OpenChamber — before a repository's owner could be read or pushed to. `hosts.yml` names every login (the active one in `user`, all of them in `users`, also when tokens live in the OS keyring), so each becomes a row of its own and an exact `<host>#cli:<id>` id resolves to a token asked for the way the listing verified it: by name (`gh auth token --user <login>`, gh 2.40+) for a login other than the active one, without `--user` for the active login and the `GH_TOKEN` account. Converting every lookup to a named one was rejected: gh's named lookup skips `GH_TOKEN` and older gh rejects the flag, so the account that worked before would list and then resolve to nothing. Only GitHub says which account a login is, so `gh-cli-logins.js` reads that once per login and caches it against the same `hosts.yml` stat the token cache uses; the token itself stays in `gh-cli-credential.js`. Consent did not move per account: the instance's one gh switch is still the consent, `current` still names the login an unbound use falls back to, and a switch-off still takes every login with it. A host reachable only through `GH_TOKEN` has no `hosts.yml` entry, so gh's own token account stands in for the login there and nothing that worked before stops working.

### Why live summaries fall back to the host's current account

A tracked branch names the account its repository is bound to. When that account is gone, GitHub's sidebar kept colouring the branch's pull request with the host's current login rather than going blank, so `auth.resolveAccount` honours `orCurrent` for live summaries only. Bound route reads never fall back: an account that does not resolve answers `401`.

### Why a label edit sends what changed and not the whole set

GitHub's `PUT .../labels` replaces every label, so a set built from anything less than the item's full list deletes the rest: the board once read six labels per item and an edit silently removed the seventh and eighth. The editor now sends the names the user ticked and unticked, and the write adds and removes only those, so labels the board did not show or someone added meanwhile stay. Lists still read every label (`labels(first: 100)`) so the editor shows the real set. GitLab, Gitea and extension hosts keep the whole set (`labels` in the same body): their lists carry every label, and their extension wire is a public contract.
