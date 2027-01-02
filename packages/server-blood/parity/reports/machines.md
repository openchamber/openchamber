# other machines, relay and isolated spaces: old server at ee5b826bb2 against Blood

Two computers in a network of their own, a relay and a stand-in Docker between them, all over real connections (`parity/machines`). The recorded case holds 1984 steps in 29 scenes: 1849 of machines and spaces, 29 of a preview on a domain, 106 of chats that move, the last with a real OpenCode 2.7.0.

| Pair | Scenes | Steps | Differences |
|---|---|---|---|
| old against old | all | 1984 | 0 after the noise below |
| Blood against Blood | all | 1984 | 0 |
| Blood with an old machine | of two computers, and moves | 507 | 0 |
| old with a Blood machine | of two computers, and moves | 507 | 0 |
| desktop app, `desktop-host.ts` | updates, SSH port, live updates behind a proxy | 116 | 0 |

Bringing a computer into the account of its person is played by the account stand, chain `brought`: 96 steps, old against old, Blood against Blood and both mixed pairs, 0 differences.

`cases/machines.accepted.tsv` is empty. Six faults put into the server on purpose were all noticed (`mutants.tsv`).

The numbers below count direct requests of the scenes. What one computer asked the other is compared too, but not counted. Another 248 requests went to neighbouring addresses.

