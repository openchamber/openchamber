# Maintaining the NSH lab

[START.md](START.md) owns the author workflow. The [command map](README.md) links to the [loop reference](loop/README.md). This page follows one change from a Mac copy through the Linux worker (BB) to the next test baseline.

## Copy and worker lifetime

The Mac copy holds the proposed source. [The client](loop/loop) snapshots it with a temporary Git index so untracked additions and deletions participate without changing the author's index. [The worker](loop/worker.py) mounts a writable overlay per copy over a prepared commit. Only differences occupy the private layer. The shared account assumes trusted authors. Use synthetic data and disposable projects.

A worker folder stays on the tip it started from until its owner runs `loop update` or nobody uses it for 12 hours. The sweep closes a folder already after two idle hours if folders and archives on older bases hold more than 5 layers of compiled Rust, or if under 60 GiB of disk are free: archives first, then the folders that rested longest, and only where that frees a layer. An archive keeps its own files and shows the newest base under them. In both cases the sweep closes it, so that its tip and layers can go, and archives it first if a shell or an interrupted transfer left something there. The copy on the Mac is not touched until its next command. If its own base is gone too, that command first moves its edits to the newest sealed tip as `loop update` does, and overlapping edits stop it. A copy with commits or a merge of its own stays as it is, and what landed since counts as its edits. `land submit` moves nothing and leaves the checks to the round. While it is behind, each command says how many landings landed since and which of the edited files they changed. A new folder starts from the landed commit under the copy's edits, or from the newest tip if that one is not sealed. The client and worker check the synced tree before synchronizing. An interrupted transfer can leave files on BB that the Mac has never seen. Stop on it and use `loop inspect 'COMMAND'` to read them without syncing. `loop update` merges local edits onto the newest sealed tip (with `--latest` onto the branch), keeps a backup ref and leaves the edits unstaged. Overlap stops the merge before changing local files.

`loop update` archives the old folder under `saved/` in `~/oc-workers/nsh-loop` on BB. It leaves out Cargo's output, and the unpacked React layouts unless one was measured again; the next build or test there makes them again. If a shell ran in the folder, only what Cargo itself makes goes: `build`, `incremental`, `deps`, `examples` and `.fingerprint` of each profile, its lock files, and programs and libraries with their `.d` list. Every other file there stays, because the shell may have made it. `loop saved` lists the IDs for this copy with their size and when each one goes. `loop inspect ID 'COMMAND'` opens the corresponding archive. Move any source edits back to the Mac explicitly. `loop update --archive` also saves a folder on an unchanged base. `loop close` deletes the current worker folder. Archives and the runner's separate `test-reports/COPY/RUN/` survive it.

An archive also keeps its base tip. That costs what the tip does not share with others: a few megabytes, or about 0.9 GB for one sealed before tips shared files. So archives are deleted when the copy lands or `land drop` removes it. `land drop` deletes the current worker folder too. The sweep deletes the rest: 24 hours after the last use when a shell ran in the place, because only then can it hold files the Mac never had, and 3 hours after it otherwise. `loop inspect ID` starts that time again. `loop saved --delete ID` or `--all` deletes them at once.

