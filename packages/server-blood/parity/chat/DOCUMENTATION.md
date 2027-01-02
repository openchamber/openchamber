# Scenes over time

`play.ts` plays one scene on one server and writes down its answers, events, files and requests to OpenCode. `run.ts` compares two such records. `opencode.ts` stands in for OpenCode, `read.ts` checks what is read from JSON. Every scene gets a new server with a new profile, so scenes do not see each other and can stop it in the middle.

## Commands

`chat.sh` in the folder above starts these with the right environment. `--group knowledge` plays the scenes of that folder; without it the session scenes are played.

- `bun chat/run.ts twice <old checkout>` plays the old server against itself. What differs is noise.
- `bun chat/run.ts record <old checkout> <cases.jsonl>` writes what the old server did.
- `bun chat/run.ts check <old checkout> <cases.jsonl> <server binary>` compares a server with that.

Options: `--only <regexp>`, `--jobs <n>`, `--out <file with every difference>`, `--accepted <file>`, `--seen <file for what the checked server did>`, `--from <file written by --seen>` to compare again without playing, `--report <file.md>` for a row per address. `PARITY_KEEP` keeps the folder of a scene. With `PARITY_MOVED` the old server works until the first restart and the new one goes on with what it left; `PARITY_MOVED=back` is the way back.

## What the fields of a scene mean

- `keep` names values of an answer for later steps, which write them as `{{name}}`. The path looks like `session.items.0.id`. A body value of `"{{now}}"` becomes the current time as a number.
- `later` does not wait for the answer. A later `{ answer: name }` step collects it.
- `till` asks again until the answer, as text, matches, because what it shows comes a moment after another request.
- `runs: 'quiet'` waits until every workflow run is over or waits for an agent, a person or its turn to report. `say` is what their files say once the step is over.
- `apart` is for things that go on side by side: the events of waits are compared chat by chat.
- `patience` is how long to wait for an answer, in milliseconds. `aside` requests only prepare the scene; another group compares them.
- `until` waits for a write to OpenCode or an event, as a regular expression over `METHOD path body` or the event. With `for` the scene goes on once all of it is true, so a busy machine only makes the wait longer, up to `within`.
- `pass` moves the clock of the server and OpenCode at once. Timers keep their real pace. A `clock` step sets the wall clock of the server, as after sleep.
- `load` sends everything at once, `meanwhile` is asked one by one before the first of it ends. `threads` is the most threads the Blood server may have then.
- `clock` on the scene sets the wall clock it begins at, and `true` keeps the clock of this computer until `pass` moves it. Whole minutes are then compared exactly, files of projects are compared too, and no name of the internet resolves.
- `tables` is a pattern over the tables of `openchamber.sqlite` the scene is about. `world` holds the answers of public services, and what the server asks there is compared.
- `early` also compares what runs wrote before the scene began.

## Why the player works this way

- A server keeps its port over a restart, because a port the system hands out could go to another scene meanwhile.
- Everything a scene starts lives in its own process namespace and dies with it, also when the run is killed. `bwrap` and the first process in there pass no signals on, so the server is found under them.
- Both servers start OpenCode themselves. What they start is a door to the stand-in, which outlives it as saved chats do.
- Both servers rewrite the profile of a new start, so a scene begins after that. What a start does in the background belongs to the start.
- Files written in a row get growing times, so what a server sorts by time has one order.
- A file that is being written has its lock beside it, and the player looks when the writer is done. What a workflow has written the moment after a request is chance, so it counts once its runs are quiet. A run that goes on after a restart first repeats what its finished agents said.
- The old server needs a moment to put a chat in work, so the turns of a scene are never shorter than that.
- The server takes its interface only from beside `libexec`, and a stub page is enough. Everything beside the program is copied into memory, so keep the program in a folder of its own.

## How OpenCode is stood in for

- `opencode.ts` keeps chats, messages and turns in memory and tells every change on its event stream. A turn ends only when the scene says so, and IDs are counted, so two runs of one scene are the same.
- A message named by the caller keeps its name, because a server looks for it in the chat. It takes a counted ID too, or one server would shift the numbers of the other. The same goes for chats a server names itself.
- The next `times` requests that match an `answer` get it, and `hang` keeps them waiting instead. An `automation` with the change `null` is deleted. A shell missing from `jobs` is gone.
- The client of OpenCode takes only an empty answer for commands and skills. Real OpenCode lists the folders it holds as a bare array.
- The old server drops an event feed that says nothing for 20 seconds, so the stand-in sends a heartbeat every 10.

## The clock of a scene

- The server and its stand-in for OpenCode share the clock of `timeline.ts`. It is a file both have mapped, so it is written in place.
- A whole minute was chosen by a schedule and has to be the same on both servers. Any other moment is when something happened. What is a few seconds ahead is not over yet.
- Between two stretches of the clock the exact distance hangs on how long the steps took.
- Retries come after 30 seconds, so a minute ends 45 seconds past the whole one.

