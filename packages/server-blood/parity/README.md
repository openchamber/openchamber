# Parity with the old server

Two checks answer one question: does an address of the Blood server do what the same address of `packages/web` did?

- **Search** lives as long as the old server does. [tear](https://github.com/anomalyco/tear) sends any requests in any order to the old server, a second copy of it and a Blood binary, and shrinks each difference to the shortest sequence. What the two old copies disagree about is noise.
- **Daily check** needs only Blood. It plays recorded requests to the whole server in memory and compares with the recorded old answers. No socket, no second process. The `quota` group is the exception, see below.

## Daily check

```sh
packages/server-blood/parity/daily.sh settings
```

It fails on a difference that is not in `cases/settings.accepted.tsv`, on an accepted one that is gone and on a run without requests. `daily.sh --accept settings` rewrites the list. Every line of it is a place where Blood is not the old server, so accept only what somebody decided or what is waiting for its fix.

The test is `server/parity_tests.blood`. It calls `launch()`, the same start as `main()`, and replaces one service: `Front` in `server/front.blood` hands over requests where a socket would. Admission, routes, workers and files are the real ones. `/api/openchamber/settings/config-view` and `catalog/*` need OpenCode, so only the search compares them.

`daily.sh files` needs `bwrap`: names, links and modes on disk are compared as well, so the server runs where `/p` is a folder of its own. Sockets, folder watching and open event streams are compared only by `files/run.ts`.

## Signin daily check

`daily.sh signin` plays `cases/signin.jsonl`: every signin address for each role of `fixtures.ts` with the plain frame, plus the `host ...` and `origin ...` frames on `/health`, `/auth/session`, `/api/version` and `/api/client-auth/clients` for `none` and `owner`. The refusing-only addresses (`shutdown`, `reset`, `update-install`, `tunnel/start`) are recorded only for roles that are refused; addresses that need OpenCode or a live machine measurement stay out. `record.ts` writes the request headers with the in-memory address `127.0.0.1:4321`, records the fixture bearer tokens, marks the login cookie and replaces clock and random values with the marks `parity_tests.blood` knows. The cases file carries its state files, old version, server id and password in its first line.

The daily player differs from the stand in known setup ways only: `/health` compares its stable fields because the in-memory run has no OpenCode stand-in and no socket peer; `/connect` uses the no-ip rate-limit bucket because the in-memory front has no peer; the old stand's version, server id, password, `OPENCHAMBER_SKIP_ONBOARDING` and login attempt limit come from the recorded header and environment.

## Usage, limits and notifications

What matters here is what the server asks providers, push services and OpenCode, so this group plays scenes against running servers. A scene sets the files of the profile, the answers of OpenCode and of the providers, sends requests and events, and compares the answers, the requests to the providers and to OpenCode, the files and what an open window hears.

```sh
PARITY_SERVER="$BLOOD" packages/server-blood/parity/daily.sh quota     # one Blood server against the recorded old answers, `speech` too
PARITY_RECORD="$OLD" packages/server-blood/parity/daily.sh quota       # records them again, old against old
cd packages/server-blood/parity
bun stand.ts out/quota.json "$OLD" --world blood="$BLOOD" &
bun scenes.ts scenes/providers.ts old out/calm.json out/quota.json     # old against old
bun scenes.ts scenes/providers.ts blood out/found.json out/quota.json  # SCENE=<pattern> plays some of them
```

`world.ts` starts the stand-in for every public service. Inside the stand all names lead to it, so nothing leaves the machine, and all keys are invented. `unseal.ts` opens web pushes, sealed phone notices and account notices with the test keys, so their text is compared too. The daily check plays about a fifth of the scenes; the search plays all of them.

Some things a server reads only when it starts. `--seed=scenes/<file>.ts` lets that file prepare each server's folder before the start: `scenes/pulls.ts` needs it for the repository, `SHARES=1` with `scenes/notices.ts` for the shared pages. Both wait for a poll of a minute, so the daily check leaves them out. `scenes/keys.ts` gives the stand its variables: `bun scenes/keys.ts folder` prints them as options of `stand.ts`, then play it with `KEYS=folder`.

What is not a difference here: the order of requests that start together, a repeated look at the same OpenCode list, seconds left that moved between two servers, and random ids. Requests and files of a neighbouring group are named in `skip` of a scene.

## Search

Linux with `bwrap`, Node 24, Bun, a built old checkout at `ee5b826bb2` and a Blood server binary with its `libexec` folder. A stand takes about 1 GiB of memory and holds three servers.

```sh
cd packages/server-blood/parity && bun install
OLD=~/openchamber-main BLOOD=$(bun run --silent --cwd ../../.. build:blood)
./stands.sh 3 "$OLD" blood="$BLOOD"
bun prepare.ts settings out/state-1.json out/catalog.json
bun hunt.ts settings out/catalog.json out/calm.json 300 b out/state-{1,2,3}.json       # old against old, must find nothing
bun hunt.ts settings out/catalog.json out/found.json 300 blood out/state-{1,2,3}.json
bun report.ts settings out/settings.md out/calm.json out/found.json out/state-{1,2,3}.json   # copy it to reports/
bun record.ts settings out/catalog.json out/state-1.json cases/settings.jsonl out/found.json
./stands.sh 0
```

`hunt.ts` exits with 1 when it found something and 2 when it compared nothing. `PARITY_CONTINUE=out/found.json` keeps the causes of an earlier run switched off, so a new build shows only what is new. The report has a line per address, the causes with their requests, the lines of the old handlers no request reached and what was not compared.

To replay one cause, run its requests from the report. The `tpbt1_` token replays it in tear while the catalog and the list of known causes in `out/<result>.run-0.json` stay the same:

```sh
PARITY=$PWD/out/found.json.run-0.json bunx tear test parity.tear.ts --replay <token>
```

## Files, terminal and preview

Here the order of requests matters and much of the answer is on disk or on a socket, so this group plays written scenes instead of a search. `files/scenes-*.ts` holds them, each on a fresh copy of the same folders, as the owner, a paired device, another machine or without signing in. `files/play.sh` starts the servers in a network namespace without a way out.

```sh
cd packages/server-blood/parity
files/play.sh "$OLD" a,b out/files-calm.json -- --record cases/files.jsonl   # old against old, must find nothing
files/play.sh "$OLD" a,blood out/files.json blood="$BLOOD"                   # --only "<regexp>" after -- picks scenes
bun files/table.ts out/files-calm.json out/files.json > reports/files.md
```

## Sessions, queue and drafts

This group is about what happens over time: a queue that waits for a turn, events, a restart in the middle. It has its own player in `chat/`:

```sh
parity/daily.sh sessions                          # recorded old answers against a new build, needs the old checkout for its OpenCode stand-in rules
parity/daily.sh knowledge                         # projects, notes, memory, shared pages and walkthroughs, in the same way
parity/daily.sh workflows                         # schedules, waits, workflow runs, triggers and webhooks, in the same way
parity/chat.sh twice --only '^queue-'             # old against old: what differs is noise
parity/chat.sh record --only '^queue-slow-send$'  # after you changed a scene
```

A scene in `chat/scenes/` starts chats in `chat/opencode.ts`, an OpenCode stand-in that keeps them in memory, then lists steps: requests, turns that begin and end, a restart, a second connection. `chat/play.ts` runs one scene in its own namespace and writes down answers, files, events, requests to OpenCode. `chat/run.ts` compares two such records. `--only`, `--jobs`, `--out` and `OLD`, `BLOOD` work with each command.

Scenes of `workflows` set the clock themselves (`clock`), so a day, a change to summer time or a sleep of the machine passes in seconds. `{ runs: 'quiet' }` waits until no run works, and `flows` compares the files of runs and triggers only at such a moment.

Events are compared in order. Two kinds are compared as sets, because their order against the turn is chance in the old server too: notes about a chat (`aside`) and writes of such notes (`marks`).

## Source control and trackers

`scenes/scm-*.ts` play GitHub, GitLab, Gitea, Forgejo, Gerrit, Linear and the services of extensions the same way as usage does. Each address of a service is broken in turn: no answer, a refusal, a limit, an odd body.

```sh
PARITY_SERVER="$BLOOD" parity/daily.sh scm                 # scenes/scm-daily.ts, the watches of scenes/scm-watch-daily.ts and the start of scenes/scm-start.ts
SCENE='^github: a merge' PARITY_SERVER="$BLOOD" parity/daily.sh scm
PARITY_RECORD="$OLD" parity/daily.sh scm                   # records them again, with SCENE only those that match
bun scenes.ts scenes/scm-github.ts blood out/github.json out/scm.json   # every broken answer, on a running stand
```

The daily check plays every ordinary scene and every twelfth broken answer. There is no list of accepted differences. The table of addresses is `reports/scm.md`.

## OpenCode: configuration, sign-ins, start and restart

Addresses that read and write the configuration of OpenCode are played as scenes: files before the first request, answers of OpenCode, requests. Compared are status, body, headers, files with their modes and links, and what OpenCode was asked.

```sh
parity/daily.sh opencode                                   # recorded old answers against a new build
PARITY_RECORD=<old checkout> parity/daily.sh opencode      # compares both servers and writes the answers again
./stands.sh 1 "$OLD" blood="$BLOOD" && bun opencode/run.ts out/state-1.json blood out/routes.json --only '^oauth'
bun opencode/life.ts "$OLD" "$BLOOD" out/life.json --only 'background service'
bun opencode/report.ts out/routes.json reports/opencode.md # one row per address
```

- `opencode/run.ts` plays the scenes of `opencode/*.ts` against running servers. Target `old` with a second old server on the stand shows what is noise. It also stands in for the outside world at `127.0.0.1:45871`: lists of models, a page a sign-in returns to, a classifier.
- `opencode/life.ts` starts both servers in a namespace without OpenCode, puts `opencode/program.mjs` there as the program and watches it: how it is found, with which arguments, environment and configuration it starts, what happens when it exits, hangs, is too old or is killed, the shared service, chats left over from OpenCode 1.
- There is no list of accepted differences. Scenes never ask a model or a public service.

## Extensions

Extensions are played as scenes too: what is installed, which permissions were given, then requests of the owner, a paired device, another computer and somebody who is not signed in. Compared are status, body, headers, files with their modes and links, what GitHub, npm and OpenCode were asked, and the words of a panel over its WebSocket.

```sh
parity/daily.sh extensions                                 # recorded old answers against a new build, 4 minutes
PARITY_ONLY='schedule|panel' parity/daily.sh extensions    # some scenes
PARITY_RECORD=<old checkout> parity/daily.sh extensions    # compares both servers and writes the answers again
bun extensions/report.ts <result.json> reports/extensions.md # one row per address; PARITY_OUT of daily.sh names the result
```

- `extensions/background.ts` holds the work nobody asks for: session events, services that always run, schedules, changed files, notification channels. The service of these scenes keeps a diary in its own folder, and the diary is compared.
- There is no list of accepted differences.

## Sign-in

Access depends on who asks and from where, so `signin` is compared as a full table, not only by search. All of it uses invented accounts from `fixtures.ts` and runs without a network (`unshare -rn`, then `ip link set lo up`).

```sh
export PARITY_GROUP=signin
./stands.sh 2 "$OLD" blood="$BLOOD"
bun prepare.ts signin out/state-1.json out/catalog-signin.json
bun matrix.ts signin out/catalog-signin.json blood out/state-1.json out/state-2.json    # b instead of blood: old against old
./stands.sh 1 "$OLD" blood="$BLOOD" && bun scenarios.ts out/state-1.json
./stands.sh 2 "$OLD" --open blood="$BLOOD"                                               # no password
bun matrix.ts signin-open out/catalog-signin.json blood out/state-1.json out/state-2.json
bun stand.ts out/door.json "$OLD" --tunnel blood="$BLOOD" & bun doors.ts out/door.json blood
```

- `matrix.ts` sends every address once per role and per host, origin and forwarded header.
- `scenarios.ts` plays fixed sequences: sign in, pair, revoke, reset, run into a rate limit.
- `doors.ts` opens what the other two cannot: the one-time link of a tunnel, and WebSocket upgrades.

Without a password the Blood server on a stand has no OpenCode: an already running one is taken only together with a password. So `signin-open` leaves out addresses that go on to OpenCode.

## An organization's policy and connected devices

```sh
PARITY_SERVER="$BLOOD" packages/server-blood/parity/daily.sh devices   # the built server against the recorded old answers
PARITY_RECORD="$OLD" packages/server-blood/parity/daily.sh devices     # records them again
bun devices/run.ts "$OLD" "$BLOOD" --only '^policy, relay'             # both servers side by side, some scenes
```

Every scene of `devices/` starts a server with the command a person types, in a network, a `/etc/openchamber` and a home of its own. It changes the policy file while the server runs, stops the server as a service manager does and starts it again over the same files. `192.168.77.5` is the address other computers use: a card that leads nowhere. `enterprise.ts` walks every policy past every address it governs, `device.ts` takes a device from its link to its end, `relay.ts` does the same with the tunnel of the real app and a relay of our own. Needs `bwrap`, `unshare` and a kernel with bridges. `cases/devices.accepted.tsv` holds the differences somebody decided about, as patterns with the reason. A pattern that finds nothing fails the run.

## Git

Git answers depend on a repository, so `git` is compared as scenes: a fresh repository, then steps against it. Every scene has its own repository and local remotes in the folder of each server. Nothing leaves the machine.

```sh
PARITY_FIXED_GIT=1 bun stand.ts out/state.json "$OLD" blood="$BLOOD" &
bun scenes/run.ts out/state.json a,b out/calm.json                          # old against old, must find nothing
bun scenes/run.ts out/state.json a,blood out/git.json                       # the written scenes
bun scenes/run.ts out/state.json a,blood out/broken.json --derived          # each address with missing and broken fields
bun scenes/run.ts out/state.json a,blood out/walk.json --walk 200 --seed 1  # random sequences, shrunk on a difference
bun scenes/record.ts out/state.json cases/git.jsonl                         # expectations of the daily check, a stand without Blood
```

After another recording with another Git, put its version and the scenes that differ under a second Git into `cases/git.version.txt`.

`--only <regex>` picks scenes. After each step the runner compares the answer, the refs, index, settings and files of the repository and its remotes, the state files and the events. `PARITY_FIXED_GIT` gives every commit the same date, so hashes are equal on both sides.

`daily.sh git` plays the recorded scenes in up to eight processes at once, each with its own folders. A scene is judged by what it changed in the state files itself. What needs an HTTP remote, a paired key or the event stream is not recorded, only the live run compares it.

## How it works

| File | Owns |
|---|---|
| `groups/` | Addresses of a group, its parameters, state files and old source |
| `stand.ts`, `stub.ts`, `old-hook.mjs` | Servers that start once, each with its own folders at the same paths, one OpenCode stand-in, coverage and zod schemas of the old server |
| `harvest.ts`, `values.ts`, `prepare.ts` | Request values: literals beside a key in the old source and its tests, zod schemas, boundaries, broken types |
| `model.ts`, `parity.tear.ts` | What a request is, and the tear model |
| `compare.ts` | Status, body, headers, files, requests to OpenCode, and the name of a difference |
| `scenes.ts`, `scenes/`, `world.ts`, `world.mjs`, `unseal.ts` | The scenes of `quota` and `speech`, the stand-in for public services and the keys that open its pushes |
| `matrix.ts`, `scenarios.ts`, `doors.ts` | The table, the sequences and the tunnel and socket doors of `signin` |
| `scenes/` | The Git scenes, their repositories, the HTTP remote, the runner and the recorder |
| `hunt.ts` | The loop: find, shrink, collect other symptoms of the same cause, switch it off, go on |
| `cover.mjs`, `report.ts` | Coverage of the old handlers and the table |
| `record.ts`, `accept.ts`, `cases/` | Data of the daily check |
| `reports/` | The last table of each group. The place to see what is open and what was not compared |
| `mutants.tsv`, `mutate.ts` | Deliberate faults that both checks must find |

After a known difference the other servers get the old server's state files, otherwise every later answer would repeat it. A symptom is named by place and type, not by value: two faults in one field with the same types look like one until the first is fixed.

## Add a group

1. Write `groups/<name>.ts` and add it to `groups` in `model.ts`. State files must be complete: everything the group writes and reads.
2. Run old against old until it finds nothing. A difference there is a clock, a random value or background work: teach `calm` or `quietFiles` in `compare.ts`, with a reason.
3. Search, report, record. Add a test for the group beside `parity settings`.
4. Add a few faults to `mutants.tsv`, apply them with `mutate.ts` to a copy of `packages/server-blood` and see both checks find each one.

Shared web behaviour lives in `server/web_answer.blood`, not in the group. A group joins `web_json()` there after its handlers have been compared, so it gets the same body rules. `web_private()` decides which paths keep `Cache-Control: no-store`, and 415 checks go through `web_json_request`. Error pages are compared only as pages, not by their text. A setting the old server saves but this server keeps inactive belongs in `cases/<group>.accepted.tsv`, not quieted.

Recorded requests are public. They come from the old source and invented values. Never record from a real profile.

`desktop-host.ts` starts both servers the way the desktop app does, with a stand-in app behind them, and compares update check, install, restart and the SSH port of a linked machine. The command is at the top of the file. The unpacked package must lie in a folder only you can write to.
