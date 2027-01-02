# One server, one day

The groups are compared apart, each on its own stand. Here everything runs at once on one profile, with the real
npm package, the real OpenCode and two computers, and things break meanwhile. Results: `../reports/one-server.md`.

`enter.sh <name> command` runs a command in a network that holds only this stand. Nothing reaches the internet: npm asks
a registry of the stand, the relay and the model are the stand's too. All data is under `~/one-server/<name>`.

| Script | What it does |
| --- | --- |
| `up.sh <name>` | a new empty stand as the service `one-server-<name>` (`world.ts`: model, npm, relay, Git with LFS, site, door to the second computer) |
| `seed.ts <repository>` | installs 2.12.1 with npm and fills a profile |
| `update.ts [version]` | `openchamber update` with a turn running and a message waiting; with a version, npm installs that one |
| `day.ts <minutes> [--common]` | the day: chats, subagents, leads, workflows, queue, terminals, Git, files, speech, extension, phone, second computer, windows |
| `faults.ts <gap> [name ...]` | the faults one after another beside `day.ts` |
| `audit.ts` | every piece of work asked for was done once |
| `stop.ts` | `openchamber stop` in the middle of work leaves no process |

The model obeys a program inside the prompt. Each piece of work writes its own word into `ledger.txt`, so a second line is
work done twice and a missing one is work lost. Streamed pieces carry the time they were sent, which gives the delay of
events. `metrics.jsonl` gets a row a minute. `~/one-server/reg` must hold the packuments and archives of the published version and the
one under test.
