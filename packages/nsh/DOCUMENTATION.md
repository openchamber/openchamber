# packages/nsh: OpenChamber on Native Shell

The port of OpenChamber's UI from React and Electron to [Native Shell](https://nsh.dev) (NSH), pinned to **NSH 0.9.0**. It is a mixed NSH app: the UI in TSX (`App.tsx`, `src/`), our own Rust in the nshm crate `ext/openchamber-native`, which TSX imports as `openchamber-native`. Data, sync, parsing and anything that runs per streamed character go to Rust; screens and their state stay in TSX.

It is not a Bun workspace and has no `package.json`, on purpose: `nsh` bundles, type checks (TypeScript 7, downloaded by `nsh`) and builds the app itself and needs no npm packages, while a `package.json` here would join the root `packages/*` workspaces, change `bun.lock` and pull TSX written against NSH's types into the repo's `tsc`, lint and dead-code gates, which cannot resolve `nsh`. The React reference page (`reference/react`) is the only part that uses the repo's `node_modules`, through the root ones.

## Layout

| Path | What it holds |
|---|---|
| `nsh.json` | The app: name, window title, the NSH version (`"nsh": "=0.9.0"`), theme, the `openchamber-native` dependency |
| `App.tsx`, `App.test.tsx` | The app's entry (one window titled OpenChamber) and its smoke test |
| `src/ui/<unit>.tsx` | Ported units. `src/ui/<unit>.states.ts` lists a unit's fixture states, shared with the React fixture |
| `ext/openchamber-native` | Our Rust crate (`#[native_module("openchamber-native")]`) |
| `theme/openchamber.theme.json` | The theme's tokens, light and dark, written by `reference/write-theme.mjs` |
| `src/chat`, `src/layout`, `src/stores`, `src/sources` | The chat window: the transcript, sidebar and composer, the screen's stores, and where the transcript's data comes from (*The transcript*, below) |
| `harness/` | The test harness app: `Harness.tsx` mounts the fixture `host.params.unit` names (`harness/fixtures/<unit>.tsx`); `probe.ts` records handler calls |
| `tests/<group>/<unit>.test.tsx` | Behavior tests, headless. `tests/helpers/open-unit.ts` opens the harness on a unit |
| `snapshots/ui/<unit>.snapshot.test.tsx` | Real-window screenshots of a fixture (run with `--target macos`) |
| `reference/` | The React side: `react/` is a Vite page that renders packages/ui's component in the same fixture (`react/fixtures/<unit>.tsx`), `capture.mjs` screenshots and dumps it, `write-theme.mjs` turns the dumps into theme tokens |
| `tools/layout-dump` | Rust tool: the layout tree of a mounted fixture as JSON |
| `tools/compare-layout.mjs` | Compares an NSH dump with the React dump, by test id |
| `units/<unit>/` | Each unit's evidence: `react.{light,dark}.png` and `.layout.json`, `macos.{light,dark}.png`, `nsh.{light,dark}.layout.json` |
| `scripts/` | `nsh` (the pinned CLI), `setup.sh`, `worktree.sh`, `snapshot.sh`, `layout-dump.sh` |
| `tools/record-transcript`, `tools/perf-transcript` | The transcript fixtures' recorder and the transcript's perf series (*The transcript*, below) |
| `tests/fixtures/transcript-small` | The last three turns of the recorded session and the first four seconds of its stream, for the behavior tests |

## Setup and the pinned CLI

Every command goes through `scripts/nsh`, never a global `nsh`. It runs NSH 0.9.0 from `~/.openchamber-nsh/nsh-0.9.0` with `NSH_HOME=~/.openchamber-nsh/home` and `CARGO_TARGET_DIR=~/.openchamber-nsh/target` (`OPENCHAMBER_NSH_HOME` moves the whole directory). Once per machine:

```sh
packages/nsh/scripts/setup.sh        # downloads the 0.9.0 release, checks its SHA-256
```

Rust comes from rustup (stable is enough). Run from `packages/nsh`:

