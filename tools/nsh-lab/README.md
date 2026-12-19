# NSH lab

Start with [START.md](START.md) for editing, testing and landing changes.
For offline installation and earlier drafts see [adapters](adapters.md). This page
documents the lower-level composition and proof commands. `LAB` is the
absolute installed directory. `bb` is the Linux build worker.

## Command map

| Need | Where it runs | Details |
| --- | --- | --- |
| Install or replace the lab | Mac and each configured worker | [Deployment and machine map](DOCUMENTATION.md), [offline kit and helper rebuild](bootstrap/README.md) |
| See, test and compare any edit of a landing copy, motion included | Mac client; runs on BB | [Edit loop](loop/README.md) |
| Commit, push and publish a finished change; preview on real data | Mac client; gate and build on BB | [Land a finished change](START.md#land-a-finished-change), [how it works](land/README.md) |
| Edit a private version or share an accepted revision | Mac client or directly on BB | [Daily workflow](adapters.md#edit-and-see-a-frame), [transfer](adapters.md#give-the-accepted-edit-to-the-integrator) |
| See and interact with live synthetic UI | BB; commands available from Mac | [Live adapter](live/README.md), [draft recovery](adapters.md#recover-a-live-draft-after-a-failed-thaw) |
| Find or recreate visual comparisons | Gallery worker, requested from Mac | [Gallery](gallery/README.md), [investigate differences](gallery/CAUSES.md) |
| Compare a recorded flow with the sealed baseline | Replay worker, requested from Mac | [Replay](replay/README.md) |
| Check Core geometry or capture real GTK pixels | Native worker; Windows has a separate route | [Native](native/README.md), [native setup](native/DOCUMENTATION.md) |
| Test writes, restarts and migrations on a disposable database | Servers worker, requested from Mac | [Private servers](servers/README.md) |
| Record synthetic React flows | Capture worker, requested from Mac | [Capture](capture/README.md) |
| Run a group worker or open stable and experimental views | Group worker on BB; gateway on Mac | [Group views](adapters.md#automatic-group-view) |
| Export a confirmed candidate | Mac client, from BB's confirmed workspace | [Handoff](handoff/README.md) |
| Diagnose connection reuse and transfers | Client and configured workers | [Transport](transport/README.md) |

Gallery imports, standalone replay, captures and live frames are diagnostics.
Use [shared checks](adapters.md#give-the-accepted-edit-to-the-integrator) to
record coverage and confirm a combined candidate.

## Private edit loop

```sh
cd "$LAB"
./lab work start packages/nsh/src/ui/form-dock.tsx form-dock
./lab work update
./lab work close
```

`start` returns an editable file and a local `before.png`. Read the frame and edit the returned file before running `update`. It returns the revision and a new `after-rN-*.png`, or the error from the live version. Earlier update frames stay available until cleanup. A successful replacement saves your private delta automatically. Rejected edits keep the previous revision. `close` releases your live version and keeps accepted files and frames. Run `./lab work close --clean` to also remove eligible drafts and previews in one call. If already closed, use `./lab work clean`.

The commands keep their identity across shell calls using `OPENCODE_SESSION_ID`. In an ordinary terminal, use the same `./lab work --dir /path/to/private-directory ...` prefix on each command. `status` shows the lease and revision. The lab stops an idle lease automatically and keeps other authors' versions on the shared host.

On Mac, ordinary `work` commands automatically reuse a private SSH connection for that session or `--dir`. It expires after 45 seconds idle. The CLI admits up to 8 new SSH handshakes per host at once; established connections still run in parallel. `close` or `clean` releases verified connections and removes the local socket directory when it is empty.

The Mac client can receive just the changed rectangle and reconstruct a complete PNG. It verifies the base and result dimensions and pixel hashes. If the local base no longer matches, it fetches the original full PNG without repeating the edit. A Mac without the libpng decoder requests the full PNG directly.

If SSH disconnects during `update`, run `update` again with the same draft. An unreadable or inconsistent receipt preserves the draft and original request ID. `close` and `close --clean` report `recovery-required` until the pending edit is confirmed or recovered. If the host already applied the edit, the lab saves the accepted bytes without submitting it again. In this case `close --clean` can return `retained_applied_delta`; a later explicit `clean` removes that saved revision. A rejected edit reports the active revision and, when available locally, `last_good_frame` from the previous successful update.

For a script that also uses shared, gallery, or replay commands, `./lab transport COMMAND [ARG ...]` reuses connections for the script's lifetime.

Use `form-dock` for the dock or its form-field control. For the sidebar:

```sh
./lab work start packages/nsh/src/ui/work-status-context-section.tsx sidebar
```

To see a change in the expanded Questions form, run `./lab work start packages/nsh/src/ui/form-dock.tsx form-dock`. In the returned `edit` file, change the second `{title()}</Text>` to `{"Preview: " + title()}</Text>`. Run `./lab work update` and open the returned `after` PNG. The expanded form shows “Preview: Questions 2 of 2”.

The live stand uses synthetic data and displays `NSH Lab (synthetic)` and `NSH lab 1`. To use a different supported live fixture, copy `live/sidebar.json` and pass `--scenario /absolute/path.json`. Set `path` to the file the fixture exercises, along with `scope`, `actions`, `before`, `after`, `change` and `replace` as in the example. The CLI copies only the JSON you select to your private run. `start --base` opens the sealed source even if a private delta exists.

If a change needs a full rebuild, `update` starts an isolated runtime from your full private delta. The previous version stays available until the replacement is ready. If the build fails, the previous version stays active. If the executor or your lease has definitively ended before confirming the edit, the lab restores the last accepted source and safely retries the saved draft.

### Transfer accepted work to a shared workspace

Use the `delta` from a successful `work update`, a later rejection that reports the previous accepted delta, or plain `work close`. The transfer reads the saved private revision, so a rejected or unsaved draft on disk is not shared.

```sh
revision=$(NSH_LAB_WORKSPACE="$workspace" ./lab work transfer "$accepted_delta") &&
  NSH_LAB_WORKSPACE="$workspace" ./lab shared preview --id "$revision"
```

Use `./lab work --dir "$work_dir" transfer "$accepted_delta"` if you used that directory for editing. For separate shell calls, pass `NSH_LAB_WORKSPACE` on each call and use the exact `author@delta` printed by transfer in the preview. Create that preview before any `shared clean`, which can remove an unreferenced revision or an eligible preview. `work clean` removes private work files and previews without touching the shared revision. BB uses one trusted Unix account; workspace and author names separate cooperating authors, not Unix permissions.

## Working directly on BB

From `$LAB` on bb, use the same `./lab work start`, `update`, `close` and `clean` commands, and `./lab shared init`, `get`, `edit` and `preview`. The lab runs these commands against its local backend on BB. Use the same `OPENCODE_SESSION_ID` or `--dir` for private work and the same `NSH_LAB_WORKSPACE` for shared calls. Paths returned by `work` refer to files on BB.

### Group composition

On BB, create a dedicated group with `./lab group create GROUP POLICY.json` and run its foreground worker with `./lab group run GROUP`. Each author joins once with `./lab group join GROUP`, using their regular work session identity or `--dir`. The worker copies saved private revisions, runs the group's individual and combined checks, and reports progress with `./lab group status GROUP`. Existing `work` commands continue to use the private session. Restart the worker with the same group to resume from its saved revisions.

The trusted policy lists `scenarios` with `name`, an absolute executable `command`, `paths` globs and optional `after` scenario names. List prerequisites first and set `timeout` in seconds. Globs select scenarios; only the coverage in successful receipts counts toward confirmation. The `confirmed` entry remains on the latest passing combination when newer work conflicts, fails a check, or lacks coverage.

## Advanced Mac workflow

```sh
cd "$LAB"
./lab machines
export NSH_LAB_AUTHOR="$(./lab shared init)"
draft=$(mktemp -d "${TMPDIR:-/tmp}/nsh-edit.XXXXXX")
file=packages/nsh/src/ui/form-dock.tsx
./lab shared get "$file" --into "$draft"
open -e "$draft/$file"
```

Save your change in the file that opens. `get` copies your current author version from BB when one exists and otherwise copies the sealed source. It prints the source and revision alongside the editable path. Add `--base` to get the clean sealed file. Then publish the file and capture the preview ID:

```sh
./lab shared edit "$draft" "$file"
run=$(./lab shared preview --id)
printf 'Run: %s\nDraft: %s\n' "$run" "$draft"
```

Start `./lab live --from-run "$run" serve --versions 1` in a second terminal, using the printed run ID there. After it prints `READY`, use the first terminal to save a frame, edit the same file again, apply it to version 1, and stop the server:

```sh
./lab live --from-run "$run" shot --version 1 --out "$draft/before.png"
open -e "$draft/$file"
# Save the next edit, then apply it to revision 0.
./lab live --from-run "$run" edit --version 1 --revision 0 --file "$file" --from "$draft/$file"
./lab live --from-run "$run" shot --version 1 --out "$draft/after.png"
./lab live --from-run "$run" dispose
```

Use the next revision printed by the edit or `status` for a subsequent change. The live edit updates the running version. Run `shared edit` again when you want to record that revision in the shared store. Keep the draft or remove it when you no longer need it.

`shared init` can be repeated without resetting the store. Each agent session gets an author; a terminal keeps its author in `NSH_LAB_AUTHOR`. `shared preview` uses only that author's edits. Use `./lab shared preview alice bob` to compose named authors. `./lab shared status` lists their names and the last checked result.

`./lab shared clean RUN_ID [RUN_ID ...]` removes only runs owned exclusively by this session's author. Omit the IDs to clean all eligible own runs. The lab keeps active sessions, composed runs with other authors, and shared last-good. Close your own live run before cleaning it. A run ID from another author is refused without changing it.

Use `./lab shared check "$run" live replay` to check the same preview on the assigned machines and combine their coverage. Select only the checks that exercise your change. `lab machines` shows which adapters are reachable. The run ID is enough to open `live`, `gallery`, `replay` or `native` from the Mac; no machine path is needed.

### Fetch a confirmed candidate

```sh
parent=$(mktemp -d "${TMPDIR:-/tmp}/nsh-handoff.XXXXXX")
./lab shared handoff "$run" "$candidate" --parent "$parent"
```

Use the run ID and full candidate SHA-256 from the passing check. Keep the same `NSH_LAB_WORKSPACE` used to check it. The command exports only the current confirmed candidate in that workspace, with full changed-path coverage. It creates a new read-only `source/` tree alongside `delta.json` and `delta.sha256`. The parent must exist with mode `0700` outside any checkout.

On APFS, leave out `--base` to use the lab's verified archive extraction. It preserves the tracked `._index.tsx` as a source file; the default macOS `tar` can silently discard it as AppleDouble metadata. If you already have an intact local copy of the sealed base outside a checkout, use `--base "$base_copy"` to reuse it. The lab verifies that copy before unpacking.

## Direct use and evidence

The lab reads source from a sealed export, records each author's changes against that same source, and assembles a new preview in lab storage. Keep the sealed source and every checkout outside the lab store.

`local.base` points to the read-only export. Its tree ID is `e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4`. Preserve executable files and symlinks.

## Start with the sealed source

```sh
cd "$LAB"
./lab base e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4 "$(python3 integration/machine.py local base)"
./lab status
```

The default store is `integration/state`. Use `./lab --store ABSOLUTE_DIRECTORY ...` to keep an experiment or a different base separate. `NSH_LAB_STORE` is the equivalent environment variable. A store has one base for its lifetime. A base has a source label and a SHA-256 manifest digest; the label alone is not a filesystem verification.

## Submit and combine edits

Copy the files you intend to edit to a private directory, keeping their paths relative to the source root. Edit those copies, then submit the paths:

```sh
./lab edit alice "$LAB/integration/alice-edit" \
  packages/nsh/src/ui/select.tsx
./lab edit bob "$LAB/integration/bob-edit" \
  packages/nsh/src/ui/select-trigger.tsx
./lab preview alice bob
```

The edit directory needs only the paths named on the command line. An explicit path missing from that directory deletes the base entry. Removing the last file leaves its directory in place. List both the directory and its entries to remove the directory with its contents, or to replace a file with a directory containing new files. Submitting the original content or entry type clears that change. The new revision leaves unlisted paths intact and preserves older revisions by digest. Submit an author revision from the base, so it does not accidentally include another author's edits.

`preview` uses the session author when names are omitted. Without a session author or a submitted revision, it uses the base. `preview --baseline` explicitly uses zero authors. The base and a preview without a delta are diagnostic and never replace last-good. Its JSON prints the candidate digest, the source path used when materialized, and the receipt directory. `shared preview` saves a thin preview. Shared live starts from the one verified base plus its changed files; adapters that need a full tree materialize it on demand. Check a retained preview with `./lab verify`, which rehashes the base and last-good and checks the current delta manifests.

Use `alice@DELTA_DIGEST` to reproduce a specific revision after an author updates their edits. Every preview receipt records the exact revisions it used.

Identical changes merge once. Separate text edits to the same file compose when the line alignment is unique. The lab rejects competing alignments, overlaps, and merges that would join a line without a final newline to another author's inserted line. A competing binary or symlink edit or incompatible file and directory also reports the path and authors before a check runs.

Sparse changes in long files use an exact narrow alignment. The lab widens it until all minimum edit paths fit or the 4 million cell budget is exhausted. If no alignment can be established within the budget, the receipt identifies `alignment-budget` and the command exits `2` when there are no other conflicts. A confirmed conflict exits `1`.

## Run a scenario against a preview

```sh
./lab preview alice bob --check "select=$PWD/integration/proof-select.sh"
```

Add another `--check NAME=EXECUTABLE` for each required scenario. A check starts in a private evidence directory and gets these variables:

- `NSH_LAB_SOURCE`: absolute path to the read-only candidate source.
- `NSH_LAB_RUN`: absolute path to the check's writable evidence directory. If a check calls several adapter subcommands, pass this same value to every subcommand.
- `NSH_LAB_BASE`: the base label.
- `NSH_LAB_CANDIDATE`: the SHA-256 manifest digest of the supplied source.
- `NSH_LAB_BASE_SOURCE`: absolute path to the unchanged base when it is available.
- `NSH_LAB_CHANGED_PATHS`: absolute path to a JSON array of paths that differ from the base. A verified base uses `[]`; unknown changes leave this variable unset.
- `NSH_LAB_VERIFIED_MANIFEST`: absolute path outside the candidate to the verified manifest bytes. Their SHA-256 is `NSH_LAB_CANDIDATE`.

Checks take no arguments; use an executable wrapper to set arguments or configuration. `0` passes; `1` means the scenario ran and failed; any other code means setup or execution failed. For scenario failures write a short stable identifier to `$NSH_LAB_RUN/failure-id`. Stdout and stderr go to `output.log`.

After a successful scenario, the check writes `$NSH_LAB_RUN/coverage.json` with schema 1:

```json
{"schema":1,"candidate":"<NSH_LAB_CANDIDATE>","scope":"select-empty-combobox-accessible-name","paths":["packages/nsh/src/ui/select.tsx"]}
```

`paths` lists exact source paths whose changes the scenario exercises. Loading a file alone does not cover every branch in it. Live and gallery cover their selected components and interactions. Replay covers changes it exercises in the selected flows. The native check runs an NSH Core layout and mount scene. `native/scopes.json` pins each scene's permitted inputs. `core-scene` reports no path coverage; `core-default-axis` may cover the series and its reviewed `variant.patch`; `core-split-shrink` may cover its reviewed patch when the baseline series also matches. A wrapper using a native scope gets the same restriction. This proof does not cover TSX, app features, or the native OpenChamber module. Custom validators are trusted to report their own scope honestly.

Every listed check must pass, and the combined declared coverage must include every changed path, before last-good changes. The preview receipt lists `verified_paths` and `unverified_paths`. A passing check without `coverage.json` proves no paths. With missing coverage or no check, the lab still publishes an `unchecked` source tree for adapters. A setup error, timeout, conflict or unchecked preview leaves last-good untouched. A coverage receipt for a different candidate or a missing check executable is a setup error. Existing source generations remain available at their printed paths.

On a confirmed failure with a failure identifier, the lab first checks the unedited base and repeats the failed candidate. It then tests smaller author sets for the same identifier. An interaction is confirmed only when the isolated authors pass and each one-author removal from the reported set passes. Without an identifier, the candidate fails and the lab leaves attribution open. The maximum trial count defaults to 16, including the baseline and the repeated candidate. Use `--minimize 1` to skip repeat and minimization for costly checks, and `--timeout SECONDS` to set the timeout per check.

Checks can read store status while a preview runs. A preview that finishes after a newer checked request or an update to one of its selected author heads keeps its receipt and cannot replace last-good.

Checks are trusted lab programs. They cannot be given the original checkout through the lab interface. They receive an independent source copy, and each result is checked for changes to source content. If a tool needs a writable project, make another copy inside its run directory or its own isolated scratch. A check that launches a server must stop its own processes when it returns; the lab also shuts down the check's process group.

## Other lab commands

`./lab live`, `./lab gallery`, `./lab replay`, and `./lab native` forward arguments and environment to the corresponding executable `$LAB/<area>/lab`. The command reports the missing adapter when the requested area is absent on that machine. Consult each adapter's help or documentation for its commands, prerequisites, machine and evidence. On a Mac, `./lab native --from-run "$run" window --quick --sessions --out "$run.png"` saves a verified GTK frame without printing encoded image data.

To work with a composed preview, use `--from-run` immediately after the area and pass the absolute `run` path printed by `preview`. All commands with that path use the same source and adapter evidence directory, even if a later preview becomes last good.

```sh
./lab live --from-run "$RUN" serve --versions 2 --file packages/nsh/src/ui/form-dock.tsx
./lab live --from-run "$RUN" dispose
```

For gallery and replay on their proof VMs, invoke the same CLI from the laptop and add `--remote`. A BB run uses its absolute path with the `bb:` prefix. Omitting adapter arguments prepares the remote candidate and prints its source, evidence directory, transferred paths and byte count.

```sh
cd "$LAB"
./lab gallery --remote --from-run "bb:$BB_RUN"
./lab replay --remote --from-run "bb:$BB_RUN"
```

Append the adapter's command and arguments to run it with that candidate. The remote route sends a change manifest over SSH, then reads and sends only the changed file blobs missing on the target. A stopped upload retains complete blobs. Retry the same command to send the remainder; the candidate becomes visible only after its whole tree matches the preview digest. Repeating a completed run keeps the same VM source and evidence paths. The VMs use their local sealed base and keep candidate source and evidence under `integration/remote`. The laptop uses its existing SSH login and host keys.

## Copy the sealed source to another machine

Copy `integration/base-e48fb08b.tar.gz` and `integration/export_base.py` from BB to a new private directory. Check the pinned digest before extracting. Use Python to preserve the tracked `._index.tsx` on macOS:

```sh
python3 -B - <<'PY'
import hashlib, tarfile
with open("base-e48fb08b.tar.gz", "rb") as file:
    digest = hashlib.sha256()
    for chunk in iter(lambda: file.read(1024 * 1024), b""):
        digest.update(chunk)
    if digest.hexdigest() != "de79fc15c22db656a20b29639423c03d8ace30b2b52f0d7a65521a08f2e768af":
        raise SystemExit("Wrong base archive")
    file.seek(0)
    with tarfile.open(fileobj=file, mode="r:gz") as archive:
        archive.extractall(".", **({"filter": "fully_trusted"} if hasattr(tarfile, "fully_trusted_filter") else {}))
PY
python3 export_base.py e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4 base-e48fb08b
```

`export_base.py` recalculates the full source tree from the extracted file bytes, modes and symlink targets.

## Repeat the composition proof

```sh
python3 integration/prove.py "$(python3 integration/machine.py local base)" "integration/proof-$(date +%Y%m%dT%H%M%S)"
```

The proof verifies the sealed input before and after. It compiles and executes the real `Select` and `SelectTrigger` TSX against stand-ins for NSH host primitives. It checks the base, the two edits separately, a same-file merge, an overlapping edit, an interaction with an unrelated third author, a setup error, and an unchecked preview. It records the last-good pointer digest before and after the negative cases. Use the live or native adapters to prove how a composed build behaves in the application.

The private regression proofs take a JSON receipt path in an existing evidence directory:

```sh
python3 integration/prove-isolation.py integration/isolation-proof.json
python3 integration/prove-merge.py integration/merge-proof.json
python3 integration/prove-bridge.py integration/bridge-proof.json
```

The isolation proof covers empty directories, source tampering, missing failure identifiers, nested stores, case-folded path aliases, validator access to store status, stale promotions, file-to-directory edits, symlink loops and missing coverage. The merge proof compares both author orders with an exhaustive reference over short repeated lines, including missing final newlines. The bridge proof cuts a two-file upload, checks that the previous candidate remains accessible, and resumes with only the missing file.

`integration/prove-snapshot.py` checks source verification after symlink replacement, inode reuse, corrupt cache files and races between stat and read. `integration/measure-routes.py RUN_ID RECEIPT` measures adapter startup from the Mac and full versus cached verification on the assigned hosts. The first verification reads file contents; a warm one reuses hashes only for unchanged inode and nanosecond metadata. Live requests to the already-running, pinned server skip the tree scan when they do not read source. A fresh `serve` and an edit reading from the tree still verify the preview.
