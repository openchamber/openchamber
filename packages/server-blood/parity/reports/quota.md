# quota: old server at ee5b826bb2 against `blood`

| Run | Compared | Left |
|---|---|---|
| `scenes/providers.ts` | 11624 scenes, 69744 requests: every provider with its good answers, each answer broken in every field, every refusal | odd types a provider does not send: a number for MiniMax's `model_name` |
| `scenes/{usage,logins,resets,saved}.ts` | 2376 scenes: spending history, sign-ins, resets and gifts, saved keys | nothing |
| `scenes/notices.ts` | 281 scenes, 5187 requests: what windows hear, what browsers, Apple and the relay get, opened with the test keys | what is named below |
| `scenes/notices.ts`, Apple directly, own relay address | 24 scenes | nothing |
| `scenes/notices.ts` with `ACCOUNT=1` | 20 scenes, 333 requests: phones of an OpenChamber account | nothing |
| `scenes/notices.ts` with `SHARES=1` on a stand with `--seed=scenes/notices.ts` | 2 scenes: answers to pages shared by link, one and two at once | nothing |
| `scenes/pulls.ts` on a stand with `--seed=scenes/pulls.ts` | 3 scenes: a followed pull request merges, its checks fail, it leaves the queue | nothing in the notice. The merge request itself belongs to source control |
| `scenes/keys.ts` with `KEYS=folder\|token\|files\|plain` | 89 scenes each: logins from `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_OAUTH_TOKEN`, `CODEX_HOME`, `CURSOR_*` and from references in the OpenCode config | nothing |
| `scenes/updates.ts` | 178 scenes: update check, release notes, with and without the proxy of the settings | nothing |
| `scenes/roles.ts` | every address by 10 callers, with and without enterprise mode | nothing |
| `daily.sh quota` | 624 scenes, 2566 requests | nothing accepted |

Callers: the owner, a paired device, another machine, nobody, a wrong key, a wrong session, and two sign-ins at once. Old against old showed no difference in any run.

| Address | Result | Note |
|---|---|---|
| `POST /api/notifications/auto-accept` | same | retired in both |
| `GET /api/notifications/channels` | same |  |
| `DELETE /api/notifications/channels/{}/account` | same | only refusals: no extension channel on the stand |
| `PUT /api/notifications/channels/{}/account` | same | only refusals |
| `POST /api/notifications/emit` | differs without sign-in | broken JSON from nobody is 401 here and 400 there: who asks is checked first |
| `GET /api/notifications/stream` | same | the sign of life is a comment in both |
| `DELETE /api/push/apns-token` | same | 401 before 400 as above |
| `POST /api/push/apns-token` | same | 401 before 400 as above |
| `GET /api/push/delivery` | same |  |
| `DELETE /api/push/subscribe` | same | 401 before 400 as above |
| `POST /api/push/subscribe` | same | private addresses are served as in the old server. 401 before 400 as above |
| `GET /api/push/vapid-public-key` | same |  |
| `GET /api/push/visibility` | same |  |
| `POST /api/push/visibility` | same | 401 before 400 as above |
| `GET /api/quota/{}` | same | except a numeric MiniMax model name |
| `POST /api/quota/{}/gift-reset/use` | same |  |
| `POST /api/quota/{}/limit-reset/use` | same |  |
| `GET /api/quota/{}/limit-resets` | same |  |
| `GET /api/quota/accounts/readable` | same |  |
| `GET /api/quota/accounts/usage` | same |  |
| `DELETE /api/quota/credentials/{}` | same |  |
| `GET /api/quota/credentials/{}` | same |  |
| `PUT /api/quota/credentials/{}` | same |  |
| `POST /api/quota/credentials/{}/import` | same |  |
| `POST /api/quota/credentials/{}/validate` | same |  |
| `GET /api/quota/extensions` | same | `scenes/extusage.ts`: an extension that reports usage, turned off, removed, refused, odd answers, and the event for windows |
| `GET /api/quota/providers` | same |  |
| `GET /api/session-activity` | same |  |
| `POST /api/sessions/{}/message-sent` | same |  |
| `GET /api/sessions/{}/status` | same |  |
| `POST /api/sessions/{}/view` | same |  |
| `GET /api/sessions/snapshot` | same |  |
| `GET /api/sessions/status` | same | with `origin=own` another machine gets every question, as in the old server |
| `GET /api/usage-history` | same |  |
| `POST /api/usage-history/sync` | same |  |

