# workflows: old server at ee5b826bb2 against `blood`

Schedules, waits, workflow runs, their triggers and webhooks live through time, so they are compared as scenes. Both servers run against one OpenCode stand-in, and the scenes set the clock. Compared: status, body, headers, files of the profile, requests to OpenCode, events in order. 140 scenes, run with `parity/daily.sh workflows`. Old against old: 0 differences.

| Address | Requests | Scenes | Callers | Differences | Accepted |
|---|---:|---:|---|---:|---:|
| `GET /api/extension-waits` | 75 | 42 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/extension-waits/sessions/{}` | 14 | 5 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/hooks/{}` | 7 | 1 | device, foreign origin, hub, no origin, none, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/events` | 2 | 1 | device, owner | 0 | 0 |
| `POST /api/openchamber/limit-failover` | 58 | 9 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/limit-failover/settle` | 46 | 8 | device, foreign origin, hub, no origin, none, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/scheduled-tasks/counts` | 13 | 5 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/scheduled-tasks/status` | 20 | 9 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/sessions/{}/tool-events` | 9 | 1 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/sessions/{}/watch` | 55 | 2 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/workflows` | 48 | 27 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/workflows/saved` | 87 | 28 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/workflows/saved/triggers` | 35 | 22 | owner | 0 | 0 |
| `POST /api/openchamber/workflows/saved/webhook/github` | 19 | 6 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/openchamber/workflows/saved/webhook/rotate` | 7 | 3 | owner | 0 | 0 |
| `POST /api/openchamber/workflows/saved/webhook/secret` | 10 | 5 | owner | 0 | 0 |
| `POST /api/openchamber/workflows/start` | 15 | 3 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/openchamber/workflows/{}` | 3 | 2 | owner | 0 | 0 |
| `GET /api/openchamber/workflows/{}` | 49 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/openchamber/workflows/{}/agents/{}` | 3 | 2 | owner | 0 | 0 |
| `POST /api/openchamber/workflows/{}/answer` | 9 | 4 | owner | 0 | 0 |
| `POST /api/openchamber/workflows/{}/rerun` | 4 | 3 | owner | 0 | 0 |
| `POST /api/openchamber/workflows/{}/{}` | 47 | 21 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `GET /api/projects/{}/scheduled-tasks` | 80 | 34 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PUT /api/projects/{}/scheduled-tasks` | 149 | 30 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 3 |
| `POST /api/projects/{}/scheduled-tasks/targets/eligible` | 18 | 2 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/projects/{}/scheduled-tasks/{}` | 13 | 5 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `DELETE /api/projects/{}/scheduled-tasks/{}/loop-file` | 9 | 2 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `PATCH /api/projects/{}/scheduled-tasks/{}/loop-file` | 15 | 4 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |
| `POST /api/projects/{}/scheduled-tasks/{}/run` | 41 | 16 | device, foreign origin, hub, no origin, none, owner, revoked, wrong cookie | 0 | 0 |

`Differences` counts answers that differ and are not accepted, `Accepted` the deliberate ones below.

## Time

- Times of a schedule fire once across both changes to summer time, in several zones, after a sleep of the computer and after a start that came late.
- A wait wakes its chat once, also when the server was killed while waking it or OpenCode was away.
- A run stops, resumes, parks and waits for an answer across a restart.
- A webhook with a bad signature starts nothing. The same delivery twice starts one run.
- A one-time run whose chat cannot take it is kept and tried again.

## Two computers

Agents a run starts on another computer are compared in 8 scenes of `machines/agents.ts`, run with `parity/daily.sh machines`. An old and a new server work together in both directions, and two new ones behave as two old ones.

## Deliberate differences

`cases/workflows.accepted.tsv` holds them: a broken JSON body from somebody who is not signed in gets 401, where the old server read the body first and said 400.

These are not in the scenes:

- A due schedule starts at once. The old server added up to two seconds of chance.
- After a sleep or a clock that jumped, a due run starts at once instead of at the next look.
- The event stream of a caller closes when its sign-in expires.
- Several servers may work on one profile. Each slot of a schedule still runs once, and their files `leader.id`, `server.json` and `turns/` are hidden from the comparison.
- A machine that does not answer is asked again after 10 seconds, and it may hold at most two of the four lanes of runs.

## Missing

- Pull request watches of triggers the old server had in `workflow-pull-watches.json` are not read. They begin anew from the saved triggers.
- Timers a build of this branch before the port left in `local-timer-journal-v1.json` are not read.
- Schedules are not synchronised with an account.

## Not compared

- A chat ID with an encoded slash in the address of `watch`.
- The thirty minute limit of a run that races its own end.
- A folder that answers later than three seconds.
- An old server that reads the files this one wrote.
- The length of a turn in the scene where an alarm wakes a chat.
- Real GitHub, GitLab, Linear, Sentry and Stripe. Their requests are signed by the scenes.

## Faults

`mutants.tsv` holds 6 deliberate faults of this group. Built into one server they all show, each in a scene made for it.
