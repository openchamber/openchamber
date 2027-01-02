# One server, one day

Everything at once on one profile, with the real npm package, the real OpenCode 2.7.0 and a second computer. The method and
scripts are in [`../one-server`](../one-server/DOCUMENTATION.md). Interim state at 10:30 UTC on 2 January 2027. The numbers of the full run follow.

## What broke

| What a person met | Cause | State |
| --- | --- | --- |
| A chat stops taking messages (503) once OpenCode's record of it passes 1 KB, for example with a long title. Local and on another computer | The server asked OpenCode for a compressed answer and could not unpack it. OpenCode compresses above 1024 bytes, the stand-in never did | Fixed in `1df8cffeb7`. The same request on real packages: 503 before, 200 after |
| A workflow proposed in a chat is not listed and cannot be approved | The bundled OpenCode sent its tools down an older path with a store of its own | Fixed in `749bb10f09`. On the real package: proposed, listed, approved, three agents ran once each, the report came back |
| Searching text in a repository of 23,099 files takes 1.7 to 2.5 s, 0.2 s before | Extra opening of folders, one thread | Fixed on the branch, 0.16 s on the package of `749bb10f09` |
| History of 50 commits takes 0.7 s, 0.12 s before. Times in UTC end in `+00:00`, `Z` before | About 15 ms for each commit | With the Git group |
| A commit in that repository takes 0.57 to 0.8 s, 0.4 to 0.5 s before | Not known yet | With the Git group |
| `bun run build:web` fails on the branch | `packages/web` still pins OpenCode 2.6.7 | The package is built with `build:blood:ui`, nothing a person runs is affected |
