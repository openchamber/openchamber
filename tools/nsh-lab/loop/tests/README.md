# NSH headless tests on BB

From a landing copy, run `loop test` for the tests of your edit, `loop test tests/ui/button.test.tsx` for one file, `loop test --wide` for every affected file or `loop test --all` for a full run. The command says how many files it left out. The next record of the branch runs those.

`loop test` without a name runs the own tests of each component you edited, 200 files at most: they have its name. If a part of a component has no test, it runs those of the files that import it. A source that more than five files import is shared code, and so are our Rust, patches and themes. For these it runs the closest of all affected files, 40 together with the own tests, and at least 20 beside many components. That holds also when the last record is older than something every test depends on: the closest files run, and the clean base answers for those that fail. If nothing could be chosen, the command says `NO TEST RAN` and why, and `land finish` stops until you name files with `--test`. An edit that no test reads, such as one of the lab, passes with the same words.

Paths may also start with `packages/nsh/`. While the tip has no baseline yet, `loop test` [compares with the last record before it](#a-tip-without-a-record).

| Label | Meaning | Exit code |
| --- | --- | --- |
| `NEW` | The clean commit doesn't fail this way, and every run here did. | 1 |
| `UNSTABLE` | The clean commit doesn't fail this way, and only some runs here did. The line says how many. | 5 |
| `KNOWN` | The clean commit fails this way too, and the line names it: `fails on the base 926c174340 too`. Not yours. `one of 2 recorded ways` means that the test never passes there and fails in more than one way. | 0 |
| `KNOWN-FLAKY` | The clean commit passes, but failed this way in at least two runs of its record. The line compares how often it failed here and there. Exit 5 when it failed in every run here. | 0, 5 |
| `FIXED` | Fails on the clean commit and passed here. One pass proves little for a test that races. | 0 |
| `FAILED` | There is no baseline to compare with. | 1 |
| `NEW?` | Only from `loop test` without `--sure`. The base has not shown this failure so far, but something the file reads landed since. Most likely yours. | 1 |
| `UNKNOWN`, `LOST` | See below. | 1, 3 |

The run exits with the most serious code: 3, then 1, then 5. A test that fails only sometimes can also pass in your single run, and nothing shows it then. When your edit touches timing, run the file several times.

Failures match by test name, message and stack. In messages these may differ: clock times and a date before one, durations such as `2h 5m`, the relative times of the app's English dictionary such as `in 2m`, `3w ago` or `just now`, a lone `5m` or `12.3s` that is a whole text, and which line the app picks at random from `packages/ui/src/lib/easter-eggs/copy`. A project or number inside such a line still has to match, and so does everything else on the screen or in a list, including sizes, counts and colors. In stacks, line numbers count only in the test file itself, so editing a shared helper keeps known failures known.

`loop test` runs each file once, so an author at work sees a failure as soon as it happened. `loop test --sure FILE` and `land finish` find out more: files with new failures run twice more, three runs in total, to tell `NEW` from `UNSTABLE`. Files with known flaky failures join them while there is room for 40 files. With more than 40 new ones nothing is repeated and all count as `NEW`. A file that did not complete is not repeated either. A process lost in a repeat runs once more, and only a second loss ends the run with 3.

The landing gate counts failures per file and leaves out those it finds recorded as `KNOWN-FLAKY`. Another failure of the same test still counts. The repeats are in `repeats.json.gz` beside the report.

All copies share a pool of 16 test files, because 16 of them, beside pairs and builds, keep the processors of BB about 90% busy. A file takes up to 1.35 GiB while it is bundled, 0.3 GiB on average, so at most 4 files of a run bundle at the same time (`BUNDLING` in `run.py`; a landing has no such limit). A run alone uses 10 (`--jobs`, up to 16); several runs get equal parts, and the record of a new tip never less than 4. The whole suite needs about five hours of one place, so a run that has 4 takes about 80 minutes. When its `loop` command is stopped or loses the connection, the run ends and gives its places back. The landing gate counts too. While nothing of your run runs, it prints `Queued for ...` with its number in the line every 30 s and starts by itself. Checkouts from before the pool don't count in it. [The second machine](../../DOCUMENTATION.md#the-second-machine) lets in runs of 6 files together.

`LOST` marks a file whose process was killed or starved by the worker, and the run ends with `INFRASTRUCTURE FAILURE`, the files to run again and exit code 3. It says nothing about your edit. A record runs its lost files once more and is then published; a file lost twice is stored in it as not run. Until a later record finishes that file, its failures print `UNKNOWN` instead of `NEW` or `KNOWN` and the run exits unsuccessfully.

The printed `Report:` directory on BB contains `results.json.gz` with dependencies, timings and logs for failed tests. During an incomplete run, `results.partial.jsonl` contains one line per completed file. These live outside the overlay in `nsh-loop/test-reports/COPY/RUN/`, so a tip change or `loop close` leaves them intact.

React captures are versioned in `packages/nsh/tools/test-layouts/react.jsonl.xz`. The runner unpacks them on first use, when the archive digest changes or a `.layout.json` path changes. It restores missing files and refuses to overwrite conflicting data. An old copy can still hold stale layouts. Preserve any local work, retry in a fresh landing copy and investigate conflicting captures before recording a baseline.

`test_sweep.py` checks the sweep that reads many of them again, and `node --test tools/nsh-lab/loop/tests/test_registrations.mjs` that every registration leads to a fixture that exists.

Compare reference boxes with `expectReactBox` from `tests/helpers/react-box.ts`. Chromium's `getBoundingClientRect()` returns fractional CSS pixels. NSH's layout engine rounds the absolute top and bottom before subtracting, so a height difference strictly below 1 px is within rounding error. A difference of 1 px fails. Widths and positions compare exactly. `expectReferenceBoxes` compares effective opacity at the native float32 precision. A box React reports as 0 px high may have no frame in NSH; any other missing frame fails. React's colors are read off a canvas, which keeps them premultiplied in 8 bits, so `fill`, `background`, `backgroundColor` and `hover` compare in that form: a translucent `#2625210a` equals `#1a1a1a0a`, while alpha and opaque colors match exactly. Letter case and a written-out `ff` alpha don't matter. Other keys, such as `active` and `dot`, compare as text. `visual_backlog.py` follows the same rules.

## Backlogs

Run `python3 -B tools/nsh-lab/loop/tests/visual_backlog.py REPORT.json.gz BACKLOG.json` on the saved report, preferably the complete sealed report. `differences` lists failing properties by area, component, state ID and theme with the test that produced them. `null` is a measured empty fill. `missingMeasurements` lists queries that supplied no value, including missing boxes with zero reference height. `unresolved` keeps visual assertions without enough information to identify a state, property or theme. The index covers failures reached by the tests: an earlier assertion can stop a test before it visits later states.

Count failing cases from the report's `results` by file and test name. One case can produce several property rows and occur in multiple lists. Check both incomplete lists before assigning visual work. Inspect remaining failures with their logs: a missing fixture or provider can look like broken app behavior. The seal publishes the report only; separate behavior classifications and area lists are snapshots. Recheck each assignment against the current seal.

## Execution

Each test file has its own native test host, bytecode and source maps. The bundler reads the exports of our Rust from `.nsh/rust/description.json`, which `nsh test` writes together with the host. `.nsh/rust-describe/description.json` belongs to `nsh check` and `nsh package` and may describe other Rust. NSH's test protocol requests a bundle for the test and for the apps it opens. For the shared harness we generate a smaller registry from its imports and the unit's `registration.md`. Tests using several fixtures may need an entry in `PAGES` in `engine.py`. The original harness supplies the wrapper. The host is the native test executable prepared at seal, by `loop test` after a Rust edit or by `NSH_TEST_NATIVE=1`. File timeout, startup and bundle errors are failures even if the file already reported some passing cases.

## A tip without a record

A tip that was skipped never gets a record, and a copy can stay on it. A new tip has none until its record is done. `loop test` then compares with the last recorded commit before it. A result from there counts only for a test file that nothing landed in between can reach, by the same rule that selects affected tests. For the other files, a failure counts as `KNOWN` when the clean base showed the same one to the word the last time it ran the file: in that record or in the answer to somebody's question on a landing after it. A failure that only one such answer shows does not count yet. On 24 December the clean base confirmed 646 of 653 such failures. A landing that worked on the component since may have repaired it. The line then says `but its component landed since`, the clean base runs the file too, and `--sure` and `land finish` wait for that.

What is left has to run on the clean base too. `loop test` starts that in the background, calls the failures the base has not shown `NEW?` and names how many files it asked about. Of 194 such failures 165 were the author's. A later run has the answer. `--sure` and `land finish` wait for it. They run there once, in a place without your edits, and the failure is then `NEW` or `KNOWN` like with a record. A file that races, or whose failure the older record shows as flaky, runs there five times. Two are enough if both end the same way, show every failure that was asked about, and no record saw that failure come and go. The answers are kept per base and file in `nsh-loop/test-answers`, so the next copy on that base gets them at once.

With `--sure`, `UNKNOWN` and exit 1 are left for more than 40 such files, for a file that did not finish on the clean base, and for `loop --own-kit test`, which may not write the answers. `labels.json` beside the report counts the labels and names the files that the clean base answered.

`loop test` without files also runs the tests of a landed source in which the name of an edited file stands, because the older record doesn't know what that source imports now. A new import that leads to the edit through a third file escapes this; the record after your landing runs those tests. It adds tests that the record doesn't have too. Landed Rust, engine patches or data select no further tests, but can leave no old verdict standing, so every failure is asked on the clean base. Only `.rs` files under `ext/openchamber-native/src/sync` and `src/transcript` are narrower: tests whose bundle doesn't import `openchamber-native` keep their verdicts. A test file that only you added is judged as usual.

The command ends with 4 and asks for `loop update`, or to wait for the record, which can take over three hours while many copies work, when there is no earlier record, and with `--wide` also when both your edit and something landed reach every test, such as `bun.lock` or the translations: the whole suite would run without a verdict. The closest tests and named files still run then.

## A test in an archived place

An archive has its edits. It usually lacks the unpacked layouts, which the runner restores, and Cargo's output, which stays only if a shell ran in the place. The shared folders lie elsewhere seen from there, so name the bundler and the pool of test processes that all copies share, and let the run build the test host first:

```sh
~/.openchamber-nsh/loop inspect ID 'NSH_TEST_NATIVE=1 NSH_TEST_BUNDLER=$LOOP_WORK/../../../tools/test_bundle NSH_TEST_POOL=$LOOP_WORK/../../../test-pool NSH_TEST_REPORTS=$LOOP_WORK/reports python3 -B tools/nsh-lab/loop/tests/run.py FILE'
```

Without `NSH_TEST_NATIVE=1` a place with a Rust edit would run on the tip's test host. The run compares with nothing, so every failure counts.

## Worker setup

Use the same NSH 0.9.0 workspace, Rust toolchain, cached crates and build slice as the live bundler. On BB, with Cargo on PATH:

```sh
systemd-run --user --scope --slice=nshbuilds.slice bash tools/nsh-lab/loop/tests/install.sh \
  "$HOME/oc-workers/nsh-proof/jobs/live-stand-helper/engine" "$HOME/oc-workers/nsh-loop/tools"
```

Reinstall after changing `test_bundle.rs` or `chunk_gates.rs`; a third argument, `test_bundle` or `chunk_gates`, builds only that one. The pass for the second machine takes both there. `chunk_gates` tells which parts of the engine each chunk of a bundle needs, by the rules of `nsh package`. After an NSH upgrade compare it with `GatePlan` in nsh-cli, and its answer for a tip whose page says `"linked": true` with the `chunkSides` of that page: they must be equal.

This builds a helper against NSH's existing crates in a temporary workspace. It uses the bytecode version, UI registry and test protocol of this pin. Upgrade the helper and `engine.py` together with the native host.

## Baselines

`NSH_TEST_TIP` identifies the sealed base by its full commit ID. `NSH_TEST_CHANGES` points to a JSON array of repository-relative paths, including removed files. The selector uses what the bundler read in the previous run, including apps, plus harness registrations, new tests and files that could not complete. Native changes invalidate the full suite. A change of the runner runs a sample of 48 files. If one of them comes out differently or reads other files, twice, the record runs the whole suite. Edits of `.rs` files under `ext/openchamber-native/src/sync` and `src/transcript` select only the tests whose bundle imports `openchamber-native`, because nothing else can call them. A recorded fixture in `packages/nsh/tests/fixtures` selects the tests whose bundle names that folder, and the whole suite if our Rust has the fixture built in, as it has `transcript-small`. Other paths read through runtime file I/O must be covered separately in `baseline.py`.

Only the seal should run `python3 -B tools/nsh-lab/loop/tests/run.py --record SHA --changes PATH`. It carries forward unaffected files from the previous tip, drops removed files and atomically publishes the complete report under `nsh-loop/test-results/SHA.json.gz`. A record is published in two stages. After the first pass it has results without new flaky failures, and `SHA.unsettled` lies beside it; `loop test` says so when it compares with one. Files that came out differently than in the previous baseline then run again, and those that also differ between these runs up to four times, five runs with the first. Known races wait for an idle machine, see below. A test that both passed and failed is stored as passing; a failure seen at least twice goes to `flaky` with its count, one seen once is dropped. A test that never passed keeps its most frequent failure, and every other one seen at least twice goes to `ways`. While such a test has a failure seen only once, its file runs again, up to 12 repeats. The second publication replaces the first and removes the marker. Just before that the record writes `SHA.new.json`: the tests that fail in all its runs and did not fail that way in the record before, each with the landed commits that can reach its file and the number of runs that showed it. The list is empty if nothing broke. `previous` in it is the record it compared with. If the repeats are interrupted, the next attempt runs only them; after three failed attempts the first stage stays, with its marker, so that later tips get their records.

Some files race: the same code passes once and fails the next time. The record learns them over several tips. They are listed in `racy.txt`, and in `test-results/racy.json`, where a record adds every file whose clean runs disagreed. `loop test` notes a file that came out differently than on the clean commit although your edit doesn't reach it, as `racy.json` beside its report, and the next record adds that too. Those that came out as before repeat only while more than 60% of the processors are free, which the record checks before every 32 files, and while no other tip waits. One that came out differently repeats at once. When a landing changes the inputs of a racy file, it starts afresh with five runs, and until it has had them its earlier flaky failures keep their name. A landing that changes only the runner leaves the code alone: the new runs decide what a test does now, and the earlier ones, kept as `earlier`, still name its flaky failures until there are 30 new runs. A test that never passed before and passes now was repaired, so its old failure is forgotten. Otherwise its earlier clean runs still count, kept as `seen` in the baseline, and each record adds up to four until there are 30. A file whose 30 runs all agree leaves the list until a later note or record brings it back. What a busy machine or a waiting tip leaves out, later records add. A place where a shell ran notes nothing, because its edits may be unknown.

The number of processes and the timeouts decide which tests race. They are in `pool.py` (16 shared, at least 8 for a landing and 4 for the recorder) and `run.py` (10 jobs, 360 s a file). A change to these two, `engine.py`, `baseline.py`, `test_bundle.rs` or `install.sh` runs the sample, and every file if the sample differs. The memory limit of the build slice, `worker.py` and `land/` don't do that. If a change there moves timing, land it together with an edit of one of the files above. A sample can miss tests that only got slower.

When the parent of a landing was skipped, the gate runs the touched files on the parent once and takes known flaky failures from the nearest recorded ancestor, for files whose inputs did not change since. A failure still needs two of these runs before it counts as known.

Omit `--changes` for a full recomputation. Use `NSH_TEST_BASELINES` for isolated experiments. A failed assertion in a seal is available for comparison; a host failure always stays red.

Run `python3 -B tools/nsh-lab/loop/tests/test_baseline.py` to check selection and comparisons locally, `test_base.py` for places on an older tip and the record they borrow, `test_tips.py` for the files sealed tips share, `test_pool.py` for the pool and lost processes, `test_memory.py` for the queue for memory and what a kill is called, `test_host.py` for the Rust the test host is built from, `test_captures.py` for the React references that `loop recapture` stores, `test_compare.py` for the table of `loop compare`, `test_ownkit.py` for what `loop --own-kit` may and may not do, and `test_replay.py` for what the landing queue makes of a replayed pair. `node --test tools/nsh-lab/loop/tests/test_motion.mjs` checks how movements are compared, and `test_held.mjs` beside it checks the clock of `loop pair --held`.
