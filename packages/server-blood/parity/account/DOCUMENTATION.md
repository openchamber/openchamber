# Account parity scenes

What people do with an account. Scenes of a chain follow one another on the same two computers.

## Shared helpers

- `board`: A pass that happens to run at this moment is chance, so the look waits for its end.
- `held`: The list that guards a change of keys names every object by a random looking id.
- `held`: After a change of keys both computers write everything anew, and the faster one signs.

## signin

- `another name and picture`: The host of the picture goes past the saved proxy, and nothing answers to its name outside of it.
- `another name and picture`: What a start asks about by itself belongs to this scene.
- `removed on the website`: A picture and the first heartbeat race each other.

## keys

- `first keys`: The open channel makes both servers look again, and without keys a look asks for the devices too; it belongs to this step however late the channel opens.
- `joined again`: What stays after the sign-out depends on how far sync had come before the keys went.

## sync

- `a device is taken away while data is there`: The next pass writes everything anew with the new keys once the computer has read them; no server starts that pass by itself, and a text changed before it would travel in the same write.

## machines

- `a way to the other one`: A page that signed in with the account, which the stand signs with the key of the server itself.
- `a page while its browser is asked about`: Nobody hears "later": the request is kept until the service has said who the browser is.
- `a page while its browser is asked about`: A body that is still on its way while the answer is awaited, and far too much of it to keep.

## moved

The same disk under the other server: nobody signs in, makes keys or sends everything again.

- `made by one server, opened by the other`: The channel tells both servers to look for news, and whether that look comes before this line is chance.

## outside

Only with ACCOUNT_API=https://account.test and a Blood built for it: no name leads there, so every request that arrives came through the saved proxy.

## kinds

The kinds that are not files of OpenCode. Everything is made on one computer through its own pages, waited for on the other one, changed there and waited for back.

- `comes`: What a page shows once the change is there; the step keeps the last answer, also when it never came.
- `two computers with one project`: A project is recognized at the start of a server or when the list of projects changes.
- `memory`: A person changed it, so it leaves at once.

## brought

One computer brings another one into the account of its person: it asks there first, signs it in, lets it into the encrypted storage and then finds it among the machines of the account.

- `nobody signed in`: A computer paired before its way of signing in was written down has to ask the person there.
- `machines of the account`: The old server keeps what it knew about its machines for two seconds.
- `machines of the account`: The other computer tells the service once its relay is open; which reads of the keys a check takes is left to each server.
- `a paired computer that signs in by itself`: Nobody brings it here: it signs in by itself, and the computer it is paired with vouches for it.
- `a paired computer that signs in by itself`: Removed while it can still be reached: a computer that is away holds the answer until the relay gives up.

## play.ts
- `play.ts`: One chain of scenes runs on one pair of computers with the account service both talk to, in a network of its own because the address of the service is fixed.
- `play.ts`: Run it as `unshare -rn sh -c 'ip link set lo up; bun account/play.ts <chain> <kind-kind> <old checkout> <blood binary> <out.json>'`.
- `openCode`: It stands for what OpenCode keeps about sign-ins to providers, and keys reach a server only through it.
- `versions`: It holds the versions of the old checkout and this one, because a release must not show as a difference.
- `calm`: Keys, codes and sealed bytes are random, and the same value keeps its name so a mixed up one still shows.
- `calm`: Names are given in the order of sorted fields because two servers may write the same object in another order.
- `calm`: A sealed object is a few bytes longer or shorter by what its random ids compress to.
- `calm`: Express prints its own stack with paths on the disk inside `<pre>`.
- `calm`: Tasks of another machine arrive in the order of their sealed names, which are random.
- `ask`: The answer that fits is the one compared because a second question may already meet the next state.
- `passed`: It shows what the servers asked the service since the last look, where the same question asked again says nothing new and how often a background pass came round depends on the clock.
- `passed`: The phone is played here, and how often it looks for its answer is a matter of speed.
- `drained`: Events of a server since the last look are shown each different one once, and what was told so far is forgotten because how much of it came before this moment is chance.
- `told`: Both servers tell the state of sync at most once a second, so an early look finds kinds they had not come to yet, and the event that says what the server answers by now is the last.
- `told`: Which kind was on its way when an event left is a matter of milliseconds.
- `told`: The old server names a waiting device a moment after it first shows it, and one that came through an invitation waits only until the same look lets it in.
- `told`: The last state may be told again, and whether that is before or after this look is chance.
- `told`: A heartbeat and a look at the accounts both notice a removal, and how far the next account has come when the event leaves depends on which of them is first, on the old server too.
- `told`: How many looks at the way to a new state were told is a matter of speed.
- `told`: The state of sync leaves at most once a second, so which steps on the way it shows is chance, and the last one counts.
- `join`: The machine `at` joins through a code typed on `by`.
- `again`: The server inside its box ends a moment after the box, and another one refuses a folder in use.
- `play.ts`: One computer reaches another one through a relay there, and the other chains leave it dead.

## run.ts
- `run.ts`: It plays the same scenes on pairs of computers and compares what each pair did with the old pair, where the old pair runs twice because what differs between its two runs is noise of the scenes, not of a server.
- `run.ts`: Run it as `bun account/run.ts <old checkout> <blood binary> [--pairs blood-blood,blood-old,old-blood] [--chains signin,keys] [--only regexp] [--out folder] [--at once]`.
- `run.ts`: `again` compares what an earlier run left in `--out`.
- `run.ts`: `record` keeps what the old pair answered for the daily check, each different answer of its runs once per step.
- `run.ts`: `report` writes one row per address of the group: who asked it, what it answered and where the two servers differ.
- `run.ts`: Old runs differ between themselves where a timer decides, so a step is compared with the old run it is closest to.

## service.ts
- `service.ts`: This is the account service both servers of a stand talk to, everything in it is invented and never leaves this machine, and it keeps what a real one keeps: devices, sealed keys and sealed items.
- `API`: This is what the servers are told, and `https://account.test` is reached only through the proxy of outside.ts.
- `startService`: An answer that stops in the middle is what a broken network looks like.
- `answer`: The person confirms or refuses a sign-in on the website.
- `remove`: The person removes a device on the website.

## core.ts
- `core.ts`: This is the old server's own account library from its checkout, standing for a phone of the same person that opens what either server sealed, because what it cannot read an old server cannot read.
- `items`: Everything of one kind the service holds, opened with the key of a member.

## outside.ts
- `outside.ts`: This is the way out of a stand: an HTTP proxy that leads every https host to one local server whose certificate the servers under test trust, and it writes down where they wanted to go.
- `startOutside`: The account service behind https is for scenes that prove nothing reaches it past the proxy.
- `SILENT_HOSTS`: The scenes ask these names on purpose and nobody may answer: a picture past the proxy, the usage of a provider and the default relay; they lead to a closed port of the stand, and any other name still fails the run.
