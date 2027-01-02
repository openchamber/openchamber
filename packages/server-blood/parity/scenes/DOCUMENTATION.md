# The player of scenes

`../scenes.ts` plays the files of this folder, `../scene-json.ts` checks what it reads from outside.

    bun scenes.ts <scenes file> <old|blood> <out.json> <state.json ...>
    bun scenes.ts <scenes file,...> <record|replay> <cases.jsonl> <state.json ...>    the daily check

A scene is a small world: what OpenCode and the providers answer, which files exist and which requests are sent. Random requests hardly ever meet a login, a provider and its answer at once. The requests go to two old servers as well: what those two disagree about is noise. The stand has to run with `--world`.

## Fields that are not obvious

- `take` keeps values of an answer for later steps as `{{name}}`. They are compared as `<name>`, those after `=` as they are.
- `events` go out from OpenCode before the request, and `settle` is how long the server may work afterwards.
- `while` asks an address until its answer no longer holds the text: how long work takes is no difference.
- `together` holds requests sent at once. They are one step, compared in the order given.
- `loose` is for a read that fails halfway: how many of the requests beside it still go out is a race. A write never is. A GraphQL question is a POST that changes nothing.
- `whole` keeps what was asked before a step that changes the answers of the service.
- `mine` names the sessions of the scene, `skip` and `hush` what neighbours and earlier scenes still do meanwhile.

## What is masked, and why

- Times of a recording move with the clock. Both sides name them by seconds from now, the moment itself and seconds from midnight, and one of them has to match. Older recordings marked a date twice.
- `asked` and `core` are sorted, because requests that run at once arrive in any order. They are sorted again after the times are masked, since the times were part of the text.
- The order of keys is compared only in the maps the interface draws in their own order, `windows` and `models`.
- How often a server asks the sign-in broker is chance, and so are `state`, `claimSecret` and `code_verifier`.
- Blood's client sends a GET once more when the line is cut, so in scenes with `drop` a repeated GET counts once. Blood also reads logins again after an answer to see whose it is, so only the first read counts.
- The names of the old HTTP library and of the computer are left out for speech services and raw downloads.
- Error pages of Express hold lines of its source, so only the title is compared. Sound is compared by length and hash.
- Phones in a push may come in any order. A notice of a plugin without a tag gets a random one.
- Empty locks below `turns/` and locks that vanish while they are read belong to the servers, not to the scene. A lock with content counts.

## The daily check

- `PARITY_PART=1/3` is the second of three shares. Neighbours stay in one share, because a scene may see what the one before it left.
- A scene is known by its name, so new ones may stand before it.
- `SCENE` is a pattern for `file/number name`. Recording with it keeps all other lines. A scene played without the ones before it may differ for that reason alone.
- `shaky` lists the places where the two old servers disagreed while recording.

## Limits and notices

### usage.ts

- `usage.ts` covers spending history: what OpenCode counts, what the server keeps, and what it answers.
- In the sync scenes such as `first sync` a good sync answers from memory for a minute.
- In the event scenes a change reported by OpenCode makes the next sync due three seconds later.
- In the refused sync scenes a refused sync leaves nothing in memory.
- In `usage.ts` notices about the same events ask OpenCode too and have their own scenes.
- In the `sync of a session that moved` scenes the `talk` fixture has a page that points at the next one, a model without a name, and a compaction only the log knows.
- In the event scenes such as `a known chat spent`, after a full sync OpenCode reports one chat and only its project is read again.
- In `a chat moved during the count`, OpenCode moves the chat while its spending is being counted for the old project.

### providers.ts

- `providers.ts` covers every provider with its good answers, each answer broken in every field, and every refusal.
- In the provider scenes cooldowns and kept readings belong to one login, so every scene signs in with its own.
- Between runs another run must not meet the readings of the last one.
- The daily check repeats its requests to a new server.
- `providers.ts` covers the kinds of value a provider could really send.
- JavaScript makes odd dates and names of the rest.
- Every answer in `broken()` differs in one field: gone, or something else in its place.
- Each provider scene asks twice, so the second answer shows what the first one left behind.
- The daily check takes the good answer of every provider, each kind of refusal somewhere, and a broken field here and there.

### extusage.ts

- `extusage.ts` covers the usage that extensions report: the list, the reads, what their service is asked, and what windows hear of it.
- The extension service answers from its table and keeps what it was asked beside itself.

### notices.ts

- `notices.ts` covers notices about the agent's turns: what an open window hears, what goes to browsers and phones, and what is kept about it.
- Every scene of `notices.ts` has its own sessions, because the servers remember them.
- In the ready, error, question, and permission scenes recaps and work signs ask OpenCode too, and they are off unless a scene is about them.
- In every `notices.ts` scene the old server holds on to the last preferences when their file is gone, so every scene writes its own.
- In every `notices.ts` scene nobody is at the screen, because the memory of the last scene would say otherwise.
- In the `... is open, ...` scenes the name says who is at a screen, and which one.
- In the `the browser service says ...`, `the relay says ...`, and `the relay refuses a registration with ...` scenes the answers show what the push services say.
- In `the relay is silent` a service that says nothing holds up no other notice.
- In the `the answer: ..., told ...` and `waiting, but the chat was read` scenes the scenes cover work that looks done and an agent that waits, and the classifier the user chose says which.
- In the `account: ...` scenes phones of the server's OpenChamber account need a stand with `--env=OPENCHAMBER_ACCOUNT_API_URL=https://api.openchamber.dev`.
- In the `account: ...` scenes staying signed in belongs to the account, not to its phones.
- In the `goal, ...` scenes a goal that ends by itself has its tick three seconds after the turn.
- In the `goal, ...` and `review, ...` scenes what goals and reviews ask OpenCode is theirs, and here only the notice counts.
- In the `review, ...` scenes a review runs between two chats, and each ending is its own notice.
- In the plugin notice scenes the scenes cover what plugins send.
- In the `... by ...` call scenes every address is called by everyone who may call it, with bodies good and odd.
- In `own status for another machine` what another machine is told of this one also covers the questions of other folders and of workflows.
- In `browsers of private addresses` push.example.com leads to this machine too, so these scenes only add addresses that say so themselves.
- In `a second project, events without a folder` OpenCode names no folder when a turn ends, so the chat has to be asked.
- In `goal, over its budget, a phone is open` and `goal, over its budget, a window is open` a phone that is open hears of a goal too, and a window on the computer silences the browsers.
- In the `direct, ...` scenes straight to Apple is for a stand with `--env=OPENCHAMBER_PUSH_RELAY_DISABLED=true`.
- In the shared pages scenes answers to pages shared by link are for a stand with `--seed=scenes/notices.ts`.
- In the shared pages scenes the servers read these files only when they start and ask the relay once a minute.
- In the shared pages scenes the pages went through three relays, each with an answer of its own.
- In `the first browser names the public address` and `a device loses its access` the address of the first browser stays in memory, so these scenes come last.
- The `often` pattern in `notices.ts` is for the daily check, which takes what people meet most.
- In the daily check each scene waits for the server about a second.
- The `quiet again` scene lets the servers finish what these chats still cause before other scenes look.