`loop --own-kit` is for people who change the loop. It runs the kit of a copy in a second, disposable place, `work/COPY_ownkit`, inside a mount namespace that the installed worker builds with the shared folders read-only. `loop close`, `loop update` and the sweep after three idle hours delete that place without archiving it. See [what it may write](loop/README.md#change-the-loop-itself).

## Incremental native builds

Cargo fingerprints include paths. [The build helper](land/build) presents a stable path inside each mount namespace. The sealed tip supplies compiled dependencies. Each overlay has its own writable outputs and Cargo locks, so two authors can compile against the same inputs concurrently.

The worker tracks Rust, engine patch and opencode-kit inputs. A change triggers compilation inside the loop. `NSH_LOOP_PROFILE` must reach the build through the privilege boundary: it enables incremental compilation and disables web LTO, with 64 codegen units and optimization level zero. A profile mismatch defeats cache reuse. `loop types` refreshes declarations, `loop test` compiles a native test host first when native inputs differ from the tip, and `loop show` rebuilds the web runtime. A passing native test can therefore leave an already open page on older code.

## Landing and paired evidence

`loop pair` uses the ordinary compiler even where `show` or `bundle` can patch a string. After `loop sh` it can use a separate checkout so worker-only edits cannot enter the proof. The client saves the completed comparison by Git tree under `~/.openchamber-nsh/land/pairs/`. A failed or incomplete run cannot authorize submission. Neither can anything run with `--own-kit`: the installed worker leaves its verdict out of the download, so no receipt can be made of it. Its results are for judging the kit, not the app.

[The queue](land/land.py) requires React and NSH evidence from the copy, including documentation changes. It is for the final tree, or for an earlier one when the edits after it [do not change what is drawn](land/README.md#an-earlier-pair). An observed difference needs a verified explanation via `--accept-diff`. The change lands on this evidence, also when others landed meanwhile. Its pair [plays again on the branch afterwards](land/README.md#replays-after-the-landing), and a difference that stays takes the commit at fault back.

[The landing worker](land/worker.sh) checks the batch, packages it and runs a Chrome smoke test before the push to `port/nsh`. Its test gate runs touched test files. For NSH it compares active cases and failure counts per file with the parent baseline, running the parent files when the baseline is absent. Missing cases require evidence of a title change. Incomplete candidate files fail. New files and files with an unusable parent report must pass. UI tests run separately with Bun.

## Affected tests and baselines

During publication, before swapping the static site, the worker refreshes the loop kit and writes the target commit to `desired` under `~/oc-workers/nsh-loop`. When nothing landed since the last tip that has to be compiled or generated, a seal takes about half a minute: it copies the last tip, brings the landed files into it as a place does with an edit, and bundles once. `PLAIN` in [worker.py](loop/worker.py) names such paths. If the new code uses a part of NSH or a picture that the last tip's package lacks, the tip is packaged whole. Otherwise it prepares dependencies, generated files, native builds, React and seeded sessions, in about four minutes when no Rust changed. New Rust takes longer, so a landing that has some starts compiling it together with its verification (`worker.py ahead`), and the seal then waits only for the rest. If that fails, the seal compiles it. The previous `tips/current` stays usable until the replacement is ready. A newer target can supersede an unfinished seal. The installed kit can therefore be newer than the runner in a mounted checkout.

The last step of a seal turns every file equal to the previous tip's into a hard link to it, except Cargo's output and `*.tsbuildinfo`. A tip then adds a few megabytes instead of 900. A write into one sealed file would change it in every tip that shares it, so two things refuse that. Places see `tips` read-only. The files of a tip's `site` and `template` belong to root, because places and archives hold hard links to them outside `tips`: replace such a file, never write into it. A place mounted before this rule is mounted again by its next command, and until then seals share nothing. `seal.log` says how much each tip shared, or which places held it up.

Publishing a seal queues `tips/SHA/record.json` with the previous sealed SHA. A record that has not started when a newer tip is sealed is dropped: the newest one takes over its `previous`, so it covers those changes too, and `tips/SHA/skipped` names it. A copy on a skipped tip [compares with the last record before it](loop/tests/README.md#a-tip-without-a-record). A record starts when no author command waited over 30 s in the last 15 minutes, or when the last record is three hours old. Recording runs in a clean overlay under `record.lock`. It shares [the pool of 16 test files](loop/tests/README.md) with interactive runs and the landing gate, and gets at least 4 of them. The worker invokes `python3 -B tools/nsh-lab/loop/tests/run.py --record SHA --changes PATH` from the checkout root. `NSH_TEST_TIP` identifies the previous seal. `NSH_TEST_CHANGES` names a JSON array of changed repository paths including deletions. For an interactive run the base is the copy's sealed tip and the paths describe the author's edits.

`loop test` runs the 40 affected files closest to the edit, `loop test --wide` all of them, and the record of the landing runs the affected files once. [The selector](loop/tests/baseline.py) intersects changed paths with dependencies captured by the bundler, including apps opened by tests. It adds new, edited and incomplete tests. Account for runtime file reads explicitly in the selector. Global inputs such as engine patches and our Rust crate invalidate the suite. Runner code runs a sample first. The exception is `.rs` files under `src/sync` and `src/transcript` of `openchamber-native`: they select the tests whose bundle imports the crate. So do recorded fixtures: they select the tests whose bundle names their folder. While a tip has no baseline, tests compare with the last recorded commit before it.

[The runner](loop/tests/run.py) carries forward unaffected results, replaces rerun entries and omits deleted tests. A documentation edit can therefore produce a complete new baseline with zero tests rerun. A complete report can contain failed assertions. Empty results or a file-level failure block publication. The runner atomically replaces `test-results/SHA.json.gz` only after validation. Interactive runs compare normalized failure signatures against that file. See [report interpretation and React captures](loop/tests/README.md).

## Trace a missing baseline

On BB, use `~/oc-workers/nsh-loop` and full commit IDs for `SHA`.

1. Compare the contents of `desired` and `tips/current` (both regular files) with `git rev-parse origin/port/nsh` in a fresh Mac landing copy. If they differ, inspect `seal.log` for the target or a newer replacement. A successful push alone does not mean the seal is ready.
2. Check `test-results/SHA.json.gz`. If absent and `tips/SHA/skipped` exists, there will be none, and tests compare with the last recorded commit before it. Otherwise inspect pending `tips/*/record.json` in `queued` order. Only the oldest job can start, so a later seal can reuse its results. Check its `previous`, `attempts` and `retry` fields and `record-SHA.log`. With `attempts` 0 and no log it waits for a quiet moment, at most until the last record is three hours old. The printed report directory holds `results.partial.jsonl` during a run.
3. Check free space and the sweep below. Scheduling pauses below 46 GiB free. The sweep retries failed jobs with increasing delays up to one hour. Keep pending jobs and their bases intact. Completion means the official compressed report exists for the intended SHA. Private test reports cannot substitute for it.

## The second machine

[second.py](loop/second.py) lends a second Linux machine to `pair`, `recapture`, `types` and `test` with named files. It has the account, the paths, Chrome and the fonts of BB, and the sealed tips. Of what Cargo compiled it gets only the test host, 700 MB for each version of our Rust. Receipts and stored layouts go to the author's Mac as before, records and landings stay on BB, so the queue asks for the same evidence.

- **Tips.** After each seal, and from the sweep, BB runs `second.py mirror`, which copies the newest tip and those that places used within a day. See `mirror.log` in `nsh-loop`. A tip appears there in one rename, or not at all.
- **Same verdict.** The same mirror brings the records (`test-results`), the landed history (`nsh-land/repo`) that finds the nearest record for a tip without one, and marks which records are still to come. It runs after every finished record too. Until it has, a test there is judged by the older record. Tests get no room there when the last complete mirror is over two hours old. A record never starts there. Files that came out differently without a reason go back to BB as `racy.json`, for the next record.
- **Same look.** Each mirror run hashes Chrome, the font files, the fontconfig rules and what `fc-match` chooses on both sides. If they differ, the other machine writes `unfit` and takes no work until they agree.
- **Room.** The client asks `second.py offer` before it sends anything. An offer needs the copy's base and a yes from the machine's own [admission](loop/admission.py): the command would start at once. A pair or recapture must also leave room for a run of tests. The server gets the command otherwise.
- **The line.** A command that waits on BB still goes over: the first such one in BB's line runs `second.py ask`, one question for all of them every few seconds, and those that got room leave the line with exit code 96, on which the client starts them there. While that line was just refused room of a kind, nobody else gets it, except one replay of a landed pair in ten minutes. `ask-failed` in `nsh-loop` has the last question without an answer.
- **Failure.** Only a finished comparison or reading counts. After a lost connection, a memory kill, a failed build or a refusal the client starts from nothing on BB.
- **Tests and types.** The client sends only runs of 1 to 40 named files, without options. A copy where `loop sh` or `loop inspect` ran stays on BB, because they may have changed files that Git on the Mac never sees. An offer lets in runs of six test files together, and one run gets four. A result counts only with `verdict.json`, which the worker writes at the end of a complete run. The reports come to the Mac with it.
- **Places.** Each belongs to one command and goes with it. The sweep there deletes what a killed client left after two hours.

To switch it off, delete `~/.openchamber-nsh/second.sh` on the Mac, or `second.json` in `nsh-loop` on BB to stop only the copying. Without copying, tests there stop after two hours and everything else as copies move to newer tips.

To set one up: Ubuntu of BB's release, x86-64, passwordless sudo, an account with BB's name and user ID with lingering enabled, `MemoryMax` for `nshbuilds.slice` in its user units, a timer for `kit/worker.py sweep`, and BB's `/usr/share/fonts` and `/etc/fonts` in place of its own. Copy `nsh-land/env.sh`, `nsh-land/chrome`, `~/swarm/tools` and `~/swarm/chrome-bin` by hand. Create the empty folders of `nsh-slots` (`1`, `keys`, `layers`, `runs`, `requests`, `line`, `waiting`, `declarations`). Then write `second.json` on BB (`ssh`: the command as a list, `host`) and `second.sh` on the Mac, which runs its argument there as that account.

## Disk and idle cleanup

On BB, `systemctl --user is-active nsh-disk-sweep.timer` should print `active`. The timer runs every five minutes. Check `~/oc-workers/nsh-land/disk_sweep.args` for the effective thresholds and exclusions and `~/oc-workers/nsh-land/disk_sweep.log` for actions. The installed arguments override script defaults.

[The sweep](land/disk_sweep.py) invokes loop maintenance first. It stops idle processes while keeping author files, closes [places idle for 12 hours](#copy-and-worker-lifetime), drops Cargo's output from places idle for two hours (after a shell [only what Cargo itself makes](#copy-and-worker-lifetime)), retries missing seals and records, and prunes obsolete tips only when current work, archives and pending records no longer need them. It deletes [expired archives](#copy-and-worker-lifetime) first. Cache cleanup targets regenerable build output outside protected folders. It checks Cargo locks and running programs before deleting profiles. Test bundles have their own idle cutoff because Cargo locks do not protect them.

## Prepare the machine map

For a separate [offline adapter installation](adapters.md), start from `config/machine.example.json`. Each machine reads its own `~/.config/nsh-lab/machine.json` or absolute `NSH_LAB_CONFIG`. Set `local` to the machine's role and use absolute paths for the installation, base and proof inputs. Keep these roots separate. Use existing host-key-verified SSH aliases. A local map override does not travel over SSH.

From a verified `tools/nsh-lab` source distribution, `python3 -B deploy.py install` requires a fresh destination. Run `python3 -B deploy.py verify` there before switching maps. The inventory detects drift. Obtain the distribution and expected input digest through trusted channels.

## Prepare worker inputs

Follow [offline bootstrap](bootstrap/README.md) for the pinned adapter inputs and verification. The adapter export is independent of the loop's moving tip. For shared gallery and replay proofs, [attestation](integration/attestation.py) reads a separate signing key at `probe-identity/ed25519` beside each worker's map. Keep private keys on their workers. Verify public keys independently and put each `ROLE ssh-ed25519 PUBLIC_KEY` entry in `trusted-probes/gallery.signers` or `trusted-probes/replay.signers` beside BB's map.

## Update the inventory

From the root of a clean POSIX landing copy, regenerate the inventory after changing any listed file, including these documents:

```sh
python3 -B tools/nsh-lab/deploy.py inventory > tools/nsh-lab/sources.json
python3 -B tools/nsh-lab/deploy.py verify --source
```

Check that verification reports `verified: true` and that only intended paths changed in the inventory. Include it in the tree before running the final pair.
