# signin: old server at ee5b826bb2 against `blood`

| Run | Compared | Left |
|---|---|---|
| `matrix.ts signin` | 5220 answers: each address for every role and every host, origin and forwarded header | 35 lines at 4 addresses, named below |
| `matrix.ts signin-open`, no password | 2254 answers | only what the table names and what needs OpenCode |
| `scenarios.ts` | 65 steps: sign in, pair, revoke, reset, limits | the two push files, an extra `etag` on `/api/fs/raw` |
| `doors.ts`, tunnel and sockets | 806 steps | fields of sessions and settings, two `cache-control` headers, and one refusal: another machine that lists terminals without naming a folder gets 400 `no_transit`, the old server 200 (terminals) |
| `doors.ts`, no password | 228 steps | only what needs OpenCode |

Roles: nobody, the owner's session, a paired device, another machine, unknown, expired and revoked keys, a key together with a session. Old against old showed no difference in any run.

| Address | Result | Note |
|---|---|---|
| `POST /api/auth/reset` | same | the reset itself in `scenarios.ts` |
| `POST /api/client-auth/account-grant/redeem` | same |  |
| `DELETE /api/client-auth/clients` | differs in files | `push-subscriptions.json` and `apns-tokens.json` are not cleaned here. Delivery checks the device each time (notifications) |
| `GET /api/client-auth/clients` | same |  |
| `POST /api/client-auth/clients` | same |  |
| `DELETE /api/client-auth/clients/{}` | differs in files | same two files (notifications) |
| `PATCH /api/client-auth/clients/{}` | same |  |
| `POST /api/client-auth/clients/hub-exchange` | same |  |
| `GET /api/client-auth/connection/candidates` | same |  |
| `POST /api/client-auth/pairing/redeem` | same | the whole pairing and its limit in `scenarios.ts` |
| `GET /api/client-auth/pairing/sessions` | same |  |
| `POST /api/client-auth/pairing/sessions` | same |  |
| `DELETE /api/client-auth/pairing/sessions/{}` | same |  |
| `GET /api/client-auth/pairing/transports` | same |  |
| `POST /api/config/reload` | same | without a password not compared: the stand has no OpenCode there |
| `GET /api/desktop/work` | same |  |
| `GET /api/diagnostics/local-files` | same |  |
| `GET /api/diagnostics/opencode-load` | same | without a password not compared: the stand has no OpenCode there |
| `GET /api/openchamber/enterprise-policy` | same |  |
| `GET /api/openchamber/models-metadata` | same |  |
| `PUT /api/openchamber/node/icon` | same |  |
| `GET /api/openchamber/node/outbox` | same |  |
| `POST /api/openchamber/node/outbox/ack` | same |  |
| `GET /api/openchamber/node/projects` | same |  |
| `POST /api/openchamber/node/projects/files` | same |  |
| `POST /api/openchamber/node/projects/files/copy` | same |  |
| `GET /api/openchamber/node/projects/files/key` | same |  |
| `POST /api/openchamber/node/projects/files/sealed-copy` | same |  |
| `PUT /api/openchamber/node/satellite/projects` | same |  |
| `PUT /api/openchamber/node/slots` | same |  |
| `GET /api/openchamber/node/status` | differs | `projectRoot` is in the new answer only. An older machine reads it as a sign that it may subscribe to events (group 13) |
| `POST /api/openchamber/node/workflow-agent` | same |  |
| `GET /api/openchamber/realtime-proxy/sse` | same |  |
| `GET /api/openchamber/release-notes` | same |  |
| `GET /api/openchamber/space-task-title` | same |  |
| `GET /api/openchamber/tunnel/check` | same |  |
| `GET /api/openchamber/tunnel/doctor` | same |  |
| `POST /api/openchamber/tunnel/doctor` | same |  |
| `PUT /api/openchamber/tunnel/managed-remote-token` | same |  |
| `GET /api/openchamber/tunnel/providers` | same |  |
| `POST /api/openchamber/tunnel/start` | same | the start itself in `doors.ts` |
| `GET /api/openchamber/tunnel/status` | same |  |
| `POST /api/openchamber/tunnel/stop` | same |  |
| `GET /api/openchamber/update-check` | same |  |
| `POST /api/openchamber/update-install` | same refusals | a real update was not compared |
| `GET /api/openchamber/update-shells` | same |  |
| `GET /api/passkeys` | same |  |
| `DELETE /api/passkeys/{}` | same |  |
| `PATCH /api/passkeys/{}` | same | without a password the old server fails with 500, this one answers 400 |
| `POST /api/session` | same |  |
| `GET /api/system/free-port` | same |  |
| `GET /api/system/info` | same |  |
| `POST /api/system/probe-url` | same |  |
| `POST /api/system/shutdown` | same refusals | a real shutdown was not compared |
| `GET /api/version` | same |  |
| `GET /api/zen/models` | same |  |
| `DELETE /auth/account/browser` | same |  |
| `GET /auth/account/browser` | same |  |
| `POST /auth/account/browser/enrolment` | same |  |
| `POST /auth/account/browser/enrolment/reveal` | same |  |
| `POST /auth/account/browser/keys` | same |  |
| `POST /auth/account/browser/prove` | same |  |
| `GET /auth/account/callback` | same |  |
| `GET /auth/account/start` | same |  |
| `POST /auth/passkey/authenticate/options` | same |  |
| `POST /auth/passkey/authenticate/verify` | same |  |
| `POST /auth/passkey/register/options` | same |  |
| `POST /auth/passkey/register/verify` | same |  |
| `GET /auth/passkey/status` | same |  |
| `GET /auth/session` | same |  |
| `POST /auth/session` | same | limits after many wrong passwords in `scenarios.ts` |
| `POST /auth/url-token` | same |  |
| `GET /connect` | same | the one-time link in `doors.ts` |
| `GET /health` | same |  |
| `GET /robots.txt` | same |  |

`GET /` and the page behind it were compared too. Once the old server wrote `preferences.json` in the background while `GET /` was answered, which is its own timing.

## Accepted

- Broken JSON without a sign-in gives 401, the old server gave 400.
- Half of an emoji is stored as U+FFFD.
- A broken `Host` such as `bad host:abc` gives 400, the old server answered it.

## Not compared

- A real shutdown and a real update.
- Without a password: addresses that go on to OpenCode. This server takes an OpenCode that already runs only together with a password.

## Small things left without a password

- A device key beside a session cookie is not marked as used on `hub-exchange` and on `PATCH /api/client-auth/clients/{}`.
- A revoked key is refused at the dictation socket. The old server took its bearer for the local visitor.
