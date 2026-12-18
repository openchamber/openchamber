# Landing a change

`land` takes one finished change from an agent to a commit on `origin/port/nsh` and to the web preview. It runs on the client machine, which alone can push to GitHub. The build worker only receives commits over SSH. How to use it is in [START.md](../START.md#land-a-finished-change).

## What one landing does

1. Takes the client's lock, fetches the branch and merges the change onto its tip (three-way, from the commit the author started on). A conflict ends here and names the files.
2. On the worker, in `NSH_LAND_ROOT/repo`: installs, `check:changed --fast` against the tip, `nsh check`, `tsc` for `packages/nsh`, the web package, the test files the change touches, then `web-smoke.mjs` in Chrome against a fresh fixture server.
3. Writes `builds/<commit>/receipt.json` (commit, parent, tree, manifest, smoke) as the last step, so a build without a passed smoke has no receipt.
4. Pushes without force. If GitHub refuses because the branch moved, it starts again from step 1, at most three times.
5. Publishes: checks the receipt and every file against the manifest, then swaps the preview's `site` link in one rename.

A warm run takes about two minutes whatever the change touches (TypeScript, `packages/ui`, Rust). A changed engine patch rebuilds the engine crates and takes several minutes more.

The smoke and the preview run the landed page on the fixture's own OpenChamber server, a fixed older build. A change under `packages/web` is type-checked, linted and committed, but nothing here runs it: prove it in a development instance first.

## Invariants

- The preview shows only a commit that passed its smoke and is on the branch. `publish` refuses a commit without a receipt.
- One landing at a time: a lock on the client, and a second one on the worker for a client that lost its connection.
- The worker has its own checkout and Cargo cache. Nothing here reads or writes the lab's `native-cargo-cache`, whose sources the lab pins by hash.
- The worker never has GitHub credentials.
- `real` never changes the data of the server it shows.

## Set up a client

```sh
home=~/.openchamber-nsh/land
mkdir -p "$home/copies"
git clone --depth 40 --single-branch --no-checkout -b port/nsh git@github.com:openchamber/openchamber.git "$home/repo"
git -C "$home/repo" show origin/port/nsh:tools/nsh-lab/land/land > "$home/land" && chmod +x "$home/land"
```

Write `$home/config.json`: `ssh` (the command with its options, as a list), `host`, `root` (the worker's `NSH_LAND_ROOT`, relative to its home), `preview` (the address of the preview), and for `real` the `realPort` and `realServer`. The launcher runs the client committed at the tip, and the client sends the worker script from the same commit, so neither needs reinstalling.

## Build worker

`NSH_LAND_ROOT` holds `repo` (`git init`, `receive.shallowUpdate true`), `cache`, `builds`, `logs`, `tmp` and `env.sh`. `env.sh` exports the toolchain (`PATH` with the pinned Rust, Bun, Node and `wasm-bindgen`; `CARGO_HOME`, `CARGO_TARGET_DIR`, `CARGO_BUILD_BUILD_DIR` and `OPENCHAMBER_NSH_HOME` under `cache`; `OPENCHAMBER_NSH_TEST_BUILD=1`; the clang and `llvm-ar` for Wasm) and sets:

- `VIEW`: the preview's folder, with `site` and `generations/`
- `PREVIEW_PROXY`: the script that serves a site and a server on one origin
- `FIXTURE`, `FIXTURE_REBASE`, `STAND_PATH`: the seeded fixture, the script that rewrites its paths, and the `PATH` it runs with
- `LAB_STORES`: the lab's `integration` folder, for `--delta`
- `CHROME_BINARY`: a Chrome wrapper that passes `--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2`. Without it headless Chrome reports no mouse and NSH draws its larger touch sizes.

The worker keeps the last five builds and published generations, and three days of logs. Each run first clears its own browser profiles and test bundles. Under 60 GiB free it drops its native debug cache, under 40 GiB its whole Cargo cache (the next build takes about seven minutes), and under 20 GiB it refuses to build.

## Decisions

### Why the repository's packager and not the lab's bundler

The lab's `live_bundle` swaps a TypeScript bundle into one sealed site. It is faster per edit and belongs to the edit loop, but it knows only the sealed tree and cannot take Rust, patches or a moved base. With a warm cache `nsh package --target web` takes about 25 seconds for any tree, so there is one path and no kind of change it refuses.

### Why the smoke runs before the push

A build that does not open would otherwise be on the branch, and every other agent would merge onto it.

### Why only touched tests run

All of `nsh test` had not finished after 13 minutes and 23 GB, and some files never end on the worker. A touched file gets 90 seconds and then counts as failed, and a whole run gets 45 minutes. Tests that open the shared harness (`tests/helpers/open-unit.ts`) draw an empty screen on the worker, so a changed test file is compared with its result on the parent commit. A new one has to pass: give it its own small app, as `tests/chat/list-scroll-anchor-app.tsx` does.

### Why the real-data preview is a local proxy that only reads

NSH needs the page and the API on one origin. The proxy listens on loopback of the machine that has the data, so chats never pass through the worker. Opening the page alone already sends a settings update and marks the opened chat as read, so every request that could change data is answered by the proxy. The person types the server's password; the proxy neither stores it nor asks for a device token, so the server registers no new client.