| Address | Result | Requests | Answered | Statuses | Where else |
|---|---|---|---|---|---|
| `GET /api/openchamber/node/account-consent` | same | 4 | 0 | 401 404 | account chain `brought`: 200 401 403 |
| `POST /api/openchamber/node/account-consent/{}` | same | 13 | 0 | 401 404 | account chain `brought`: 200 400 401 403 404 |
| `DELETE /api/openchamber/node/account-consent/request` | same | 4 | 0 | 401 404 | account chain `brought`: 200 401 403 |
| `GET /api/openchamber/node/account-consent/request` | same | 4 | 0 | 401 404 | account chain `brought`: 200 401 403 |
| `POST /api/openchamber/node/account-consent/request` | same | 15 | 0 | 401 404 | account chain `brought`: 200 400 401 403 |
| `POST /api/openchamber/node/account-enrolment-claim` | same | 14 | 0 | 401 404 | account chain `brought`: 401 403 asked directly; 200 shows in the computer getting the keys |
| `GET /api/openchamber/node/machine-access` | same | 4 | 0 | 401 404 | account chain `brought`: 200 401 403 |
| `PUT /api/openchamber/node/machine-access` | same | 15 | 0 | 401 404 | account chain `brought`: 200 400 401 403 |
| `POST /api/openchamber/node/projects/register` | same | 22 | 0 | 400 401 | success: the other computer asks it in the project scenes |
| `POST /api/openchamber/node/secret/answer` | same | 17 | 0 | 400 401 403 | success: the other computer asks it in the secret scenes |
| `GET /api/openchamber/node/secret/fields` | same | 6 | 0 | 401 403 | success: the other computer asks it in the secret scenes |
| `POST /api/openchamber/node/secret/forget-saved` | same | 17 | 0 | 400 401 403 | success: the other computer asks it in the secret scenes |
| `POST /api/openchamber/node/session-move/v3` | same | 12 | 0 | 401 403 | success: the other computer asks it in the move scenes |
| `GET /api/openchamber/nodes` | same | 139 | 137 | 200 401 |  |
| `POST /api/openchamber/nodes` | same | 71 | 22 | 200 201 400 401 403 502 503 |  |
| `DELETE /api/openchamber/nodes/{}` | same | 27 | 21 | 200 401 404 |  |
| `PATCH /api/openchamber/nodes/{}` | same | 33 | 10 | 200 400 401 404 |  |
| `DELETE /api/openchamber/nodes/{}/account` | same | 6 | 0 | 401 404 | account chain `brought`: 200 |
| `GET /api/openchamber/nodes/{}/account` | same | 6 | 0 | 401 404 | account chain `brought`: 200 |
| `POST /api/openchamber/nodes/{}/account` | same | 10 | 0 | 401 404 | account chain `brought`: 200 |
| `POST /api/openchamber/nodes/{}/account/match-seen` | same | 10 | 0 | 401 404 | account chain `brought`: 200 |
| `GET /api/openchamber/nodes/{}/guests` | same | 12 | 4 | 200 400 401 404 503 |  |
| `POST /api/openchamber/nodes/{}/guests/{}/call` | same | 26 | 5 | 200 400 401 502 503 |  |
| `PUT /api/openchamber/nodes/{}/guests/{}/chat-permission` | same | 26 | 5 | 200 400 401 |  |
| `POST /api/openchamber/nodes/{}/guests/{}/file` | same | 26 | 4 | 200 400 401 404 502 |  |
| `POST /api/openchamber/nodes/{}/guests/{}/generate` | same | 19 | 1 | 200 400 401 403 |  |
| `POST /api/openchamber/nodes/{}/guests/{}/start-session` | same | 43 | 7 | 200 400 401 403 | the scene of a chat started by an extension |
| `GET /api/openchamber/nodes/{}/guests/chat-permissions` | same | 9 | 4 | 200 400 401 404 |  |
| `GET /api/openchamber/nodes/{}/projects/match` | same | 13 | 2 | 200 400 401 404 |  |
| `POST /api/openchamber/nodes/{}/projects/send` | same | 37 | 4 | 200 400 401 404 409 |  |
| `POST /api/openchamber/nodes/{}/retry` | same | 21 | 15 | 200 401 404 |  |
| `DELETE /api/openchamber/nodes/{}/satellite` | same | 9 | 3 | 200 400 401 |  |
| `PUT /api/openchamber/nodes/{}/satellite` | same | 20 | 2 | 200 400 401 |  |
| `POST /api/openchamber/nodes/{}/secret/answer` | same | 36 | 2 | 200 400 401 404 502 |  |
| `GET /api/openchamber/nodes/{}/secret/fields` | same | 15 | 2 | 200 400 401 404 502 |  |
| `POST /api/openchamber/nodes/{}/secret/forget-saved` | same | 26 | 2 | 200 400 401 404 502 |  |
| `GET /api/openchamber/nodes/{}/sessions/{}/move` | same | 26 | 7 | 200 400 401 404 409 413 |  |
| `POST /api/openchamber/nodes/{}/sessions/{}/move` | same | 34 | 4 | 200 400 401 404 409 503 |  |
| `GET /api/openchamber/nodes/account-machines` | same | 4 | 0 | 401 404 | account chain `brought`: 200 502 |
| `POST /api/openchamber/nodes/account-machines/{}/connect` | same | 10 | 0 | 401 404 | account chain `brought`: 200 400 |
| `POST /api/openchamber/nodes/auto` | same | 18 | 4 | 200 400 401 |  |
| `POST /api/openchamber/nodes/auto/confirm` | same | 14 | 2 | 200 400 401 |  |
| `GET /api/openchamber/nodes/carry-candidates` | same | 8 | 3 | 200 400 401 |  |
| `POST /api/openchamber/nodes/link` | same | 14 | 7 | 200 400 401 |  |
| `POST /api/openchamber/nodes/preview-listeners` | same | 34 | 4 | 200 400 401 403 404 |  |
| `GET /api/openchamber/nodes/session-moves/{}` | same | 9 | 7 | 200 401 |  |
| `WS /api/openchamber/realtime-proxy/ws` | same | 22 | 8 | 101 403 | `desktop-host.ts`, with its `sse` twin |
| `POST /api/openchamber/relay/disable` | same | 9 | 7 | 200 401 |  |
| `POST /api/openchamber/relay/enable` | same | 16 | 8 | 200 400 401 403 |  |
| `POST /api/openchamber/relay/reset-identity` | same | 8 | 6 | 200 401 |  |
| `GET /api/openchamber/relay/status` | same | 9 | 7 | 200 401 |  |
| `POST /api/openchamber/sessions/{}/tool-plan` | same | 13 | 0 | 400 401 403 | refusals only, see below |
| `GET /api/openchamber/spaces` | same | 90 | 83 | 200 401 404 |  |
| `POST /api/openchamber/spaces` | same | 45 | 5 | 202 400 401 404 |  |
| `DELETE /api/openchamber/spaces/{}` | same | 35 | 5 | 200 401 404 409 |  |
| `GET /api/openchamber/spaces/{}/apply` | same | 19 | 3 | 200 401 404 |  |
| `POST /api/openchamber/spaces/{}/apply` | same | 42 | 3 | 200 400 401 404 409 |  |
| `POST /api/openchamber/spaces/{}/grants` | same | 45 | 1 | 200 400 401 404 409 |  |
| `GET /api/openchamber/spaces/{}/journal` | same | 17 | 1 | 200 401 404 |  |
| `POST /api/openchamber/spaces/{}/network/domains` | same | 35 | 2 | 200 400 401 404 |  |
| `POST /api/openchamber/spaces/{}/restart` | same | 21 | 1 | 200 400 401 404 |  |
| `POST /api/openchamber/spaces/{}/restart-opencode` | same | 21 | 1 | 200 400 401 404 |  |
| `GET /api/openchamber/spaces/{}/setup` | same | 25 | 9 | 200 401 404 |  |
| `POST /api/openchamber/spaces/{}/setup` | same | 36 | 3 | 200 400 401 404 |  |
| `POST /api/openchamber/spaces/{}/start` | same | 21 | 1 | 200 400 401 404 |  |
| `POST /api/openchamber/spaces/{}/stop` | same | 22 | 2 | 200 400 401 404 |  |
| `PUT /api/openchamber/spaces/{}/task-title` | same | 34 | 1 | 200 400 401 404 |  |
| `GET /api/openchamber/spaces/archives` | same | 11 | 8 | 200 401 |  |
| `GET /api/openchamber/spaces/catalog-providers` | same | 10 | 3 | 200 401 404 |  |
| `GET /api/openchamber/spaces/custom-providers` | same | 10 | 3 | 200 401 404 |  |
| `GET /api/openchamber/spaces/idle-stop` | same | 10 | 4 | 200 401 404 |  |
| `PUT /api/openchamber/spaces/idle-stop` | same | 37 | 7 | 200 400 401 404 |  |
| `GET /api/openchamber/spaces/logins` | same | 10 | 4 | 200 401 404 |  |
| `PUT /api/openchamber/spaces/machine` | same | 30 | 3 | 200 400 401 404 |  |
| `GET /api/openchamber/spaces/places` | same | 11 | 5 | 200 401 404 |  |
| `POST /api/openchamber/spaces/places/{}/clean-up` | same | 16 | 1 | 200 400 401 404 |  |
| `GET /api/openchamber/spaces/places/{}/disk` | same | 17 | 4 | 200 401 404 |  |
| `POST /api/openchamber/spaces/places/{}/image` | same | 16 | 1 | 202 400 401 404 |  |
| `GET /api/openchamber/spaces/places/local/setup` | same | 9 | 3 | 200 401 404 |  |
| `POST /api/openchamber/spaces/places/local/setup` | same | 21 | 0 | 400 401 404 | refusals only, see below |
| `GET /api/openchamber/spaces/switch` | same | 9 | 6 | 200 401 |  |
| `PUT /api/openchamber/spaces/switch` | same | 32 | 12 | 200 400 401 409 |  |

Sockets and uploads of another machine, `WS /api/terminal/ws` and `POST /api/fs/upload` with a folder of a machine or a space, are played directly and through the relay, with their refusals.

## Not compared with the old server

- A plan that an agent shows to a window of another computer (`tool-plan`): only the agent itself can open it, so a Blood test proves the success and the scenes its refusals.
- Installing Docker on this computer (`POST places/local/setup`): it needs Homebrew on a Mac. Its refusals and its empty state are compared.
- A real Docker: containers, networks and grants are compared by the exact commands. The image and its health check were not built or run here.
- Agents of a workflow on another machine are compared in `cases/machines-agents.jsonl`, which the workflows group keeps.
- macOS and Windows.

## Not differences

- The picture of a machine, a heartbeat or a repeated status question may come a moment earlier or later.
- Answers from a space close the connection and are not compressed.
- Which of the two ends of a cut stream is noticed first decides the wording of the error.
- Until a machine was asked for the first time after a start, the socket of a terminal there gets 503, as on the old server. Any other request has the machine looked for and waits.
- A terminal that is open while the same machine is paired again stays open on both servers. Other streams end.
- While another program holds `settings.json.lock` for longer than ten seconds, every save that waits is refused. The old server refused the first and let those queued behind it wait on.
