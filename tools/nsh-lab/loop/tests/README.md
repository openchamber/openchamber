# NSH headless tests on BB

From a landing copy, run `loop test` for affected tests, `loop test tests/ui/button.test.tsx` for one file or `loop test --all` for a full run. Paths may also start with `packages/nsh/`. The test process exits unsuccessfully for new failures. A `KNOWN` line includes the failure from the sealed commit; a change to the test name, message or stack counts as a new failure. While the tip has no baseline yet, `loop test` asks for file names and prints how far its record is; all failures count then.

All copies share a pool of 16 test files, because a file takes about 1.35 GiB while it is bundled and builds have 28 GiB together. A run alone uses 10 (`--jobs`, up to 16); several runs get equal parts, except that 8 are kept for the record of a new tip. The landing gate counts too. While nothing of your run runs, it prints `Queued for ...` with its number in the line every 30 s and starts by itself. Checkouts from before the pool don't count in it.

`LOST` marks a file whose process was killed or starved by the worker, and the run ends with `INFRASTRUCTURE FAILURE`, the files to run again and exit code 3. It says nothing about your edit. A record runs its lost files once more and is then published; a file lost twice is stored in it as not run. Until a later record finishes that file, its failures print `UNKNOWN` instead of `NEW` or `KNOWN` and the run exits unsuccessfully.

The printed `Report:` directory on BB contains `results.json.gz` with dependencies, timings and logs for failed tests. During an incomplete run, `results.partial.jsonl` contains one line per completed file. These live outside the overlay in `nsh-loop/test-reports/COPY/RUN/`, so a tip change or `loop close` leaves them intact.

React captures are versioned in `packages/nsh/tools/test-layouts/react.jsonl.xz`. The runner unpacks them on first use, when the archive digest changes or a `.layout.json` path changes. It restores missing files and refuses to overwrite conflicting data. An old copy can still hold stale layouts. Preserve any local work, retry in a fresh landing copy and investigate conflicting captures before recording a baseline.

Compare reference boxes with `expectReactBox` from `tests/helpers/react-box.ts`. Chromium's `getBoundingClientRect()` returns fractional CSS pixels. NSH's layout engine rounds the absolute top and bottom before subtracting, so a height difference strictly below 1 px is within rounding error. A difference of 1 px fails. Widths and positions compare exactly. `expectReferenceBoxes` compares effective opacity at the native float32 precision. A box React reports as 0 px high may have no frame in NSH; any other missing frame fails. React's colors are read off a canvas, which keeps them premultiplied in 8 bits, so `fill`, `background`, `backgroundColor` and `hover` compare in that form: a translucent `#2625210a` equals `#1a1a1a0a`, while alpha and opaque colors match exactly. Letter case and a written-out `ff` alpha don't matter. Other keys, such as `active` and `dot`, compare as text. `visual_backlog.py` follows the same rules.

## Backlogs

Run `python3 -B tools/nsh-lab/loop/tests/visual_backlog.py REPORT.json.gz BACKLOG.json` on the saved report, preferably the complete sealed report. `differences` lists failing properties by area, component, state ID and theme with the test that produced them. `null` is a measured empty fill. `missingMeasurements` lists queries that supplied no value, including missing boxes with zero reference height. `unresolved` keeps visual assertions without enough information to identify a state, property or theme. The index covers failures reached by the tests: an earlier assertion can stop a test before it visits later states.

Count failing cases from the report's `results` by file and test name. One case can produce several property rows and occur in multiple lists. Check both incomplete lists before assigning visual work. Inspect remaining failures with their logs: a missing fixture or provider can look like broken app behavior. The seal publishes the report only; separate behavior classifications and area lists are snapshots. Recheck each assignment against the current seal.

## Execution

Each test file has its own native test host, bytecode and source maps. NSH's test protocol requests a bundle for the test and for the apps it opens. For the shared harness we generate a smaller registry from its imports and the unit's `registration.md`. Tests using several fixtures may need an entry in `PAGES` in `engine.py`. The original harness supplies the wrapper. The host is the native test executable prepared at seal or by `NSH_TEST_NATIVE=1`. File timeout, startup and bundle errors are failures even if the file already reported some passing cases.

## Worker setup

Use the same NSH 0.9.0 workspace, Rust toolchain, cached crates and build slice as the live bundler. On BB, with Cargo on PATH:

```sh
systemd-run --user --scope --slice=nshbuilds.slice bash tools/nsh-lab/loop/tests/install.sh \
  "$HOME/oc-workers/nsh-proof/jobs/live-stand-helper/engine" "$HOME/oc-workers/nsh-loop/tools"
```

Reinstall after changing `test_bundle.rs`. This builds a helper against NSH's existing crates in a temporary workspace. It uses the bytecode version, UI registry and test protocol of this pin. Upgrade the helper and `engine.py` together with the native host.

## Baselines

`NSH_TEST_TIP` identifies the sealed base by its full commit ID. `NSH_TEST_CHANGES` points to a JSON array of repository-relative paths, including removed files. The selector uses what the bundler read in the previous run, including apps, plus harness registrations, new tests and files that could not complete. Native or runner changes invalidate the full suite. Paths read through runtime file I/O must be covered separately in `baseline.py`.

Only the seal should run `python3 -B tools/nsh-lab/loop/tests/run.py --record SHA --changes PATH`. It carries forward unaffected files from the previous tip, drops removed files and atomically publishes the complete report under `nsh-loop/test-results/SHA.json.gz`. Omit `--changes` for a full recomputation. Use `NSH_TEST_BASELINES` for isolated experiments. A failed assertion in a seal is available for comparison; a host failure always stays red.

Run `python3 -B tools/nsh-lab/loop/tests/test_baseline.py` to check selection and comparisons locally, `test_pool.py` for the pool and lost processes, `test_captures.py` for the React references that `loop recapture` stores, and `test_ownkit.py` for what `loop --own-kit` may and may not do.