## Load

Blood runs a fixed number of tasks, and one more used to start never, without a word. The scenes in `load/` start many agents, windows, terminals and model calls at once, and nothing may be lost or refused, as in the old server. OpenCode answers the slow ones after `delay`, and `meanwhile` is what a person does during that, one click after another.

## What does not count, and why

- Random names, passwords, process numbers and times are replaced by names in the order they appear. Elapsed time is right to the minute. IDs handed out to several requests at once are chance.
- `turns/`, `leader.id` and `server.json` are how Blood servers on one profile take turns. The old server has none.
- A chat without a project lives in the folder of the day it began. This day counts, or the one before when midnight came meanwhile.
- The page for a broken body quotes the parser and the source of Express, which only the old server has.
- Newer versions of Git add advice, and how much SQLite keeps in its log depends on when it last folded it in.
- The number of the server process hangs on how many processes its start took.
- How long the model took to sort a message is measured, and a quick answer takes 0 ms. Without an answer of the model the time has to be 0.
- The stand keeps one fixed day, but the Go part of the Blood server reads the real clock past it, for example for notes and plans. So a time counts as now when it is within a day of the day of the stand, or within ten minutes of the real time.
- Heartbeats come whenever they like, and frames carry a clock and IDs of their own. Which fields a save changed is a set.
- News of a workflow run is paced by a timer, so of a run that goes on only the fact counts. Background writers announce themselves when they are done, so their order against the turn is chance. The order of a queue against the events of OpenCode is chance too, the order of its own changes is not.
- The new server names its prompts, its queued messages and the chats of squad workers itself, so that a repeated request or a crash cannot send one twice. An ID the scene gave has to arrive.
- After a restart the old server takes the chat of an agent for a person's and writes down how long its turn took.
- Both servers say once after a start that the statuses are ready. On a busy machine that comes after the stream opens.
- "Read it again" may come more than once for a change. One has to come after the last change.
- Blood says that a chat is at work with the start of the turn, the old server after the marks of that start.
- The Git group compares events of source control.
- How often the relay is asked the same again depends on how long the scene took.

For leads also:

- A server that keeps one more internal name shifts the number of every later one, so within a line or an answer the numbers start anew. The revision of a squad only counts internal writes.
- Whether a look at the method began when the switch answers is a race. The overview after it tells.
- Both servers call a chat idle two seconds after its turn and check on a silent agent at the same moment, so that event is left out.
- When a background pass writes a row against the answer before it is chance. What the tables end with is not. Alerts on their way, how one stretch of work was cut into rows and how much of a lead's time is already saved are races as well; the overview shows all of it.
- In `leads-no-lead`, `leads-squad-messages`, `leads-squad-early-plan`, `leads-work-send-result` and `leads-job-at-work` two agents start side by side, or a recap and an ended command race the next answer. What is said counts, its order does not.

## Why single scenes look as they do

### `scenes/actions.ts`

- `actions-server`, `actions-redirect`, `actions-self-signed`, `actions-still-building`, `actions-chat-archived`, `actions-chat-deleted` and `actions-finish` use ports under 32768 because Linux gives higher ports to outgoing connections and a busy machine can take one now and then; the address in `openUrl` is the line the dev server prints, and the served page is this folder.
- `actions-still-building`: a page that is not there yet is waited for, two minutes at most.
- `actions-turn-stopped-own` and `actions-turn-stopped-other`: a stopped turn waits no more, and its run goes on.
- `actions-turn-stopped-early`: the turn stops while the project's own environment command still runs, before there is anything to wait for.
- `actions-of-the-user`: the user's own run stays theirs.

### `scenes/agent.ts`

- `agent-tool-squad-worker`: a worker of a squad talks to its squad only, and it reads its machine with the tools it has.
- `agent-tool-own-chat`: the calling chat stands in for an address that was left out.

### `scenes/classifier.ts`

- `permissions-new-chat-ask`, `permissions-new-chat-safety`, `permissions-new-chat-auto` and `permissions-new-chat-strange`: a new chat starts in the mode of the settings, a child follows its parent, and a fork takes the mode of its source.
- `permissions-kept-in-the-settings`: modes an older version kept in the settings move to a chat when it works.
- `permissions-kept-switch-guarded`, `permissions-kept-switch-plain` and `permissions-kept-switch-damaged`: an older switch means the safety net, a damaged file of it counts as off, and changing something else of the chat must not change its mode.

### `scenes/events.ts`

- `events-unlisted-folder`: a chat may live in a folder nobody added as a project, and nobody has opened it either.

### `scenes/queue.ts`

- `queue-sends-everything-it-holds`: a recap is written a second after each turn, in the middle of the next message, and other scenes cover it.
- `queue-chat-moves-while-sending` and `queue-chat-moves-and-send-fails`: the prompt waits for two seconds and meanwhile the chat moves, so its next message goes to the new folder.

