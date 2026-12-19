# React capture and replay

Use `auto` to open a compatible React component directly. Use `flow` when
providers, callbacks or state changes need the application. The original
`record` and `replay` commands mount the search input, menu and form with
explicit store and provider adapters.

All modes use the sealed synthetic application. Keep real accounts, session
data, external URLs and untrusted scripts out of the lab. Chrome uses a fresh
profile, a debugging pipe, an origin allowlist, a restrictive CSP, a proxy and
DNS rules. `./lab` runs both Node and Chrome in a new Linux network namespace
with only loopback. It needs unprivileged user namespaces, non-setuid
Bubblewrap and `setpriv`. Setup fails closed. Chrome has a short profile
path on private tmpfs. The host filesystem is mounted read-only except for
a fresh output stage and, when recording, its approval directory. Chrome
still uses `--no-sandbox`. Only use reviewed code on a dedicated worker.

## Prepare the worker

Install the lab sources including `integration/` on the client and worker.
See [the machine map](../config/machine.example.json). Each host reads
`~/.config/nsh-lab/machine.json` or an absolute `NSH_LAB_CONFIG` outside
the lab. The client needs `capture.ssh` and `capture.root`. SSH uses the
host alias and the worker reads its own map. On the worker set `local` to
the entry with these absolute paths:

* `root` points to the installed lab. `base` is the sealed `e48fb08b` tree.
* `proof` holds private state under `nsh-lab/capture/ROOT_HASH`. Keep it outside the
  checkout. The worker account must own it.
* `reactRef` points to the prepared React reference with workspace
  `node_modules`, Vite, Babel parser 7.29.0 and pngjs 5.0.0 in the Bun layout.
* `chrome` points to the Chrome executable. Use Node 24, Python 3.10 or later,
  Fontconfig, GNU coreutils and a systemd user manager.

From `capture/` on Linux, prepare the two sites once:

```sh
./prepare
CAPTURE_AUTO=1 CAPTURE_BUILD_HEAP=4600 ./prepare
```

Each build uses a private scratch copy of web, UI and SDK sources and the
prepared dependencies. The script cleans scratch on exit and publishes only
a verified `site` or `site-auto`. Existing destinations stop the build.
`seal.cjs` checks the ordinary entry and assets or the entire automatic tree.
A mismatch requires checking the base, toolchain and dependencies. Review any
change to the pinned digests independently. Never approve a supplied record
by editing the registry. A new build needs fresh recordings.

## Record from the client

Run from `capture/` in Bash with `jq`. Keep the same OpenCode session, or set
a persistent `NSH_LAB_AUTHOR` in each shell. The local identity directory
beside the machine map must stay private. The worker separates cooperating
authors on a shared Unix login. Anyone controlling that account can read its
files.

```sh
record=$(./mac record-auto auto-example.json)
job=$(jq -r .job <<<"$record")
digest=$(jq -r .sha256 <<<"$record")
result=$(./mac replay-auto "$job" "$digest" --runs 3)
proof=$(jq -r .job <<<"$result")
./mac fetch "$proof" "$HOME/my-capture-proof" sidebar-empty-view.png comparison.json
./mac discard "$proof"
./mac discard "$job"
```

For an interactive recording use `./mac record-flow flow-example.json` and
`./mac replay-flow RECORD SHA256 --continue flow-continue.json`. Save the
record ID and SHA-256 until the comparison has been fetched. Repeat a fetch
with a new destination after interruption. A successful discard removes that
remote job, including its frames and approval. Another author's identical
recording keeps its own approval. The local author key remains.

The remote endpoint accepts synthetic plans, job IDs and exact receipt file
names. It verifies the author, file type, length and digest before transfer.
The client verifies all bytes before writing a new directory. A request can
fetch up to 12 files, 4 MiB each and 16 MiB total. Failed jobs do not publish
partial recordings. The endpoint serializes work and caps each run at 240
seconds, 3 CPU cores and 6 GiB of memory. The published store accepts up to
256 jobs and 1 GiB per installation, 32 jobs and 256 MiB per author. Leave
additional disk space for one in-flight job. A full store refuses new work
without evicting any recordings. Fetch and discard still work.
Lock acquisition times out after 15 seconds. An interrupted job's pending
directory is reclaimed on that author's next request after five minutes.

