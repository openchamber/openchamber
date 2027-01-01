# sessions: old server at ee5b826bb2 against `blood`

The group lives through time, so it is compared as scenes: requests, turns that start and end, restarts, second connections. Every scene runs on both servers against one OpenCode stand-in. Compared: status, body, headers, files of the profile, requests to OpenCode, events in order, sockets. 292 scenes, run with `parity/daily.sh sessions`. Old against old: 0 differences.

| Address | Requests | Scenes | Callers | Differences | Accepted |
|---|---:|---:|---|---:|---:|
| `GET /api/auto-review` | 15 | 4 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/auto-review/runs` | 15 | 4 | device, foreign origin, hub, no origin, none, owner | 0 | 1 |
| `DELETE /api/auto-review/runs/{}` | 6 | 3 | owner | 0 | 0 |
| `WS /api/event/ws` | 7 | 2 | device, foreign origin, hub, none, owner, revoked | 0 | 0 |
| `WS /api/global/event/ws` | 7 | 1 | device, foreign origin, hub, no origin, none, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/goals/objective/{}` | 5 | 4 | owner | 0 | 0 |
| `GET /api/goals/objective/{}` | 26 | 8 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `PUT /api/goals/objective/{}` | 30 | 8 | foreign origin, no origin, owner | 0 | 0 |
| `GET /api/message-queue` | 64 | 30 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/message-queue/sessions/{}` | 13 | 5 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/message-queue/sessions/{}/enqueues/{}` | 6 | 2 | owner | 0 | 0 |
| `POST /api/message-queue/sessions/{}/items` | 118 | 29 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `DELETE /api/message-queue/sessions/{}/items/{}` | 5 | 4 | owner | 0 | 0 |
| `POST /api/message-queue/sessions/{}/items/{}/take` | 8 | 6 | owner | 0 | 0 |
| `PUT /api/message-queue/sessions/{}/order` | 13 | 4 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/message-queue/sessions/{}/take` | 14 | 6 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/agent-tool` | 146 | 26 | device, foreign origin, hub, no origin, none, owner | 0 | 2 |
| `POST /api/openchamber/agent-tool/lead-compaction` | 9 | 2 | none, owner | 0 | 0 |
| `POST /api/openchamber/agent-tool/lead-review` | 10 | 3 | hub, none, owner | 0 | 0 |
| `POST /api/openchamber/agent-tool/subagent-context` | 11 | 3 | device, none, owner | 0 | 0 |
| `POST /api/openchamber/control` | 226 | 39 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `GET /api/openchamber/message-search` | 33 | 9 | foreign origin, no origin, none, owner | 0 | 0 |
| `DELETE /api/openchamber/message-search/index` | 6 | 4 | foreign origin, owner | 0 | 0 |
| `GET /api/openchamber/message-search/sessions` | 27 | 6 | owner | 0 | 0 |
| `GET /api/openchamber/message-search/status` | 14 | 6 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/openchamber/node/agent-action` | 7 | 2 | hub, owner | 0 | 0 |
| `POST /api/openchamber/permission-evaluate` | 42 | 12 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/openchamber/render/answer` | 18 | 5 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `GET /api/openchamber/render/later` | 14 | 5 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/openchamber/secret/answer` | 15 | 3 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `GET /api/openchamber/secret/connection` | 3 | 1 | owner | 0 | 0 |
| `GET /api/openchamber/secret/fields` | 3 | 2 | hub, owner | 0 | 0 |
| `POST /api/openchamber/secret/forget-saved` | 4 | 2 | hub, owner | 0 | 0 |
| `GET /api/openchamber/session-index/children` | 34 | 9 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/openchamber/sessions` | 57 | 20 | hub, owner | 0 | 0 |
| `POST /api/openchamber/sessions/archive` | 23 | 5 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/openchamber/sessions/unarchive` | 10 | 2 | owner | 0 | 0 |
| `POST /api/openchamber/sessions/{}/delete-if-archived` | 16 | 2 | owner | 0 | 0 |
| `POST /api/openchamber/sessions/{}/fork` | 7 | 2 | owner | 0 | 0 |
| `POST /api/openchamber/sessions/{}/links` | 15 | 2 | owner | 0 | 0 |
| `GET /api/openchamber/sessions/{}/metadata` | 26 | 11 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/openchamber/sessions/{}/metadata` | 26 | 15 | owner | 0 | 0 |
| `POST /api/openchamber/sessions/{}/metadata/compare-and-set` | 14 | 2 | owner | 0 | 0 |
| `POST /api/openchamber/sessions/{}/send` | 14 | 2 | owner | 0 | 0 |
| `GET /api/permission-auto-accept` | 11 | 3 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `PUT /api/permission-auto-accept/sessions/{}` | 24 | 4 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `GET /api/session-drafts` | 35 | 13 | device, foreign origin, hub, none, owner | 0 | 1 |
| `DELETE /api/session-drafts/{}` | 14 | 10 | owner | 0 | 1 |
| `PUT /api/session-drafts/{}` | 47 | 14 | foreign origin, no origin, none, owner | 0 | 1 |
| `GET /api/session-drafts/{}/attachments/{}` | 15 | 7 | owner | 0 | 1 |
| `GET /api/session-folders` | 65 | 30 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `PATCH /api/session-folders` | 43 | 10 | foreign origin, no origin, owner | 0 | 0 |
| `POST /api/session-folders` | 23 | 5 | owner | 0 | 0 |
| `POST /api/session-knowledge/pin` | 17 | 4 | no origin, owner | 0 | 0 |
| `GET /api/session-knowledge/summary` | 26 | 8 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/session-knowledge/sync` | 41 | 23 | foreign origin, no origin, owner | 0 | 0 |
| `GET /api/session-todos/{}` | 62 | 14 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `GET /api/session/active` | 25 | 8 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |
| `POST /api/session/{}/agent` | 14 | 4 | owner | 0 | 0 |
| `POST /api/session/{}/compact` | 14 | 7 | device, foreign origin, hub, no origin, none, owner | 0 | 0 |

`Differences` counts answers that differ and are not accepted, `Accepted` the deliberate ones below.

## Deliberate differences

`cases/sessions.accepted.tsv` holds them, each with its reason. Nothing else differs.

| What | Why |
|---|---|
| A broken body without sign-in answers 401, not 400 | The caller is checked before the body is read |
| While a queued message is being sent, `message-queue.json` no longer lists it | An old server started after a crash would send it twice. The new server keeps it in its own file |
| A damaged `session-drafts.json` answers a fixed message | The old one repeats the parser text of V8 |
| The queue moves with its chat when the running send ends, not in the middle of it. Its event names the next message | The same file rule: a message on its way belongs to the new server alone |
| A running review remembers the id of its message while it waits for the answer | The new server names its prompts itself, so a repeated request cannot arrive twice |
| A deleted chat is announced before the signal to read the terminal list again | The order of two independent signals. The run of the agent is stopped either way |
| A call that waits two minutes for a project action has the headers of a plain answer | The old server sends spaces meanwhile, so it answers as a stream. The body is the same |

The player hides three more on purpose: ids of prompts the new server names itself, its private files (`message-queue.blood*.json`, `dispatch-results.blood.*.json`, `control-uncertain.json`, `hub-folders.blood.json`) and the size of the search index.

Results of child sessions that an old server still held when it stopped stay in `dispatch-results.json`. The new server does not read that file.

## Missing

| What | Where |
|---|---|
| A new session from a pull request answers 501. It needs the connected accounts of the code hosting group | `session.create` with `pullRequest` |
| The lead panel does not open to another computer, `lead.overview` answers 403 | Group of leads and squads |
| Private reviews of a lead's work never start. `/api/openchamber/agent-tool/lead-review` therefore always answers 403, as the old server does without an active review; a review in progress was not compared | Nothing creates sessions of the kind `lead-review`. The old code is `session-lead/review-session.ts`. Group of leads and squads |
| Render, secret, workflow and squad over the agent address | The group of the OpenCode launch has them ready and pushes them with its own part |
| A method other than POST to `/api/openchamber/node/agent-action` is forwarded even when the owner turned agents off | The old server answers 403, no client sends it |

## Not compared

- A child that waits for a workflow or an outside event which ended without waking it. It is not asked about that.
- Uploading a draft attachment as a `dataUrl`.
- Deleting the message index while the live stream is writing into it.
- The limits inside the todo store.
- A page or a secret card an agent waits on until the person answers.
- A `goal` in `session.create`.
- Auto choosing a model again between rounds of a review.
- Acknowledging results in the outbox for another computer. What is written there is compared.
- Checkouts of an extension that are in the archive, and the blocks built-in extensions add to the instructions.
- Notifications that work is done or waits for the person. They belong to the notifications group.

## Faults

`mutants.tsv` holds 19 deliberate faults of this group. Built into two servers they give differences in 62 scenes, and each one shows in the scene made for it.