## Notices

`notifyOnWorkDone`, `notifyOnWaitingOnYou`, their texts, the saved `apnsConfig` and `vapidKeys` act as before. The ten-minute wait of "work done" was played in full once.

Kept apart from the old server:

- A changed public address acts at once. The old server used it after a restart, and a saved address with plain `http` broke every browser push there.

## Requests by name

The server used to give every outgoing request `http.LiteralLookup`, which knows addresses only. A place that reached a
public name without a `http.DnsLookup` of its own failed on a real machine. The stands did not show it where no scene
went by name. Now the whole server starts with `http.DnsLookup`. It hands an address like 127.0.0.1 back without asking
anybody, so requests to OpenCode and to peers on this machine go out as before. `scenes/names.ts` and
`scenes/walks.ts` play the repaired places in the daily check.

Broken, now repaired:

| Place | What failed |
| --- | --- |
| `walk_forge.blood`, walkthrough of a pull request | its text and its files from the Git host. It also needed a saved binding of the folder and did not know the repository, so it read no pull request at all. Now it reads through `ocforge` like every other request about pull requests (`scenes/walks.ts`, five Git hosts) |
| `tunnel_registry.blood`, tunnel doctor | the reachability of `api.ngrok.com` and `api.trycloudflare.com`, always "fetch failed" |
| `oauth.blood`, sign-in callback through a hub | an address that says `localhost` instead of `127.0.0.1` |
| `scm_pat.blood` and `scm_lifecycle.blood` under `git_https_auth` | checking a login of `gh` or `glab` for clone, fetch and push over HTTPS, for submodules and for extensions that use Git |

An independent review of these repairs led to five more corrections:

- Requests to Git hosts use the proxy of the launch environment only. The old server never sent them through the proxy of the settings.
- Checking a login of `gh` or `glab` goes through the proxy of the launch environment, not past it. No scene plays this, only tests.
- The tunnel doctor gives up a stuck name server after its five seconds and no longer holds back tunnel status, start and stop meanwhile. No scene plays this.
- `linked` counts only inside the source of a walkthrough, not beside it.
- A busy account store answers 503 to a walkthrough, not the 401 of the host. No scene plays this.

Not broken, each has a lookup of its own: the update check, release notes and the OpenCode floor (`updates_adapter`),
npm (`npm_registry`), usage and resets (`quota_reads`, `quota_reset`, `quota_accounts`, `quota_credentials`,
`local_quota`), provider sign-ins and model lists (`provider_accounts`, `provider_discovery`), Linear and other cards
(`cards_linear`, `card_pull`, `card_wait`), waits and ready actions (`wait_gate`, `action_ready`), the skill catalog,
source control requests and sign-in (`scm_binding_terminal`, routes in `worker`), worktrees from a contributor (`tree`),
speech, dictation and classification (`classification`, `voice_speech`, `dictation_work`), voice downloads
(`speech_download`) and the network check of the system page.

Only OpenCode or a peer on 127.0.0.1, no name involved: `limit_host`, `ext_reads`, `mcp_oauth`, `move*`, `node_*`,
`machine_*`, `agent_*`, `session_*`, `space_*`, `schedule`, `warming`, `archived_shells`, `capabilities`.

## Not compared

- Notices an extension asks for (`POST /api/guests/:id/notify`) and server notices sent on through one (Telegram, a webhook): they belong to the extensions group and were not in the server yet.
- Answers to shared pages through an OpenChamber account: they need two signed-in accounts.
- A login in the macOS Keychain, which the old server reads before the file. Linux has none.
- Installing an update. Only the check, the notes and the route of their requests were played.
- Real push services, providers and accounts. A stand-in answered for all of them.
- Projects that were renamed since their spending was counted.
