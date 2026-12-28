# Landing a change

`land` takes finished changes from agents to a commit on `origin/port/nsh` and to the web preview. It runs on the client machine, which alone can push to GitHub. The build worker only receives commits over SSH. How to use it is in [the `nsh-dev` skill](../../../.agents/skills/nsh-dev/SKILL.md#5-land).

## What one round does

`submit` requires a completed React and NSH comparison of the author's tree. Then `loop gate` checks the change by itself in the author's place: `types` and `check:changed` against its own base. A finding refuses it before it can cost others a round. If the checks break down, the change goes on and the round makes them. The round makes them in any case, because two changes can pass alone and exceed a limit together. It puts a ticket in `queue/` and waits for its answer. Whoever gets the lock first starts a round as a separate process (`land lead`), so stopping an author's command never stops a round that others wait for. One round:

1. Fetches the branch and takes everything that waits. Each change is merged onto the one before it (three-way, from the commit its author started on) and becomes its own commit with its author's message. A change that conflicts with the branch is refused and the files are named. One that conflicts only with a change of this batch waits for the next round.
2. Checks the last commit on the worker, in `NSH_LAND_ROOT/repo`: install, `check:changed` against the tip (with the types and the lint of the other packages only when the batch changes more than `packages/nsh`, `tools/nsh-lab` and Markdown), `nsh check`, `tsc` for `packages/nsh`, the web package and the test files the batch touches. The code checks, the build and the tests run side by side. After the push `land smoke` opens the newest landed page with `web-smoke.mjs` in Chrome, against a fixture server of its own.
3. Writes `builds/<commit>/receipt.json` (commit, parent, tree, manifest, smoke) as the last step, so a build that failed a check has no receipt. `smoke` says `LATER` when the page opens after the push. Beside it, `engine.wasm.zst` is the engine as Cargo linked it, for the function names of `loop pair --profile`. It can be missing.
4. Pushes the commits without force. If GitHub refuses because the branch moved, the changes stay in the queue and the next round stacks them on the new tip.
5. Publishes the last commit: checks the receipt and every file against the manifest, then swaps the preview's `site` link in one rename.

`land finish` puts the steps before it into one command, for one state of the files: a look for conflicts with the branch tip, the named test or those that `loop test` chooses for the edit, the checks of `loop gate`, the pair, then `submit`. The test, the checks and the pair run at the same time, all but the first in a place of their own on the server, which is closed afterwards and also when the command is stopped. With new Rust the copy's own place first compiles once what they need (`compile_once` in `loop/worker.py`), under one wait for memory. All three then run in places that stand on that one (`open_beside`), and no other command of the copy starts there until they are done. After `loop sh` in the copy they run one after the other. `loop lint` runs beside all this, and what it finds breaks the rest off. `land status` says how long landings take from the start of `land finish` and which step takes longest; each run leaves a line in `finishes.jsonl`. `--no-submit` stops before the last one. What passed is kept for these exact files: the tests in `tested/`, the checks in `gates/`, the pair as its receipt. The pair counts again only with the same scenario and the files beside it that it imports, the same `--only` and `--theme`, and never for `--before`. After `loop update` all three go along [to the new base](#proofs-on-a-newer-base). A test that passed after `loop sh` in this copy is not kept, because its place on the server may hold other files. A change to the code of the loop also runs `loop/tests/test_*.py`, which the queue does not. It takes no `--accept-diff`: a difference has to be read before anybody accepts it, and the pair then counts for a plain `submit`.

A small change (`small` in `land.py`: looks, wording, components, their stands or the page's drawing by their paths, at most 12 source files, nothing shared) takes a shorter way. `finish` leaves out the separate lint, and a round that has only such changes lints, checks imports and types and packages. It needs the author's tests to have passed, which `finish` sees to and a plain `submit` does not. It opens no page and repeats no test, because the author's pair and tests did. Its receipt says `PAIR` where others say `PASS`.

Markdown, `land/`, `loop/tests/` and `sources.json` need no pair (`UNPLAYED`): no scenario opens them.

Nothing that is not the change's own fault sends an author back. `finish` repeats a step that the server broke off, twice. When the pair differs, it plays once more with the branch beside it, and a difference that the branch has too does not count. What the branch alone throws there does not count either, and if a step stops on the branch alone, the pair before it stands. A test that comes and goes is told and does not stop the landing. `loop/tests/quarantine.json` names the tests that did so for several authors, each with its owner: their failures count only for whoever edits the test file. In the queue, a refused push goes twice more.

A change to how the web app starts (`WEB_START` in `land.py`: `src/web/page/start/`, `bundle.tsx`, `App.tsx`, `AppContent.tsx` and what builds the start) is refused until its author names the proof with `--pair SCENARIO` or `--test FILE...`, on `land finish` or `land submit`. The pair or the tests have to be of these files. The commit then ends with `Checked by:` and their names.

A failed gate stops the build at once, and a page has to fail the smoke twice, each time on a fresh stand whose OpenCode still answers. A stand that hangs is replaced and never counts against the change; when none can finish, the same changes go again in the next round. After the second time they go in halves, because one of them may be what breaks the worker. Checks (`land check`) go alone and let waiting submits pass for up to 30 minutes. Any error in the page's console fails the smoke, except one that it prints as `IGNORED`: leaving a new chat deletes its empty folder, and a git read still on its way then finds nothing. On 25 December that failed 11 of 45 plays.

A merge of main is made in a copy with `git merge` and lands alone, as a commit with both parents; only commits of GitHub's main may come in that way. Its lint findings are compared with the same merge made by git alone, where main wins every conflict: compared with the branch, everything in main would count as the author's. `type-check` and `lint` then run over the whole repository.

Changes merge by lines, not by files. Git also sees a conflict where the edits only touch, so the queue looks at each such place once more. It keeps both edits if each side rewrote other lines (in Markdown other sentences), and it puts together the names that both added to imports from the same module. Lines that only one side adds beside an edit of the other stay a conflict, because their order is a decision. The merged files then pass the round's checks like any others. A refusal shows the remaining places, and `loop update --marks` leaves marks only there.

A failed batch lands nothing. Two changes of the lab's `sources.json`, of React's layouts or of a list of patches (`series` of `patches/nsh`, `patches/opencode-kit` and `patches/nsh-compiler`) are no conflict: the queue writes the first anew, merges the second by unit and follows what each side added to the third or took out. That list alone gives the order. Name a new patch for what it does, without a number: two patches with the same number do no harm, so nobody renames one or tests again for it. When two authors both change the compiler's list, the second has to build the programs of the merged list with `loop/compiler.sh` first. Old patches in another order are a conflict, and a patch that no longer applies is named before the engine compiles. `loop update` does the same. Changes whose files the report names go behind the others, in halves; the rest go again together. When the report names nobody, or everybody, the batch is halved. A change is refused only after it failed alone.

A touched test file is compared with what it did before. That comes from the reports of earlier landings and from the last record, so it costs no run. Only a file that got worse, or that nobody has run yet, runs once more on the parent ([touched_tests.py](touched_tests.py)). If the change is still worse than that, it runs up to twice more with the change, and only a file that fails again refuses the landing (`again_here` in `worker.sh`). A new file has to pass the first time.

A warm round takes about a minute and a half whatever the batch touches (TypeScript, `packages/ui`, Rust). A changed engine patch rebuilds the engine crates and takes several minutes more.

`rounds.jsonl` in the client's folder has one line per round: when the author of each change started `land submit` (`began`), when it entered the queue (`at`), when the round started and ended, and how it ended. `queue/rounds/` has the last fifty reports.

`python3 -B tools/nsh-lab/land/queue_test.py` runs the queue against a local stand-in for GitHub and the worker. Run it after every change to `land.py`.

The smoke and the preview run the landed page on the fixture's own OpenChamber server, a fixed older build. A change under `packages/web` is type-checked, linted and committed, but nothing here runs it: prove it in a development instance first.

## An earlier pair

`submit` takes the receipt of the exact tree, or the last one of the same copy. For the last one it moves what was compared onto the copy's base and looks at what differs from there: tests, docs, React's stored layouts, the inventory and whole comment lines in TypeScript, JavaScript and Rust pass, but not `packages/nsh/tests/fixtures`, which the app compiles in part, nor Rust files with raw strings. Any other file needs `--same-drawing "reason"`, which goes into the commit message with the files. Types, lint and the file checks run on the final tree. A merge of `main` needs its exact pair.

Where Git cannot move what was compared, because the branch changed the lines beside it, the author has put both together by hand. If the lines that were added and removed are still the compared ones, the pair counts (`put_together_by_hand`). A file whose edit became another one counts as edited after the pair. Tests and docs pass, and a picture always counts as edited. If the replay after the landing differs, the change goes from the branch like one with a wrong `--same-drawing`, because nobody has compared what was put together.

A change of nothing but engine patches for macOS, Windows or phones needs no pair (`beyond_web`), and `land finish` does not play one that is named: the web build does not contain those crates. Its tests, checks and the round's builds stay. A patch that also touches a shared crate, or a change of any file of the app, needs its pair as before.

## Proofs on a newer base

The branch moves every few minutes, so a proof that counted only for one exact tree would be repeated for most changes. `land finish` and `loop update` hand on what passed on an older base when the edit is the same and nothing that landed since meets it (`keep` in `land.py`). To meet it is to change a file that the edit changes too, one that it imports or one that imports it; a lockfile, `package.json`, `tsconfig` or `nsh.json`; any Rust if the edit has Rust; and for a pair also the theme or what plays it (`loop/driver.mjs` and its neighbours). For tests it is also to change one of the tests that passed, a file they import, a unit they open, a test that is named after an edited unit or names it, or React's layout of a unit that is edited or that these tests name (`touched_tests`). Which files `loop test` chose is not recorded, so there only the edit's own units and `tests/helpers` count. For the checks and the pair, tests, docs and comments that landed meet nothing. The checks and the tests need the same edit to the letter, a pair only one that draws the same. The tests of the loop never go along. The newest result counts: a step that failed on a newer base, a later pair with another scenario or one that differed or broke off ends what passed before it.

`loop update` names what still counts, and for the rest the file and the commit that ended it. `land finish` then runs only that. `kept.jsonl` has a line for each time something was kept or dropped.

The limit is deliberate. One chat scenario ran 1,361 files of the app, measured with Chrome's coverage. With all of them as its inputs 6 of 100 such pairs would still count three landings later. With the neighbours of the edit 65 do. What reaches an edit from farther away, such as an engine patch, is left to the round, which checks and builds the merged tree, and to the replay.

## Replays after the landing

A round plays no pairs: a change lands on its author's comparison. `replays/<commit>` keeps the scenario and the receipt of each landed change, and the landing starts `land replays`, unless one runs. It plays each pair again on the last tip that the loop has prepared, three at a time between rounds. A replay waits behind all commands of authors for a minute and behind the short ones for four; after that it stands in the line by its age. The search for a commit to take back stands in the line like everybody.

The same once is enough. A pair that differs, or whose scenario breaks off, plays up to twice more. If it then is the same, its facts are counted as flaky. Movement does not count.

A difference that the author accepted with `--accept-diff` may end: a later landing repaired it. The replay cannot tell this from the loss of something NSH does better than React on purpose, so guard that with a test of its own. If it is there with other values, the pair differs, and the line names it as `accepted, but it looks different now`. So note only facts that stay the same from run to run: no words drawn by lot, and no coordinates where the apps are a pixel apart.

A pair that differs three times is looked into on the build server, one at a time and also during a round, with only the scenarios that differed:

1. **The tip again.** If it is the same there, it counts as flaky.
2. **The author's own files.** If they differ now too, React or the scenario moved: the pair is listed as outdated and nobody is blamed. Unless the change landed on [an earlier pair](#an-earlier-pair) and the files of that pair are the same: then the edits after it are at fault. This change is the suspect, and it goes also when the pair differs without it.
3. **The change as it landed.** If it already differs, it clashes with something that landed after its author's base. Either of the two can be the wrong one, so both stay and it is listed.
4. **The first later landing that differs** is the suspect. It is taken back only if the pair is the same on the newest prepared tip without it. If the pair is the same there anyway, somebody has repaired it.

The commit goes by a `revert:` commit through the queue, before everybody else, built and tested like any change. A merge, a revert, a commit that others were built on and every further one after three reverts within an hour stay on the branch and are listed. So does all of it while landings are closed. The pair of a commit that was taken back is not played any more.

A pair whose machine failed four times is listed as not replayed, with what the last try said. So is one that takes too long: 30 minutes for playing it, 60 in all once it differed and the cause is looked for (180 for a late pair, below), waiting in the line included. It is stopped, its place is closed, and the line says what differed. A newer version of `land.py` takes over at once and plays the interrupted pairs from the start.

A change of tests, docs or the lab draws nothing, so its pair is not played (`undrawn`). When a pair was the same, waiting ones with the same scenario files, arguments and accepted differences count as played too (`covered`). They play on the server only between rounds. Agents must not wait for replays: a pair that has waited for an hour is listed (`dropped`) and leaves the line. `land news` names each as NOT REPLAYED, and `land status` counts those that have no result yet.

These late pairs play in the background when fewer than two others could play now and no machine has refused one of those for want of room in the last minute, the newest landing first, one at a time between rounds (`late`). One is skipped (`covered`) when a later landing that replayed the same changed a file of the edit (lists such as `series` and `nsh.json` do not count), or came from the same session with the same scenario: a difference would only show the later edit. A late pair that differs is listed with its cause like any other, but nothing is taken back for it. That search runs on the build server outside the rounds and yields in the line like any replay, and no other pair waits for it. After three days it is dropped for good. When one waits for over an hour and a half the replays stand still, and both print a line that begins with `ALARM:`, `land news` once an hour.

A change in many files can be refused again and again, because others land in the same files while its author still tests it. For one such change `land hold COPY` lets that copy go first and lets other changes to its files wait in the queue, from now until it lands, 90 minutes at most. Its files are those edited when the command runs and those of its submit. One copy at a time; dropping it or `land hold --off` ends it. Checks and the queue's own reverts do not wait. Use it when the lead asks.

While somebody tests one version by hand, the branch may stand still: with a file `~/.openchamber-nsh/land/cut` only the copies named in it land, separated by spaces or lines. Everything else can be submitted and waits in the queue in its order until the file is gone. A round that runs already goes on. A held copy that is not named holds up nobody then. A change submitted with `--delta` has no copy, so it cannot be named. `land status` shows it.

`land status` says how far the base for new copies is behind the branch, which step of the next one runs and for how long, and warns when nothing prepares it. It shows the landings of the last hour, the oldest waiting change, how many pairs are owed, the differences of the last day and the flaky facts of seven days. Both also name the tests that the last [record](../loop/tests/README.md) found newly broken, with the landings that can be at fault: nothing is taken back for those. Cases listed in `loop/tests/quarantine.json` are left out: they come and go, and have an owner. `land news` prints only findings that nobody has read yet, and nothing if there are none. Both name the session of the author. Every result is a line in `replays/history.jsonl`, and `replays/logs` has the output of all that were not the same at once. It also shows which base new copies start from and how far that is behind the branch. A line `BASE BEHIND` appears when it is more than 20 minutes or 5 landings behind, or when two tries in a row to prepare a newer one failed.

## Disk of the Mac

The files of a copy are 320 MB, and 240 copies once left 5 GiB free. On 25 December 180 copies took 57 GiB, and 159 of them had work that had not landed. So `land copy` clones the files of `template`, a checkout at the newest tip that nobody works in: on APFS they take room only once somebody edits them, and the copy is there in seconds. [tidy.py](tidy.py) runs after `land status` and at the start of a round, at most every ten minutes, and `tidy.log` names what it removed.

- **Copies.** One whose change landed goes an hour after its last use, any other after six, if all its files and commits are on the branch. One of nine copies lands a second change, most within that hour. A copy in which a process works stays. It goes by `land drop`, which is `git worktree remove` without `--force`. What `loop sh` made on the server stays there as an archive until the server's own sweep: make a copy with the same name and run `loop saved`.
- **Work that nobody submitted.** `land stale` lists every copy with work of its own in which nothing ran or changed for two hours, with its session: finished (`READY`), compared with React as it is, in work, or on the branch by another way. That last one goes by the added lines, in whatever file they landed. Whoever runs a group of agents reads it before the group ends. It uses no model and takes about two minutes for 330 copies.
- **Copies with work of their own** are never removed. While the Mac has under 30 GiB free, `land status` lists those idle for over six hours with their size.
- **Pictures of comparisons** in `$TMPDIR/nsh-loop` go after six hours, and beyond 4 GiB the oldest first, but none within an hour. The scenario of a pair stays as long as its copy, because the landing needs it.

## New Rust

The compile starts before the change is in the queue: `land finish` asks for it when its checks begin, with and without `--no-submit`, and `land submit` before its own checks. Whoever submits this Rust within 90 minutes finds it compiled. Changes that wait in the queue compile first. An early compile stops when a change with other Rust comes into the queue: once that lands, it would have to compile again anyway. Its request stays in `early`, one for each copy, and starts again after that landing. The newest request goes first and counts for 40 minutes. `early.jsonl` in the queue's folder keeps what became of each: who looked for it with `land finish` or `land submit` and what held the place then, and when one started, stopped or ended. A finished early compile waits 20 minutes for its author before another one takes its place.

- It takes about 80 CPU minutes for new Rust and starts only when somebody asks.

The patched engine lies at one path (`nsh-patched-*/current`, `OPENCHAMBER_NSH_ONE_TREE`), so a patch compiles the crates it touches and what uses them. At a path of its own for every revision Cargo compiled the whole engine each time. Of those crates rustc compiles only the parts that change (`OPENCHAMBER_NSH_IN_PARTS` in `scripts/nsh`), and the web runtime has no link-time optimization, which would start over from the whole engine: a patch of `nsh-core` takes 28 CPU minutes, before it took 56.

A change with Rust that the branch does not have (`packages/nsh/ext`, `patches`, `nsh.json`, `nsh-rust.lock`, `scripts/nsh*`) takes minutes to compile. It waits outside the rounds for that, and everything else goes on landing:

1. A round that finds such changes starts `land warm`. It stacks all of them on the tip and lets the worker compile that beside the rounds, in the line of the loop's commands.
2. The worker compiles in an overlay layer over the rounds' own cache, at the same paths. So a layer holds only what the new Rust changed, and no round is disturbed. The native check with the test host and the web package compile side by side. The engine of the page and the test host, which these two reach late, start at once by the commands of the compile before (`ahead/web.json`, `ahead/test.json`; without them the steps do it all). On 26 December that took a sixth to a third off the compile and 2 GiB more at its peak; with half the jobs for each it saved nothing. A compile that changes crates of the whole engine reserves memory by a history of its own (`warm-engine`, see `kind_of_warm`): it takes about 7 GiB, the others 2.4 to 4. The loop compiles the same Rust for its tip after that and not at the same time: together each took twice as long.
3. Once compiled, these changes go together into the next round, without others. It runs over the layer. If it passes, the layer is moved into the cache. If it fails, the cache stays as it was. A `check` leaves it alone too.
4. A change that comes within two minutes of the start of such a compile joins it, and the compile starts again with both (`JOINS_FOR`). A patch that does not apply sends only its own change behind the others.
5. A change that comes later compiles on top of the one that compiles now, before that has landed (`land speculate`, `worker.sh speculate`). One such compile runs at a time, in a second layer, `spec`, over the same cache: it holds both changes. If the first one lands, the second goes into the next round after its own compile, without waiting for another start. If the first one is refused, or a change below is another one by then, this compile is thrown away, nobody hears of it, and the second one compiles as before. Its own failure blames nobody either. It starts only when no round runs, no package for another platform is built, 60 GiB of disk and the memory are free and nobody waits for memory. Its steps run one by one with fewer jobs, so it needs about 5 GiB where the first one takes up to 12, and it reserves by a history of its own (`spec`). It asks again every 15 seconds while the first one compiles. Until the first one lands it takes only processor time that is left over, and it ends when a package for another platform waits. `echo 1 > ~/oc-workers/nsh-slots/speculate` on the worker switches it on, any other content or no file off, and one that runs then ends within seconds. `speculated.jsonl` keeps what became of each.
6. If the branch or the changes themselves are other Rust by then, it compiles once more. After that a change does not give way again: it takes a round alone and compiles there. The same goes for a compile that the machine failed four times.

Rust that does not compile is refused without a round. `land status` shows for each of these changes whether it waits for the compile, compiles or goes into the next round, and counts them apart from the others.

A change to what makes a base for the edit loop (`BASE_MAKERS`) waits outside the rounds too. `land rehearse` has the worker prepare a base with it, and its round then finds the same files done and goes on without that. One such change goes into a round, because two together would make a third base. After three tries the round prepares the base itself, but not while the worker prepares another one. In the rounds this took 11 times within a day 3 to 17 minutes, and everybody waited.

A long compile starts at 50 GiB of free disk. A layer with an engine patch took 2 GiB. The worker's files are in `warm`: `cache` and `dot` are the layer, `repo` is the copy it compiles. While `spec` stands on the cache, a layer in `warm` that landed stays a layer (`warm/landed`), and rounds go on over it. Then one of the two goes into the cache, never one after the other: a part that the second change takes back would stay there and look new to Cargo.

## Invariants

- The preview shows only a commit that passed its round and is on the branch. `publish` refuses a commit without a receipt.
- The commits inside a batch are proven together, as the last one. An earlier commit of a batch has no build of its own and is never published.
- A ticket counts while its author's process holds a lock on it. A round that already took the change finishes and may land it.
- One round at a time: a lock on the client, and a second one on the worker for a client that lost its connection.
- The worker has its own checkout and Cargo cache. Nothing here reads or writes the lab's `native-cargo-cache`, whose sources the lab pins by hash.
- The worker never has GitHub credentials.
- `real` never changes the settings, accounts or devices of the server it shows, and never restarts it.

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
- `CHROME_BINARY`: a Chrome wrapper that passes `--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2`. Without it headless Chrome reports no mouse and NSH draws its larger touch sizes. It must also pass `--disable-component-update` and add `OptimizationHints,OptimizationGuideModelDownloading,OptimizationHintsFetching,OptimizationTargetPrediction` to the caller's `--disable-features`, because Chrome reads only the last such list. Without them every new profile downloads about 60 MB from Google, also with `--disable-background-networking`: on 24 December that was nearly all of the 17 GiB an hour the server received.
- `nsh-land/preview-route` with the user timer `nsh-preview-route.timer`: keeps BBR as the TCP congestion control on the Tailscale route to the maintainer's Mac. That way loses a few packets in a hundred, and the default (cubic) sent the preview at 150 KB/s where BBR sends 1.3 MB/s.

`NSH_LAND_ROOT/ghostty` keeps the terminal's libraries for every checkout on the machine, each named by its SHA-256. `place_ghostty` in `build` puts the one that a checkout's `archives.lock` pins where its `build.rs` looks, before each compile of the queue, a base or a standalone build. Without it the app and its tests use NSH's simpler terminal, and the Rust tests of `ext/ghostty-term` do not exist. Install one from the Mac, on the build server, before its new row in `archives.lock` lands:

```sh
library=/path/to/output/x86_64-unknown-linux-gnu/libghostty-vt.a   # packages/nsh/DOCUMENTATION.md builds it
sha256=$(shasum -a 256 "$library" | cut -d' ' -f1)
ssh WORKER "mkdir -p NSH_LAND_ROOT/ghostty && cat > NSH_LAND_ROOT/ghostty/$sha256.part && echo '$sha256  NSH_LAND_ROOT/ghostty/$sha256.part' | sha256sum -c && mv NSH_LAND_ROOT/ghostty/$sha256{.part,}" < "$library"
```

Rounds and compiles package without `.br` and `.gz` copies. `publish` starts `compress.mjs` for them in a unit of its own (`nsh-land/compress.log`). Until it is done the preview sends whole files. Files that an older generation has too take their copies from there.

The worker keeps the last five builds and published generations, and three days of logs. Of the engine and opencode-kit with older patches the newest four each stay, and those a checkout uses. Once an hour under 80 GiB the queue's own cache loses what newer builds replaced, but never the newest build of a program. Each run first clears its own browser profiles and test bundles. When its native debug cache passes 32 GiB, or under 80 GiB is free, it deletes what no program of the last two weeks uses, and at 48 GiB all of it (the next native check and test host then take 50 CPU minutes), [all but the newest six versions of our Rust](#why-only-six-versions-of-our-rust-stay) in the other profiles, its whole Cargo cache when under 18 GiB is free and the cache holds at least 5 GiB (the next build takes about seven minutes), and under 35 GiB it runs both disk sweeps and waits for up to 15 minutes before it refuses to build.

A change to the loop itself first runs `loop sh` in a copy the server has never seen, with the landed worker side and with `--own-kit`. If that fails and the landed loop works, it does not enter the queue: everybody runs the client of the newest commit at once. `--own-kit` still opens and mounts the place with the landed worker, so a change to that part, or to `land/build`, needs a look at the first commands after its base is sealed.

### Disk

`disk_sweep.py` keeps room for everybody on the worker. It deletes only build output that the next build makes again: Cargo's profile folders, while it holds Cargo's own lock on them and no program runs from them, and idle `.nsh/test/build` bundles. Sources, patches, sites, logs and evidence are never candidates. Each work folder may hold 15 GiB of caches. Under 60 GiB free, caches idle for 20 minutes go from the longest unused on. Under 35 GiB, every cache that no build holds goes.

The loop also starts it as soon as a base with new Rust is ready, and on any command while less than 70 GiB is free, at most every two minutes. A systemd user timer, `nsh-disk-sweep.timer`, runs it five minutes after the last run with the arguments in `NSH_LAND_ROOT/disk_sweep.args`, one a line: the folder with everybody's work folders, and `--keep` for the folders it must leave alone (the landing's own, the lab, the preview's). Its log is `NSH_LAND_ROOT/disk_sweep.log`. Every landing updates the script from the branch, and runs it first when under 30 GiB is free.

`python3 -B tools/nsh-lab/land/disk_sweep_test.py` tests it.

## Builds outside a landing

The [edit loop](../loop/README.md) uses a shared incremental web profile. The queue has a profile of its own: in parts and without link-time optimization, at `opt-level` 1 for the page (`scripts/nsh`). The standalone `build` command requires `--reason packaging`, `--reason macos-windows`, `--reason phone-apps` or `--reason desktop-shell`. It mounts the shared cache read-only below an empty layer at `~/oc-workers/nsh-slots/1`. It copies source by content so unchanged files keep their timestamps. The first build of a Rust version saves its layer for later builds.

Ten builds run at once, at most six of them compile or package. The rest wait in the order they came; a build that compiles nothing passes the ones that do. A number in `nsh-slots/places` or `nsh-slots/compile-places` changes this at once, also for those that wait. A build also waits while less than 9 GiB of memory is available, one that compiles while less than 14 GiB is; the loop's own builds have waited for that in its line. Type checks of `packages/ui` run one at a time, because one takes 6 GiB, and builds with the same `packages/ui` share the result. All builds, tests and pairs together get at most 38 of the 47 GiB (`nshbuilds.slice`); past that Linux stops a build and not the worker. The [loop](../loop/README.md#waiting-for-memory-and-processors) lets its own commands in one by one while they fit. Starting the same build again, after a lost connection for example, replaces the first one. A step that fails does not stop the next one. After the check, types, package and tests run side by side. New Rust starts from the compiled Rust most like it. Its layer keeps what rustc needs to compile the engine's own crates again in part, about 4 GiB: the next engine patch starts from that. Layers of the twelve Rust versions used last stay, of two when under 80 GiB is free (about 14 GiB each, shared where they are the same), and those of waiting builds always. While all layers together take more than 60 GiB, the loop's sweep forgets the oldest of these versions too, down to the two used last. `nsh-slots/builds.jsonl` has the wait, the compiled steps and the time of every step.

Agents do not need it for their own edits: the [edit loop](../loop/README.md) works on the compiled tip. Every `publish` starts `loop/worker.py seal` for the new tip. `verify` of a change with new Rust starts `loop/worker.py ahead` beside it, which compiles that Rust with the loop's profile. It has no say in the landing. If the landing fails, `forget` stops the compiler, and what was compiled is the first to go when the disk needs room. A round that changes how a base is prepared (the loop's programs, `land/build`, `patches/nsh-compiler`, `packages/nsh/scripts/nsh*` or `nsh.json`) prepares its own base with its own kit (`worker.py rehearse`) and is not pushed when that fails. That base is only a proof and goes again. Files that only play, compare or measure pages, such as `play.mjs`, do not count (`ONLY_PLAY` in `worker.sh`). `land check` and patches of the engine alone do not rehearse.

The disk sweep must leave this folder alone: `--keep nsh-slots` in its arguments. It deletes caches by their Cargo locks, and a build locks them through its mount.

The mount needs `sudo` without a password on the worker; everything after it runs as the normal user. `build --base SRC` makes the shared cache from nothing, on a new worker or when dependencies moved so far that every build compiles them again. It takes about twenty minutes, and running builds keep the old one.

`build_test.py` runs `build` with a stand-in compiler. It needs Linux, so run it on the worker after every change to `build`.

Each landing installs `build`, `stop-stand` and `disk_sweep.py` from the branch tip. A landing gets ten times the CPU weight of one login session; all builds share the weight of the worker's user services.

## Decisions

### Why a shared cache under each build, and not slots or a compiler cache

Cargo and the final web link depend on the path of the checkout, so every new folder compiled the engine and linked it again, minutes on one core. A cache of compiled crates does not keep that link. A fixed path does. Three slots with such a path and a cache each were tried first: each grew to 20 GiB, agents with different Rust pushed each other's cache out, and 22 builds waited 20 minutes while the CPU was half idle. With a mount all builds share one path and one copy of the cache. Six at once then took all 48 GiB of memory in two minutes and the worker stopped answering, hence the limits above. A `MemoryHigh` of 17 GiB was worse than none: six linking builds were slowed down so much that nothing finished for twenty minutes.

### Why a sweep and not one shared build cache

Cargo locks a shared build folder for a whole build, so agents and landings would wait for each other's compiles. Each checkout also has its own path, so only the libraries would be shared, not the app's crates, which take most of the room.

### Why the repository's packager and not the lab's bundler

The lab's `live_bundle` swaps a TypeScript bundle into one sealed site. It is faster per edit and belongs to the edit loop, but it knows only the sealed tree and cannot take Rust, patches or a moved base. With a warm cache `nsh package --target web` takes about 25 seconds for any tree, so a landing has one path and no kind of change it refuses. The edit loop uses that bundler.

A round step that fails is tried on the branch without the change. If the branch says the same and the change adds nothing, the round goes again and prints `known` for that step (`fails_on_branch` in `worker.sh`). A package that cannot be built still stops the round, since there is nothing to publish.

### Why the smoke runs after the push

It took 41 s of every round and never found a broken page. `smokes.jsonl` keeps every result. When a page does not open, `land news` names the landings since the last good one. Rounds go on, because the changes in them are not to blame. A `land check` and a merge of `main` always do.

### Why the cache is dropped by its own size

It used to be dropped whenever the disk had under 60 GiB free. Other work kept the disk below that all night, so every landing deleted 2 to 4 GiB and then spent 70 to 400 seconds compiling them again. A warm build needs about 2 GiB, so a nearly full disk is no reason to start cold.

### Why only six versions of our Rust stay

Every change of our Rust adds about 1.5 GiB to the `describe` and `web` profiles, and Cargo deletes nothing. In five days they took 18 GiB, of which the newest six versions of each package need 10. A round deletes the older ones unless compiled Rust waits beside it. The native debug profile has limits of its own, [above](#build-worker).

### Why only touched tests run

All of `nsh test` had not finished after 13 minutes and 23 GB, and some files never end on the worker. A touched file gets 90 seconds and then counts as failed, and a whole run gets an hour, with up to 15 minutes of waiting for disk. Tests that open the shared harness (`tests/helpers/open-unit.ts`) draw an empty screen on the worker, so a changed test file is compared with its result on the parent commit. A new one has to pass: give it its own small app, as `tests/chat/list-scroll-anchor-app.tsx` does.

### Why the real-data preview is a local proxy

NSH needs the page and the API on one origin. The proxy listens on loopback of the machine that has the data, so chats never pass through the worker. The person types the server's password; the proxy neither stores it nor asks for a device token, so the server registers no new client.

It is an ordinary client: sending, files, Git and terminals work on the real data. The maintainer decided that; before, it only read. What belongs to the installed app stays out of reach, because the page is a test build: settings, providers, keys, account, pairing and push, and everything that restarts or updates the app or OpenCode. `HELD` in `real-preview.mjs` is the list. The page saves its settings on opening, so a refused settings update in `real.log` is normal.