### `scenes/sessions.ts`

- `sessions-heads`: a client may ask only for the head of any address it can read.
- `review-holds-the-queue`: the recap is turned off because it is written while the review begins.

### `scenes/stores.ts`

- `goals-run-and-stop` and `goals-run-elsewhere`: the goal runs on its own after every turn until somebody stops it, and no model checks the answer here.

### `scenes/trees.ts`

- `hub-turned-off-by-the-owner`: the owner of this computer closed it to agents of the other one.
- `hub-child-waits-for-a-lost-command` and `hub-child-waits-for-nothing`: the child said it waits, what it waits for is gone without a word, and it is asked about that once.
- `hub-child-waits-for-*` and `hub-loses-a-chat*` do not look at the files right after a turn: both servers write `dispatch-outbox.json` half a second after its end, so on a busy machine that look comes before or after the write by chance. The next step sees the file.
- `hub-loses-a-chat` and `hub-loses-a-chat-it-asked-once`: the user of this computer takes the chat over, and the other computer hears of it whether it follows the chat or not.

### `scenes/workflows/guests.ts`

- `wait-ext-starts` and the other `wait-ext-*` scenes: the extension service answers from what `answers.json` tells it and writes down each request it is asked in `diary.txt`. Row n of a check is for the build 7 + n, because which waits are checked together hangs on how quickly they started.
- `wait-ext-fires`, `wait-ext-withdrawn` and `wait-ext-switched-off` skip the files of the waits: how far they are the moment an answer arrives is chance, and the events and the list after them tell how it went.

### `scenes/workflows/limits.ts`

- `limit-one-at-a-time`: the next report waits until the outcome of the last one is known, or for 20 seconds.

### `scenes/workflows/runs.ts`

- `run-hook-github` and the other public-service hook scenes use the scene clock because the stand-in's certificates are dated today, and the `run-*` scenes ignore `source-control.activity` because activity of a folder belongs to the group of Git.
- Every scene with a webhook has the relay of the stand world, `relay.example.com`, and the real clock. With the fixed clock the old server refuses the certificate of the stand, which is dated today, and only says "fetch failed".
- The number of a server process is not compared, only whether there is one: Blood runs under a supervisor that restarts it after a crash, so its number differs. The `threads` step counts the server, not its supervisor.
- `run-by-the-clock`, `run-clock-and-a-changed-file`, `run-hook-github` and other `run-*` scenes that call `allow` send the saved fingerprint because the panel turns a file on in the version it showed.
- `run-hook-gitlab`, `run-hook-sentry`, `run-hook-stripe`, `run-hook-standard`, `run-hook-linear` and `run-hook-generic`: each service scene sends its event signed as that service signs it, with a wrong key, without a signature, and with an old time.
- `run-hook-*`: the relay is asked when the switch goes on, and what it said shows a moment later, so the address is read with `till`.
- `run-hook-relay`: the letters carry events as the relay seals them for the key of this computer.
- `run-schema-third-try`: an answer may miss its shape twice, and a third miss fails the agent.
- `run-asks-without-a-chat`: no chat hears this run, so its question goes to the person as a notification.
- `run-hook-reply`: a comment on GitHub starts a run and the run answers there, and its own comment does not start it again.
- `run-hook-relay`: this scene covers what services left on the relay while this computer slept, and the address GitHub gets.
- `run-hook-registered`: GitHub learns the address, learns the new one after a rotation, and gets a new hook when the old one is gone there.
- `run-pull-request`: a pull request that changes starts the workflow.
- `run-pull-request-changed-while-stopped` and `run-pull-request-answered-before-a-restart`: what happened while the server was away starts the workflow once, and what it already answered does not start it again.

### `scenes/workflows/schedules.ts`

- All `schedule-*` scenes ignore `source-control.activity` because activity of a folder belongs to the group of Git.
- `schedule-spring-gap`: Kyiv skips 03:00 to 04:00 on this night.
- `schedule-autumn-fold`: 03:30 comes twice in Kyiv on this night.
- `schedule-start-with-old-projects`: these are projects as an early version saved them, with a random ID, a folder that is gone and one folder twice.
- `schedule-computer-slept`: this covers half an hour of sleep, and the timer finds out within a minute.
- `schedule-once-and-chat-archived`: the chat is in the archive when the only run is due, so the run is kept and tried again.

### `scenes/workflows/waits.ts`

- `wait-timer-killed-while-waking`, `wait-timer-and-opencode-away`, `wait-timer-of-a-lost-chat`, `wait-timer-of-an-archived-chat`, `wait-alarm-at-a-time`, `wait-alarm-on-a-chat`, `wait-script-wakes`, `wait-script-throws`, `wait-script-fails`, `wait-script-runs-out` and `wait-script-deleted` stop the clock a few seconds short and make another wait count again, because a clock jump leaves the old server's own timer as it was and the last seconds pass for real.
