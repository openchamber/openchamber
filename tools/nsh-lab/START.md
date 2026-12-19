# Start here: NSH lab

Use the lab to edit a private copy of NSH, see the change in a synthetic session, and hand a checked version to someone else. The Mac is the client. The Linux build worker (`bb`) holds the sealed source, runs the live preview, and owns the shared workspace. Gallery and replay run on their assigned Linux proof workers; native Core checks normally run on BB. The [command map](README.md) lists the other adapters.

## The whole way

1. Edit in a landing copy: `~/.openchamber-nsh/land/land copy my-topic`.
2. See it, test it and compare it with React in the [edit loop](loop/README.md): `~/.openchamber-nsh/loop show`, `test FILE`, `types`, `pair SCENARIO`. Each takes seconds and takes any file. **Never make a private full build** for this; the loop replaces it. If it cannot show your change, say so in your report instead of building around it.
3. Compare motion too. Whatever opens, closes, arrives or answers the pointer gets a `motion(...)` in its scenario. A missing animation is yours to find, not the person's who uses the app.
4. Land: one command checks, builds, opens the result in Chrome, commits, pushes and publishes ([Land a finished change](#land-a-finished-change)).

The operator's Mac already has both tools: the lab in `~/.openchamber-nsh/lab` and the landing command at `~/.openchamber-nsh/land/land`. There, set `LAB=~/.openchamber-nsh/lab` and skip [First installation](#first-installation).

The lab below adds sealed evidence to single screens. **It shows the merged code (base `e48fb08b`, commit `506ee259`).** If you were already at work, run `cd ~/.openchamber-nsh/lab && ./lab work start FILE SCREEN --base` again: the path is the same, and a draft from the old base does not carry over. Copy your edit into the new file that `start` prints. What to expect: `start` 10 to 30 seconds, an edit inside JSX 2 seconds, any other edit in the same `.tsx` file 10 to 15 seconds, `shared check` of `live` or `gallery` half a minute each and of `replay` 20 seconds, `gallery import` of a React and NSH pair 40 seconds; on a busy worker a check takes up to two minutes. The lab takes `.tsx` files of `packages/nsh/src`; it does not take `.ts`, `packages/ui` or Rust changes.

The lab before the merge stays in `~/.openchamber-nsh/lab-ad80162f` for reading old drafts; do not start new work there.

## Land a finished change

Run it on the Mac. Everything that waits is checked and landed as one batch, each change as its own commit, so a wait is usually one round, about two minutes, plus the one already running. Start it as a background command and let its result wake you.

```sh
land=~/.openchamber-nsh/land/land
```

**From the lab.** Take the `delta` of your last accepted `./lab work update`:

```sh
$land submit --delta SHA256 -m "fix(nsh): what the user sees now"
```

**From a copy.** For `packages/ui`, Rust, patches, several screens, or a file someone already changed on the branch since the lab's sealed base, work in a private checkout of the current tip:

```sh
$land copy my-topic     # prints the folder; edit the files there
cd ~/.openchamber-nsh/land/copies/my-topic
$land submit -m "fix(nsh): what the user sees now"
cd ~ && $land drop my-topic
```

`submit` runs every check itself. `$land check` runs the same without pushing and takes a round of its own after the submits that wait, so use it only for a change you do not want to land yet.

`submit` takes every edit in the copy, so keep one topic per copy. After landing the copy moves to the new tip, ready for the next edit. The subject is a conventional commit; add a body after an empty line. The copy has no `node_modules`: the worker runs type-check, lint and tests.

What it answers:

- `Landed <commit>` and `Preview: <address>`: the change is on `origin/port/nsh` and in the preview. Open the printed screenshot and the preview, and look at your change there.
- `FAILED <step>` with the end of its log: nothing was pushed. Fix the edit and run the same command again. With `--delta`, update in the lab first and pass the new delta.
- `These files changed on the branch in the same places`: make a fresh copy, redo the edit there, land the copy.
- `In the queue with N other changes` and `Checking it in a batch of N`: leave it running. If you stop it before its batch starts, the change leaves the queue; after that it may still land.
- `That batch did not land`: something in the batch failed. Yours goes again in a smaller batch by itself; do nothing.
- `<commit> is not in the preview`: the change is on the branch. Run `$land publish`.

Chrome opens the page against a fixed test server, so a change to the server itself (`packages/web`) is checked only by type-check and lint here. Run it in a development instance before you land it.

When a piece has landed and you build nothing more for it on BB, delete the Cargo cache in your work folder there (`CARGO_TARGET_DIR` and `CARGO_BUILD_BUILD_DIR`); a sweep takes idle caches anyway when the disk runs low, so never keep anything else in them.

Only for what the loop cannot do, such as a change of the web packager, there is a full build on the shared warm cache. Copy your checkout's files to a folder of your own on BB and run:

```sh
~/oc-workers/nsh-land/build ~/oc-workers/MY-WORK/src --out ~/oc-workers/MY-WORK/out check types package test=tests/app/sidebar.test.tsx
```

Name only the steps you need; `package` puts the web app into `--out`. Do not run Cargo or `nsh` in a folder of your own: it compiles the whole engine there, and it slows everybody. With `build`, a change without Rust compiles none. Name several tests in one run: each run copies and prepares first.

Stop every test stand you start on BB, and then what it leaves: its OpenCode runs outside the stand's process group and survives `kill`. Enough leftovers make every new OpenCode on BB hang, for everybody. After stopping the stand run this with its folder; it stops only `opencode serve` processes whose `HOME` lies in it:

```sh
~/oc-workers/nsh-land/stop-stand ~/oc-workers/MY-WORK/stand
```

Never push to `port/nsh` yourself, and never edit the preview's folder on the worker. `$land status` shows the branch tip, what the preview shows, the worker's free disk and the queue. How it works is in [land/README.md](land/README.md).

### The branch now holds main at `aaf3baa8`

It came in with `beda9ec4`. Files moved and dependencies changed, so work started before it goes onto the new tip first:

- **A landing copy without edits** may be older: make a fresh one.
- **A landing copy with edits:** commit them there, run `git fetch origin && git rebase origin/port/nsh`, resolve, then `submit`. `git merge-base --is-ancestor beda9ec4 HEAD` succeeds when you are on the new tip.
- **A work folder on BB:** copy the files there again from the rebased checkout, with `rsync --delete`, so that files main removed do not stay. Then build and test again; results from before the merge prove nothing about it.
- **The lab** already has the merged code; see [The whole way](#the-whole-way) if you had a draft open in it.

## First installation

Skip this section if the operator has already given you an installed Mac client and its machine map. Start at [Edit and see a frame](#edit-and-see-a-frame).

**Mac client and each worker, from the supplied `tools/nsh-lab` source directory.**
Use Python 3.9+ on Mac and 3.11+ on workers. Obtain the complete release and its inventory from the operator. Supply an external machine map from `config/machine.example.json`, using `local: client` on the Mac and the actual role on each worker. Each worker needs its own map. The SSH entries are existing, host-key-verified aliases; ask the operator for access if one fails. See [machine map and worker prerequisites](DOCUMENTATION.md#prepare-the-machine-map).

```sh
python3 -B deploy.py verify --source
LAB="$(python3 -B integration/machine.py local root)" &&
  python3 -B deploy.py install &&
  cd "$LAB" &&
  python3 -B deploy.py verify
```

Continue only if source verification and installed verification exit 0. Install into an unused root. The Mac client needs no Linux toolchain, checkout, or base archive for private editing.

**Trusted donor and BB operator.** The release contains scripts and fixtures. Obtain the approved offline inputs separately: the sealed source export in `base/`, its original archive in `integration/base-e48fb08b.tar.gz`, and the prepared `proof/` tree. The [offline kit checklist](bootstrap/README.md#supply-a-trusted-offline-kit) gives exact locations for the Linux tools, React reference, OpenCode binary, dependencies, helper, description and sealed web files. Bootstrap supplies the provider and generates the destination's `packet.env`. Do not bring over an existing worker's environment or session data.

On the trusted donor, from the lab source or installation, run:

```sh
python3 -B bootstrap/bootstrap.py digest --inputs /absolute/path/to/approved-kit
```

Obtain the expected `proofSha256` through a separate trusted channel. Put it in the worker's active role in the external map. The base archive must match `de79fc15c22db656a20b29639423c03d8ace30b2b52f0d7a65521a08f2e768af`; the exported tree must match `e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4`.

On BB, from the fresh installed lab root, with unused `base` and `proof` destinations:

```sh
python3 -B bootstrap/bootstrap.py install --inputs /absolute/path/to/approved-kit &&
  python3 -B bootstrap/bootstrap.py verify &&
  python3 -B live/check-boundary.py --linux &&
  ./lab live preflight
```

Bootstrap must report `ok: true`. `verify` is offline and checks the full kit, including the helper, description, web manifest and every listed file. Preflight must exit 0 before you start a live lease. On gallery and replay workers follow their adapter setup and [signing instructions](DOCUMENTATION.md#prepare-worker-inputs) before running shared checks.

**What is verified.** The sealed archive and all 1,589 web files were checked against their pins. The helper rebuild matched output on three proof inputs but produced a different ELF SHA-256. Keep using the approved `9cb95400…` helper; the rebuilt helper cannot replace it. A complete qualified Linux kit is still a prerequisite: the source release and the recovered archive and web files alone do not provide one.

## Check your connection

On Mac, from the installed `$LAB`, run `./lab machines`. BB and the adapters you intend to use must be reachable. This checks the route and executable, not the worker's inputs or the candidate. You can also run the daily loop directly on BB from its installed root; returned edit and frame paths then refer to BB.

## Edit and see a frame

```sh
cd "$LAB"
file=packages/nsh/src/ui/form-dock.tsx
./lab work start "$file" form-dock
```

Open the `before` PNG from the response. Expect `NSH Lab (synthetic)` and the expanded `Questions` form. Open the file at `edit` and change the expanded header's `<Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-foreground">{title()}</Text>` (the second one in the file) to `{"Preview: " + title()}`. `start` uses your accepted private source when available; add `--base` to start from the sealed file. For the sidebar, use `packages/nsh/src/ui/work-status-context-section.tsx` with the `sidebar` screen.

```sh
./lab work update
./lab work status
```

After `update`, open the `after` PNG. Expect `Preview: Questions`. An edit inside fixed JSX swaps in place and increments the revision. Any other edit to the file opens the page again: the first one starts an environment of its own and takes up to a minute, the next ones 10 to 15 seconds. Save the `delta` if you intend to share this edit. A frame proves what rendered in that fixture; shared checks determine whether the candidate is ready to hand off. A rejected edit leaves the previous revision active. If a reply is lost or a frame is missing, check status first and follow the recovery steps below.

`work start --park-seconds N` defaults to 60 seconds. An idle page may freeze after 15 seconds and unload at the configured threshold. Use `--park-seconds 0` only when you need the page to stay active; it disables both transitions for that lease. The separate `--idle` lease expiry still applies.

Keep the same OpenCode session for the whole loop. In a regular terminal or if you need to return from another session, choose a private directory at the start and use `./lab work --dir "$work_dir" …` on every call, including recovery and close.

## Stop or clean up

From the same lab root and work identity, run `./lab work close` to release the private lease and retain accepted files and frames. After handoff, use `./lab work clean` to remove eligible private files and previews, or `./lab work close --clean` to do both at once. Expect `closed` and `cleaned` respectively. Keep the lease open until pending edits and recovery are resolved. Do not stop the shared host to close your own preview.

## Common failures

- **SSH, missing adapter or missing config field:** run `./lab machines` from the client and verify the local and target role's root and alias. A local override is not sent to the remote worker. Ask the operator to fix the target or its map.
- **Wrong pin, missing kit or failed isolation preflight:** stop at setup. Use the approved kit on a qualified worker. Do not change the expected hash or disable isolation.
- **`edit-rejected`:** fix the local edit file and run `work update` again. Check the revision; the last accepted preview stays active.
- **Lost reply, expired lease or missing frame:** start with `work status` and keep the same draft and work identity. Follow the recovery section before sending a different edit.
- **Uncovered paths, checker failure or conflicting authors:** keep the last confirmed version. Resolve the conflict or select checks that cover the changed paths, then preview and check the new candidate.

## Recover a live draft after a failed thaw

Run these commands from the lab root in the same work session. If you started with `--dir`, keep the same `--dir DIRECTORY` after `work` on every command. Leave the local edit file in place. Keep the session open: `close`, `clean`, a restart or idle expiry can lose the live form draft.

In a private shell, check the status and revision. Keep tracing off. Never log the raw response, expanded arguments or confirmation.

```sh
set +x
unset work_status
work_status=$(./lab work status) &&
  printf '%s\n' "$work_status" | jq '{status, revision, request_status, home_available: (.confirm_home != null)}'
```

**`recovery-required` with `home_available: true`** means the field or selection changed. To keep the text and move to its start, run this once in the same shell. It uses the confirmation from the status you just checked.

```sh
(
  set +x
  confirmation=$(printf '%s\n' "$work_status" | jq -er 'select(.status == "recovery-required") | .confirm_home | strings | select(length > 0)') || exit 1
  ./lab work recover --home "$confirmation"
)
unset work_status
```

- **`recovery-required` without a confirmation**: an unchanged draft can recover on `./lab work update`. Keep the source unchanged. If recovery fails, check status again and stop if the page cannot be verified.
- **Lost reply or missing frame**: check status first. If `ready`, run `./lab work update` with the same file to finish an outstanding edit or get a fresh frame for an already saved revision. Do not type the input again or replay Home. A failed frame can follow a successful edit.
- **Pending or unknown request, unavailable page, changed owner or unexpected revision**: stop. Keep the local source and live session intact. Do not force a new request, reuse a confirmation or close and reopen to clear the error.

NSH can replace the textarea after typing. Recovery cannot assume the new field has the old cursor position. Home preserves the text and explicitly chooses position zero. The next character landed there in Chrome, but another replacement then moved the cursor to the end. Check the position before typing more.

See [live recovery](live/README.md) for the recovery checks.

## Give the accepted edit to the integrator

`work` stores edits under a private `work-*` identity. `shared` uses `NSH_LAB_WORKSPACE` and a separate author identity. Everyone connects as the same trusted Unix account on BB. These namespaces keep cooperating authors' work separate inside the lab; they do not grant separate Unix permissions.

Take the `delta` SHA-256 from a successful `work update`, an `edit-rejected` response after a later invalid edit, or plain `work close`. In `edit-rejected`, `delta` is the last accepted digest, or `null` if there is none. Transfer that digest, then immediately create a preview that selects the returned `author@delta`:

```sh
workspace="WORKSPACE_FROM_THE_INTEGRATOR"
accepted_delta="SHA256_FROM_THE_DELTA_FIELD"
revision=$(NSH_LAB_WORKSPACE="$workspace" ./lab work transfer "$accepted_delta") &&
  printf 'Revision: %s\n' "$revision" &&
  NSH_LAB_WORKSPACE="$workspace" ./lab shared preview --id "$revision"
```

If `work` used `--dir "$work_dir"`, use `./lab work --dir "$work_dir" transfer "$accepted_delta"`. Transfer uses the saved revision, even if the file on disk has changed, and includes deletions. It keeps unrelated shared changes and refuses to overwrite a differing edit at the same path.

If you run commands in separate shell calls, repeat the `NSH_LAB_WORKSPACE` prefix each time and copy the returned `author@delta` into the preview command. Variables and `export` from an earlier shell call do not carry over. Create the preview before running any `shared clean`: cleanup can remove an unreferenced shared revision and any eligible preview you select. Keep the preview until the integrator has finished using it. `work clean` removes private work files and previews; it does not remove the transferred shared revision.

Give the integrator the workspace, returned `author@delta` and relevant frame or scenario. The integrator selects the exact revisions in that workspace and checks the resulting candidate:

```sh
run=$(NSH_LAB_WORKSPACE="$workspace" ./lab shared preview --id "$revision") &&
  NSH_LAB_WORKSPACE="$workspace" ./lab shared check "$run" live
```

This selects one revision and requests the live check. Add other `author@delta` arguments to compose multiple authors, and select the areas that exercise their actual changes. Before handoff, require `promoted: true` in the shared verdict and save its run ID and full candidate SHA-256. Every selected check must pass and its combined receipts must cover every changed path. A quick frame, gallery import or standalone replay run does not confirm a candidate. After another edit, preview and check again. Use current synthetic fixtures and fresh evidence.

## Pick the right view

### Automatic group view

The integrator chooses a new group name and a policy on BB. The policy lists
trusted checker commands, the paths each command covers, and dependencies in
execution order. Each checker must emit the normal shared-check coverage receipt.
Use an absolute path for the reviewed policy file.

For the paired live runtime, the policy must set `view_explicit_origin` to
`true` and `view_scenario` to the absolute path of the reviewed synthetic
scenario on BB (for example `<bb.root>/live/sidebar.json`).
During a side-by-side test, set `view_launcher` to the absolute path of that
test runtime's `lab` and use its own scenario path.

```sh
cd "$LAB"
./lab group create GROUP /absolute/path/to/group-policy.json
./lab group run GROUP
```

Keep the worker in its own BB terminal. On each author's Mac, join once from
the OpenCode session used for `work`, or use a different persistent private
directory per author and pass that directory on every command:

```sh
cd "$LAB"
./lab group join GROUP --dir "$work_dir"
./lab work --dir "$work_dir" start packages/nsh/src/ui/form-dock.tsx form-dock
# Edit the file returned by start, then save it and submit it:
./lab work --dir "$work_dir" update
./lab group status GROUP
```

Authors omit `--dir` on both commands when they use the same OpenCode session
identity throughout. The worker picks up accepted revisions automatically.
The stable view advances after the checks cover the combined changes and both
author heads still match. A rejected or uncovered candidate leaves the last
verified stable view in place. Experimental has its own run and browser origin.

On the viewer's Mac, use a separate terminal and keep the same group and
reserved loopback port for each restart. For example, if `48771` is unused:

```sh
cd "$LAB"
./lab group gateway GROUP --port 48771
```

Bookmark `http://127.0.0.1:48771/stable` and
`http://127.0.0.1:48771/experimental`. They open the current verified views when
ready; a temporary `503` while attaching or waking is retryable. Bookmark the
entry addresses rather than the generated `nsh-…localhost` addresses. A clean
tab can advance automatically. A tab with unfinished input stays on its
generation and offers a link to open the newer version separately.

After a gateway or worker restart, use the same commands and group name;
reuse the gateway port. The saved group state is reused. If a live lease has
expired, the worker creates a fresh generation; open the bookmark again when
needed. To stop, close the group tabs, interrupt the gateway on the Mac, then
interrupt the group worker on BB. Each stops its own forwards or live
processes. Finish recovering any pending edit before `work close`. Plain
`work close` keeps accepted revisions; leave the group directory in place to
resume later. Do not use `live stop-host` to stop someone else's view.

### Manual views

Use the same `workspace` and `run` as in the preview and check. Set both again in any new terminal or shell call.

- **Gallery (VM1):** `./lab gallery find tl-open-empty-session --json` finds a selector; `./lab gallery import bb:32:tl-open-empty-session` recreates the selected synthetic state on both sides. Discovery/import does not check the composed candidate.
- **Replay (VM2):** `NSH_LAB_WORKSPACE="$workspace" ./lab replay --from-run "$run" check` compares behavior and recorded effects against the sealed baseline. Use shared check to record a combined verdict.
- **Native (BB):** `NSH_LAB_WORKSPACE="$workspace" ./lab native --from-run "$run" scene` checks Core layout and mount behavior. For real GTK pixels use `NSH_LAB_WORKSPACE="$workspace" ./lab native --from-run "$run" window --quick --sessions --out "$frames/native.png"`; a window frame does not give Core coverage to a TSX edit.
- **Live (BB):** use the private work loop for editing. For a composed preview, run `NSH_LAB_WORKSPACE="$workspace" ./lab live --from-run "$run" serve --versions 1` in a separate terminal. After `READY`, use `NSH_LAB_WORKSPACE="$workspace" ./lab live --from-run "$run" shot --version 1 --out "$frames/live.png"` and then `NSH_LAB_WORKSPACE="$workspace" ./lab live --from-run "$run" dispose`.

For either frame command, set `frames=$(mktemp -d "${TMPDIR:-/tmp}/nsh-frames.XXXXXX")` first.

## Replay or a private server?

Use replay above to compare a known scenario with the baseline. Use a real private server on VM2 to check writes, deletion, restarts or migrations against a disposable synthetic database.

Run each line on the Mac in the same OpenCode session. Replace `BOX` in each separate shell call with the `box` value from `new`:

```sh
cd "$LAB/servers" && ./space new
cd "$LAB/servers" && ./space list BOX
cd "$LAB/servers" && ./space destroy BOX
```

After 12 idle seconds the servers stop. `list` wakes the same copy. The box expires 15 minutes after creation, even if active.

Open these links from the Mac copy of `START.md`:

- [Private servers](servers/README.md): session operations, cleanup and migration checks.
- [Visual differences](gallery/CAUSES.md): investigate synthetic frame pairs and check suspected causes.
- [React capture](capture/README.md): from Mac, run `cd $LAB/capture` and `./mac record-auto auto-example.json`. It opens compatible React boundaries directly on VM2, including targets beyond the original three. Use `./mac record-flow flow-example.json` for interactive replay.

These diagnostics grant no candidate coverage. Use the shared check for confirmation.

## Receive a confirmed candidate

Keep the same shared workspace. Take the run ID and full candidate SHA-256 from the promoted check result:

```sh
parent=$(mktemp -d "${TMPDIR:-/tmp}/nsh-handoff.XXXXXX")
NSH_LAB_WORKSPACE="$workspace" ./lab shared handoff "$run" "$candidate" --parent "$parent"
```

The workspace's current confirmation must still match. Handoff verifies the package and base and creates a new private directory with read-only `source/`, `delta.json` and `delta.sha256`. On a Mac, let it fetch and extract the sealed base; pass `--base "$base_copy"` only for an intact separate copy outside a checkout. See [handoff/README.md](handoff/README.md) for verification and the APFS proof.
