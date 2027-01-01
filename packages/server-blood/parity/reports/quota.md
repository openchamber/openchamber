# quota: old server at ee5b826bb2 against `blood`

| Run | Compared | Left |
|---|---|---|
| `scenes/providers.ts` | 11624 scenes, 69744 requests: every provider with its good answers, each answer broken in every field, every refusal | odd types a provider does not send: a number for MiniMax's `model_name` |
| `scenes/{usage,logins,resets,saved}.ts` | 2376 scenes: spending history, sign-ins, resets and gifts, saved keys | nothing |
| `scenes/notices.ts` | 281 scenes, 5187 requests: what windows hear, what browsers, Apple and the relay get, opened with the test keys | what is named below |
| `scenes/notices.ts`, Apple directly, own relay address | 24 scenes | nothing |
| `scenes/notices.ts` with `ACCOUNT=1` | 20 scenes, 333 requests: phones of an OpenChamber account | nothing |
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
| `GET /api/notifications/stream` | differs in form | the sign of life is an event here and a comment there |
| `DELETE /api/push/apns-token` | same | 401 before 400 as above |
| `POST /api/push/apns-token` | same | 401 before 400 as above |
| `GET /api/push/delivery` | same |  |
| `DELETE /api/push/subscribe` | same | 401 before 400 as above |
| `POST /api/push/subscribe` | differs | an address inside a private network is refused here. 401 before 400 as above |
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
| `GET /api/quota/extensions` | same | no extension with limits on the stand |
| `GET /api/quota/providers` | same |  |
| `GET /api/session-activity` | same |  |
| `POST /api/sessions/{}/message-sent` | same |  |
| `GET /api/sessions/{}/status` | same |  |
| `POST /api/sessions/{}/view` | same |  |
| `GET /api/sessions/snapshot` | same |  |
| `GET /api/sessions/status` | differs for another machine | see `sessions.md`: with `origin=own` questions of no chat are missing |
| `GET /api/usage-history` | same |  |
| `POST /api/usage-history/sync` | same |  |

## Notices

`notifyOnWorkDone`, `notifyOnWaitingOnYou`, their texts, the saved `apnsConfig` and `vapidKeys` act as before. The ten-minute wait of "work done" was played in full once.

Kept apart from the old server:

- A web push goes only to public addresses.
- A changed public address acts at once. The old server used it after a restart, and a saved address with plain `http` broke every browser push there.

## Not compared

- Notices about goals, reviews, shared pages, pull requests and extensions: read and unit tested.
- Real push services, providers and accounts. A stand-in answered for all of them.
- Providers' keys from the variables `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_OAUTH_TOKEN`, `CODEX_HOME` and `CURSOR_*`, and keys an OpenCode config only refers to.
- Projects that were renamed since their spending was counted.
