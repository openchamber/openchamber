# Lab

Tools to continue the move from `packages/web` to the Blood server on any Linux x64 machine. Start with the [blood-server skill](../../../.agents/skills/blood-server/SKILL.md).

| File | Use |
|---|---|
| `setup.sh`, `inputs.lock` | Prepare an empty Ubuntu 24.04. Everything comes from public addresses and is checked by SHA-256 |
| `blood.sh` | `check`, `lint` and `codegen` of the whole server, `--off` for the variant without Account |
| `stand.mjs` | Start the Blood server or the old backend with a disposable profile and print curl commands |
| `routes/old-server.tsv` | The measure of the work: every route of the old server, in 14 groups, read from the running server |
| `routes/old-events.tsv` | Event names in the old source |
| `routes/compared.tsv` | Last comparison of both servers, route by route |
| `old-routes.mjs` | Writes the route list of a running old server |
| `probe.mjs` | Ask a running stand the routes of one group, or all of them |
| `compare.mjs` | Compare two probe results |
| `npm/` | Compare the npm package with 2.12.1 and build the Stable and Canary pair |
| `status/` | Reports of the last working day and [where to continue](status/RESUME.md) |
| `unfinished/` | Work that is not in the tree, with the next step for each item |

## Compare the two backends

Build the old backend in its own checkout, because both use `packages/ui` and different dependencies. `ee5b826bb2` is the version of public `main` this tree was merged with.

```sh
git worktree add --detach ../openchamber-main ee5b826bb2
(cd ../openchamber-main && bun install --frozen-lockfile && bun run build)

cd packages/server-blood/lab
STAND_STATE=/tmp/web.json node stand.mjs web ../../../../openchamber-main &
STAND_STATE=/tmp/blood.json node stand.mjs blood "$(bun run --silent --cwd ../../.. build:blood)" &
node probe.mjs /tmp/web.json /tmp/web.jsonl 04
node probe.mjs /tmp/blood.json /tmp/blood.jsonl 04
node compare.mjs /tmp/web.jsonl /tmp/blood.jsonl
```

`04` is the group number, leave it out for all groups. The probe sends an empty JSON body and made-up IDs. That finds missing routes and refusals. For writes, send a real body to both and compare the files in the `data` directory from the state file. `STATUS` rows with a 403 on one side are the most interesting ones.

In `routes/old-server.tsv`, `live` rows were registered by the old server at `ee5b826bb2` when it ran with an empty profile and no account. `code only` rows are in its source behind a condition, such as a signed-in account. `socket` rows are WebSocket paths. `?` in the last column means that no literal registration was found in the Blood source. The route can still work through a prefix match or the proxy, so ask the server. A registered route is not a finished one.

To list the routes of another version, start it with `OLD_ROUTES=/tmp/old-routes.tsv node stand.mjs web <checkout>`, wait for the login line and stop it.

## Build an archive

```sh
bun run build:web
kit=$HOME/.local/share/openchamber-build/linux-x64-v4
OC_BLOOD_PACKAGES=$kit/blood/pkgs OC_VOICE_SDK=$kit/sdk OC_NATIVE_PREFIX=$kit/sysroot/usr \
  PATH="$HOME/.local/opt/bun-1.4.5:$HOME/.local/opt/blood-0.0.30:/usr/local/go/bin:$PATH" \
  bun run pack:blood /tmp/opencode/direct.tar.gz
```

See [distribution](../distribution/DOCUMENTATION.md) for macOS, Windows, arm64, Docker and Account builds.

### Lab script notes

`stand.mjs` runs a disposable server for curl with a private home, one Git project and a random password, never inheriting the developer environment because a shell can hold real keys that reach OpenCode; people may have their own OpenCode plugins and a stand must not change what agents get. A lasting profile is refused below `/tmp` and takes an interface only from beside `libexec`, where a stub is enough for HTTP work. `probe.mjs` reads before writes so a write cannot change what a read sees, skips routes that stop the server, end the session or reach the network, sends no body for GET and DELETE, and uses made-up ids so a 404 may mean no such id and should be compared with the old backend. Routes behind an off switch in the stand are not registered and stay in the source list only. Platform-guard's `mismatch` case copies another release over a component as an interrupted manual update would leave it, and every process gets a cleared environment with its own HOME, npm cache, prefix and profile. Dictation expects signed-out answers, status, bad input, the socket and dictation as the contract; model voices themselves may differ.
