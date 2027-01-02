# Stand of other machines, relay and isolated spaces

Two computers, a relay, a fake Docker and the programs a server starts, all on this computer and without the internet. `run.ts` plays the scenes for pairs of servers such as `old-blood` (hub, then the other machine) and compares every step with the old pair, or with `cases/machines.jsonl` when it is given `--replay`. `../reports/machines.md` has one row per address.

`fields.ts` reads JSON and checks its shape, so scenes need no type assertions.

## Why the stand does what it does

### run.ts

- Moves need a real OpenCode on both computers, so they are played apart.
- Agents of a workflow need chats that answer when the scene says so.
- A preview on a domain takes one fixed port of the computer, so those pairs follow each other.
- Agents of a lead also follow each other, because a server starts the stand-in itself and may be started again.
- A difference is accepted by its whole line; one that is gone has to leave the list too.

### world.ts

- The second computer is the same in every pair, so its name and keys say nothing.
- The door reads one request per connection and bytes as they come, so nothing here can hold an answer back.
- A change of mode also cuts what is open, as a lost connection does.
- The relay pairs each client with a connection of its one host, and sees only sealed bytes.
- One repository over HTTP serves clones; plain files are enough for Git.
- A run that only starts others never opens a server, so nothing else removes its folder.
- A stopped run ends the same way, so its folder goes too.
- An OpenCode the server started outlives a killed server.
- An empty plugin list means that OpenCode is still starting, and a status would wait for it.
- A real OpenCode that this server starts itself has no provider, so nothing it gets is sent anywhere.
- A stand-in the server starts as its own OpenCode gives agents their key.
- With PARITY_KEEP set, stopAll copies the logs and files of a run that went wrong.

### play.ts

- How a request travels is not behaviour: lengths and connection reuse belong to the HTTP client.
- The same random value gets the same name everywhere in the scene, so a mixed up id still shows.
- How loaded the test computer is says nothing about a server.
- A recorded answer is compared on other computers too.
- How much of its window a model used is known only once its list was read, which takes a moment after a restart.
- Either end of the same cut stream may be noticed first, also by the old server on its own.
- The stand-in counts through all scenes of a run.
- How long an agent took and when its server started are normalized in the recorded answer.
- Where express failed is a list of its own files.
- A cut stream is noticed first as its end or as the end of its command.
- When a machine's picture is first known is a matter of time.
- same records a value of this pair alone, such as the address of a server the scene started.

### scenes.ts

- A repository on both computers has its origin on a file server of this stand.
- The status scene runs first, because the old server goes on naming a removed machine in its list of chats.
- This computer's own list of projects changes the rows of every machine, a label alone does not.
- A removed machine is still listed for a moment.
- The rows of a git status batch come in the order their folders are ready.
- The home folder of the stand fills by itself, so only its own names count.
- Others send files to a computer under its key; it is made when somebody asks, and a new identity has a new one.
- A computer added now is known by the new identity, and a chat can move to it.
- The address scene runs last, because these requests also give the computer a new identity.

### sweep.ts

- Each address's body list says what it takes, and a body with every field left out or of a wrong kind follows from it.
- A machine list that is being looked at changes by itself, and a new identity ends the stand.
- A hub of its own is used because an earlier scene takes the access of the second computer away for good.

### gate.ts

- The key of a paired device is sent along with the key of a hub, so a difference that belongs to the address itself stays out of the comparison.
- Routes matching the excluded pattern end the server, install something, take a key away or talk to the world, so they are left out.

### identity.ts

- A server is started as the CLI starts it: nobody names it and Relay stays off; the scenario also covers when the picture of the computer is saved and what becomes of the first project.
- Run with: unshare -rn sh -c 'ip link set lo up; bun machines/identity.ts <old checkout> <blood binary>'.

### docker.ts

- What the daemon keeps comes from the old server's own fake, what runs inside a space really runs in a folder per volume, and the server inside is a stub.
- The tool goes on the server's PATH and asks first what to do, because a bridge must not wait for the end of its input.
- A real server is never silent for long.
- The fake keeps the token, everything else is a real command in the real folders.
- Streams into a container end with it.

### daemon.ts

- The fake Docker daemon keeps and answers its state in memory and is the one the old server tested its spaces with.

### spaces.ts

- Questions the server repeats by its own clock say nothing about the step and are left out.
- The rest of the history follows a new space in the background, and the token is read when something first asks inside; both have a step of their own.
- What is done for one space keeps its order; two at a time mix freely.
- A setup or a history that is still on its way in the background is part of the answer, so it is waited for where it matters.
- A place that did not answer is left alone for 15 seconds and more; the list does not say so, the log does.
- The answer already names the command that runs, and that is a matter of time.
- A space is ready before the history of its project is inside, and every answer after that tells how far it is.
- A line to a space with no byte for 20 seconds is opened again, the one of its server waits a minute.
- The server starts to listen to a space as soon as it is ready, so a window opened after that may come too late for the first news.
- A finished chat and a question are told on their own, so either may come first.

### moves.ts

- The forge lives in this process, so a command that holds it up goes to its files instead.
- The list of another machine is read again behind an answer that is two seconds old.
- What one computer asked of the other on the way is recorded as its frame, because the bodies are sealed or signed.
- What a chat that is gone answers to a reader belongs to the group of sessions.
- A machine that could not be asked is asked again ten seconds later.

### away.ts

- This sleep waits out what an earlier scene left on the way.
- The guest list has everything an extension may declare, and rows a hub has to leave out or repair.
- The cards of the machine itself are asked next; none waits there.
- The command ends by itself, so nothing depends on the prompt of a machine.
- A bare request shows what a socket is told instead, because a WebSocket hides the answer.

### agents.ts

- The worked record omits the reading that differs with the moment.
- A computer that was just added takes no agents until its person allows it.
- Files carry the time of the disk, not the fixed day of the stand.

### leads.ts

- The state of work elsewhere arrives a moment after the work or a new link, so the board waits for it.
- The start event is said again, as the link may be younger than the agent and the old server believes only what it hears.
- The lead has heard this many results; another second shows one too many.
- Only work of a lead on its own computer may send these reports.

### domain.ts

- Node and Go write the same headers in their own order and case.
- A window elsewhere signs in at the address it knows; a refusal at the door would prove nothing.
