# One server, one day

Everything at once on one profile, with the real npm package, the real OpenCode 2.7.0 and a second computer, on Linux x64,
2 January 2027. The method and scripts are in [`../one-server`](../one-server/DOCUMENTATION.md).

The profile survives the day, the update and the way back. No work was done twice, and none was lost after the server had
accepted it. **One fault is open:** the more leads and helpers a profile holds, the later a lead hears an answer.

## What was done

| Step | Package | Result |
| --- | --- | --- |
| A profile filled on 2.12.1, then `openchamber update` with a turn running and a message waiting | `0390073bd8` and four later builds | All data in place, the message answered once, the sign-in kept, one OpenCode on each computer |
| 150 minutes of everything at once, nine faults on the way | `0390073bd8` | 3,420 pieces of work asked for. Nothing done twice. The schedule ran 153 times without a gap |
| 45 minutes side by side with the old server, the same nine faults | `749bb10f09` and 2.12.1 | New: 1,015 asked, 1,006 done, the other nine were refused during a fault and never accepted. Old: 915 asked, 903 done, two accepted ones lost when OpenCode was killed, one gap in the schedule |
| Return to 2.12.1 after the 150 minutes, with a turn running and a message waiting | `0390073bd8` | All data in place, old chats go on, phone, extension and second computer work |
| `openchamber stop` in the middle of work | 2.12.1 and `749bb10f09` | No process left, in 2.6 s and 1.1 s |
| The package of the last fix: update, 40 restarts, 12 minutes of everything, stop | `7cea3c1be9`, in the branch as `1a2e9dd412` | All data in place, nothing lost or done twice, no process left |

Of the 3,420 pieces 3,061 were done. 225 belong to the workflow fault below, 132 were refused with 503 by the fault of long
chat records on the second computer, two were refused while the server was down. Both faults are fixed, and the run of
`749bb10f09` has neither.

## Against the old server

The same load on the same machine at the same time. Medians of 45 minutes, the largest value in brackets. The last column is
the long run.

| | Old 2.12.1, 45 min | New `749bb10f09`, 45 min | New `0390073bd8`, 150 min |
| --- | --- | --- | --- |
| Server memory, MB | 512 (565) | 188 (330) | 176 (326) |
| Server threads | 43 (43) | 184 (187) | 182 (186) |
| Open files | 94 (159) | 131 (146) | 130 (150) |
| Server processor, % of one core | 14 (18) | 31 (36) | 44 (60) |
| OpenCode memory, MB | 444 (571) | 419 (620) | 691 (769) |
| Everything together, MB | 1,552 | 1,003 | 1,195 |
| Delay of a streamed piece, ms | 74 (1,375) | 63 (1,559) | 66 (1,985) |

Growth over the long run, medians of half an hour:

| Minutes | Memory, MB | Threads | Files | Processor, % | Streamed piece, ms | Chat list, ms | Lead hears a helper, s |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 to 30 | 213 | 183 | 124 | 36 | 58 | 20 | 3.8 |
| 31 to 60 | 173 | 184 | 128 | 40 | 60 | 22 | |
| 61 to 90 | 174 | 182 | 128 | 45 | 69 | 28 | 5.1 |
| 91 to 120 | 167 | 182 | 137 | 48 | 73 | 34 | |
| 121 to 150 | 178 | 182 | 137 | 53 | 72 | 31 | 6.7 |

Memory, threads and processes do not grow. Open files rose by 13. The processor and the lead's answers do grow, see below.
The chat list grows with the number of chats on the old server too, from 41 to 44 ms in 45 minutes.

Faster than the old server: health 2 ms against 18, chat list 27 against 42, settings 8 against 48, file search by name 13
against 68, `git status` 165 against 320. Slower: putting a message into the queue 50 to 75 ms against 3 to 7.

## Faults

Milliseconds until the server answers, and until the phone and the second computer are both back.

| Fault | New, 150 min | New, 45 min | Old |
| --- | --- | --- | --- |
| Server killed | 332, 23,435 | 364, 23,182 | 5,206, 23,747, a person has to start it |
| Server and its watcher killed, then started by a person | 790, 20,372 | 312, 20,810 | 3,748, 20,569 |
| `openchamber restart` | 1,030, 5,681 | 18,454 for both to be back, hung, see below | 2,054, 5,955 |
| OpenCode restarted | 5,431 | 3,700 | 4,538 |
| OpenCode killed | 31,365 | 30,941 | 31,242 |
| Relay cut | 1,032 | 1,035 | 1,326 |
| Second computer away | 2,125 | 1,912 | 1,155 |
| Second computer silent | 829 | 2,166 | 1,133 |
| Second computer killed | 23,364 | 23,560 | 23,675 |

Where one number stands, the first computer never stopped answering.

After each fault there was exactly one OpenCode again. When OpenCode itself is killed, the running turn ends without a word
on both servers.

## What broke

| What a person met | Cause | State |
| --- | --- | --- |
| **A lead hears its helpers later and later**: 3.6 s at first, 6 to 7 s after two hours with 60 leads and 120 helpers, up to 11.2 s. The old server stays at 3.6 to 4.2 s with 65 helpers. The processor grows from 30 to over 50% of a core, and at rest after the day the server takes 4.2% against 0.8% | The server walks through every pair of lead and helper after almost any event. The old one looks only at the chat the event is about | **Open**, with the group of leads. Answers are late, not lost |
| `openchamber restart` takes over 5 s and leaves the old OpenCode running when a terminal runs a loop, so settings that need a restart of OpenCode do not apply | The server stopped the commands of the loop one by one while the shell started the next. Now it closes a shell that started a new command four times in a row | Fixed in `1a2e9dd412`. A loop with `sleep 0.1`: hung 14 times of 14 before, 0 on the old server. During the day: 4 of 14 before. With the fix 0 of 40, 14 of them during the day |
| A chat stops taking messages (503) once OpenCode's record of it passes 1 KB, for example with a long title. Local and on another computer | The server asked OpenCode for a compressed answer and could not unpack it. OpenCode compresses above 1024 bytes, the stand-in never did | Fixed in `1df8cffeb7`. The same request on real packages: 503 before, 200 after |
| A workflow proposed in a chat is not listed and cannot be approved | The bundled OpenCode sent its tools down an older path with a store of its own | Fixed in `749bb10f09`. 22 workflows on the real package, all 66 agents did their work once |
| Searching text in a repository of 23,099 files takes 2 s, 0.15 s on the old server | Extra opening of folders, one thread | Fixed. 0.10 s against 0.12 s |
| History of 50 commits 0.5 to 0.7 s, staging 0.28 s, a commit 0.6 to 0.9 s | About 15 ms for each commit in the history, repeated Git runs | Fixed by the Git group. 47 against 41 ms, 115 against 139, 445 against 429 |
| `bun run build:web` fails on the branch | `packages/web` still pins OpenCode 2.6.7 | The package is built with `build:blood:ui`, nothing a person runs is affected |

## Not checked

- macOS and Windows. Only Linux x64 ran here.
- Real model providers and the real relay. The model and the relay were the stand's own.
- Dictation with a microphone. Speech was checked by requests.
- More than 150 minutes without a break, and more than 120 helpers in one profile.
- A restart with a loop in the terminal on macOS. It runs the same code there.
- The 150 minutes ran on `0390073bd8`. The later fixes were checked in runs of 8 to 45 minutes, not in a second long one.
