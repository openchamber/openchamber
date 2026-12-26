# The edit loop

Run `~/.openchamber-nsh/loop` in a [landing copy](../START.md). It sends the changed files to the worker. The examples abbreviate this path to `loop`.

| Command | What it answers | Measured |
|---|---|---|
| `loop show` | your edits are on a page of your own, with a made-up project and chats behind it | 8 s; the first time 19 s |
| `loop bundle` | update the page files without starting a server | 30 simultaneous string edits: 1.90 s median on BB at `28a0b2fa1` |
| `loop test FILE...` | these test files have no failure that the base lacks | 5 s for logic, 38 s for a file that opens the whole chat |
| `loop compare UNIT...` | everything in which a unit differs from React, at once | 25 s for four units |
| `loop compare --native UNIT...` | everything in which a unit on [page DOM](#compare-page-dom-with-the-native-window) differs from the app's Linux window | about 40 s for one unit |
| `loop types` | the app type-checks | 3 s |
| `loop engine-test CRATE [...]` | an engine crate's own Rust tests pass with your engine patches, new tests of a patch included. What follows the crate goes to `cargo test`: `loop engine-test nsh-base --test base menu`. For a patch of the JSX compiler (`patches/nsh-compiler`): `loop engine-test nsh-bundler --features bundle --lib jsx::` | about 5 min the first time in a copy, then 1 to 2 |
| `loop sh 'cd packages/nsh/ext/openchamber-native && cargo test --lib'` | our own Rust's tests pass. `sh` lets this `cargo test` use the engine that the base compiled | about 1 min after a Rust edit |
| `loop gate` | the landing queue would take this change by itself: types, lint, new comments, file sizes | 23 s at load 13 |
| `loop pair SCENARIO` | React and NSH do the same, and move the same | 16 s for a look, 60 s for six recorded movements |
| `loop pair SCENARIO --profile` | [which functions take the time](#where-the-time-goes), with their names, on the engine that people get | |
| `loop pair SCENARIO --timing` | [how long React and NSH take](#how-long-it-takes), on the engine that people get | |
| `loop probe` | what one step does in React and NSH, for [finding the steps of a scenario](#take-single-steps) | 30 to 45 s to open, 4 to 8 s a step |
| `loop recapture UNIT...` | what React measures for these units now, stored for the tests | 45 s for one unit in light and dark, about 10 s for each further one |
| `loop view` | forwards the worker ports until Ctrl+C; open the printed local URLs yourself after `show` | |
| `loop sh 'COMMAND'` | anything else in your checkout on the worker, for at most 5 minutes and 10 GiB of memory | |
| `loop inspect 'COMMAND'` | run in the current worker checkout without syncing, even when its base has moved, within the same limits | |
| `loop saved` | list worker folders preserved during updates, with size and expiry | |
| `loop saved --delete ID` | delete one, or all of this copy with `--all` | |
| `loop inspect ID 'COMMAND'` | run inside a preserved checkout, within the same limits; `$LOOP_WORK` points to that folder. `tests/run.py` and `cargo test` may take 30 minutes here and in `loop sh`, the sweep 90 | |
| `loop stop` | ends your session's own `loop` and `land` commands of this copy, here and on the worker; pages and probes stay. `land stop` is the same command | |
| `loop close` | stops your pages and deletes your place | |
| `loop --own-kit COMMAND` | the same command, done by the loop kit in your checkout | |

Your place stays on its base when other changes land, until [12 hours without a command](../DOCUMENTATION.md#copy-and-worker-lifetime). `loop update` moves local edits in place to the newest tip that is ready, so nobody waits for one that is being prepared. `loop update --latest` moves them to the branch itself, for a landing you need this minute. A conflict leaves the copy alone. `loop update --marks` then moves the edits too, and only the places that a person has to put together get Git's marks (yours, the branch's and what both started from). Nothing lands from the copy until `git add` says that they are done. The previous worker folder stays available under `loop saved`, without Cargo's output. Worker-only edits stay there. Copy them back to the Mac before the change lands: landing or dropping the copy deletes its archives, and the sweep deletes them after 3 hours, or 24 if you used a shell there. `loop update --archive` keeps the current worker folder even if the tip has not moved. After two idle hours, counted from the end of the last command, the sweep stops the place's processes and drops what Cargo compiled there. It keeps everything else, also a file you made in a shell beside Cargo's folders. Don't put your own files inside `build`, `incremental`, `deps`, `examples` or `.fingerprint` of a Cargo profile, and don't end their names in `.d` there. The next command after a Rust edit then compiles once more: measured 111 s instead of 73 for one test file. After `loop sh`, `pair` uses a separate checkout to prove the exact files on your Mac.

`loop pin old` saves a snapshot, including untracked files. `loop pair SCENARIO --before old` compares React, that snapshot and your current version. A commit or `HEAD` works too. `loop bisect GOOD BAD SCENARIO` checks both endpoints then searches the first-parent history for the first difference from React. Use a single stable observation that changes once. A scenario exception stops the search. Historical versions run against the current fixture and React build.

The worker compiles Rust, NSH engine patches and opencode-kit changes in separate overlays on the same incremental Cargo cache. After a Rust edit `loop types` takes about 15 s, `loop test FILE` about 24 s and `loop show` about 35 s, measured on BB at load 10. `loop types` refreshes the declarations of the Rust exports, then checks the TypeScript incrementally. After you take a Rust edit back, the place still holds what it compiled, up to several GiB, so `test` and `types` keep asking Cargo. `loop close` ends that, and so does `loop update` to a new tip. Two idle hours free the room, but `test` and `types` still ask Cargo afterwards. `loop show` builds the changed web runtime and stops NSH's packager once the site is whole, before most of its compression ([native.py](native.py)), since the loop serves its pages uncompressed. If the site does not look whole, NSH packages it to the end and `show` says so. A landing verifies and opens a full package, but the replay of your pair afterwards goes through the loop and uses the shortened one. To exercise a Rust unit directly, use `loop sh 'cd packages/nsh && ./scripts/nsh check && cargo test --manifest-path .nsh/rust/Cargo.toml -p openchamber-native --lib FILTER'`.

While you work, name one test file or one scenario; `land finish` makes the full proof once, at the end ([START](../START.md#reproduce-edit-and-prove)). `loop test` selects tests from paths changed since the sealed tip, including deletions, and runs the own tests of the components you edited, or the 40 closest for [shared code](tests/README.md). `loop test --wide` runs every one it selects, and the Rust tests of the terminal (`ext/ghostty-term`), which take no time without Rust of your own. `loop test --all` runs the full NSH suite. These options require a copy with the test runner. Name `packages/ui` test files explicitly.

`loop gate` makes the checks that `land submit` makes before your change enters the queue: `types` and `check:changed` against the tip of your place. The types and the lint of the other packages run only when you changed more than `packages/nsh`, `tools/nsh-lab` and Markdown. Comments in code count as findings. Run it before the last pair, because every fix changes the tree and needs a new one. A tree that passed is not checked again. `loop lint` makes only the part that finds most mistakes: new comments, rules, file sizes, translation keys and the lint of the server, in about 20 s and without waiting in the line. `land finish` begins with it.

### Waiting for memory and processors

Everybody shares the memory and the processors of a machine. A command starts when what it will probably take is free right now: `pair`, `bundle`, `recapture`, `types`, `gate`, `test`, compiling Rust and the pages of `show`. The loop measures every command while it runs, so a kind and your own copy are judged by their last runs of about the same size: as many sides of a pair, test files (up to 3, up to 10, more), or Rust of the same sort (only for types, only ours, the engine's too) ([admission.py](admission.py)). What a running one may still take counts in full for its first 20 seconds and only a quarter of it after that, because most commands take next to nothing more by then. Of a Rust compile, a new base that compiles (until its Rust and React are built), the landing queue's compile and a record half counts. After those 20 seconds all commands together count for at most 5 GiB, but never for less than the one that may take most. 4 GiB stay free besides. If the memory still runs out, the newest commands pause, compilers and type checks before tests and pairs, say so, and go on by themselves. A test or pair that fails after a pause is no result: it ends with `KILLED FOR MEMORY`, like one that the kernel stopped. If pauses are not enough, the newest command is stopped, with the same words; `nsh-slots/pauses.jsonl` names each pause.

Commands that usually take at most 90 s go first, the oldest before the others: most pairs, type checks and single test files. The others leave 3 GiB free for the next of them, but only until four minutes after their first request, earlier steps included; records and clean-base runs that nobody waits for do so for 15. After that the oldest goes first where it fits. A command keeps its turn for all its steps. While it does not fit, others that do may pass it for five minutes; then room is kept for it. The short ones may pass it for 15. A new base or a landing that compiles lets others pass for one minute. Nothing passes a new base that compiles nothing, because everybody waits for that one. A test record goes last, for at most 20 minutes, and gives its processors up to everybody. Meanwhile your command prints every 30 s which number it has and what it waits for, starts by itself, and says at the end how long it waited and for what. Test files also have [a pool](tests/README.md). `loop sh` and `loop inspect` don't wait, so prefer the named commands for heavy work.

`python3 -B kit/admission.py HOURS` under `nsh-loop` on the worker prints how many commands waited, for how long, and how idle the processors were meanwhile.

The disk is shared too. A place takes up to 0.4 GiB, and 3 to 5 GiB once it compiled Rust. Before each compile and every five minutes the oldest incremental output goes: 2.5 GiB of it stay, or less, down to 0.5, once all that Cargo made there passes 4 GiB. The crate compiled last always stays. Finished crates stay, and one that you edit again compiles whole once. Compiling starts only while 50 GiB stay free after it: that is for the layers that landings compile. While one compiles, 40 stay free besides the 8 it may take, or 14 when the engine, its crates or `nsh.json` changed. It waits for that at most 15 minutes. Under 80 GiB a copy whose change is on the branch gives up what Cargo made at once, unless its pages run. Then the places that rested longest, at least 25 minutes, or 10 if they are over those 4 GiB or under 70 GiB are free, give up what Cargo made there, and after 10 minutes when somebody waits for disk; their next command that needs Rust compiles it again. Under 70 GiB, copies on older layers of compiled Rust move to the newest base before their next command, and places on such layers that rested for 15 minutes close if that frees a layer. A place on older Rust than your files moves to a tip that has it, so landed Rust is never compiled as your edit. When your change lands, its place closes; the next command opens a new one. What a `loop sh` left there stays under `loop saved` for a day, without its pages. `land status` shows the free disk and the three places with the most compiled output.

If the memory runs out all the same, the command prints `KILLED FOR MEMORY` and ends with 3. That is no failure and no `DIFF`, and a pair gives no receipt. A `test`, `types`, `pair`, `recapture`, `gate` or `bundle` that the lab itself stopped or that a pause spoiled first starts again by itself, twice at most, keeps its turn in the line and says `IT STARTS AGAIN BY ITSELF`: leave it running. Run it again only once it has ended with 3.

A pair ends with 13 when its page does not build. It ends with 12 when the server of one of its apps stopped for another reason. There is no comparison then either, but if it happens again, your edit may be the cause. Read the `pages.log` it names.

## Change the loop itself

Only for developing the loop. Ordinary commands run the installed kit, which each landing replaces. To try an edit of `tools/nsh-lab/loop` before it lands, put `--own-kit` before `show`, `bundle`, `test`, `types`, `gate`, `pair`, `view`, `sh`, `inspect` or `recapture --check`:

```sh
loop --own-kit pair tools/nsh-lab/loop/scenarios/tool-row.mjs
```

Edits of the client itself run from your copy: `python3 tools/nsh-lab/loop/loop --own-kit pair SCENARIO`.

This opens a second place, `work/COPY_ownkit`, and runs the kit of your checkout from `work/COPY_ownkit/kit`. The units on BB are called `nsh-loop-COPY_ownkit*`. The installed worker sets the limits, so an edit of your kit or client cannot lift them:

- Read-only there: everything under `nsh-loop`, with tips (read-only in ordinary places too), saved copies, baselines, the installed kit and all other places; `nsh-land`, with the landing's repository, build script and cache; `nsh-proof`, with the compilers and NSH itself; `~/swarm`, with Chrome; and the compiled layers, keys, runs and declarations of `nsh-slots`.
- Writable: its own folder and checkout, its test reports, the pool of test processes, and the rest of `nsh-slots`, where builds queue. A broken kit can still hold up the last two for everybody. The rest of the account's home folder is not protected.
- `pair` hands out no verdict file, so it can never become a landing receipt. `recapture` works only with `--check` and hands out no measurements.

This stops mistakes, not an author who goes around the mount with `sudo`. The place holds its own copy of the site, about 140 MB. `loop close` and `loop update` delete it and stop what runs there; `loop --own-kit close` deletes only it. The sweep deletes it after three idle hours, and on an old base sooner when the server needs the disk: from 15 minutes on. The next `--own-kit` command then opens a new one on the base of your copy.

The installed kit opens the place and transfers the files, so changes to mounting the checkout, transfer, sealing, records and the sweep cannot be tried this way. Neither can a new version of a dependency, because the shared caches cannot take it in. The queue tries sealing for you: a round with such a change prepares a base before it is pushed.

## Where it runs

Since 26 December everything runs on the build server: [the second machine](../DOCUMENTATION.md#the-second-machine) went to another project. So comparisons wait longer. All pairs but `--timing` together reserve at most 24 GiB (`PAIRS` in `admission.py`), about nine at a time, and one that waits for that holds nobody else up. Let it wait: starting it again loses its place. `--on second` ends with an error until there is another one.

## Scenarios

Find its steps with [`loop probe`](#take-single-steps), not by playing a file again and again. A scenario plays once in each app. Each app has a server, chats, files and a Chrome of its own, new for every pair, with a temporary folder too, and both see them at the same paths. The servers start while your page is bundled, and then the apps play at the same time. Before the next scenario each server goes back to the same chats and files (about 6 s), so a scenario may change and delete things. Each app also loads the scenario file for itself: a variable at its top is not shared between them. A file that says `motion` anywhere, or imports one beside it that does, plays one app after the other, so that they don't disturb each other's movement. Then `pair` prints `same` or `DIFF` for every fact it notes. Exit code 1 means something differs. `--sides react,nsh,tip` adds the branch tip without your edits, `--only NAME` picks one scenario. Pictures come to this Mac; the last line says where.

```js
export const scenarios = [{ name: "rename", run: async (side, { note, shot, motion, net, wait }) => {
  await net.fault({ match: "/rename", delay: 1500, times: 1 })   // a late answer; also status, body, drop
  await side.click({ label: "Rename" })
  await side.type("New name"); await side.press("Enter")
  note("title", (await side.texts()).find(({ box }) => box.y < 40)?.text)
  await net.cut(3)                                                // streams drop, the server is gone for 3 s
  await shot("after")
} }]
```

`side` has `click`, `hover`, `wheel`, `drag`, `type`, `press`, `paste`, `wait`, `waitText`, `find`, `texts`, `controls` and `evaluate`. They find things by what a person sees, `{ text }`, `{ contains }`, `{ label }`, `{ role }` or `{ sel }`, through shadow roots, so one scenario fits both apps. `click` also takes `{ x, y }` and `{ modifiers: ["shift"] }`. `hover` does not take `{ x, y }`: for a point use `side.page.mouse("mouseMoved", { x, y })`, twice, a few pixels apart. `net.log()` lists the requests.

When a step fails, `pair` prints the line of the scenario and, for each app it failed in, what comes near what you looked for, then the controls and texts on its screen, those of an open menu or dialog first. Correct every later step from that list too, so the next run gets further than one step.

Each side has a real local server and Git project under `state.project`. Use `node:fs` in the scenario for file assertions. `state.server` is the direct server port, `state[kind]` goes through the fault proxy. `setup({ net, state, sessions })` runs before navigation. `await net.unanswered()` keeps the successful idle record but withholds the assistant messages from the last turn. `net.clear()` makes the reply available on the next read. `net.cut()` closes the streams and returns `{ count }`; pass seconds to hold the connection offline. `net.say({ type, data })` sends one event down the main stream's web socket, as if the server had sent it (`properties` instead of `data` for an `openchamber:` type), and returns `{ count }`, the sockets it reached. See [recovery.mjs](scenarios/recovery.mjs).

Every side runs on its own copy of the OpenCode server the app ships, configured as the app configures it, so our own routes such as `/revert/conversation-only` answer. It is `packages/web/build/opencode-server` of the sealed tip. The seal builds it when `packages/web`, `ui`, `sdk`, `account-core`, `extensions`, `bun.lock` or `bun-patches` changed and otherwise keeps the last tip's. Your own edit to our OpenCode patches shows after `loop sh 'cd packages/web && bun scripts/prepare-opencode-server.mjs'`. A checkout from before this change runs the stock OpenCode until `loop update`. An open `loop show` page keeps the server it started with; `pair` starts a new one. The landing's smoke runs on its own older fixture server.

### Take single steps

```sh
loop probe start                                       # opens both apps, once through the line
loop probe 'await side.click({ label: "Settings" })'   # one or more steps, each one argument
loop probe 'note("dialogs", await side.count({ role: "dialog" }))'
loop probe again                                       # after an edit: your files of now, fresh chats, all kept steps
loop probe save /tmp/mine/settings.mjs                 # then loop pair /tmp/mine/settings.mjs
```

A step is a line of a scenario, with the same names: `side`, `note`, `shot`, `net`, `wait`, `state`, `sessions`, `kind` and `react`. A variable ends with its step. Each step runs in both apps at once and prints its facts, the keyboard focus, new errors of the page, what appeared and went on the screen, and what only one app has. `loop probe look` prints the whole screen. A step that fails in one app is not kept, but what it did stays done there. `steps` lists the kept ones, `drop N` leaves out the last N, and `again` then plays the rest from the start. The saved file waits between the steps as the session did. It needs a step with `note`, and a movement is added to the file by hand, with `motion`.

`start` takes `--width`, `--height`, `--touch`, `--theme`, `--locale`, `--reduced-motion`, `--query '?settings=agents'` and `--setup 'await net.fault({ ... })'`, and keeps them for the next start. A session holds about 3 GiB, so there are two at a time on the build server. One ends 4 minutes after its last step, or after one minute if somebody has waited that long in the line, and when `pair` runs in the same copy. The steps stay: `start` opens the apps again and plays them, `start --new` begins without them. A session is no proof. The receipt comes from a pair of the saved file.

### Servers and receipts

`pair` stops its servers when finished. The [receipt](../DOCUMENTATION.md#landing-and-paired-evidence) points to a temporary Mac directory containing the scenario and its sibling `.mjs` files. Replay needs that directory. A new pair on the same tree replaces the receipt, even clearing it on an incomplete run. Preserve evidence needed for handoff separately. Make a fresh comparison after `update`.

## Compare a unit

Start here when a component looks different, before you write a scenario. A unit is a folder of `packages/nsh/units`, and about 1070 of them have a stored React reading:

```sh
loop compare parallel-composer-strip
```

```
part (+ others alike)    property                  React  NSH  theme  drawn at
parallel-narrow-models   height                    88     118         src/ui/parallel-composer-strip.tsx:298
```

It draws the unit's fixture in NSH, in light and dark, and names every part with an id of its own that is not drawn or differs in height, place, width, fill, fill under the pointer, opacity, or the color, size, weight or line height of its text. When a test fails, `loop test FILE` prints the same table for the units whose readings FILE imports, three at most, because a test stops at its first wrong box. Fix all lines, run it again, and play one pair at the end.

- `+3` means that three more parts differ in the same way at the same line of the source.
- The headless host has another font. Widths and left edges within 8% or 4 px are not named, nor a label's own width within 18%, and one just above may still come from the font. A part whose left edge is more than 4 px off within these 8% stands in the line `Look at these yourself` at the end: the table does not count it, so an empty table with this line is not proof.
- A part that sticks out of the one it belongs to, such as a button on a corner, is placed by the part it covers most. One that touches nothing, such as an open menu, is placed on the fixture's page. The last line names parts whose place it could not compare.
- React's reading includes `scale` and `translate`, NSH's does not. A part that both apps draw scaled or shifted, such as a hidden button, can stand in the table without a mistake.
- `drawn at` is a guess from the part's id.
- It does not see borders, corners, shadows, icons, motion, or what the fixture does not draw. Those need a pair.
- An outdated reading shows up as a difference too. `loop recapture --check UNIT` tells.

### Compare page DOM with the native window

The parts that the [page layer](../../../packages/nsh/src/web/page/DOCUMENTATION.md) draws in the browser have to look like the same source in the app's window:

```sh
loop compare --native button input
```

```
part           property    page DOM  native  theme
chip-pressed   left        456.8     441
```

It bundles the unit's fixture once for the browser, inside a `PageRoot`, and once for the app's real Linux window, and draws both on the build server in light and dark, with the same size and fonts. It ends with code 0 if they are the same, 1 if they differ, and 11 if a unit was `NOT COMPARED`, because one side drew nothing, reported an error or stopped. The last line names a folder with both pictures and one of the wrong pixels in red.

- Every part with a test id is compared, and every picture, field and fill inside it that has none, as `part › picture`. One that is on one side only is a row of its own. A wrapper that draws nothing is no part.
- Boxes, the places of texts and their widths count from 1 px, because the window gives whole pixels. Line breaks, sizes and weights are exact, colors to 1 of 255.
- `pixels of the letters` and `pixels of the picture` find what has no box of its own: borders, corners, shadows, icons and the text of a field. A pixel is wrong if the other side has no shade next to it within 24 of 255 for letters and 6 for the rest, and the share is that of all pixels at an edge. A row starts at 25% for letters and 15% for the rest. On `button`, which agrees in every box, the shares are 10% and 2%; letters in a correct field reach 18%, a correct icon 13%. A border that is within 6 of what it stands on is not seen.
- `cannot draw` names what the page layer has no code for yet, and `drawn by` a part that the engine still draws beside the page.
- The window rounds a text with its own padding up to a whole pixel, so what stands after two of them in a row can be 1 px off without a mistake.
- It shows a unit at rest: no pointer, focus or motion, and only the fixture's first state. A unit that never stops moving, such as one with a spinner, is `NOT COMPARED`.
- A part that is off only because the one around it or before it is off by as much is not named again.
- The first run after a change of Rust compiles the Linux window, about 2 minutes. It is kept for everybody.

## Refresh a React reference

Tests compare units with stored React measurements, `packages/nsh/tools/test-layouts/react.jsonl.xz`. After correcting a fixture in `packages/nsh/reference/react/fixtures`, or when React itself changed, read the unit again:

```sh
loop recapture --check timeline-dialog   # compare only, and look at the pictures in the folder it prints
loop recapture timeline-dialog           # store the new measurements in your copy
loop recapture timeline-dialog menu tabs # all units of your edit at once: one turn in the line and one start of React
loop test                                # only the tests that import this unit
loop pair SCENARIO                       # again before land submit: storing changed the tree
```

Until 23 December 2026 references were read with visible scrollbars, and a stored one does not say how it was read. If a unit scrolls or shows a diff, a `DIFF` in heights or widths of up to 15 px can come from that and not from a change in React. Check the value in `loop pair` before you call it one.

It serves the fixtures of your copy with Vite on BB and reads each in light and dark with the reader of `ref.mjs unit`. Nothing is built, and only the named units are compiled. `same` means the stored bytes came out again. `DIFF` names each changed value. Exit 1 with `--check` is a difference, 2 a refused or unreadable fixture, 3 a failure of the command itself. Only units that differ change, so commit the reference with the fixture.

114 units, such as `button` and `dialog`, keep their reference in Git as `units/UNIT/react.{dark,light}.layout.json` most with a picture beside it. For them `recapture` writes those files. Most were read elsewhere, with other fonts, so a first reading on BB moves nearly every text by a fraction of a pixel (`button`: 414 values). `recapture` then stores nothing of that unit until you add `--replace-fonts`.

A unit is found in `fixtures/index.ts` or in the React section of its `units/UNIT/registration.md`. A fixture that no longer renders is reported with the page's own error, for example a provider React now needs, and that unit is not stored. The other units of the call are, and the command ends with `LEFT OUT`, the names to read again, and exit 2. A fixture that draws but throws, logs an error or misses a file is refused too. Requests to a server do not count, since fixtures have none. If the error is part of what the fixture shows, `--allow-page-errors` stores the reading and still prints the error.

To check many units, for example after React changed, use the sweep. It compares and stores nothing:

```sh
loop inspect 'python3 -B tools/nsh-lab/loop/sweep.py'            # all 939 archived units; name units to read only those, --again forgets their earlier results
loop inspect 'python3 -B tools/nsh-lab/loop/sweep.py --report'   # what differs and what does not render
```

It does not stand in the queue for memory. Instead it gives way: it starts reading only while everything on BB holds under 18 GiB without file cache, stops at 24, and runs one reader instead of two beside a full record. After 80 minutes it exits with 75; the same command goes on from there. Your copy's worker is busy meanwhile. `loop update` and `loop close` take the results away. Units kept in Git as files are not in the sweep.

The page holds still what would differ from one reading to the next: animations are off, spinners stand upright, and `Math.random` starts from one seed. The page's own address is stored with port 5173, whatever port the reader got. The rest is up to the fixture. One with waiting dots or a running duration wraps them in `<PauseClock paused>`, and one that shows the time left fixes `Date.now`, as `tunnel-settings` does, for its own unit only: the full index loads every listed fixture into one page. `git-view` empties the lines it shows on holidays. A fixture that fails because an app context is missing ("must be used within", "Runtime APIs are not available") gets a line in [app-units](../../../packages/nsh/reference/react/app-units.ts). It is then drawn inside [app-providers](../../../packages/nsh/reference/react/app-providers.tsx): theme, language, web APIs, an empty session store and a server that never answers. A fixture that needs data in them brings its own. A fixture's own server must leave a request it does not know unanswered: an empty answer about settings empties the project list. `render-file-tree-panel` must import `@/lib/persistence` first, as the app does, because that module and the panel's setting import each other. References read before 23 December 2026 can hold a spinner mid-turn, and their next reading then shows a `DIFF` in its box.

Text widths depend on fonts. Most units were read before BB got the medium and semibold Noto faces. `recapture` hides those faces ([basic-fonts.conf](basic-fonts.conf)) unless the stored reading used them, so old and new widths compare. A new unit is read with all faces. If a fixture has a new or reworded text in a weight its old fonts lack, `recapture` refuses it. `--all-fonts` reads every unit named in that run with all faces, so give it only the units that need it. Chrome's glyph count of a shortened line varies between runs. A reading that differs only there, by at most two glyphs, keeps the stored bytes.

## Motion and hover

Check motion whenever you touch something that opens, closes, arrives, leaves or answers the pointer. Nobody else will look at it for you.

```js
await motion("open the row", () => side.click({ text: "Explored codebase" }))
```

This records every line of text and every icon of the chat in each frame: place across and down, visible width and height, scale, opacity, turn, color, background. `the area itself` is the part of the recorded root that shows, such as a panel that is uncovered from one side. Where an app scales something and the other does not, the places and sizes that only follow the scale are left out. It compares when each starts, how long it takes and the way there:

```
DIFF  motion group open
      line "Зміненіфайли" y, and 5 more the same way
        react 608 → 672 over 273 ms from 78 ms (on the way 638, 667, 671)
        nsh   631 → 663 at once at 92 ms
```

Here React opens the row smoothly and NSH jumps. Another area: `motion(label, action, { root: { sel: ... }, ms: 900 })`. `*.strip.png` beside the pictures shows both apps at 0, 40, 80 … 420 ms, and `*.json` has every frame. `contents: false` records only the root's own place, size and look, which is enough for a panel, a menu or a scrolled line.

Each result says how many frames each app drew and its longest gap. React usually draws every 17 ms with gaps up to 50 ms, NSH the same in a quiet moment, but up to 90 ms while a full panel opens or is dragged. A jump inside a gap longer than 50 ms may have been a glide, so such a line is marked `Unreliable`, and the result says how many there are, also when it is `same`. The receipt keeps that count. `which is layout` marks a movement that is the same but starts or ends at another place.

What passes as the same: NSH starting up to 200 ms later, something appearing or leaving up to 100 ms later, and a duration within 80 ms or a quarter of React's. NSH starting earlier is never reported. So React starting 100 ms later, or moving 70 ms longer, still says `same`.

An app that draws nothing for more than 150 ms was starved by the server, or is stuck. The scenario then plays again, up to three times in all, and only for the movements that are still missing: everything else it reports comes from the first try. There is one other reason to start over: React opens on a new chat and deletes its folder when the scenario's chat opens. If it was still reading that folder, it logs `environment initialization failed ... Location not found`. When that is all that went wrong in every app, `pair` says so and plays the whole scenario again in each, up to three times in all. The report and the pictures come from the last of these. A movement that never recorded cleanly, or whose repeat failed, prints `not measured` with the gap or the error. That is neither `same` nor `DIFF`, and `land submit` asks for `--accept-diff` as it does for a difference. If the gap comes back on a quiet server, the app itself is stuck there.

Movement is evidence for the author and the checker in `loop pair`, not a gate of the landing queue. The clock is the server's, so one tree gives slightly different movements each time, and more so under load: each line ends with the server load, so doubt a result from a loaded run. `pair` and `probe` get processors before builds and tests, but not before a landing. In a small trial on the loaded server that left fewer gaps, but not none. The replay after a landing shows movement and reports nothing for it. All other facts of the scenario have to match exactly. The receipt keeps movement under `motion`, apart from `differences`.

Choose the root so that it holds one column: a line is named by all text at its height, and a whole page mixes the sidebar's lines with the chat's. [`scenarios/tool-row.mjs`](scenarios/tool-row.mjs) is a complete example, and [`scenarios/movement.mjs`](scenarios/movement.mjs) has one for each kind below.

`side.wheel(spec, { y: -240 })` turns the wheel over something, `x` sideways. `side.drag(spec, { x: 80, ms: 240, during })` presses, moves and lets go, with `during` running just before. A drag keeps its pace even when the page is slow. The wheel turns one notch every 100 ms, or later if the page has not drawn the one before. Both send mouse events: a browser's own `draggable` elements, touch swipes and the momentum of a trackpad are not covered.

`reducedMotion: true` on a scenario plays it for someone who asked the system for less motion.

### A held clock

`loop pair SCENARIO --held` takes the clock away from the server. From the first `motion` of a scenario on, the page's time stands still and passes 16.625 ms at a time, and each step waits until the page has drawn and its requests have answered. Every frame is there, no gap is longer than 17 ms, and a repeat gives the same recording to the byte at any load, except where the app itself depends on real time (see *Not exact*). Use it when a movement is `Unreliable` or `not measured`, or to prove that an edit left a movement alone: compare the `*.json` of two runs. Without `--held` nothing changes.

It gives no landing receipt. A page that hangs for 300 ms is `not measured` in an ordinary pair and looks smooth here, so `land submit` still asks for an ordinary `loop pair`, and a receipt you already have stays. The held result is kept beside it as `land/pairs/TREE.held.json`.

`side.click`, `wheel`, `drag`, `pause` and the scenario's `wait` pass held time. A plain `setTimeout` in a scenario does not, so the page stands still meanwhile. The verdict uses the same tolerances as before. Pictures show every second frame.

It says how a movement looks, not how fast the app is: a page that needs 90 ms for a frame gets them. Measure speed without it. Messages, the network, workers and idle callbacks go on in real time. A step waits for requests for data and scripts that the page sent since the clock was taken, not for images or fonts. One open for over 3 s is no longer waited for, and the run names it. A `wait` for something to appear counts its 20 s in the page's time.

The browser's smooth scrolling is played by us, with Chrome's own curve and duration. A second scroll that takes over the first starts from rest here, while Chrome keeps the speed.

Not covered: a streaming answer, touch, a browser's own `draggable`, smooth scrolling set in CSS, and anything inside an iframe, which goes on in real time.

Not exact, so repeat before you call such a difference one of your edit:

- Opening a menu in NSH. It usually appears at once, and in one run of several it came a frame later with its whole animation.
- Tool rows in NSH from the first opening after the page loads until the line has moved. The right edge of one code line there jumps from 521 to 510 px, at another moment each time, also without `--held`. React has 509 from the start. This is an open defect of NSH and not of the clock. Fonts, timers and idle callbacks do not cause it; what does is not known.

## Where the time goes

`loop pair SCENARIO --only NAME --profile` records Chrome's CPU profile of each app while the scenario plays, from the moment its page is open. The apps play one after the other. For each it prints how long the page was busy, the browser's own work (mostly style, layout and paint), the engine's time by its parts such as `nsh_core::core::layout_tree` or `nsh_platform_web::text`, and the 25 functions with the most own time. It leaves `NAME.nsh.cpuprofile` and `NAME.react.cpuprofile` beside the pictures. Open them in Chrome under DevTools, Performance, to see what called what.

NSH plays on the engine that the landing queue built for the base of your copy, the one in the preview, with your TypeScript in it. Rust is not compiled for it unless you edited the engine's JavaScript. The command prints the engine's file and its opt-level.

Edits of the engine's JavaScript are in it too, as for `--timing`. It takes the loop's own engine instead if you edited Rust, ours or the engine's, and did not run `land engine` for it, if you added `--sides` with `tip` or `before`, or if the queue's package of your base is gone or came without the names. It then prints `UNOPTIMIZED ENGINE` with the reason, at the start and again beside the results, and says when `loop update` helps. That engine is compiled fast and runs slowly (`PROFILE` in [land/build](../land/build)). Small functions that disappear in the optimized one cost time there. Compare its functions with each other, and do not take the milliseconds for those of the app.

The functions of the engine have their Rust names. The page plays the same wasm files as always, which hold no names. [profile.mjs](profile.mjs) finds them afterwards in the runtime that Cargo linked for this engine, by following the calls from what both files have in common, and gives a name only to a function with the same instructions ([wasm-names.mjs](wasm-names.mjs)). About 2 in 100 functions of the queue's engine stay numbers, mostly those that hold values of JavaScript and what only they call. An app compiled from other Rust than your place has, such as `tip` or `before` after a Rust edit, gets `NO NAMES` with the reason, and all its functions stay numbers.

- Each seal keeps the queue's runtime with the names in `tips/COMMIT/symbols`, compressed, if the queue left one.
- `NOT IN THESE TIMES` means the same as [for `--timing`](#how-long-it-takes).
- `Rust's own library` is the time in `core`, `alloc`, hash maps and memory management, whoever called them. The call tree in DevTools shows for whom. NSH draws mostly through the browser, so look for painting in the browser's own work.
- `the loop itself` marks the scripts with which the scenario reads the screen.
- Scripts keep the short names of their bundle. Workers are not recorded.
- A profile costs time, so it gives no landing receipt, and one you already have stays. It runs only on the build server and not with `--held`. Without `--profile` nothing changes.
- A scenario with a time limit of its own, as in `switch.mjs`, can fail here only because of the profile. The profile is still complete up to there.

## How long it takes

```sh
loop pair SCENARIO --only NAME --timing            # nine plays of each app, or 20: see below
```

Two of these run at once on the build server (`TIMINGS` in `admission.py`). The one that takes the shortest goes next, by its plays and how long they took before, and one that waited an hour goes before all shorter ones. A look that gives no verdict (under 8 plays, or under 18 where 18 are needed) takes no turn and starts when an ordinary pair would. The others wait in a line of their own without a memory reservation, print their number and the expected start every 30 s, and start by themselves; `land status` shows the line. Meanwhile the copy's place is taken, so work on in another copy.

**Nine plays or 20.** A question about the start or the whole scenario gets 20 plays at once and a verdict from 18 on: when the landings between the two versions, or your edits, touch the start (`STARTS` and `STARTING` in `worker.py`), or when the scenario marks no `step`. The command says so and why. `--plays 4` still works there for a look, without a verdict. Everything else gets nine.

A timing may hold an old base for 90 minutes, counted from when the base became old, in the line and while it plays. While it only waits in the line, the copy moves to a newer base with your edits, and the timing keeps its place in the line. The copy stays when you edited it since, when it has commits of its own, `loop sh` files or an engine from `land engine`, when your edits overlap with the branch, and with `--release` or `--engine`. After the 90 minutes a timing ends with the round it is in, reports the rounds that it has and names the scenarios that it did not play; one that still waits ends without times. A base is old when two newer versions of compiled Rust exist: only those two stay on the server, and a copy that rested 15 minutes on an older one comes back on the newest base.

An ordinary pair runs NSH on an engine that compiles fast and runs slowly, so its times say nothing about the app. `--timing` runs your code on the engine that the landing queue built for the base of your copy, the same files as in the preview. React and NSH take turns and never play at the same time, and who begins changes from round to round. With `--before`, both versions play one right after the other in every round, each first as often as the other, and React plays in the same run. The table has the middle value of all plays, and the quartiles in brackets: half of the values lie between them.

- `whole scenario`: seconds from opening the page to the last step. The waits that the scenario itself makes count too, so a step says more.
- `main thread busy`: seconds of processor time that the page's main thread used. It suffers less from a busy server than the clock does.
- `longest gap between frames`: for each `motion` of the scenario. Pictures and the look at every line are off here, because they cost time themselves.
- `step`: what the scenario marks itself. In an ordinary pair the mark changes nothing:

```js
await side.timed("open the chat", async () => { await side.click({ text: "Issues and PRs" }); await side.waitText("first line") })
```

NSH reads the chats beside the open one ahead, as React does. `--timing` turns that off in NSH (`read-neighbours=off` in the page's address), because it hides how long opening a chat takes; React keeps its own. A scenario that names `read-neighbours` in its address keeps what it says.

`waitText` and `wait` look every 100 ms, so a step that ends with one is up to 100 ms too long.

If you edited the engine's browser JavaScript (`crates/nsh-platform-web/web/nsh.js` and `web/browser/*.js`, through a patch in `packages/nsh/patches/nsh`), the page gets your files with the queue's compiled engine. The loop compiles your copy once for that, about a minute, and the command prints the name of your script. It refuses if your TypeScript needs other parts of the engine than the base's page has, because the scripts have to fit them. To compare with the old scripts, run the same command in a copy without the edit.

**What a landed change won.** Land first, then measure, in any landing copy:

```sh
loop pair SCENARIO --timing --before COMMIT^ --after COMMIT
```

COMMIT is your landing. The table has a column for each: `react`, `before` and `nsh`, which is the landing after `--after`, or the base of your copy without it. Both are packages of the landing queue as the preview had them, so nothing is compiled and the app's code of your copy does not count; its servers do. The queue makes a package for the last of the changes that land together, so the command takes the nearest one on each side and lists every landing between the two: their gains and losses are in the difference too. When that is not the package you asked for, the first line says `NOT THE PACKAGE YOU ASKED FOR`. Every package stays for 24 hours after its landing, and the one before the oldest of them (`KEPT_HOURS` in `worker.py`). After that the packages on both sides of the last landings with a new engine or another start (`STARTS`) stay, 12 in all, and those that some base still has. Play a timing on the day of the landing.

**The engine that people get.** The queue compiles its engine, and so the preview's, with settings that compile fast: `opt-level` 1 and no link-time optimization. A release has NSH's own settings, `opt-level` z and full link-time optimization. "Faster than React" is about that one:

```sh
loop pair SCENARIO --timing --release            # react, queue and release, all of one landing
loop pair SCENARIO --timing --release previous   # react, the release engine before it, and release
```

Nothing is compiled, and the app's code of your copy is not in these times. The first line says of which landing the release engine is and how far behind. The lab's owner builds it by hand with [release.sh](release.sh). On 26 December the two engines differed by less than the plays of one engine did, in all steps of the two scenarios below, on a server with a load of 20 to 55. So measure on the queue's engine, and ask for a new release one only if you suspect a difference. The page came from the same machine, so what the smaller file (9.1 MB against 15.6 MB) saves on a slow network is not in these times. `scenarios/bar.mjs` has what users wait for most: a click on a chat, a section of Settings, typing and the context panel. `scenarios/bar-start.mjs` has the start of the page with an empty and a full browser cache.

`--timing --engine release` plays the code of your copy on that engine instead. For that the Rust of your copy has to be the same; otherwise the command names the commit to start a copy from.

**The verdict.** Below the table each line says how NSH compares with the version before and with React: `faster by 24 (9 to 40)`, `slower by`, `inside the noise (16 faster to 16 slower), and not slower by 50 ms`, or `THE TOOL CANNOT TELL`. Report that and not the difference of two medians: on 26 December two runs of the same code gave medians of 52 and 28 ms. It compares round by round, by signed ranks, so one play that stood still for a second does not decide. The brackets hold the true difference in 99 of 100 cases. "Inside the noise" is no proof that nothing changed, only that a difference is not larger than they say. Beside each comparison stand the server's load and free memory during the run.

**`THE TOOL CANNOT TELL`** means that the brackets have room for a loss that would take the landing back. That is a twentieth of what the other version takes, at least 50 ms and at most 300, and the line names it; `--revert MS` sets another. Do not play it again, the server is as busy then. Decide by what the change does, by `--profile`, or leave it.

**The rest of the verdict.** Under 8 rounds there is no verdict, and under 18 none for the start or a whole scenario. A table of 16 lines has one that is wrong by chance about every seventh time, so play again before you report a single surprising line. Numbers of two different runs do not compare at all.

To see the noise itself, play the same code against itself: `--before COMMIT --after COMMIT`. In 20 such rounds of `bar` at a load of 20 to 62 all 16 lines were inside the noise, and of random parts of those rounds with 8 plays 0.7% of the lines were not. The load makes the spread. In 164 runs of 26 December and the days before, the rounds of one scenario lay about 1.3 to 2.5 times further apart at a load of 30 to 46 than at 16 to 28, and inside one run the busier half of its rounds lay further from the middle than the quieter one (4.4% of a play against 2.9%). The page's own processor time grows with the load too, so it is not only waiting for a turn. Neither more processor weight for the timing nor whole cores for the page (core scheduling, 20 rounds) changed that. What is left is what all cores share: the memory, the large caches and the clock speed. That is an inference, not a measurement.

Two cures were weighed on 26 December and not built. Reserved cores: the user's part of the system does not hand out cores (`cpuset` is not delegated), so it takes root and a restart of everything that runs, and it would leave the shared parts shared. Holding new compiles while a timing plays: they are 4 to 6 of about 22 busy processors, comparisons are 10, and timings play almost without a pause, so held compiles would run beside the next timing and everybody would wait for them.

**What goes over the network.** Both apps come as people get them: NSH's files with brotli 11, as its package brings them, React's as its own server packs them. An ordinary pair packs NSH's with 4. The first run after a landing packs what is new, which takes about a minute.

When a step fails, the runner asks the app's own server directly. If that does not answer, the error says so, here and in an ordinary pair, and here the play starts over on a fresh server, up to three times in all. The last lines count these restarts. More than one in 30 openings, or more than one in a short run, is `NO VERDICT`: the plays that did end may have met the same slow server. A play that failed for good, or in which the page ran another engine file, does not count, and the command then ends with 1. If the server ran out of memory and paused the command, none of its times count: it says so and ends with 3.

- Any other edit of the engine or of our Rust needs an engine that the queue compiled for it. Normally land it and measure after that, as above. Only if the numbers decide whether it may land at all, run `~/.openchamber-nsh/land/land engine` in the copy, in the background: [it ends when that engine is ready](../land/README.md#new-rust). Then `--timing` and `--profile` take it by themselves, as long as the Rust of the copy stays the same. TypeScript edits need no new one. Without it `--timing` says so at once and ends with 2.
- Each seal keeps the queue's package in `tips/COMMIT/timed`. For an older base the command asks for `loop update` once the queue has deleted that package.
- Your code is bundled as for `loop show`, not linked as in a full package, so the start of the page can differ a little from the preview's.
- It runs only on the build server, gives no landing receipt and leaves one you have alone. It does not go with `--held`, `--sides` or `--profile`, and `--before` and `--release` go neither together nor with `--engine`.
- If your code uses a part of the engine that the package lacks, or you changed a picture or a language file, it says `NOT IN THESE TIMES` and names them.

## How it works

The [seal and baseline](../DOCUMENTATION.md#affected-tests-and-baselines) advance separately. While a seal runs, `tip` and React still refer to the previous seal. An existing worker folder stays on its own tip after that. Local edits may already have moved to the new Git tip when `loop update` asks you to repeat it after sealing. Until you do, what landed in between counts as your edit, and each command says so.

The [runner](tests/README.md) restores the versioned React layouts. Each seal queues a clean overlay to publish `test-results/COMMIT.json.gz` in the background. Records run one at a time and reuse the results of the tip recorded before. A tip replaced by a newer one before its record starts is skipped: `loop test` there [uses the last record before it](tests/README.md#a-tip-without-a-record). While a record is pending, name individual files to avoid a full run. The worker keeps pending tips and retries failed records during a sweep, with increasing delays up to one hour. Check `record-COMMIT.log` on BB if a record keeps failing. Later records wait for a complete baseline. Interactive work continues.

Your place is an overlay over the sealed tip, at the one path Cargo remembers. It holds only what differs. Idle cleanup stops processes and drops Cargo's output; the next command reuses the rest. Pages, server and commands all run under the memory limit that builds share.

`live_bundle` bundles TypeScript into the sealed package. `chunk_gates` then works out for the page which parts of the engine load before each chunk (`chunkSides`), by the rules of `nsh package`, so a screen that you move to a later chunk loads its parts later here too. `show` and `bundle` can reuse compiled slots for simple string properties. `pair` always runs the ordinary compiler on those edits. On BB `python3 -B kit/load.py 30` under `nsh-loop` measures from a simultaneous send to verified distinct text in each published bundle. It includes clients and workers in one memory slice and excludes browser startup and Mac network time.

## What it cannot show

- A new kind of asset or a change of the packager (`scripts/web-package.mjs`): the page keeps the sealed package around your bundle. Flag the missing coverage to the lead.
- macOS windows, the phone apps and the desktop shell.
- Real models: the server answers from a script.