```sh
./scripts/nsh check                   # cargo check of the crate, then TypeScript over the app
./scripts/nsh test                    # the crate's cargo tests, then every *.test.tsx headless
./scripts/nsh run                     # the app in a macOS window, hot reload for TSX
```

The first `check`, `test` and `--target macos` on a machine compile NSH's crates (cold numbers below). Queue that first build through the machine's heavy-run helper, as for any build that takes minutes.

## Shared build directories

```text
~/.openchamber-nsh/
├── nsh-0.9.0/        the pinned CLI and its runtimes
├── home/             NSH_HOME: installed nshm and NSH's shared nshm builds, once the app has some
├── target/           CARGO_TARGET_DIR for the app, shared by every checkout and worktree
├── target-tools/     CARGO_TARGET_DIR for tools/layout-dump
└── worktrees/<name>  writers' worktrees (scripts/worktree.sh)
```

`nsh` writes the app's Cargo workspace into `.nsh/rust` (describe program, headless test runner, a host per platform) and builds it in `CARGO_TARGET_DIR`. Two checkouts of this repo generate the same workspace except for the absolute path of `ext/openchamber-native`, so NSH's crates are the same artifacts for both and only our crate and the programs linking it compile again.

That holds only while every checkout resolves the same crate versions. `nsh` resolves `.nsh/rust` afresh in a new checkout, and a crate published on crates.io since the shared target was built (it happened within an hour: `cpufeatures 0.3.2`) makes the new checkout compile everything above it again, minutes instead of seconds. So the versions are committed: `scripts/nsh` seeds `.nsh/rust/Cargo.lock` from `nsh-rust.lock` when the checkout has none, and `ext/openchamber-native/Cargo.lock` (which `nsh test` uses for the crate's own `cargo test`) is committed too. A change that adds or updates a Rust dependency commits both: `cp .nsh/rust/Cargo.lock nsh-rust.lock` after a green `nsh test`.

Only the app's own workspaces share `target/`. A different Cargo workspace (a tool, a scratch crate) builds in a target of its own: built in `target/`, `tools/layout-dump` replaced artifacts the app's runner and macOS host had built, and each rebuilt for two to three minutes after every dump.

## A writer's worktree

```sh
packages/nsh/scripts/worktree.sh <name>          # from this clone; base defaults to HEAD
cd ~/.openchamber-nsh/worktrees/<name>/packages/nsh
./scripts/nsh test
```

It adds the worktree on branch `port/unit/<name>` and runs `nsh check` once there. An edit to TSX rebuilds no Rust at all; an edit to `ext/` rebuilds our crate and relinks. The worktree needs no `bun install` unless it captures a React reference (`reference/capture.mjs` imports Vite and packages/ui): then run `bun install --frozen-lockfile` in it once. Never symlink `node_modules` from another checkout (root `AGENTS.md`). Remove it with `git worktree remove <dir>` and `git branch -D port/unit/<name>`.

## Proving a unit

A unit is proven by its behavior test and its layout tree, headless, in seconds; pixels are a coarse filter taken in batches.

1. **Reference.** `node reference/capture.mjs <unit>` (from `packages/nsh`, in a checkout with `node_modules`) starts its own Vite server and headless Chrome, renders `reference/react/fixtures/<unit>.tsx` under the default theme, light and dark, at 1280×800 and scale 2, and writes `units/<unit>/react.{light,dark}.png` and `.layout.json`. The dump has every element with a test id: its box relative to the fixture, fill, text color, border, radius, padding, font, and its colors while hovered and pressed (forced pseudo classes, transitions off). Colors are `#rrggbbaa` in sRGB, composited from `color-mix()` and gradient overlays.
2. **Tokens.** `node reference/write-theme.mjs` writes the theme from the dumps; a unit with colors of its own adds its reader to `UNITS` there. This is interim: the foundation phase replaces it with a codegen from the theme definitions in packages/ui.
3. **Port.** `src/ui/<unit>.tsx`. Colors come from theme tokens (`bg-btn-default-bg`), sizes from the React computed values. Product code here takes no comments (the repo's `no-comments` lint): the React source, what was not ported and why, and which React tests have no counterpart go in a row of *Units* below.
4. **Fixture.** `harness/fixtures/<unit>.tsx` draws the same states as the React fixture, from the shared `src/ui/<unit>.states.ts`, with the same test ids; register it in `harness/Harness.tsx` and `reference/react/fixtures/index.ts`.
5. **Behavior test.** `tests/ui/<unit>.test.tsx`: port the React tests' intent, plus the unit's contract: presses, disabled, accessibility, and every state's height and fill against `units/<unit>/react.*.layout.json`, which the test imports. A fixture's handlers are `probe("<name>")` (`harness/probe.ts`); `probeCount(app, name)` reads how often each ran.
6. **Layout tree.** `scripts/layout-dump.sh <unit> light > units/<unit>/nsh.light.layout.json` (and `dark`), then `node tools/compare-layout.mjs units/<unit>/react.light.layout.json units/<unit>/nsh.light.layout.json`. The dump is every view of the mounted fixture: id, parent, kind, test id, bounds in points, fill, opacity and effective opacity (its own times its ancestors'), hidden, corner radius, and for a text its string, color, size, weight and line height. The comparison matches nodes by test id, relative to the fixture's origin (`#fixture`, test id `fixture`); it holds boxes, radii and line heights to ±1 pt (`--tolerance`) and widths to ±4 pt (`--width-tolerance`), and fills, effective opacity, hidden, text, text color, size and weight exactly. It exits 1 on any difference. NSH rounds each box's width up to a whole point, so a long row drifts by a fraction of a point per item.
7. **Window.** `scripts/snapshot.sh <unit>` takes `units/<unit>/macos.{light,dark}.png` in a real AppKit window sized to the fixture, converted to sRGB.
8. **Green.** `./scripts/nsh check` and `./scripts/nsh test`, then commit on the worktree's branch.

## Measured (M5, 10 cores, 16 GB, NSH 0.9.0)

Wall time, nothing else heavy running.

| What | Time |
|---|---|
| Cold, empty target: `nsh check` (crate check, describe program, TypeScript download) | 53 s |
| Cold: then the first `nsh test` (the headless runner) | 313 s |
| Cold: then the first `--target macos` (the AppKit development host) | 164 s |
| Shared target after the cold build | 6.7 GB |
| `tools/layout-dump` first build in `target-tools`, once per machine | 325 s, 4.1 GB |
| New worktree: `git worktree add` and the first `nsh check` (`scripts/worktree.sh`) | 8.4 s |
| New worktree: first `nsh test`, 11 tests (our crate and the runner relink) | 4.5 s |
| New worktree: first `--target macos` screenshots (the host relinks) | 3.9 s |
| After a TSX edit: `nsh check` / `nsh test` | 0.3 s / 1.2 s |
| After an `.rs` edit: `nsh check` / `nsh test` | 0.7 s / 2.6 s |
| The main checkout again after the worktree built: `nsh test` / `--target macos` | 2.0 s / 3.2 s |
| `scripts/snapshot.sh button` (two windows, light and dark) | 4.8 s |
| `scripts/layout-dump.sh button light`, warm | 1–5 s |
| `node reference/capture.mjs button` (Vite, headless Chrome, both schemes), warm | 3.2 s |

Without the committed lock (above) the same new worktree took 24 s for its first check and 163 s for its first test, and the shared target grew to 11 GB with the second set of artifacts.

## Units

| Unit | React source | NSH | Not ported, and why |
|---|---|---|---|
| Button | `packages/ui/src/components/ui/button.tsx`, `button-variants.ts` | `src/ui/button.tsx`: every variant and size, disabled, a toggle that is on (`pressed`, `aria-pressed`), `label` or `children` | `asChild` (Radix Slot: an NSH element cannot lend its props to a child); `type` and form submission (NSH has no forms, a press only calls `onPress`); `has-[>svg]` padding and `[&_svg]:size-4` (no icons ported yet; `icon` is a 32-point square for any child). The React tests (`button.test.tsx`) check only the DOM `type` attribute, so none carries over; what they protect, that a press submits nothing, holds by construction |

## The transcript

The chat window (`src/chat/ChatScreen.tsx`) is the sidebar, the header, the transcript and the floating composer, as `packages/ui/src/components/chat` lays them out at 1280×800: a 280 pt sidebar, a 48 pt header, the message column at most 768 pt wide with 24 pt inside, the composer floating over the transcript's last 208 pt.

**Where things live.** Messages and parts are kept in Rust (`ext/openchamber-native/src/transcript/store.rs`). TSX never holds a part's text: it gets the structure only, `MessageShell` and `PartShell` (which parts exist, a tool's name, status, target and line counts, a reasoning part's first line), and hears structural changes (`Transcript.subscribe`). Part bodies are Rust components bound to the store by part id: `PartText` (a `TextView` over the part's text signal, streaming while the part is live), `ToolDiff` (a unified `DiffView` of a file tool's change, at most 480 pt tall) and `ToolOutput` (a tool's output in mono, at most 368 pt tall). A streamed delta therefore changes one Rust signal and re-renders one `TextView` without a JS turn; QuickJS runs only when the structure moves (a tool call starts or ends, a message appears). The part signals are made the first time a view binds to the part, since module calls without `cx` run outside the reactive graph; a part nobody shows gets no signal and costs a string append per delta.

**Rows.** `src/chat/rows.ts` turns the messages into the list's rows the way the React transcript does (`lib/turns/timelineRows.ts`, `activityGroups.ts`), simplified: the prompt; then the turn's work (tool calls, reasoning and step notes) behind one fold line once the turn is done ("Worked · explored · ran 1 command · 2 files changed +12 −2"), its last six items while it runs; then the answer (the last assistant message's text) and the footer (model, agent, duration). An open fold shows each work item; two or more calls of one kind in a row join a group line, and a group opens to its calls. Shell, edit, write and other tools with a body open to it; read, glob, grep and web tools have none. `src/stores/transcript.ts` keeps the rows and the open keys, and rebuilds only the turns a change touched; a row equal to its previous version keeps its object, so the list leaves its cell alone. Each prompt is a sticky header (`stickyHeaderIndices`) while its turn scrolls past, as React's `stickyUserHeader` setting draws it; a sent prompt is brought to the top once, and the list never follows a streaming reply. The window opens at the end with the last two turns opened fully (the React Alt-click), so their groups, diffs and reasoning are on screen.

Not ported for this gate: icons (glyphs stand in), the prompt's two-line clamp and "Show more", hover-revealed message actions beyond the timestamp, text slicing of long answers into rows of about a screen (an answer is one row, however tall), the code block header with language and Copy, React's "Show earlier N" for live work over six items.

**Sources.** `src/sources/transcript-source.ts` is the one interface the screen reads (`open`, `messages`, `subscribe`, `send`); on the Rust side the store reads a `TranscriptSource` (`source.rs`). Both are implemented by the recorded fixtures now; the live data layer implements the same.

**Fixtures.** `bun packages/nsh/tools/record-transcript/record.ts [--out <dir>]` (from the repository root, `bun install` done) rebuilds the long session every desktop measurement since 29.11 used, on an isolated `opencode serve` (the `opencode` on `PATH`) with the deterministic fixture provider: 100 turns cycling `perf/agent-20tools-20000cps`, `stream-`, `code-` and `unicode-20000cps`, as `scripts/perf/seed-long-session.mjs --turns 100` did, then the two scripted work turns of the design shots (reasoning, read, grep, two edits, a shell call). It projects the history with the React app's own projection and writes `session.json` (OpenChamber's domain shapes), then records one turn of `perf/agent-20tools-300cps` as the React app's `SyncEvent`s with their times (`stream.jsonl`). Default output: `~/.openchamber-nsh/fixtures/transcript`, about 1.8 MB, which the app reads unless `host.params.fixtures` or `$OPENCHAMBER_NSH_FIXTURES` names another directory. On OpenCode 2.4.5 it gives 910 messages and 1214 parts, and a stream of 225 text deltas (6973 characters) over 25 s: OpenCode 2.x passes deltas on about 31 characters at a time. `$OPENCHAMBER_NSH_DELTA_CHARS=4` replays them cut into 4-character pieces at 300 characters a second instead.

**Perf series.** `tools/perf-transcript/run.mjs` runs one round on the packaged app (`nsh package --target macos`) by the protocol of the 03.12 series (`~/Documents/openchamber-rune-knowledge.md`, section 7): a fresh launch, the AX client `~/.local/bin/openchamber-perf-native-ax` reading the window's tree, 45 s to settle, idle 10 s, the recorded stream, a 20 s warm scroll and the timed 15 s one (pixel wheel events of 200 px every 16 ms posted to the app at 62 % across and halfway down its window, flipping every 12 000 px), each phase's CPU time of the app and WindowServer in % of one core, and `footprint`. The app helps through environment switches (`ext/openchamber-native/src/perf.rs`): `OPENCHAMBER_NSH_SCROLL_LOG=1` logs the distance scrolled every 250 ms of scrolling (the series counts the samples between the timed pass's ends, so either end is off by at most a quarter second of scrolling), `OPENCHAMBER_NSH_MARKS=1` the mount and busy/idle marks, and `OPENCHAMBER_NSH_COMMAND=<file>` takes commands written to that file (`send`, `end`, `row <index>`, `tall`). `--probe tall` records the footprint with a tall answer row parked in view against the end of the list; `--probe selection` drags a selection inside the last answer, scrolls its row out and back, and compares what Copy takes before and after. `tools/perf-transcript/winctl.swift` (build it with `swiftc -O`) waits for the window, raises it, posts the wheel, mouse and key events, and reads the user's idle time.

## What to expect from NSH

- `nsh test [PATH]` takes one path, the app's directory or one file. A directory without its own `nsh.json` is not a filter (`no App.tsx in …`), and a file not named `*.test.tsx` is taken as an app entry to drive from stdin. So plain `nsh test` runs every test file, and window-only files (`snapshots/`) check what they can headless and shoot only on a real host.
- `open(entry)` resolves `entry` against the test file. `tests/helpers/open-unit.ts` assumes test files two levels below the package (`tests/<group>/`, `snapshots/<group>/`).
- Headless runs lay text out with approximate glyph widths: heights, positions down a column and colors are exact, a text's width is not. `tools/layout-dump` lays text out with CoreText on macOS, so its widths are the window's; behavior tests compare heights and fills, never widths.
- Window screenshots on macOS come in the display's wide gamut (BT.2020 profile); `scripts/snapshot.sh` converts them to sRGB. Compared raw, they look washed out next to Chromium's.
- There is no cascade of CSS custom properties: every color a unit needs is a theme token with its light and dark value (`bg-btn-default-bg` switches with the appearance by itself, no `dark:` class). The tokens are resolved hex values for now; the theme file also takes `var()` and `color-mix()`, which the theme codegen can use. Text classes on a view (`text-*`, `font-*`) are inherited by the texts inside it.
- `<Text>` has no `numberOfLines`; `whitespace-nowrap` on the view keeps a label on one line.
- Web-only React concepts have no counterpart: Radix `asChild`/Slot, form `type="submit"`, `:has()` selectors (`has-[>svg]`). Say so in the unit's row of *Units*.
- A test file can import a JSON file (`units/<unit>/react.light.layout.json`).
- A Rust module function without `cx` runs outside the reactive graph: making a signal there throws ("no reactive runtime"), and so does `spawn`. Make signals lazily in a component, or take `cx: &mut ModuleCx` (the call then runs as an op, in order with the UI, and a value it returns becomes a Promise).
- A signal written while a store's `RefCell` is borrowed notifies at once, and a binding it wakes may read the store: hold the writes and run them in a `batch` after the borrow ends (`store.rs`, `apply`).
- Headless `drag` does not select text in a `TextView`, and on `--target macos` the test driver's drag does not reach AppKit's text selection either; a selection is proven in the packaged app with real mouse events (`tools/perf-transcript`, `--probe selection`).
- The repository's `.gitignore` ignores every `data/` directory, so source directories here are not named `data`.
