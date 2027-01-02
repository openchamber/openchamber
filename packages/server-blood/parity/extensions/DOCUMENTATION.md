# Scenes of extensions

`run.ts` plays the scenes against every server of a stand and compares answers, files, what OpenCode was asked and what was asked of the outside world:

    bun extensions/run.ts <state.json> <old|server name> <out.json> [--only <regexp>] [--record <cases.jsonl>] [--replay <cases.jsonl>]

With `old` it compares the old server with its second copy and must find nothing. `--record` with `--only` leaves the answers of the other scenes as they were. `daily.sh extensions` starts the stand for it.

- `scenes.ts` has the form of a scene and the list of all of them. The other files hold them by topic.
- `fixtures.ts` makes the extensions and the programs of their services.
- `world.ts` stands in for everything outside: sign-in, an API, downloads, a Git server over HTTPS and a real `sshd` of this machine that gives only the repositories of the scene.
- `read.ts` reads recorded answers and the state of a stand, and refuses what has another form.
- `report.ts <result.json> <report.md> [answers.jsonl]` writes `reports/extensions.md`, one row per address.
- `idle.ts <state.json of a stand with --world> [seconds]` measures what extensions cost a server at rest, and how long one extension waits beside big answers of another.
- `manifest-cases.ts <built old checkout>` writes the cases of `domains/ocmanifest` from the parser of the old server: examples of the SDK and of its tests, broken and borderline JSON, and a change at every path of a few rich manifests. A text that is also named as a base is written once. The `manifest-*.ts` files hold its parts.

## Fields of a scene

- `remote` commits to a local Git repository before the request. `write` changes files on disk, then `events` come from OpenCode.
- `say` is what a socket sends, `listen` how long its answers are collected.
- `hear` names the events a window listens to on `/api/openchamber/events`. A step with `heard` compares those that came since the last such step.
- `left` names folders whose temporary files are listed after the step.
- `crowd` holds requests of other people open while the step is asked. Nobody reads their answers.
- `exact` compares the number of package changes as it is.
- `ownOnly` leaves out what other parts of the server ask OpenCode after an event.

## Why some scenes are as they are

- Every key, token and address in the fixtures is invented. In a list of files `hours` is how long ago a file and its folder were written.
- The diary service writes down what reaches it, so work nobody asked for over HTTP can be compared too.
- `services that always run` takes more than 15 seconds: both servers look that often whether a service still runs, and the diary gets its second start.
- `long answers leave room for others` has more waiting requests than the server has places for work. In `many open panels leave room for others` a still picture keeps the service as long as it likes.
- `update checks clear what a killed one left` names process 4194303, which does not run, and process 1, which does.
- `a panel speaks with its service` starts by removing the sockets and the still picture other scenes leave.
- Scenes of Git over SSH put a wrapper first in the path. It writes down how Git called it and goes to the `sshd` of this run.

## What is left out of the comparison

- Files of the running process, the inside of Git checkouts and the secret key of the plugin fixture.
- `data/skills-github-meta.json` and `data/opencode-trust.open`: the old server keeps both in memory. Files in `data/turns` are empty locks for two servers on one profile, which the old server did not have.
- Times near now, UUIDs, grants, sign-in secrets, free ports, the modification time of a fixture file and the time in the name of a screenshot.
- The number of a package change, because each server sees the files of a fixture at its own moment.
- The script for the scroll bar, which comes from another build of the SDK, and the folder in a stack trace of the old server.
- The order of the fields in `data/settings.json`: a server adds the picture of the computer a moment after its start.
- Lists of models and providers asked from OpenCode, which both servers warm up in the background.
- Whole seconds left of a minute in `Retry-After`.
- Texts over 100,000 characters are compared as they are, apart from the address of the server.

The player sets the usual mask 022 itself, so files it writes have the recorded modes no matter which shell or service starts it.

## Waits

A busy machine needs longer to start a service than any planned pause. A replay therefore waits up to 20 seconds for what was recorded: the end of `starting`, the lines of a diary, the first picture of a socket and the number of its answers. What is compared stays the same. The log names every such wait.

Before a scene its files are put back, and both servers tell their windows of changed settings one to two seconds later. A scene with `hear` waits for that news and starts with an empty list, otherwise it lands in one of the first steps by chance.

The stand has a network of its own and runs as root there. `sshd` started by root wants a system set up for it, so it gets the user from outside.
