# Parity scenes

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