## Record directly on the worker

Run from `capture/` with new private output paths. Every replay needs the
SHA-256 issued by the recording worker. The examples use the original local
files. For transferred recordings, verify the digest through a trusted channel.

```sh
out=$(mktemp -d)
./lab record-auto "$out/components" auto-example.json
./lab replay-auto "$out/components" "$(sha256sum "$out/components/state.json" | cut -d ' ' -f1)" "$out/mounts" --runs 3
./lab record-flow "$out/flow" flow-example.json
./lab replay-flow "$out/flow" "$(sha256sum "$out/flow/state.json" | cut -d ' ' -f1)" "$out/continued" --continue flow-continue.json
./lab record "$out/controls"
./lab replay "$out/controls" "$(sha256sum "$out/controls/state.json" | cut -d ' ' -f1)" "$out/comparison"
./lab guards "$out/controls"
./lab semantics-proof
```

Keep the record directory intact, including the PNG crops. Exit 0 means
success, 1 reports a comparison difference and 2 reports a refusal or setup
failure. Check `comparison.json` before using the frames. Remove only your
output directory when done. Keep `approved/` separate from imported data.
Worker approvals bind the record bytes to a mode. Replay also checks the site,
Chrome, font fingerprint and reference frame hashes. Interrupted direct runs
may leave an incomplete directory. Retry with a fresh output name.

### Automatic mounting

Each scene in `auto-example.json` opens the application in a fresh profile
and ends with `capture`. Select a mounted boundary by CSS, component name or
`components/path.tsx#Name`. `auto-other-chunk.json` exercises Settings. The
build registers named top-level components, including arrow functions, memo
and forwardRef, and records the owning chunk. `/view` loads just the required
chunk and mounts the registered React type in a clean document.

Schema 3 supports finite numbers, booleans, bounded fixture strings, arrays
and plain objects. Callback stubs throw on use. The adapter restores English
i18n, selected inherited styles, controls and focus. It rejects refs, JSX
props, portals, multiple roots and unsupported contexts. Local state starts
fresh. The application entry must stay dormant. Known offline reads return
404. Unexpected refusals and successful application I/O fail the comparison.
Recording checks a clean mount before approval. Repeated runs reverse order,
check isolation after deliberate contamination and verify unmounting.

### Interactive flow

Schema 2 drives the full application with synthetic clicks, keys, text and
assertions. Select a single React-owned element in the viewport or an
unambiguous component. Recording and replay hide the blinking text caret
and pause the toast countdown ring. The toast still closes on its normal
timer. The example submits the form, waits for its SSE
event while the HTTP response is held, then releases the response. Replay
matches controlled requests, query values, answers and events in order.
Missing or unused entries fail. `--continue` adds steps in the same browser
after consuming the recording. The supplied continuation searches for Red.

### Registered controls

Schema 1 restores committed props, selected store fields, the form draft,
theme, focus and a synthetic session. Menu replay uses an extra background
crop to reproduce blur. `record DIR -` reads one action per line until EOF.
Use the action names in `cli.cjs`, with one snapshot per control. For example:

```sh
./lab record "$out/alternate" focus-form,Red,next-field,focus-form,Sky,save-form,focus-search,Re,settle,open-menu,titles,settle,save-search,open-menu,save-menu
```

`pairs.jsonl` and its sibling PNGs describe the application and component
crops for the gallery. Replay checks viewport geometry, labels, focus,
selection, control state and RGB differences. `guards.cjs` tests edited and
self-hashed records, forbidden requests and cross-origin navigation.
`semantics-proof.cjs` changes accessibility state while keeping pixels equal.

`python3 -B controls.py` checks quotas, discard with identical recordings
owned by two authors and rejection outside the namespace. It uses synthetic
files and never launches a browser.
