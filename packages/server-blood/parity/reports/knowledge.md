# knowledge: old server at ee5b826bb2 against `blood`

Projects, notes, todos, plans, agent memory, shared pages, walkthroughs and tracked items: all 57 addresses of the group. Every scene runs on both servers against the same stand-ins for OpenCode, the relay and GitHub. Compared: status, body, headers, files of the profile, requests to OpenCode and outside, events in order. 235 scenes, run with `parity/daily.sh knowledge`. Every address is asked by eight kinds of caller. Old against old: 0 differences.

The table comes from the run of all 235 scenes on 1 January 2027. In it 15 walkthrough scenes differed, because the server had reached the 254 tasks Blood runs at once and the model call never started. After the fix all walkthrough scenes had no differences, and the table shows that state. One more scene, `context-killed`, got one extra event about session statuses in that run and none when it was repeated. The final build was compared in 160 scenes: projects, notes, pages, walkthroughs and one memory pass.

| Address | Requests | Scenes | Callers | Differences | Accepted |
|---|---:|---:|---|---:|---:|
| `GET /api/agent-memory` | 178 | 38 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/agent-memory/all` | 124 | 37 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/agent-memory/dream/undo` | 71 | 33 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/agent-memory/{}` | 79 | 35 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PATCH /api/agent-memory/{}` | 165 | 39 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/directory` | 62 | 22 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `GET /api/openchamber/received-pages` | 43 | 23 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/received-pages` | 80 | 23 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/received-pages/config` | 23 | 15 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/received-pages/{}` | 85 | 22 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/received-pages/{}/answer` | 59 | 22 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/received-pages/{}/archive` | 58 | 24 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/received-pages/{}/document` | 37 | 16 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/received-pages/{}/open` | 78 | 24 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/received-pages/{}/status` | 49 | 24 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/sessions/{}/share-pages/{}` | 74 | 23 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/sessions/{}/share-pages/{}/archive` | 54 | 23 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/sessions/{}/share-pages/{}/document` | 70 | 23 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/sessions/{}/share-pages/{}/preview` | 37 | 18 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/sessions/{}/share-pages/{}/recipients/{}/cancel` | 49 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/sessions/{}/share-pages/{}/recipients/{}/contact` | 60 | 22 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/sessions/{}/share-pages/{}/recipients/{}/dismiss` | 47 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/sessions/{}/share-pages/{}/recipients/{}/resend` | 49 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/sessions/{}/share-pages/{}/send` | 54 | 22 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/share-pages/sent` | 37 | 18 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/share-pages/waiting` | 31 | 17 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/share-pages/walkthrough` | 104 | 23 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/project-context/{}` | 80 | 38 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/project-context/{}/notes` | 128 | 36 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/project-context/{}/notes/{}` | 35 | 20 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PATCH /api/project-context/{}/notes/{}` | 82 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/project-context/{}/plans` | 84 | 30 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/project-context/{}/plans/{}` | 35 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/project-context/{}/plans/{}` | 46 | 20 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PATCH /api/project-context/{}/plans/{}` | 49 | 19 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PUT /api/project-context/{}/plans/{}` | 66 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PUT /api/project-context/{}/plans/{}/session` | 59 | 19 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/project-context/{}/plans/{}/share` | 33 | 20 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/project-context/{}/plans/{}/unshare` | 36 | 19 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/project-context/{}/todos` | 111 | 28 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PUT /api/project-context/{}/todos` | 85 | 19 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/project-context/{}/todos/{}` | 32 | 19 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PATCH /api/project-context/{}/todos/{}` | 98 | 20 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/projects/session-directory` | 78 | 24 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `GET /api/projects/{}/config` | 151 | 41 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PUT /api/projects/{}/config` | 171 | 44 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `PUT /api/projects/{}/config/shared` | 103 | 32 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `GET /api/projects/{}/identity` | 38 | 14 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/tracked-items/interest` | 71 | 29 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/tracked-items/presence` | 47 | 20 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/tracked-items/refresh` | 42 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/walkthrough` | 96 | 39 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/walkthrough/cancel` | 41 | 20 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `POST /api/walkthrough/generate` | 90 | 39 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `GET /api/walkthrough/pr-diff` | 45 | 10 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/walkthrough/pr-file` | 39 | 10 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/walkthrough/progress` | 39 | 17 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |

## Accepted

A broken JSON body without a sign-in gets 401 at once. The old server looked at the body first and answered 400. 18 answers of six addresses in `cases/knowledge.accepted.tsv`, the only entries.

## Also in the scenes

- Simultaneous changes of notes, todos, plans and memory: nothing is lost, one of several conflicting saves of a plan wins.
- A stop and a kill of the server between changes, damaged files met at the start, links and unreadable files in the place of stored ones.
- The background pass over agent memory with its real waiting times: both memories due, a failed run, a refused session, a busy server, a leftover session of an earlier start and the switch turned off. The switch, the model and its variant in Settings now work.
- Records of walkthroughs for folders that are gone go away with the first request.

## Projects beside the launch folder (2 January 2027)

Eleven scenes `reach-*`, no differences:

- Environment variables of every project are read, saved and reloaded, also of one that is not saved or whose folder is gone. An edit of one project leaves the command result of the others alone.
- A list of projects without `projectAdditions` adds folders, under the ID of their path. A removed project comes back only with the mark. A new row whose folder is missing is left out, and a saved project whose folder is gone leaves the list with the next save of it.
- `activeProjectId` is saved. Before, the server dropped it from every save, so the chosen project was lost.

## Differs

- `openchamber:settings-changed` also goes to the general event socket. The old server sent it to `/api/openchamber/events` only. Seen in these scenes and left out of them.

- The old server prints `[memory-dreaming]` lines to its console, the new one does not.
- Creating a folder under `/proc/1/fd` made the old server hang in Node. The new one answers 500.
- Pages for people on Windows go through the same transport as everywhere else. The Windows library builds and passes its kit check; the requests themselves have not been played on a real Windows yet.

## Not compared

- Walkthroughs of real pull requests, GitLab, Gitea and Gerrit cards and the matching of SSH aliases. Refusals are compared, the rest has Blood tests.
- Walkthrough store: eviction above 200 entries, `instructions-unreadable`, trust that changes between two checks.
- Not in the recorded scenes, because keys, PIN and nonce are random: success of `answer`, `document`, `cancel` and a wrong PIN. The same 23 requests were played by hand on Linux against both servers with a stand-in relay that opens the pages and checks the signatures, and the answers were equal. `resend` is not compared.
- Pages sent through an account, which needs a signed-in service. Memory of an account waits for its first sync round before a pass; only the rule itself is tested.
- An agent's changes inside a memory pass, a pass stopped by the 30 minute limit and a server stopped in the middle of one. What a pass may change, its record and undo have Blood tests.
- A failed write (500, 503), the 2 second limit of a repository check, a delayed adoption of an environment.
- Tracker work items and interests the server itself keeps in tracked items.
- Old custom project ids. Moving them belongs to the settings group.

## Faults

`mutants.tsv` holds 6 deliberate faults of this group. Each was caught by the scenes made for it.
