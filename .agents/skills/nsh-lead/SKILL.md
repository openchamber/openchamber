---
name: nsh-lead
description: Use when coordinating or planning work on the NSH port (`port/nsh`), sizing a round of fixes, briefing or watching several port agents, deciding what proves a change, planning final builds and click-throughs, or reporting the port's state to the maintainer. For making one change yourself use `nsh-dev`.
---

# Leading the NSH port

`nsh-dev` owns the commands and the proof each change needs. These are the decisions around them. Each rule names what it cost to learn, in December 2026.

## The product bar

- **Clearly faster than React, or it is not done.** Speed is the reason for the port.
- **No trick that hides slow work**: no building on hover, no spare hidden windows, no timers that cover a wait. They move the cost to memory and battery, and the slow path stays.
- **What React does on purpose stays.** A person who changes apps must not lose a behavior. Whether to change one is the maintainer's decision.

## Plan a round

- **Look for the bottleneck in the agents, not in the queue.** The landing queue never was it. Waiting agents and replays of whole suites were.
- **Give each fix a short scenario of its own and tests chosen by the files it touches.** That took an edit to its result from 86 s to 14 to 17 s with `composer.mjs --only recall`. A scenario that waits by itself takes longer: 25.6 and 27.2 s in a measured trial.
- **Write a brief with the few files that matter**, from [BRIEF.md](../../../tools/nsh-lab/BRIEF.md). Never hand an agent a pile to read: a folder of 148 notes cost 2.4 million tokens and five compactions, and nothing was written.
- **Never force an early compaction on a worker.** It loses what it just learned and reads it again.
- **A failure that several agents meet gets one owner and a repair of its cause.** Otherwise each of them works around it, and the gate stays broken.

- **Take the list for a round from the state documents**: [known defects](../../../packages/nsh/docs/known-defects-and-differences.md), [parked work](../../../packages/nsh/docs/parked-work.md) and [what is missing](../../../packages/nsh/docs/not-in-this-cut.md). They were not replayed, so the first step of every fix is to see the defect on today's branch. Security leads are only in `~/.openchamber-nsh/handover/security-open.md`.

## Watch without spending tokens

- **A stall notice is never routine.** Look at what the agent waits for, each time.
- **Let a script without a model watch** for finished work that did not land, the length of the queue, free disk and a stale base. An agent's promise to keep watch ends with its turn. `land status`, `land stale` and `land news` print all four.
- **Never call a machine idle from its slot counts.** Free slots can stand beside agents that wait for memory or disk. Look at the load and at who waits.
- **Watch the build server's disk when Rust is in work.** Compile trees made ahead of need fill it, and then every compile waits.

## Close a round

1. **Close the list before the first final build.** After that only lost data or something sent to the agent by mistake reopens it. The final commit once moved five times, and the handover slipped by more than a day.
2. **Collect pending engine patches into one full build per machine.** Each patch alone costs every platform a compile, on Windows over an hour.
3. **Build with the real terminal library from the first package on.** Early packages lacked it and hid three terminal defects until the end.
4. **Click through what the delta can reach.** A full pass for a small change holds the only Mac and finds nothing new. One full pass belongs to the final commit.
5. **List what no script can show** and who has to try it ([the list](../nsh-dev/references/desktop-packages.md#what-the-scripts-cannot-show)).

6. **Fill [CUT.md](../../../packages/nsh/docs/CUT.md) for the final commit**, and bring the three state documents up to it. A new session has nothing else to go by.

## Report to the maintainer

- About six lines in plain words: what they will see in the app, what is proven, what needs their decision.
- A deadline is theirs to trade against quality. Say what a date costs and let them choose.
- Notes that anybody needs later go into the repository. A temp folder is emptied, and the next session never finds it.
