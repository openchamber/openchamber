# packages/nsh: OpenChamber on Native Shell

The port of OpenChamber's UI from React and Electron to [Native Shell](https://nsh.dev) (NSH), pinned to **NSH 0.9.0**. It is a mixed NSH app: the UI in TSX (`App.tsx`, `src/`), our own Rust in the nshm crate `ext/openchamber-native`, which TSX imports as `openchamber-native`. Data, sync, parsing and anything that runs per streamed character go to Rust; screens and their state stay in TSX.

It is not a Bun workspace and has no `package.json`, on purpose: `nsh` bundles, type checks (TypeScript 7, downloaded by `nsh`) and builds the app itself and needs no npm packages, while a `package.json` here would join the root `packages/*` workspaces, change `bun.lock` and pull TSX written against NSH's types into the repo's `tsc`, lint and dead-code gates, which cannot resolve `nsh`. The React reference page (`reference/react`) is the only part that uses the repo's `node_modules`, through the root ones.

## Layout

| Path | What it holds |
|---|---|
| `nsh.json` | The app: name, window title, the NSH version (`"nsh": "=0.9.0"`), theme, the `openchamber-native` dependency |
| `App.tsx`, `App.test.tsx` | The app's entry (one window titled OpenChamber) and its smoke test |
| `src/ui/<unit>.tsx` | Ported units and the primitives the screens share (`icon`, `icon-button`, `edge`, `switch`, `select-trigger`, `search-field`). `src/ui/<unit>.states.ts` lists a unit's fixture states, shared with the React fixture |
| `src/ui/icons/` | Remix icons as SVG files, written by `tools/icons.mjs` from packages/ui's sprite for the names in `names.json` |
| `src/screens/` | Whole screens on static fixture content (`fixture.ts`): the chat with the sidebar, the draft screen, Settings |
| `src/session/` | The diagnostic session screen and Timing probe, available with `host.params.dataDiagnostics` set to `"true"`; normal desktop launches open `src/chat/LiveChatScreen.tsx` |
| `src/mobile/` | The phone replay screen and its LAN pairing check; see [phone gate evidence](units/mobile/README.md) |
| `src/lib/` | Ported logic. `src/lib/i18n` is the language runtime and `t()`, `src/lib/i18n/intl` the number and date formatting (*Translations and formatting*) |
| `locales/`, `src/lib/i18n/catalogs/` | The app's translations, English bundled and the other languages fetched on demand, generated from packages/ui and not committed (*Translations and formatting*) |
| `ext/openchamber-native` | Our Rust crate (`#[native_module("openchamber-native")]`); `src/sync` runs opencode-kit against an OpenChamber server ([DATA.md](DATA.md)) |
| `ext/ghostty-term` | libghostty-vt adapter for NSH's terminal emulator trait |
| `theme/themes/<family>.theme.json` | Every OpenChamber theme as NSH tokens, light and dark, written by `theme/codegen.mjs`; `nsh.json` names `openchamber` |
| `theme/derived.json` | Colors the React app computes in component classes and CSS rules, as the React expressions; the codegen resolves them per theme |
| `harness/` | The test harness app: `Harness.tsx` mounts the fixture `host.params.unit` names (`harness/fixtures/<unit>.tsx`); `probe.ts` records handler calls |
| `tests/<group>/<unit>.test.tsx` | Behavior tests, headless. `tests/helpers/open-unit.ts` opens the harness on a unit |
| `tests/quickjs/` | `packages/ui` modules run unchanged in QuickJS, against what Bun gives |
| `shared-modules.json`, `tools/shared-ts/` | The packages/ui modules NSH imports through `@/` and the sweep that proves them (*Shared modules from packages/ui*) |
| `src/host`, `tests/host`, `tools/host` | The host adapters packages/ui's platform-API logic runs on, their tests, and the runner that plays packages/ui's own test files in QuickJS (*Host adapters*, below) |
| `patches/opencode-kit` | Patches of ours to opencode-kit, applied by `scripts/nsh-patches.sh`, with their upstream pull request text (*The route bridge*, below) |
| `snapshots/ui/<unit>.snapshot.test.tsx` | Real-window screenshots of a fixture (run with `--target macos`); `snapshots/screens/` shoots the screens at 1440×900 |
| `reference/` | The React side: `react/` is a Vite page that renders packages/ui's component in the same fixture (`react/fixtures/<unit>.tsx`), which the reference stand (`scripts/reference`) reads; `tokens.html` is the page the theme codegen reads tokens from |
| `tools/layout-dump` | Rust tool: the layout tree of a mounted fixture as JSON; `--oc` writes the reference stand's tree format (`src/oc.rs`) |
| `tools/gtk-dump` | The layout tree of a fixture in the real GTK window, for the strict comparison on Linux (*Proving a unit on GTK*) |
| `tools/screens.mjs` | Collects the screens' evidence (reference shot and tree, NSH tree, comparer output) and writes `units/screens.html` |
| `tools/icons.mjs` | Writes `src/ui/icons/` from packages/ui's sprite; `--check` exits 1 when stale |
| `tools/i18n` | The translation codegen and its check, the formatting tables' extractor, the differential run against React |
| `units/<unit>/` | Each unit's evidence: `react.{light,dark}.png` and `.layout.json`, `macos.{light,dark}.png`, `nsh.{light,dark}.layout.json`, the GTK proof's `gtk.{light,dark}.layout.json`, `linux.{light,dark}.png`, `triage.json` and `triage.md`; a screen's (`units/chat`, `units/settings`) has `.tree.json` trees and `compare.{light,dark}.txt` |
| `units/screens.html` | The screens side by side with React for review, and the remaining visible differences (`units/screens.differences.json`) with crops |
| `scripts/` | `nsh` (the pinned CLI), `setup.sh`, `worktree.sh`, `snapshot.sh`, `layout-dump.sh`; `data-stand.mjs` and `data-proof.sh` for live data ([DATA.md](DATA.md)) |
| `patches/nsh/` | Ordered NSH patches and the base Cargo resolver configuration; the wrapper restores `.cargo/config.toml` from them |
| `src/chat`, `src/layout`, `src/stores`, `src/sources` | The chat window: the transcript, sidebar and composer, the screen's stores, and where the transcript's data comes from (*The transcript*, below) |
| `src/state` | The binding of packages/ui's Zustand stores and hooks to NSH signals, and the host modules the shared stores run on (*App state*, below); `src/state/hooks` is the React hooks layer (*Hooks*, below) |
| `tests/state`, `tests/hooks`, `tools/state`, `tools/hooks` | The binding's and the hooks layer's behavior and reactivity tests, the packages/ui store and hook tests run unchanged (`tests/*/pilot`), the host-seam codemod, the class c classifier and the hooks layer's differential run under Bun |
| `tools/record-transcript`, `tools/perf-transcript` | The transcript fixtures' recorder and the transcript's perf series (*The transcript*, below) |
| `tests/fixtures/transcript-small` | The last three turns of the recorded session and the first four seconds of its stream, for the behavior tests |

## Setup and the pinned CLI

Every command goes through `scripts/nsh`, never a global `nsh`. It runs NSH 0.9.0 from `~/.openchamber-nsh/nsh-0.9.0` with `NSH_HOME=~/.openchamber-nsh/home` (`OPENCHAMBER_NSH_HOME` moves the shared directory). Once per machine:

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
├── target/           CARGO_BUILD_BUILD_DIR for the app, shared by every checkout and worktree
├── target-tools/     CARGO_TARGET_DIR for tools/layout-dump
└── worktrees/<name>  writers' worktrees (scripts/worktree.sh)
```

`nsh` writes the app's Cargo workspace into `.nsh/rust` (describe program, headless test runner, a host per platform). Cargo shares intermediate artifacts through `CARGO_BUILD_BUILD_DIR`, but writes runnable outputs to `CARGO_TARGET_DIR`, which defaults to `.nsh/target` inside each package. Keep that directory unique per worktree if you override it. Older Cargo versions without `build.build-dir` still isolate the outputs but rebuild dependencies in each worktree.

### Why runnable outputs are private to each worktree

NSH launches the same named host again for each window. Cargo locks compilation, but another worktree can replace a shared executable between launches. A local output directory keeps every window on its own host while still reusing the dependencies.

That holds only while every checkout resolves the same crate versions. `nsh` resolves `.nsh/rust` afresh in a new checkout, and a crate published on crates.io since the shared target was built (it happened within an hour: `cpufeatures 0.3.2`) makes the new checkout compile everything above it again, minutes instead of seconds. So the versions are committed: `scripts/nsh` seeds `.nsh/rust/Cargo.lock` from `nsh-rust.lock` when the checkout has none, and `ext/openchamber-native/Cargo.lock` (which `nsh test` uses for the crate's own `cargo test`) is committed too. A change that adds or updates a Rust dependency commits both: `cp .nsh/rust/Cargo.lock nsh-rust.lock` after a green `nsh test`.

Only the app's own workspaces share the build directory. Tools and scratch crates keep their own: placing `tools/layout-dump` in the app's build directory previously forced the runner and macOS host to rebuild after each dump.

### Why the NSH patches share a Cargo source

`scripts/nsh` runs `scripts/nsh-patches.sh` before entering NSH. The materializer applies the ordered series to one pinned source tree, then atomically writes `.cargo/config.toml` with all local NSH overrides and the pinned Rune `parley_engine`. Both the generated build workspace and the native extension resolve that same core. The [macOS text patch](patches/nsh/macos-oversized-text-rgba8.md) limits the backing format only for text too large for the atlas. Before running Cargo directly in a fresh checkout, run `sh packages/nsh/scripts/nsh-patches.sh` from the repository root, then run Cargo from the crate directory so it reads the package configuration.

`0003-scrollbar-thumb-test-id.patch` gives nsh-base's `Scrollbar` a `thumbTestID`, and `0004-test-text-lines.patch` adds the test protocol's `text_lines` query (a text view's lines, baselines and run fonts) on Linux, for the GTK dump; each `.patch` has its pull request text in the `.md` beside it. NSH's TypeScript declarations come with the pinned CLI, not from the patched crates, so a patch that adds a prop declares it beside itself (`0003-scrollbar-thumb-test-id.d.ts` augments `ScrollbarProps`).

The series also applies [`nsh-linux-dialog-before-window-opens.patch`](patches/nsh-linux-dialog-before-window-opens.md), kept in `patches/` beside its pull request text: it moves a dialog presented in the same commit that opens its `<Window>` into that window on Linux; without it the dialog stays in the hidden host window and never draws.

[`diff-marks.patch`](patches/nsh/diff-marks.md) gives nsh-base's `DiffView` `marks`, ranges of characters with a background of their own (a find's matches). It also makes a nested `Text`'s translucent background show the one around it, in every text of the app. [`diff-scroll-to-position.patch`](patches/nsh/diff-scroll-to-position.md) gives its ref `scrollToPosition`, which brings a match into view. [`diff-rows-in-outer-scroll.patch`](patches/nsh/diff-rows-in-outer-scroll.md) makes an inline `DiffView` make only the rows its outer scroll view shows.

Patches `0005` to `0010` prepare nsh-base's `Tree` for our file trees: [kept rows](patches/nsh/0005-list-kept-rows.md), [a list as wide as its widest row](patches/nsh/0006-list-fit-width.md), [presses](patches/nsh/0007-tree-press.md), [the scroll position](patches/nsh/0008-tree-scroll.md), [sideways scrolling](patches/nsh/0009-tree-horizontal.md) and [folders that unfold](patches/nsh/0010-tree-expand-animation.md), as React's do. `0008` needs `0005`, `0009` needs `0006` and `0008`, and `0010` needs `0005` and `0008`.

**File trees answer the keyboard, on purpose.** A file tree built on `Tree` moves its selection with the arrows, Home and End, opens and closes folders with Right and Left, and jumps to a file as you type its name. React's file trees do none of it. This is how a tree is expected to work, and screen readers rely on it, so it stays: don't report it as a parity difference. Moving the selection opens nothing; a press or Return opens the file.

An input's `decorations` (the composer's chips and syntax colors) are patches of their own: [`0001`](patches/nsh/0001-input-decorations.md) adds the prop and draws it on macOS, [`0005`](patches/nsh/0005-input-decorations-core.md) holds the rules every platform shares, what makes a chip look as React's does, and the pointer over it (`onDecorationPress`, `onDecorationHover`), and [`0006`](patches/nsh/0006-input-decorations-linux.md) draws it all on Linux, where [`0008`](patches/nsh/0008-input-decorations-linux-input.md) lets the tests play an input method, and [`0009`](patches/nsh/0009-input-decorations-windows.md) on Windows. [`0007`](patches/nsh/0007-code-scopes.md) lets `ext/openchamber-native` read a fence's code with the syntaxes NSH's editors already load. `0005` patches `nsh-engine` too, so that crate is built from the patched tree.

An edit can move a chip even when the mouse stays still. The desktop inputs hit-test the new decoration geometry and report a changed target or anchor so the tooltip follows it. Selection drags cancel the pending click, including when they return to the same chip. The tooltip's timer belongs to the mounted composer and is cleared when the draft is replaced or the editor blurs.

Syntax coloring has a per-draft budget of 20,000 bytes and 512 syntax pieces. A fence that does not fit keeps its base style: the input still shows its code as code, without sending thousands of per-token decorations on each keystroke.

[`list-revealed-rows-keep-shown-rows.patch`](patches/nsh/list-revealed-rows-keep-shown-rows.md) keeps a list's rows on screen in place when a scroll towards the start reaches them before the rows above are laid out: those rows are measured whole in the viewport, and their difference from `estimatedItemSize` used to move everything below them. The transcript's rows estimate 96 points and many lay out much smaller, so a fast wheel up and back moved its end by about 1,000 points. `tests/chat/list-scroll-anchor.test.tsx` holds it headless, and `scripts/test-build/look.sh` on the packaged app (`list-end`).

On Linux, [selecting transcript text](patches/nsh/linux-select-typing.md) leaves an already focused editor in place. Copy takes the selected transcript text until the editor gets its own selection. Tab can move keyboard focus into the transcript for Select All and Copy.

## Terminal engine

`ext/ghostty-term` adapts libghostty-vt **1.4.0-main+83fb956**, commit
[`83fb95624b0439ee660c2679b43b38c8b63769cd`](https://github.com/ghostty-org/ghostty/tree/83fb95624b0439ee660c2679b43b38c8b63769cd),
to NSH's terminal trait. Ghostty is MIT-licensed and comes from the pinned
[source tarball](https://tip.files.ghostty.org/83fb95624b0439ee660c2679b43b38c8b63769cd/libghostty-vt-source.tar.gz).
The C declarations and ownership patterns draw on the MIT-licensed
[opencode-rune adapter](https://github.com/anomalyco/opencode-rune/tree/e3c954cece700cbe72b341675aa8db4b9071e4f1/crates/terminal).
Notices for Ghostty, Rune, Zig's linked runtime, uucode and Highway live in
[`ext/ghostty-term/licenses/`](ext/ghostty-term/licenses/); the project's
[simdutf notice](ext/ghostty-term/scripts/simdutf-LICENSE.txt) lives beside the
archive script. Keep the applicable notices with redistributed binaries.

The native module registers the factory once. Ghostty owns screen and scrollback
cells, parser state, and selection. NSH owns rendering, input routing, and
sized history replay. Live writes and resizes deliver queued effects; replay
keeps only the last title and drains old replies and bells before going live.
Cell pixel geometry is applied even if the grid size stays the same.
Scrollback has both line and byte limits. Ghostty trims whole pages, so the
retained line limit is approximate. The adapter defers trimming during
bounded writes and counts the rows removed when it restores the limits.
It separates text from control sequences so a history erase does not hide
row growth in the same write. With zero scrollback it counts the rows
leaving the screen and discards all history before returning. Rust checks C
buffer lengths before reading them, and frees the terminal before its
callback state.

### Building and installing the archives

From `packages/nsh/ext/ghostty-term` on an arm64 Mac, give the scripts separate
input, scratch, and output directories:

```sh
./scripts/fetch-inputs.sh /path/to/inputs
./scripts/build-archives.sh --inputs /path/to/inputs --work /path/to/scratch --out /path/to/output all
```

`fetch-inputs.sh` fetches Zig **0.17.0**, the source tarball, and Ghostty's Zig
packages. `build-archives.sh` checks SHA-256 for Zig and the tarball
against `scripts/inputs.sha256`, checks the dependency packages against their
Zig content hashes, then builds baseline static archives in an offline
sandbox. Apple targets use the installed Xcode SDK. Kitty graphics and
program-supplied glyphs are disabled. SIMD is enabled on Apple and Linux GNU
targets. The output has one manifest and archive per target, a status file,
build logs, a `SHA256SUMS` file and the rows for `archives.lock`.

Ten locked archives come from archive build 4 on an arm64 Mac. Keep the
sealed recipe, target manifests and `objects.json` for an exact rebuild.
That recipe records the SDK minima and static patch hash. Its output
`SHA256SUMS` hashes to
`f1b99acb3d6d74a93abf6fab7d1c79b203403f41617da4092306000ac37562fb`.

The two Windows archives come from the separate `ghostty-archives-win`
packet. Its `Build.ps1` runs Zig 0.17.0 on a Windows machine with native
MSVC **14.44.35207** and Windows SDK **10.0.26100.0**. It passes the installed
target-specific MSVC and UCRT paths to Zig and builds without SIMD. Both COFF
archives passed an MSVC `/WHOLEARCHIVE` link check. Keep this packet and its
output too; its `SHA256SUMS` hashes to
`09edbae420b8b5ae7e81b719a671836eb389c7b4d335b1575526f89bab6b3086`.

Keep the source inputs and verified output together outside the repository.
Copy the tested target's SHA-256 and byte count from the build output into
`ext/ghostty-term/archives.lock`. Store `<target>/libghostty-vt.a`, or
`<target>/ghostty-vt-static.lib` for Windows, under
`$OPENCHAMBER_NSH_HOME/ghostty/83fb95624b04/`. The default home is
`~/.openchamber-nsh`. `OPENCHAMBER_GHOSTTY_DIR` points directly at an
alternative directory containing the archive for the Cargo target.

### Why Cargo links a checked copy

The crate's `build.rs` verifies the size and SHA-256, then links the verified
bytes from Cargo's `OUT_DIR`. App builds need no Zig or network for Ghostty.
A present archive that fails verification always stops the build. Without
an archive the build warns and uses NSH's built-in `VtEmulator`, which is also
the fallback if Ghostty cannot initialize. Set `OPENCHAMBER_GHOSTTY_REQUIRED=1`
for builds and tests that require Ghostty.

After materializing the NSH patches as described above, run
`OPENCHAMBER_GHOSTTY_REQUIRED=1 cargo test -p ghostty-term` from
`packages/nsh/ext/openchamber-native` with the host's checked archive.
The adapter is a default member of that workspace. The Linux proof packet
carries the `x86_64-unknown-linux-gnu` archive as a sealed input, checks its
hash and byte count against `archives.lock`, and stages it under the job's
private `OPENCHAMBER_NSH_HOME`. The first build verifies both Rust lockfiles.

## A writer's worktree

```sh
packages/nsh/scripts/worktree.sh <name>          # from this clone; base defaults to HEAD
cd ~/.openchamber-nsh/worktrees/<name>/packages/nsh
./scripts/nsh test
```

It adds the worktree on branch `port/unit/<name>`, installs the locked workspace dependencies for the shared UI declarations, and runs `nsh check` once there. An edit to TSX rebuilds no Rust at all; an edit to `ext/` rebuilds our crate and relinks. The reference stand also uses the worktree's own Vite to serve its React fixtures. Never symlink `node_modules` from another checkout (root `AGENTS.md`). Remove it with `git worktree remove <dir>` and `git branch -D port/unit/<name>`.

## Proving a unit

A unit is proven by its behavior test and its layout tree, headless, in seconds; pixels are a coarse filter taken in batches.

1. **Reference.** `node ../../scripts/reference/ref.mjs unit <unit>` (from `packages/nsh`, in a checkout with `node_modules`) has the machine's reference stand (`scripts/reference/DOCUMENTATION.md`; `ref.mjs up` starts it) serve this checkout's fixture page, render `reference/react/fixtures/<unit>.tsx` under the default theme, light and dark, at 1280×800 and scale 2 in its shared Chrome, and writes `units/<unit>/react.{light,dark}.png` and `.layout.json`. A read is cached by the content of the page, so a second worktree with the same fixtures reads files. The dump has every element with a test id: its box relative to the fixture, fill, text color, border, radius, padding, font, and its colors while hovered and pressed (forced pseudo classes, transitions off). Colors are `#rrggbbaa` in sRGB, composited from `color-mix()` and gradient overlays.
2. **Tokens.** A color the unit needs is a theme token. When React computes it in a class or a CSS rule (`color-mix()` in `button-variants.ts`, `.oc-action-disc` in `design-system.css`), add it to `theme/derived.json` as that expression, then run `node theme/codegen.mjs` (*Theme codegen*).
3. **Port.** `src/ui/<unit>.tsx`. Colors come from theme tokens (`bg-btn-default-bg`), sizes from the React computed values. Product code here takes no comments (the repo's `no-comments` lint): the React source, what was not ported and why, and which React tests have no counterpart go in a row of *Units* below.
4. **Fixture.** `harness/fixtures/<unit>.tsx` draws the same states as the React fixture, from the shared `src/ui/<unit>.states.ts`, with the same test ids; register it in `harness/Harness.tsx` and `reference/react/fixtures/index.ts`. React fixtures can tag parts that do not forward test IDs with `Tag` or `Tagger`. `PortalsInFixture` moves tagged tooltips and popups under the unpositioned fixture root so the capture includes them without changing their page coordinates.
5. **Behavior test.** `tests/ui/<unit>.test.tsx`: port the React tests' intent, plus the unit's contract: presses, disabled, accessibility, and every state's height and fill against `units/<unit>/react.*.layout.json`, which the test imports. A fixture's handlers are `probe("<name>")` (`harness/probe.ts`); `probeCount(app, name)` reads how often each ran.
6. **Layout tree.** `scripts/layout-dump.sh <unit> light > units/<unit>/nsh.light.layout.json` (and `dark`), then `node ../../scripts/reference/ref.mjs compare units/<unit>/react.light.layout.json units/<unit>/nsh.light.layout.json`. The dump is every view of the mounted fixture: id, parent, kind, test id, bounds in points, fill, opacity and effective opacity (its own times its ancestors'), hidden, corner radius, and for a text its string, color, size, weight and line height. The comparison (`scripts/reference/DOCUMENTATION.md`, *Comparing an NSH tree*) matches views by test id and texts by their string, relative to the fixture's origin (`#fixture`, test id `fixture`); it holds boxes and radii to ±1 pt (`--width-tolerance` widens widths), a text's x and middle to ±1 pt and its width to 1 pt or 3.5 %, and fills, effective opacity, hidden, text color, size, weight and line height exactly; borders and padding are not in the NSH dump and are not compared. It prints one hint per difference (`#chip-pressed: x +1.08 px`) and exits 1 on any. The unit's `react.*.layout.json` is the reference; the stand's richer `tree.json` of the same read (roles, tokens, owners) compares the same way. NSH rounds each box's width up to a whole point, so a long row drifts by a fraction of a point per item. A text's color, size, weight and line height are its paragraph's own (NSH's `paragraph_strut`), as Chromium reports an element's, not its first run's.
7. **Window.** `scripts/snapshot.sh <unit>` takes `units/<unit>/macos.{light,dark}.png` in a real AppKit window sized to the fixture, converted to sRGB.
8. **Green.** `./scripts/nsh check` and `./scripts/nsh test`, then commit on the worktree's branch.

React fixtures that act on the page after it renders keep their reasons here, not in comments. `plain-diff-fallback` tags each rendered line of the `<pre>` in place, so the browser's own wrapping and newlines stay, and puts the lines outside the scroller's viewport in an unboxed span that stays scrollable but does not enter the unit dump. `error-response-details` waits for React to commit the opening (a `MutationObserver` on `aria-expanded`) before it closes the disclosure again, replaces the body or scrolls it, as a user's later action would. `tool-block-line` tags a disclosure's panel only while it is open: the unit dump reads every element with a test ID, painted or not (only unpainted text is left out), so a closed panel's tags would ask for boxes NSH does not mount.

### Accepting UI differences

A UI unit can land when its behavior tests pass, its NSH tree matches React structurally, and every hint from the strict comparer is classified in the unit's evidence. Keep the unmodified comparer output and exit status for each state and theme. Use this table to account for the hints, grouping only when the row references every hint in that group:

| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |
|---|---|---|---|---|

- **A — Defect.** Wrong element, side, token or state, or shifted or clipped content: fix before landing and rerun the affected proof.
- **B — Sub-visible engine difference.** At most 1 px of geometry, glyph advance or baseline rounding, a few alpha levels per channel, or a font fallback with matching metrics: accept and record the measured delta.
- **C — Visible engine difference.** Text rendering, scrollbar appearance or another visible difference that is not a defect of the unit: accept and add React and NSH crops to `units/screens.html` for bulk review. A unit's item in `units/screens.differences.json` names `unit` instead of `screen` in its crops, with the rectangle in fixture points; `node tools/screens.mjs --page` crops `units/<unit>/react.<scheme>.png` beside the GTK window shot `linux.<scheme>.png`.

Keep the comparer and its thresholds unchanged. Once behavior and structure pass, only a remaining class A hint blocks landing. During seam review, check that the evidence accounts for every hint and each class C item appears on the pairs page.

`node ../../scripts/reference/triage.mjs --unit <unit> --react units/<unit>/react.{scheme}.layout.json --nsh <out>/{scheme}/gtk.layout.json [--state <state>] [--classes units/<unit>/triage.json]` prints, for both themes, the comparer's whole output and exit status, then the table, and exits 1 while a hint is class A or unclassified. It decides class B itself where the measurement says so (`SUB_VISIBLE` in `triage.mjs`):

| Hint | Class B when |
|---|---|
| A box's or a text's x, y, width, height or middle | the difference is at most 1 px. The comparer already allows 1 px, so a geometry hint it prints is never class B by its size alone |
| A text's x | the text is end-anchored (right-aligned, right to left): its right edge differs by at most 1 px and its width by no more than the comparer's text tolerance, so its x moved only by the glyph advance difference |
| A fill, text or border color | no channel, alpha included, differs by more than 3 levels of 8 bits |

Every other hint takes its class, reason and evidence from `units/<unit>/triage.json`, a list of `{ "match": <regex on "label: hint">, "state"?, "scheme"?, "class", "reason", "evidence" }`; one without an entry stays unclassified. Commit `triage.json` and the printed table (`units/<unit>/triage.md`) with the unit's GTK evidence.

## Proving a unit on GTK

The strict comparison runs on Linux, where Chromium and NSH's GTK host lay text out with the same fonts (Fontconfig, FreeType, HarfBuzz), so text extents compare to a hundredth of a point; the React reference is read on the same machine (`ref.mjs unit` on the Linux reference stand).

1. **Bundle.** `nsh build harness/Harness.tsx --out .nsh/layout-dump` in a copy of the package whose `Harness.tsx` registers the unit's fixture, with the dev host (`.nsh/target/debug/nsh-app-openchamber-native-linux-host`, built by `nsh test --target linux` on a checkout with the same `patches/nsh`) linked into its `.nsh/target/debug/`. Bundling runs no Cargo.
2. **Dump.** `bun tools/gtk-dump/dump.mjs --unit <unit> --app <package> --out <dir> --reference units/<unit>/react.{scheme}.layout.json`, under `xvfb-run -a dbus-run-session` with `GDK_BACKEND=x11`. It plays the host as `nsh`'s dev server does, sets the theme and a 1280×800 window, and writes `<dir>/<scheme>/gtk.layout.json` and `gtk.png` for both themes; it lists views with a test id it could not measure in `unavailable.json` and fails when a text on screen was not measured. It asks the host for its text lines (`patches/nsh/0004-test-text-lines.patch`); `--no-text-lines` measures with a host built without that patch, with line heights instead of Chromium's inline boxes.
3. **Compare and triage.** `ref.mjs compare` per theme, then `triage.mjs` (*Accepting UI differences*).

What the dump measures, and why:

- **Where a view is drawn.** Chromium's `getBoundingClientRect` includes transforms; NSH's `layout` step gives the laid-out box without them, so a scrollbar thumb moved by its holder's translate measured 34 px off where it was painted. The dump takes the host's drawn box (`scene` `bounds`, GTK's `compute_bounds`) and keeps the laid-out one as `laidOut`; a view the layout gives no box and the host draws at 0×0 is written at that empty box, as React reports an empty element.
- **A text's extent, not its view's box.** Chromium reports a text as the union of its DOM range's boxes: the glyphs, line by line. A `Text` view is as wide as its layout gave it, so the box of a short label was 230 px wider than React's text. The dump takes each line's box from the host's range geometry (`text_bounds`, the selection's boxes) and writes their union as `textBounds`; the comparer uses it.
- **Fragments.** A React fixture may tag parts of one text (`Tagger` spans, one test id per line of a `<pre>`). The dump finds each tagged part, by its characters, in the NSH text that holds them and writes a node with that test id and the range's box; the text they were cut from no longer counts on its own. The box's height is the content area Chromium gives an inline span (the font's rounded ascent above the baseline and descent below it, `contentArea`), not the line's height.
- **Aggregates.** React's unit dump gives an element its whole own text (`label.tsx` and `src/components` as `label.tsxsrc/components`); NSH draws the parts as separate texts. When the texts under one test id concatenate to React's text, the dump gives that view the whole text and the union of their extents.
- **Run fonts.** Each text carries `textLines`: its lines' boxes and baselines and each run's font file, ascent and descent (`patches/nsh/0004-test-text-lines.patch`), beside the fonts Chromium used (`fonts` in the React dump, from `CSS.getPlatformFontsForNode`). A width or baseline difference names the fallback font behind it.
- **States.** `--steps <file>` plays protocol steps after the fixture is ready (`hover`, `press`, `press_key`, `scroll` with `distance`, `wait_for` a selector, `{ "sleep": ms }`); `--params k=v,...` adds `host.params`. NSH 0.9.0's protocol has no step that reads storage: a fixture that needs a real input mid-script shows a view with an `accessibilityLabel` while it waits, and the steps `wait_for` it.

### Recurring causes in a unit

The holds of wave 3 came from a short list of causes. A unit writer avoids them so:

| Cause | What it looked like | Rule |
|---|---|---|
| The dump measured a view's box as the text | `w +157 px`, an RTL text's `x -121 px` | Fixed in the measurement (`textBounds`). Compare a text by its extent; never widen a tolerance for it |
| Hidden or clipped text in the React dump | `missing in NSH` for a closed `<details>` body, `w -514 px` for an ellipsized path | Fixed in `scripts/reference/unit-dump.mjs`: unpainted text is left out and an ellipsis clips the extent. Do not mount collapsed content in NSH to match an old reference: re-read it |
| Repeated texts paired by creation order | 360 hints on a matrix of identical rows | Fixed in the comparer: a text pairs first under the same test id. Give every repeated row or cell its own test id |
| A translucent class color read through a canvas | `background #f7f6f44d instead of #f8f5f54d` | Fixed in the comparer (*Why translucent colors compare as a canvas stores them*). Write React's class as it is (`bg-muted/30`, `hover:bg-x/20`); a derived token is only for a color React mixes with another color or paints over a background |
| The scrollbar's id on its track | the thumb `h +137 px`, `no background`, `radius 0` | `OverlayScroll`'s `thumbTestID` lands on the thumb (`patches/nsh/0003-scrollbar-thumb-test-id.patch`); never put `testID` on `Scrollbar` (lint `openchamber/nsh-scrollbar-thumb-id`). React's thumb element is 10 px wide with 3 px transparent borders around a 4 px fill (`.overlay-scrollbar__thumb` in `index.css`); NSH's thumb is the fill. That difference is class B with the CSS as evidence |
| Product code split for measurement | one `Text` per line with test ids, `offscreen-before` texts React does not have | Port the component as React draws it (one text for a `<pre>`); the dump measures a fixture's fragments as ranges. A prop that exists only for a measurement is a defect |
| A fixed wait between scripted steps | rows `y -440 px`: a programmatic scroll was reported after the next step | GTK reports a programmatic scroll later than 50 ms; wait for the reported offset (`onScroll`) before the next step, never a fixed sleep |
| A synthetic input in the React fixture | rows `y -200 px`: the React fixture dispatched a `WheelEvent` that releases follow without scrolling | Drive the real input in NSH (`--steps` with a marker view and `scroll`), prove its effect (the later output did not follow), and only then put the offset back where React's fixture left it, so a broken release still shows |
| A glyph the primary font lacks | an Arabic text `w +2.79 px`, an arrow's middle `+2 px` | Chromium and Pango take different fallback fonts for it. Never pick a family per platform to pass the comparison (lint `openchamber/nsh-platform-font`); triage the measured delta with both fonts named |

## Proving a screen

A screen is checked against the React app itself, through the reference stand (`scripts/reference`, its `DOCUMENTATION.md`): `ref.mjs get screen:<name>` reads the React app's state as a screenshot and a tree, and `ref.mjs compare` holds an NSH tree to it, matching controls by role and name and texts by content.

1. **Screen.** `src/screens/<screen>.tsx` from the primitives in `src/ui`, content in `src/screens/fixture.ts` (the reference's words: the comparer matches texts by content). A control takes the role and accessible name React gives it.
2. **Fixture.** `harness/fixtures/screens.tsx` mounts it whole; register it in `harness/Harness.tsx`.
3. **Window.** `scripts/screens.sh` shoots every screen in a 1440×900 window, light and dark.
4. **Evidence.** `node tools/screens.mjs` (with `OPENCHAMBER_REFERENCE_CLI` naming `ref.mjs` when this checkout has none) reads the reference, dumps the NSH tree (`scripts/layout-dump.sh <screen> <scheme> --oc --width 1440 --height 900`), runs the comparer and writes `units/screens.html`; `--keep-reference` reuses the reference files already in `units/<screen>`, `--page` only rewrites the page. A remaining difference goes into `units/screens.differences.json` with its cause, what would remove it and the crops that show it.

The tolerances are the comparer's (1 pt for boxes, the larger of 1 pt and 3.5% for a text's width) and two that the text engines account for: a text's x moves by the sum of the width differences of the texts before it in its row, and its baseline may sit up to 1 pt lower where a line height leaves an odd remainder (*What to expect from NSH*).

### Why the dump models a text's box as Chromium reports it

The comparer compares a text's extent, which Chromium measures from the font's ascent above the baseline to its descent below, rounded to whole pixels, for the characters a range holds. `src/oc.rs` takes each line's real baseline from CoreText and the same rounded ascent and descent, and leaves out the placeholders a padded span adds, so a text drawn higher or lower than React shows as a difference instead of being hidden by two different definitions of a box.

### Why a hairline edge is an overlay with a border

React's raised surfaces draw their 0.5 px edges as box shadows (`0 0 0 0.5px`, inset rings). NSH draws an `inset-ring` or a spread shadow blurred over three device pixels on a 2x screen, so edges looked soft. `src/ui/edge.tsx` draws them as views with a 0.5 pt border inside or around the surface, which lands on one device pixel: the composer's and the work status card's edges equal Chromium's pixel values in both appearances.

## Theme codegen

`node theme/codegen.mjs` (from `packages/nsh`, in a checkout with `node_modules`) writes `theme/themes/<family>.theme.json` for every theme in `packages/ui/src/lib/theme/themes`; `--check` exits 1 when one is stale, so run it after a change to a theme, to `cssGenerator.ts`, to the variables `index.css` and `design-system.css` define, or to `derived.json`. It serves `reference/react/tokens.html` with the reference's Vite config, and for each theme the page applies `CSSVariableGenerator` as the app does, collects every custom property the app's CSS and the generator define, and reads each color on the root through a canvas, then resolves `derived.json`. A family is `<family>-light` and `<family>-dark` in one NSH theme; a theme without its pair (`vitesse-dark-dark`) is used for both appearances. Tokens are colors only: sizes stay in the units' classes, as React's computed values.

A token keeps its CSS variable's name without `--` (`muted-foreground`, `interactive-selection`, `oc-edge`), so a unit's class names the variable React uses (`text-muted-foreground`, `bg-interactive-selection`).

### Why Chromium resolves the tokens and not our own evaluator

The theme's values come through a cascade (`:root`, `.dark`, `@layer`, `!important` from the generator), `color-mix()` in srgb and oklab, `oklch()` and relative colors; an evaluator of our own would have to reproduce Chromium's gamut mapping and rounding to be exact. Resolved by Chromium, every token of the default theme equals the reference stand's reading of the same variable (190 of 190, light and dark; the rest of its list is `index.html`'s splash colors and Tailwind's `--tw-ring-offset-color`).

### Why the codegen runs from packages/ui

Tailwind 4 scans the files under the working directory for class names and emits the theme variables those classes use (`--color-blue-500`), so the same codegen run from the repository root wrote tokens a run from `packages/nsh` did not. It changes into `packages/ui` before starting Vite: the output is the same from any directory, and the variables are the ones the app's own classes make.

### Why tokens are read through a canvas

The reference tools read every color by painting it on a canvas, so a translucent color comes back as Chromium stores it, premultiplied in 8 bits (`#e5e1debf` reads `#e6e2debf`). The codegen reads the same way, so a token equals the reference value exactly, and NSH paints the pixels Chromium paints.

### Why `derived.json` repeats React expressions instead of reading dumps

The first port read button colors from a capture of the button fixture: every unit with colors needed a reader, and the values held for the default theme only. An expression copied from the React class resolves for all themes; the button's 46 tokens came out identical to the dumped ones. `{ "over": [top, under] }` covers a gradient painted over a background color (the raised controls' sheen, hover overlays), which `color-mix()` cannot express.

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
| `ref.mjs unit button` on the reference stand, both schemes: first read / cached | 6.7 s / 0.6 s |

Without the committed lock (above) the same new worktree took 24 s for its first check and 163 s for its first test, and the shared target grew to 11 GB with the second set of artifacts.

## Shared modules from packages/ui

Logic packages/ui already has is imported, not copied: `import { normalizeFilePath } from "@/lib/path-utils"`, the path packages/ui itself uses. `nsh.json` aliases `@` to `../ui/src` for the bundler and `tsconfig.json` maps `@/*` for the type check, so a packages/ui module's own `@/` imports resolve the same way.

A module is imported only once `tools/shared-ts` proved it (`tools/shared-ts/README.md`): its packages/ui tests, or cases written from its source where it has none, run in QuickJS and record exactly what they record in Bun with `nsh.json`'s aliases to the host modules in place, it calls nothing QuickJS answers differently (`Intl`, `localeCompare`), no file it executes needs a browser (a no-DOM type check of its runtime graph), and its graph holds no package but the plain-JavaScript ones `tools/shared-ts/packages.json` lists (`zod`, `@openchamber/sdk`, `fuse.js`, ...). Candidates are every module of the port ledger's classes a, b and c, so a store or a module behind one host edge is admitted once it holds. `units/shared-ts/report.md` is the last run's verdict for every candidate.

`shared-modules.json` lists the proven modules (`modules`, with the tests and case count), the two taken before the proof existed with the reason (`known`), and the proven ones that run per streamed delta or per scroll frame in React (`hot`). Each `hot` entry names the Rust or NSH code that does the work in the app.

`scripts/nsh` runs `tools/shared-ts/check-imports.ts` before `check` and `test`: it rejects packages/ui imports that are not `@/` or listed, and walks every import of `App.tsx` and `src/` through packages/ui's import graph to every `hot` module it reaches. `import type` and `export type … from` are no edges: NSH's bundler (oxc, `only_remove_type_imports`) erases them, so they load nothing at run time; they need no registry entry either, since the registry proves code that runs, and `nsh check` already checks them against packages/ui's declarations; they still name packages/ui through `@/`. `import { type A }` stays an edge, since the bundler keeps such a declaration for its side effects when no value specifier is left, and a type import with a comment inside its braces counts as a value import, so the walk never misses a reach. A reach fails unless `hot-allowances.json` lists it:

```json
{ "from": "src/state/sync-bridge.ts", "hot": "sync/optimistic.ts",
  "chain": ["sync/session-message-loader.ts", "sync/optimistic.ts"],
  "reason": "why the per-event path never runs here",
  "proof": "tools/hot-idle/proofs/bridges.prove.ts" }
```

A store that many units read through the state binding takes one entry per hot module it reaches instead of one per unit: `{ "via": "stores/useUIStore.ts", "hot": "sync/optimistic.ts", "chain": ["stores/useUIStore.ts", …, "sync/optimistic.ts"], "reason", "proof" }`. The walk stops at every store with a `via` entry, so a unit that reaches a hot module only through such stores passes, and one that also reaches it another way fails with that other chain. The store must be admitted (`modules` or `known`), its entries must list every hot module it reaches, each chain must match the imports, and the proof must name the store and the hot module; a per-file allowance for a reach a store now carries is stale. The runtime proof is what makes this safe: it mounts the stores bound and subscribed as the units use them (`activeAtMount`) and holds the hot modules idle through the stream and the scroll. It can only speak for what the proof's entry mounts, so the entry mounts the stores' subscribers the transcript screen has while a reply streams. Imports that `nsh.json` `resolve.alias` sends to an NSH port in `src/` (`@/lib/runtime-switch`, `@/stores/utils/safeStorage`) load no packages/ui file: they need no registry entry, and the walk stops at them, since the port is shipped code the checker walks itself.

The checker holds each allowance to the code: `from` imports the chain's first module, each module imports the next, the chain ends at `hot`, the proof file exists, calls `assertHotModulesIdle` and names `hot`, and the reach still exists (a stale allowance fails, so does one listed twice). A failure prints the chain it found. `bun test ./tools/shared-ts/check-imports.rules.ts` holds the rule itself: an unlisted reach fails, a listed one without its proof, with a missing edge or for a reach that is gone fails, a reach through an import cycle is found, tests may reach hot modules.

An allowance is a claim that the module is imported but its per-event code does not run; the proof runs it. `assertHotModulesIdle({ entry, hot, activeAtMount?, activeDuringStream?, fixtures?, timing = true, maxStreamJsMs = 75, maxStreamJsRatio = 1.25, maxCommitJsMs = 3 })` (`tools/hot-idle/hot-idle.ts`) opens `entry` (an app entry relative to `packages/nsh`, which installs what it needs before importing `App.tsx`) on the transcript replay (`fixtures`, `$OPENCHAMBER_NSH_FIXTURES`, the recorded 910-message session when it exists, else `tests/fixtures/transcript-small`). NSH's coverage counts only files under the app's own directory (`nsh-bundler` `coverage::Modules::path`), and packages/ui sits beside it, so the proof builds a throwaway copy of the app, `packages/nsh-hot-idle/` (`App.tsx`, `src/`, `theme/`, `locales/`, `tools/hot-idle/`, `.cargo/`, and `packages/ui/src` under `ui/src` with `@` pointed there; the Rust crate stays `packages/nsh`'s), runs there and deletes it; two proofs at once in one checkout would share that directory. It runs the replay headless under `--coverage` twice, up to the opened transcript and through the recorded reply and 60 scrolls of 400 pt each way, and, unless `timing: false`, under `--trace` through the same, plus the plain `App.tsx` under `--trace` as the baseline in the same job. Every line and function of each `hot` module must have the same hit count in both coverage runs, so it ran zero times while the reply streamed and the transcript scrolled (opening a session may run it, which is a user action); a module with no coverage record fails, since the proof could not tell. `activeDuringStream` names modules that must run while the reply streams or the transcript scrolls, so a proof cannot pass by keeping the code it allows from running at all; `activeAtMount` names modules that must have run by the time the transcript is open. Both take packages/ui keys or paths of files in `packages/nsh`. A module counts as run at mount once any of its lines ran, and evaluating a module runs its top level, so name the code that subscribes (the proof's own helper), not only the store it subscribes to. Drive `activeDuringStream` code with what the replay really does (rows rendering, store reads, the composer's input), never a timer that fires per token. The proof has two parts with different jobs. Source attribution decides whether an allowance holds, and it does not depend on the machine: the hot modules run zero times while the reply streams and the transcript scrolls, with the bridges and stores mounted, and the control below shows the same measurement does catch a module that runs. Timing is a regression guard: on every machine the entry's JS in commits for the streamed reply must stay within 1.25 times the plain `App.tsx` replay's, measured by the same build on the same machine in the same job. The absolute numbers, 75 ms per reply and 3 ms in any one commit (the class hot-paths landed at, 50.2 ms and 1.17 ms), are always measured and written to the report, and they fail the proof only on the reference machine, the maintainer's M5 laptop (`machdep.cpu.brand_string` "Apple M5", `hw.model` "Mac17,3"; `OPENCHAMBER_NSH_REFERENCE_MACHINE=1` or `0` overrides), the machine every absolute performance number of this port is quoted on. On Mac2 and Linux they are reported under `timing.absoluteOverBudget`, not enforced: the landed code itself measures 76.6 and 84.3 ms per reply on Mac2. The relative bound is no permission to drift: the M5 strict series checks the absolute numbers again on landed tips. `timing: false` runs source attribution only, and `report.json` says so in `scope`. A proof against a live stand passes `connected: { assertions, around }`. `around(pass, run)` wraps each of the entry's runs (`"opened"`, `"full"`, `"trace"`), each a fresh app process: the proof seeds the stand for that pass, calls `run(params, onLine?)` exactly once with that seed's `{ server, project, permissionSession, permissionID }`, checks what the stand recorded after `run` resolves, and tears down in a `finally`. The harness writes the generated test inside `run`, from those values, so no pass sees another pass's IDs; a missing parameter, a second `run` or none fails the pass. The entry gets the parameters as host params beside `fixtures`, and the generated test awaits `waitForConnectedSeeds(app)` from the `assertions` module before the opened checkpoint and `assertConnectedTransitions(app)` after the full pass; `onLine` receives every output line of that run (the test prints `PHASE stream` right before it types the prompt). The plain `App.tsx` baseline and the controls run without stand parameters or hooks. It writes both LCOV files, the traces and `report.json` under `.nsh/hot-idle/<entry>/` and throws with every failure. A proof is a `bun test` file under `tools/hot-idle/proofs/` (`*.prove.ts`, outside `nsh test`'s and `nsh check`'s files), run as `bun test ./tools/hot-idle/proofs/<name>.prove.ts`. `tools/hot-idle/hot-idle.control.ts`, source attribution only, shows the measurement can fail: an entry that calls `@/lib/fileSize` on a timer fails it and counts that module as active, plain `App.tsx` keeps it idle and fails it as active.

State, hooks, and host adapter proofs have exact import allowances that do not admit those imports for other callers.

```sh
bun tools/shared-ts/sweep.ts --modules tools/shared-ts/candidates.tsv --write-registry
```

### Why one source and not ports

A copy drifts from packages/ui on the next fix there, and nothing tells the port. Three copies (`textDirection`, `fileSize`, `jsonTreeUtils`) were replaced by the shared module once the sweep showed the same records; the JSON tree's copy had been rewritten for typed values and an early loop exit, with the same output. Copies that changed behavior on purpose stay: `src/lib/i18n/format.ts` fills rust-i18n's `%{name}`, the mobile header's classes are NSH's own.

### Why `tsconfig.json` repeats NSH's paths

A `paths` in the app's `tsconfig.json` replaces the one `.nsh/tsconfig.json` generates instead of merging with it, so `nsh`, `nsh/*` and the `*` fallback are written out again beside `@/*`, relative to the package. The sweep instead extends NSH's generated config and resolves `@/` to `packages/ui/src` directly, so its no-DOM check tests the source rather than the declarations the app uses.

### Why packages/ui gained a few narrow modules

Some modules were kept out only by one import of a file that needs a browser or calls `Intl`, while they use a pure part of it. That part now lives in its own module, which the original re-exports, so every existing import keeps working: `lib/updateChannelKind.ts` (the channel name and its check, which `lib/desktop.ts` imports instead of the canary date formatter), `lib/chatQuoteAnchorContract.ts` (the quote anchor's type, schema and context length, without the DOM range code and streamdown), and twenty modules import `@/lib/i18n/<part>` instead of the `@/lib/i18n` barrel, which also loads the React provider. `contexts/runtimeAPIRegistry.ts` reads `window` through `globalThis`, the same check in a form a no-DOM type check accepts.

### Why a proven module can still stay out of a hot path

The proof says QuickJS computes the same thing, not that it should: a module React runs on every streamed delta or scroll frame belongs, in NSH, to the Rust transcript store, the sync layer or a native list (*The transcript*, `DATA.md`). `hot` names them and why.

## Translations and formatting

### Text

The React app's catalogs (`packages/ui/src/lib/i18n/messages`) are the only source of UI text. `tools/i18n/codegen.mjs` imports each locale's assembled dictionary, as the React app loads it, and writes `locales/en.json` (rust-i18n's format: NSH bundles it, and its `t`, `setLocale` and `translations.d.ts` read it), `src/lib/i18n/catalogs/<locale>.json` for the other 16 languages, and `src/lib/i18n/catalog.generated.ts` (the locales, their catalogs' asset URLs, every key's parameters). None is committed: `scripts/nsh` regenerates them before every command when a catalog is newer (`codegen.mjs --if-stale`: the newest of packages/ui's messages, its `runtime.ts` and `tools/i18n` against the stamp `locales/.generated`; 9 ms when nothing changed, 0.4 s when something did), so the port's text cannot drift from React by hand. The first command in a checkout needs `bun`.

Only English is in the bundle, as in the React app, which imports a dictionary when the user picks its language. Another language's catalog (about 1 MB) is an asset the app fetches and hands to NSH's `addTranslations` on the first switch to it. With all 17 bundled the app's bundle was 18.3 MB and every `nsh test` file spent 0.3 s bundling it; with English alone it is 1.3 MB, and opening the app in a test went from 0.8 s to 0.07 s.

```sh
bun tools/i18n/codegen.mjs --check    # exit 1 when a key, a parameter or a text differs from the React catalog
```

A React parameter `{name}` becomes NSH's `%{name}`; an ICU block (`{count, plural, one {# file} other {# files}}`) stays as written. The check decodes every generated text back and compares it with React's, for every key of every locale.

The React catalogs have 151 translations that drop or add a parameter of the English text (`uk` `gitView.changes.revertFileAria` has no `{path}`, `zh-CN` `gitView.integrate.moreFiles` adds a `{count}`). The port shows them as React does; they are fixed in packages/ui. A parameter only another language uses is an optional parameter of that key's `t`.

### t()

Everything comes from `src/lib/i18n`:

| Call | What it does |
|---|---|
| `t(key, params)` | The text of a React key in the current language. `params` is typed from the catalog: the English text's parameters are required, a parameter only another language uses is optional, an ICU argument is a number. As in React, a string value is isolated with Unicode first-strong isolates in a right-to-left sentence, a missing value leaves `{name}`, and numbers are inserted with `String()`. A `count` fills an ICU plural (`chat.agentStatus.read.count`), which React does separately with `applyPlural` |
| `template(key)` | The text with its parameters unfilled, as React's `t(key)` without params gives it |
| `applyPlural(text, count, locale?)` | The port of `lib/agentStatus.ts`'s |
| `tRich(key, values)` | The text as parts, a non-primitive value (a JSX node) standing where its parameter does, for a sentence with a link or a code span inside. React has no such call: its sentences around components are split into `...Prefix` / `...Suffix` keys, which port as they are |
| `label(locale)` | A language's name in the current language |
| `locale()`, `direction()`, `currentIntlLocale()` | The current language, `"ltr"` or `"rtl"`, and the Intl tag React formats with (`getIntlLocale`) |
| `setLocale(locale)` | Switches live: loads the language's catalog if it is not yet, then text, formatting and direction change together, without a restart, and the choice is saved under React's storage key `openchamber.i18n.v1`. Until the catalog is there the current language stays and `loadingLocale()` names the pending one; the latest choice wins, and a catalog that fails to load leaves the current language (`false`) |
| `showLocale(locale)` | The same without saving the choice (a test, a preview) |
| `loadLocale(locale)`, `applyLocale(locale)` | The two halves: fetch a catalog; switch to a language already loaded, at once. A test that calls `t` in several languages loads them first |
| `initializeLocale(hostLanguage?)` | At startup: the saved choice, else the host's language, else the first supported of the system's languages, else English |

Every text the user reads comes from `t`, never a literal in a component.

### Right to left

Arabic and Hebrew mirror the interface as packages/ui does (`.agents/skills/rtl-layout/SKILL.md`). The app's root view sets `style={{ direction: direction() }}`, and NSH lays out its subtree from that: rows run from the right, and the logical classes (`ps-4`, `ms-2`, `start-0`, `border-s`, `rounded-ss-lg`, `text-start`) follow the direction while `pl-`, `ml-`, `left-` keep their side, as in a browser. So the port writes the same logical classes the React component uses, and the deliberate physical sides the skill lists (window controls, code, paths, measured geometry) stay physical; a view that must stay left to right sets `direction: "ltr"` itself. `tests/i18n/i18n.test.tsx` checks the mirror on the `i18n` fixture.

### Numbers and dates

Never call the global `Intl` or `toLocaleString`: QuickJS has none of its own, and NSH's has no `PluralRules` and formats Ukrainian, Arabic, Hebrew and Galician as English. Import from `src/lib/i18n/intl` instead: `NumberFormat`, `DateTimeFormat`, `RelativeTimeFormat`, `ListFormat`, `PluralRules` (also as one `Intl` object), and `formatNumberToLocaleString`, `dateToLocaleString`, `dateToLocaleDateString`, `dateToLocaleTimeString` for the `toLocale*String` calls. They take the same locales and options as the browser's and write what the React app writes, character for character.

They format from tables read out of the ICU of the Electron the React app ships with (`src/lib/i18n/intl/data.generated.ts`, 145 KB, 18 KB gzipped, 17 locales), not from CLDR: Electron's trimmed ICU has no Galician, so the React app writes Galician dates and numbers in English, and so does the port. ICU4X in our crate was the other option and lost on both counts: 1.06 MB more in a stripped release binary for a subset of these formatters, and different output (real Galician, U+2011 in Hebrew lists).

The tables cover what the React app formats: decimal, percent, USD and compact numbers, units (byte to gigabyte, millisecond to week; short and narrow), relative times, lists, plurals, and the date skeletons (the option sets that choose a date pattern) in `DATE_SKELETONS` in `tools/i18n/intl.mjs`; a skeleton with an hour comes in three, the locale's clock, `hour12: true` and `hour12: false`. Anything else throws a `RangeError` that names the list to extend. A new date skeleton, unit or currency goes into that list, then:

```sh
bun tools/i18n/intl.mjs               # rewrite the tables; needs `bun install` at the repository root for Electron
bun tools/i18n/intl.mjs --check       # exit 1 when the tables differ from what Electron writes now
```

`intl.mjs` runs `intl-extract.cjs` under Electron's own Node (`ELECTRON_RUN_AS_NODE`), from `packages/electron/node_modules` or `$OPENCHAMBER_ELECTRON`. Every table is read from what that `Intl` writes (`formatToParts`), never from CLDR's files, which is how Galician comes out as English. How the tables are encoded:

- A number pattern is the formatted text with its run of digits and separators replaced by `{n}`. Patterns by plural category collapse to `*` (`-*` for negative numbers) when every category writes the same.
- Compact notation has, per power of ten, how many digits it shows and a pattern per plural category of the shown number (`1,5 million`, `2 millions`): ICU does not apply CLDR's exponent operand there. A form without digits (French `mille`) is the one for exactly 1 (`=1`).
- A date pattern is the hour cycle, then one token per part, read from probe dates in UTC: `'text` is a literal, a field letter repeated to its width (`y`, `MM`, `d`, `h`/`H`/`K`/`k` by hour cycle, `mm`, `ss`) a number, and `M#n`, `E#n`, `a#n` month, weekday and day-period names at index `n` of the shared `pool`.
- A skeleton's key (`year=numeric,month=short`) lists its fields in one fixed order, `SKELETON_FIELDS` in both `intl-extract.cjs` and `date-time-format.ts`; the two lists must stay equal, or the formatter finds no pattern.
- Locale tags whose tables are equal share one table.

Time zones: the local one, `UTC` and offsets (`+08:00`) always; a named zone (scheduled tasks pick one) goes through NSH's `Intl`, which knows only the zones `nsh.json` `timeZones` lists. `Segmenter` and non-Gregorian calendars (the easter eggs' Chinese, Hebrew and Islamic dates) are not ported; `Intl.Collator` is a host adapter (*Host adapters*).

### The differential run

```sh
bun tools/i18n/differential.mjs           # 17204 cases through the React code under Electron and the ports under nsh test
bun tools/i18n/differential.mjs --write   # write the fixtures only
```

It bundles `tools/i18n/differential/react-runner.ts`, which calls the React app's own `formatMoney`, `formatCompactNumber`, `formatTimeForPreference`, `formatDateTimeForPreference`, `formatRetryCountdown`, `applyPlural`, `formatMessage` and the exact `Intl` calls its components make, for all 17 locales, under Electron's Node; then `nsh test` runs the same cases through the ports and fails on any difference. 200 of the cases are committed (`tests/i18n/differential.fixture.json`) and run with every `nsh test`; the full sweep (`differential.sweep.json`) and the test that reads it (`differential-sweep.test.tsx`) are written beside them, not committed. `differential/cases.ts` types a case by the function it calls, so both runners read its arguments without casts; options a call leaves out are `null`, as the JSON fixture carries them. Local times compare only on a machine in the zone the fixture was written in (the test skips them elsewhere).

## Units

| Unit | React source | NSH | Not ported, and why |
|---|---|---|---|
| Screens: sidebar, chat, draft, Settings | `layout/Sidebar.tsx`, `session/sidebar/**`, `layout/Header.tsx`, `chat/engine/native/**` (transcript), `chat/ChatInput.tsx` and `composer/**`, `chat/work-status/**`, `layout/ContextPanelRail.tsx`, `views/SettingsWindow.tsx`, `views/SettingsView.tsx`, `sections/openchamber/OpenChamberToolsSettings.tsx` | `src/screens/*.tsx`: static content, the geometry and colors of the React screens at 1440×900 | Data, state and behavior (the gate ports the look); markdown rendering (the answer is fixed blocks); drag handles around sidebar sections and rows; the session row's hover actions; accessibility roles NSH has no counterpart for (`complementary`, `main`, `form`, `listitem`, `separator`); screen-reader-only texts; inline code file links as separate buttons (a nested text takes no role) |
| Switch, select trigger, search field, icon button, icon | `ui/switch.tsx`, `ui/select.tsx`, `views/SettingsView.tsx` (search), `ui/button.tsx` (ghost icon), `icon/Icon.tsx` | `src/ui/*.tsx`; the shared `Switch` puts the switch role on the track so it has React's box | The Settings select shows only the disabled trigger; the search field has no clear button |
| Button | `packages/ui/src/components/ui/button.tsx`, `button-variants.ts` | `src/ui/button.tsx`: every variant and size, disabled, a toggle that is on (`pressed`, `aria-pressed`), `label` or `children` | `asChild` (Radix Slot: an NSH element cannot lend its props to a child); `type` and form submission (NSH has no forms, a press only calls `onPress`); `has-[>svg]` padding and `[&_svg]:size-4` (no icons ported yet; `icon` is a 32-point square for any child). The React tests (`button.test.tsx`) check only the DOM `type` attribute, so none carries over; what they protect, that a press submits nothing, holds by construction |
| Composer | `packages/ui/src/components/chat/ChatInput.tsx` and `composer/` (`editor/`, `language/triggers.ts`, `largeTextPaste.ts`, `keyboardPolicy.ts`, `ui/ComposerActionButtons.tsx`), `lib/attachmentIdentity.ts` | `src/ui/composer/`: `Composer.tsx` on a multiline `Input` (NSTextView on macOS, RichEdit on Windows), `triggers.ts` (`/` and `@`), `suggestions.ts`, `attachments.ts` (`[name]` citations, `-2` names), `largePaste.ts` | Chips and syntax colors in the text on the web, iOS and Android, whose engines do not draw an input's `decorations` yet (macOS, Linux and Windows do), per-line bidi of mixed lines (NSTextView takes each paragraph's natural direction from its first strong character), the model, agent, permission and goal controls of the footer, draft history and recall, skills (`$`), snippets (`#`), emoji shortcodes, session mentions, queued sends, the mobile pill, the expanded editor and the Enter-to-send setting (`enterToSend` is a prop). React's tests of these hooks need the rest of the chat (stores, sessions) and carry over only as the behavior tests in `tests/ui/composer*.test.tsx`; `units/composer/windows.md` lists what Windows needs |
| Checkbox | `ui/checkbox.tsx` | `src/ui/checkbox.tsx`: Space toggles the focused box; Return preserves its state. A press inside a pressable parent toggles once and never reaches the parent. | React's `disabled:opacity-50` never applies (Base UI renders a `span`), so a disabled box is not dimmed in either |
| Card | `ui/card.tsx` | `src/ui/card.tsx`: `Card`, `CardHeader`, `CardTitle`, `CardContent` | The header's `grid-rows-[auto_auto]` is a trailing empty view, so a header with two children gets 6 pt more than React's grid; `@container` and `has-data-[slot=card-action]` (no card action exists) |
| Collapsible | `ui/collapsible.tsx` | `src/ui/collapsible.tsx`: trigger with `expanded`, disabled, content fades in and out over 100 ms. Reduced motion skips the fade. | `asChild` on the trigger |
| Busy dots | `ui/busy-dots.tsx`, `busyDotPhase.ts` | `src/ui/busy-dots.tsx` on the shared clock; `busy-dots.test.tsx` ported | A span cannot leave the accessibility tree: a text holding the dots names itself (`accessibilityLabel`) to keep them out of what screen readers say |
| Content state | `ui/content-state.tsx` | `src/ui/content-state.tsx`: `ContentState`, `ContentLoadingState` (spinner and label after 200 ms, a polite live region named by the label) | `title`, `description` are strings; React's `typography-ui` is no class, so the description takes the body's 16/24, as in React |
| Command | `ui/command.tsx` (cmdk) | `src/ui/command.tsx`: items and groups ranked by cmdk score; Home/End highlight the first/last enabled result. Arrow navigation wraps only with `loop`. Escape preserves the query and calls the owner's cancel handler. | Composable `CommandGroup`/`CommandItem` children (NSH's list is items); the search bar and separators take no test id |
| Context menu | `ui/context-menu.tsx`, `contextMenuKeyboard.ts` | `src/ui/context-menu.tsx` on `nsh/base`'s `ContextMenu` with the dropdown menu's items, popup, Ctrl+N/P, window-blur dismissal and disabled reasons; Shift+F10 on the focused trigger | Base UI's 2 px align offset is a translation, which the layout dump leaves out (its x shows −2) |
| Column resize handle | `ui/ColumnResizeHandle.tsx` | `src/ui/column-resize-handle.tsx`: a pan on an animated value, the width followed each frame, ≥ 40 pt, mirrored right to left, double click resets | The cell width is a prop (no DOM cell to measure), `rtl` a prop (no direction query in NSH); NSH has no `separator` role: the handle is `adjustable` with the width as its value, stepped by 10 pt |
| Confirm dialog | `ui/confirm-dialog.tsx` | `src/ui/confirm-dialog.tsx`: `useConfirmDialog` on the ported dialog, the same promise contract, focus on the decline | The cancel label comes in as a string until the port's translations land |
| Startup and config update overlays | `ui/AppStartupOverlay.tsx`, `ui/ConfigUpdateOverlay.tsx` | `src/ui/startup-overlays.tsx` on the ported logo: the slow hint after 10 s, restarted by a new start, a 300 ms fade once ready; the config overlay while `updating`; `AppStartupOverlay.test.tsx` ported | The splash colour is `surface-background` (the web page's `--splash-background` is set by `index.html`, not a theme); `updating` comes in as a prop instead of `lib/configUpdate`'s store |

## The transcript

**Live chat performance gate.** The combined desktop chat passed the relative JavaScript-time gate on Mac2 at 1.179487× the control, 82.8 ms per reply versus 70.2 ms. The absolute limit of 75 ms per reply still needs verification on the designated physical M5. The retained Mac2 run reported an absolute failure because it misidentified the host as the reference machine.

The desktop app (`src/chat/LiveChatScreen.tsx`) has the real sidebar, the native transcript and the shared floating composer, all bound to the one session the data layer has open. The sidebar lists the project's sessions from `Data.sessions()`; a press calls `Data.openSession(id)`, and the transcript opens that session's history. The composer sends through `Data.prompt` with the text and files it holds, and waits for the server's answer; a failed send leaves the text and its files in that session's draft and shows the error in the composer. The same composer is used by the replay and phone fixtures. The replay window (`src/chat/ChatScreen.tsx`) still exercises the same transcript and composer at 1280×800 from `host.params.fixtures` or the transcript performance flags; the phone entry keeps its fixture replay.

**Live data.** `ext/openchamber-native/src/sync/live.rs` maps opencode-kit's messages and parts into the transcript store's `Message` and `Part` records, so the native rows and `PartText`/`ToolDiff`/`ToolOutput` read live turns. The engine mirrors the suffix each drain changed. opencode-kit's text and reasoning parts have no ids of their own, so they get `<message>:text:<index>` and `<message>:reasoning:<index>`; tool parts keep the call's id. A mirror sends only the text a part grew by as a delta, so a streamed token changes one Rust signal and no row; a running tool's growing output likewise reaches only `ToolOutput`'s signal, since `PartShell` carries nothing that grows with it. When a turn starts (`session.execution.started`, `session.inbox.delivered`) or a page read finds fewer messages than the store, the data layer reads the open session's page again and replaces the history in the page's order: OpenCode 2.4.x does not deliver the prompt that started a turn as a stream event, and the authoritative page fills that gap. A replaced page arrives as one `replace` change, so TSX rebuilds the rows in that order instead of appending the new prompt after messages the page puts later; the selected text and the open folds stay as they were, and a new user message still becomes the prompt scrolled to.

**Where things live.** Messages and parts are kept in Rust (`ext/openchamber-native/src/transcript/store.rs`). TSX never holds a part's text: it gets the structure only, `MessageShell` and `PartShell` (which parts exist, a tool's name, status, target and line counts, a reasoning part's first line), and hears structural changes (`Transcript.subscribe`). Part bodies are Rust components bound to the store by part id: `PartText` (a `TextView` over the part's text signal, streaming while the part is live), `ToolDiff` (a unified `DiffView` of a file tool's change, at most 480 pt tall) and `ToolOutput` (a tool's output in mono, at most 368 pt tall). While an answer streams, `PartText` shows whole blocks only, as React's `commitStreamedText` does (`transcript/stream_commit.rs`, checked against 27k cases `tools/stream-commit/record.ts` recorded from the TS module in Bun: every prefix of the recorded replies, the module's test inputs and JavaScript whitespace and UTF-16 edges; rerun it after a change to `streamTextCommit.ts`). A streamed delta therefore changes one Rust signal and re-renders one `TextView` without a JS turn; QuickJS runs only when the structure moves (a tool call starts or ends, a message appears). The part signals are made the first time a view binds to the part, since module calls without `cx` run outside the reactive graph; a part nobody shows gets no signal and costs a string append per delta.

**Rows.** `src/chat/rows.ts` turns the messages into the list's rows the way the React transcript does (`lib/turns/timelineRows.ts`, `activityGroups.ts`), simplified: the prompt; then the turn's work (tool calls, reasoning and step notes) behind one fold line once the turn is done ("Worked · explored · ran 1 command · 2 files changed +12 −2"), its last six items while it runs; then the answer (the last assistant message's text) and the footer (model, agent, duration). An open fold shows each work item; two or more calls of one kind in a row join a group line, and a group opens to its calls. Shell, edit, write and other tools with a body open to it; read, glob, grep and web tools have none. `src/stores/transcript.ts` keeps the rows and the open keys, and rebuilds only the turns a change touched; a row equal to its previous version keeps its object, so the list leaves its cell alone. A change rebuilds only the turns it touched: a message or part updates its turn in place, and the list gets a `ReadonlyListSource` snapshot whose `spliceFrom` names the changed span, so NSH never compares the whole row array; a change that leaves every row equal publishes nothing. A removal or a page read rebuilds every turn's position. Each prompt is a sticky header (`stickyHeaderIndices`) while its turn scrolls past, as React's `stickyUserHeader` setting draws it; a sent prompt is brought to the top once, and the list never follows a streaming reply. The replay window opens at the end with the last two turns opened fully (the React Alt-click), so their groups, diffs and reasoning are on screen.

Not ported for this gate: icons (glyphs stand in), the prompt's two-line clamp and "Show more", hover-revealed message actions beyond the timestamp, text slicing of long answers into rows of about a screen (an answer is one row, however tall), the code block header with language and Copy, React's "Show earlier N" for live work over six items.

**Sources.** `src/sources/transcript-source.ts` is the one interface both screens read (`open`, `messages`, `subscribe`, `send`); on the Rust side the store reads a `TranscriptSource` (`source.rs`). `FixtureSource` replays the recorded files. `LiveSource` loads the session the data layer has open and follows nothing itself: the engine mirrors each drain into the store, and `send` goes to `Data.prompt` with the session, text and files the composer was showing. A user message's files come from opencode-kit's `user_files`, so the transcript draws them after a send and after reopening the session. The diagnostic `DataScreen` still reads `Data`'s own row signal.

### Why live turns go through the transcript store

The data layer's own rows are one per message with a single `MessageText`, enough for the diagnostic screen and too coarse for the chat: a turn hides its work behind a fold, groups tool calls and opens a tool's diff or output. Rendering those rows directly would either lose the native `Transcript` components or force a second row projection. Mapping opencode-kit's messages and parts into the store keeps one set of rows and part views for both recorded and live sessions. The cost is the synthetic id for a text or reasoning part, which opencode-kit does not carry; the id follows the part's index in its step, which OpenCode only appends to.

### Why a page read replaces the rows instead of upserting them

An authoritative page can move a message that already streamed, such as an answer that belongs to a prompt the stream never sent. Ordinary upserts keep the first copy in place, so the answer would stay under the previous turn. The store sends one `replace` change carrying the page's order; TSX sets the messages, rebuilds the turns, and leaves the selection and open keys alone. The parts keep their signals, and a user message that is new on the page still names the prompt to scroll to.

### Why an attachment goes inline or to the server by path

The composer takes files from the picker, the clipboard and a drop, names colliding files with `-2` (its citations stay `[name]`), and sends the cited ones with the prompt. A drop is read once by `FileDropZone` in Rust: the platform's `file:` URLs or promised contents become owned bytes before TSX sees them, so a remote server never receives a path on this machine. `Data.prompt` turns each held file into opencode-kit's `FileInput`. This is React's submit contract with the model's input list unknown (`filesForModel`'s `supported = null` branch): text, images, audio and video go inline, a deliverable image or PDF stays inline, and a file the model cannot read is uploaded through the hub to the selected machine's temp directory and sent as a `text/plain` data URL holding `File saved on disk: [name](path)` and the note that opens it with tools. A copied file-manager path that reaches only the input's paste event is refused with a notice, since this port has no grant to read it as owned bytes.

The live composer keeps React's 20 MiB send limit and 10 MiB inline limit; a larger picked or pasted file is refused with a notice. The transcript draws an image from the message's bytes through `PartImage` up to 4 MiB, and names the file otherwise; larger bytes are not copied into a data URL.

**Fixtures.** `bun packages/nsh/tools/record-transcript/record.ts [--out <dir>]` (from the repository root, `bun install` done) rebuilds the long session every desktop measurement since 29.11 used, on an isolated `opencode serve` (the `opencode` on `PATH`) with the deterministic fixture provider: 100 turns cycling `perf/agent-20tools-20000cps`, `stream-`, `code-` and `unicode-20000cps`, as `scripts/perf/seed-long-session.mjs --turns 100` did, then the two scripted work turns of the design shots (reasoning, read, grep, two edits, a shell call). It projects the history with the React app's own projection and writes `session.json` (OpenChamber's domain shapes), then records one turn of `perf/agent-20tools-300cps` as the React app's `SyncEvent`s with their times (`stream.jsonl`). Default output: `~/.openchamber-nsh/fixtures/transcript`, about 1.8 MB, which the app reads unless `host.params.fixtures` or `$OPENCHAMBER_NSH_FIXTURES` names another directory. On iOS, Android and the web there is no such folder, and the app replays the bundled `tests/fixtures/transcript-small`; a page cannot read from disk at all, so there `host.params.fixtures` gives way to the bundled fixtures with one console warning. On OpenCode 2.4.5 it gives 910 messages and 1214 parts, and a stream of 225 text deltas (6973 characters) over 25 s: OpenCode 2.x passes deltas on about 31 characters at a time. `$OPENCHAMBER_NSH_DELTA_CHARS=4` replays them cut into 4-character pieces at 300 characters a second instead.

**Perf series.** `tools/perf-transcript/run.mjs` runs one round on the packaged app (`nsh package --target macos`) by the protocol of the 03.12 series (`~/Documents/openchamber-rune-knowledge.md`, section 7): a fresh launch, the AX client `~/.local/bin/openchamber-perf-native-ax` reading the window's tree, 45 s to settle, idle 10 s, the recorded stream, a 20 s warm scroll and the timed 15 s one (pixel wheel events of 200 px every 16 ms posted to the app at 62 % across and halfway down its window, flipping every 12 000 px), each phase's CPU time of the app and WindowServer in % of one core, and `footprint`. The app helps through environment switches (`ext/openchamber-native/src/perf.rs`): `OPENCHAMBER_NSH_SCROLL_LOG=1` logs the distance scrolled every 250 ms of scrolling (the series counts the samples between the timed pass's ends, so either end is off by at most a quarter second of scrolling), `OPENCHAMBER_NSH_MARKS=1` the mount and busy/idle marks, and `OPENCHAMBER_NSH_COMMAND=<file>` takes commands written to that file (`send`, `end`, `row <index>`, `tall`). `--probe tall` records the footprint with a tall answer row parked in view against the end of the list; `--probe selection` drags a selection inside the last answer, scrolls its row out and back, and compares what Copy takes before and after. `tools/perf-transcript/winctl.swift` (build it with `swiftc -O`) waits for the window, raises it, posts the wheel, mouse and key events, and reads the user's idle time.

**What runs in QuickJS.** `node tools/perf-transcript/js-trace.mjs [--fixtures <dir>] [--scrolls 60] [--step 400]` opens the replay chat headless under `nsh test --trace` with a minimal environment (HOME, PATH, USER, TMPDIR, LANG and the NSH and Cargo homes; a trace once carried a key from a full environment), sends the recorded prompt, waits for the reply to end, then scrolls up and back down, and sums per phase what the trace reports (the steps file, `js-trace.steps.tsx`, is copied to a hidden test file only for the run, so a plain `nsh test` never runs it): commits, commits that carried JS ops, ops, the JS time inside commits (list binds, events, Rust-to-JS callbacks) and the timers and tasks. `--parse <trace>` summarizes a saved trace. NSH 0.9.0 has no JS profiler, so this is the per-commit split, not a per-function one.

On the 910-record fixture (M5, headless, 60 scrolls of 400 pt each way), before and after the incremental store and the block-wise stream commit:

| Phase | Commits | With JS ops | JS in commits | JS per commit p95 / max | Timers and tasks |
|---|---|---|---|---|---|
| Stream, before | 372 | 127 | 103.5 ms | 1.39 / 3.95 ms | 79.0 ms |
| Stream, after | 172 | 126 | 50.2 ms | 1.02 / 1.17 ms | 29.6 ms |
| Scroll up and down, before | 250 | 85 | 8.9 ms | 0.10–0.19 / 0.63 ms | 1.8 ms |
| Scroll up and down, after | 251 | 85 | 10.4 ms | 0.12–0.22 / 0.70 ms | 2.2 ms |

The stream's JS left is its structural changes (a tool call starting or ending, the composer's 31 typed keys), about 0.2 ms each at the median; scrolling binds recycled cells for about 0.1 ms of JS per screen.

## App state

packages/ui keeps its app state in Zustand stores and reads it through React hooks. NSH runs those store modules unchanged: `nsh.json` `resolve.alias` points `zustand` at `src/state/zustand.ts`, whose `create` builds the store with Zustand's own `createStore` (`zustand/vanilla`, from `node_modules`) and binds its hook to NSH's signals. A store module, its actions, its middleware (`persist` included) and its selector hooks are the React app's code; only the binding and the host modules below are NSH's.

### The contract

| Part | What it is |
|---|---|
| Subscribe | `track(store)` reads `store.getState()` and makes the reading scope depend on the store: a computed, an effect or a JSX expression runs again after any `setState` of that store. Each store gets one version signal (`src/state/bind.ts`), made on the first read and subscribed once with `store.subscribe`; it lives as long as the store. |
| Selector | `select(store, selector, equals = Object.is)` is an `Accessor` of the selected value. Every change of the store runs the selector again, as Zustand's React binding does; while `equals` says the value is the same, the accessor keeps its previous value and nothing that reads it runs. `useShallow(selector)` and `shallow` (`zustand/shallow`) work as in React: pass `shallow` as `equals`, or a `useShallow` selector made once. |
| Hooks | A store's bound hook (`useStore(selector)`), `useStore(api, selector)` and every packages/ui hook built only on them are reactive functions in NSH: called inside a reactive scope (`memo(() => useShownLeadAvatar(id, stored))`, `computed`, a JSX expression) they return the current value and track the store; called in a component's body, which runs once, they read once. Any other packages/ui hook, one that keeps state or runs effects, runs under `useHook` (*Hooks*, below). `useMemo` and `useCallback` called outside `useHook` run their function. |
| Snapshot | `snapshot(store)` (or `store.getState()`) reads without tracking: event handlers, actions and code that decides once. Selectors never run in a handler. |
| Lifecycle | `select`, `selectIn` and `memo` belong to the component or effect that creates them and go with it. The store's subscription belongs to the store, so a store nobody references any more is collected with its listener. A store created per directory or session is owned by its registry, never by a binding. |
| Cancellation | A binding only reads, so it has nothing to cancel. An async store action guards its own completion as it does in React (`captureRuntimeInstance`, generation tokens, its own `AbortController`). Async work a component starts goes through NSH's `resource`, whose `AbortSignal` ends with the owner or the next load. |
| Scope per directory | `scoped(key, owner)` is an `Accessor` of the store for the current key: `owner.ensure(key)` returns it (the registry creates it when missing), `owner.pin(key)` runs once the key is shown and `owner.unpin(key)` when it changes or the owner goes. `selectIn(scopedStore, selector, fallback)` follows whichever store is current; a change in a store the key left reruns nothing. `ensure` runs during render and `pin` after it, so a registry keeps what `ensure` returned alive until the pin lands, as packages/ui's child stores do (`sync/DOCUMENTATION.md`, *Why eviction waits for render pins*). |
| Scope per runtime | `@/lib/runtime-switch` is `src/state/runtime-switch.ts` here: the same exports and keys, and `switchRuntimeEndpoint` raises the instance generation and calls the will-change and changed listeners in order. The endpoint is a signal, so `getRuntimeKey()` and `getRuntimeApiBaseUrl()` read inside a reactive scope make it run again on a switch: a hook that keys its selection by runtime follows the switch without a store update. A store keyed or reset by runtime works unchanged. Whoever owns the connection (the native data layer) calls `switchRuntimeEndpoint` when the server changes. |

### Host modules

| packages/ui module | In NSH |
|---|---|
| `zustand`, `zustand/shallow`, `zustand/react/shallow` | `src/state/zustand.ts`, `zustand-shallow.ts` over Zustand's vanilla store |
| `zustand/middleware` | `src/state/zustand-middleware.ts`: Zustand's middleware; `persist` without a `storage` of its own uses the host `localStorage`, where Zustand's default reads `window.localStorage` |
| `react`, `react-dom`, `react-dom/client`, `react-dom/server` | `src/state/hooks/`: the hooks layer (*Hooks*, below) |
| `@/lib/runtime-switch` | `src/state/runtime-switch.ts` |
| `@/stores/utils/safeStorage` | `src/state/safe-storage.ts`: packages/ui's own module over `src/state/storage.ts` |
| `bun:test` | `tests/support/bun-test.ts`: `nsh/test` under Bun's names, so a packages/ui test file runs unchanged |

`src/state/storage.ts` gives the shared code a synchronous `localStorage` over NSH's asynchronous `Storage`. It reads every key once, with a top-level `await`, before any module that imports it runs, so a persisted store hydrates from what was saved and never from an empty start. A write changes the copy at once and goes to `Storage` in call order. When the first read fails, the copy holds what was read, `localStorageState.durable` is `false`, and writes stay in memory: a failed read is never taken for empty storage and written over. `sessionStorage` is memory for one launch. packages/ui's `safeStorage` uses the copy through `globalThis.__OPENCHAMBER_HOST_STORAGE__`, which `src/state/safe-storage.ts` sets before re-exporting it; its deferred writes and fallbacks stay packages/ui's code.

`nsh check` reads packages/ui through its declarations: `tsconfig.json` maps `@/*` (and `@ui/*`, the specifier `src/state` uses to reach a module it wraps) to `packages/ui/.tsbuild`, which `scripts/nsh` keeps current with `tsc -b packages/ui/tsconfig.build.json` before every command (27 s the first time, 0.5 s when nothing changed, on the M5). packages/ui's own type check covers its code with the DOM types; NSH's checker has no DOM, and over packages/ui's sources it reported 946 errors about `window`, `localStorage` and `HTMLElement`. A packages/ui test file a pilot imports has no declaration; `tests/state/pilot/ui-tests.d.ts` declares `*.test` modules.

An alias matches the import specifier, so a relative import (`../lib/runtime-switch`) would load the browser module. packages/ui imports both seams through `@/` only; the lint rule `openchamber/host-seam-imports` holds that, and `bun tools/state/host-seams.ts` rewrites relative imports (`--check` exits 1 when one is left).

### Pilot stores

`tests/state/pilot/<store>.test.tsx` imports a packages/ui store's own test file and runs it under `nsh test`, store and test unchanged: `usePullRequestSelectionStore` and `useCommitSelectionStore` (plain state, keyed by runtime), `useSessionMultiSelectStore` (ranges derived from row order), `appLinkTrustStore` (`persist` over `safeStorage`), `sync/session-live-work` and `sync/pr-watch` (state driven by sync events and server snapshots, `zod`), `sync/session-ordering` (ranks derived from sessions, pins, baselines raised by snapshots), `sync/lead-avatar-picks` (an optimistic pick shown at once, dropped and reported on a failed save, scoped to the runtime instance). 46 tests, all passing. `tests/state/persist.test.tsx` covers hydration from the app's storage and writing back, for `safeStorage` and for `persist` without a storage.

A packages/ui test that needs `happy-dom`, `mock` or `jest` from `bun:test` does not run here as it is: the shim has only what `nsh/test` has.

### Measured

`tests/state/binding.test.tsx` mounts 50 rows bound to one item each with `select`, 5 rows that read the whole store with `track`, a count derived by a selector, a label from a hook, the scoped title and the runtime key, and counts which bindings run again after each change.

| Change | Bindings that ran again | Native work (commits / mount items / text measures) |
|---|---|---|
| Rename item 7 | `row-7`; the 5 rows reading the whole store; the id list selected without `shallow` | 1 / 1 / 1 |
| Mark item 3 done | the count, the hook's label, the id list with and without `shallow`; the 5 whole-store rows; no item row | 1 / 4 / 3 |
| `setState({})` (new state, same values) | the 5 whole-store rows and the id list without `shallow`, whose array is new each time; none of them changed text | 0 / 0 / 0 |
| Move the scoped key to another directory | the title | 1 / 1 / 1 |
| Change the store the key left | none | 0 / 0 / 0 |
| A lead-avatar pick for another session (`useShownLeadAvatar`, unchanged packages/ui hook) | none | 0 / 0 / 0 |
| `switchRuntimeEndpoint` | the binding that reads `getRuntimeKey()` | 1 / 1 / 0 |

The 50 bound rows stay put through every change but their own; a binding that reads the whole store runs on every change, which is why bindings select. A selector that builds a new array or object needs `shallow` (or another equality), as in React.

### Which class c modules the binding carries

`bun tools/state/classify.ts <ledger.tsv> <out.tsv>` (from `packages/nsh`, with `bun install` done at the root) sorts the ledger's 1185 class c modules by what their own code uses: covered as is (Zustand, the memo hooks, or no React of their own, and calling only hooks that are covered), author judgement (`createContext`/`useContext`, `useSyncExternalStore`, or a call to a hook that is not covered), hand work (a lifecycle hook or rendering). It reads the code, not the run: a covered module may still need a host adapter for what else it uses (`window`, `fetch`; the out file's last column flags `window` and `document`).

On the ledger of `d1726db391` (`~/Documents/openchamber-nsh-state-classes.tsv` has the list, with the reason per module):

| | Modules | Of them with a direct Zustand import |
|---|---:|---:|
| Covered as is | 367 | 145 |
| Author judgement | 202 | 13 |
| Hand work | 616 | 25 |
| Total | 1185 | 183 |

Covered: 145 with their own Zustand store or hook, 36 whose React is `useMemo`/`useCallback` only, 186 with no binding of their own (class c through an import). Judgement: 133 call or re-export a hook that is not covered, 47 use a React context, 22 `useSyncExternalStore`. Hand work: 599 keep state or run effects (`useState`, `useRef`, `useEffect`, ...), 17 render. 29 covered modules also read `window` or `document`.

### Why the store modules are shared and not rebuilt on signals

Zustand's vanilla store is 25 lines of plain JavaScript, and it runs in QuickJS as it is: the pilot stores' own tests pass against it. Rebuilding each store on NSH signals would copy every action, middleware and reducer of 183 store modules and drift from the React app with each change. Sharing leaves one binding to write and test; the store's logic, its persistence and its tests stay packages/ui's.

### Why a hook returns a value and not an accessor

The bound hook keeps React's signature (`useStore(selector)` returns the value) and tracks the store in the scope that calls it. The other way, a hook returning an `Accessor`, gives the same reactivity, but every hook in packages/ui that combines a store value with other values would need rewriting to read through accessors, and its type would no longer match the React app's. Returning the value lets those hooks run unchanged inside a computed; the cost is that a hook called outside a reactive scope reads once, which the rule *call it in a reactive scope* covers.

### Why NSH checks packages/ui against declarations and not its sources

Checked from source under NSH's library, every shared module that mentions a browser global is an error, though the same code is correct where it runs in the browser and guarded where it runs here. Giving NSH's checker the DOM types instead would let NSH's own code use `window` and `document`, which do not exist at run time. The declarations packages/ui's build already writes carry exactly what NSH consumes, its exported types, and `skipLibCheck` leaves their DOM references to packages/ui's checker.

### Why runtime-switch is ported and safeStorage is not

packages/ui's `runtime-switch` announces changes as `window` events and, on a switch, reconfigures the URL resolver, the auth endpoint and the relay tunnel, 19 modules of the browser transport that the native data layer owns here. The port keeps the module's keys, generations and listener order without those transport modules. It uses the same endpoint and events when a host supplies a window, as the Git recovery tests do; the native app uses the local listeners. `safeStorage` depends on the browser only for where its base storage comes from, so it reads the host's storage when one is set and stays shared.

## Host adapters

packages/ui's logic that is not UI but reads a platform API (the ledger's class b) runs here unchanged on a few shared adapters. `src/host/install.ts` installs them; import it once, before any packages/ui module loads (an app entry, a test file, the generated wrappers of `tools/host`).

| Group | NSH 0.9.0 gives | Adapter |
|---|---|---|
| Timers, clock | `setTimeout`, `setInterval`, `queueMicrotask`, `requestAnimationFrame`, `performance.now`, `Date` | none here; the window seam answers `requestIdleCallback` and `cancelIdleCallback` (*Window seam*, below), so the modules that use it take the same path as in a browser |
| Transport | `fetch` (under `capabilities.network`), `URL`, `URLSearchParams`, `AbortController`/`AbortSignal` (with `timeout` and `any`), `Headers`, `Request`, `Response`, streams, `TextEncoder`/`TextDecoder`, `WebSocket`, `Blob`, `File`, `FormData` | `src/host/fetch.ts`: a `fetch` of a server path (`/api/...`, no scheme or host) goes to `Routes.request`, the route bridge (*The route bridge*, below); any other URL goes to NSH's `fetch` and its capabilities as before. A GET of a server path that accepts `text/event-stream` streams instead (`src/host/route-stream.ts` over `Routes.openStream`, below). `src/host/event-source.ts` installs `EventSource` (and the `MessageEvent` it dispatches) over that `fetch`, parsing the stream as a browser does: `data`, `event`, `id` and `retry` fields, comments, CR, LF or CRLF line ends, a dispatch at each blank line, `open` and `error` events, `readyState`, reconnection after an ended or broken stream (with `Last-Event-ID`), and a failed connection on another status or content type |
| Locale | an `Intl` with `NumberFormat`, `DateTimeFormat`, `ListFormat`, `RelativeTimeFormat`, no `PluralRules`, `Collator` or `Segmenter`, English output for uk, ar, he, gl | `src/host/locale.ts` defines the port's `src/lib/i18n/intl` classes on the global `Intl`, so `new Intl.NumberFormat("uk-UA")` writes what the React app writes (*Numbers and dates*) |
| Collation | no `Intl.Collator`; `localeCompare` compares code units and ignores its options | `src/host/collator.ts` defines `Intl.Collator` over `openchamber-native`'s `Collation`, the platform's collator: Core Foundation on macOS and iOS, `CompareStringEx` on Windows, the system ICU loaded at run time on Linux and on Android 12 and later (*Why collation is the platform's*, below). It takes the locale (`navigator.language` when none is given), `sensitivity` and `numeric`, all packages/ui passes; `usage: "search"`, `caseFirst`, `ignorePunctuation` and a non-default `collation` are read and reported as a browser does and compare as the engine does, and so does every collator where the platform has none (Linux without ICU). `String.prototype.localeCompare` is the runtime's, on the same collator once `patches/nsh-js-locale-compare-hook.patch` is in the series (*What NSH keeps locked*) |
| Storage | none | `src/host/storage.ts`: `localStorage` and `sessionStorage` are the copies `src/state/storage.ts` keeps |
| IndexedDB | none | `src/host/indexeddb.ts`: `indexedDB`, `IDBKeyRange` and the IDB classes as the spec has them, as far as packages/ui uses them and a little past (open with upgrade, `blocked` and `versionchange`, `deleteDatabase`, `databases`, out-of-line, in-line and generated keys, unique and multiEntry indexes, key ranges, cursors in every direction, structured clone values with Blob and File, abort with rollback). Each database lives in memory per VM, and every committed read-write transaction is appended to `<data dir>/indexeddb/<hex name>.log` and synced by openchamber-native's `IdbFiles` before `complete` fires; a failed write aborts the transaction (*Why IndexedDB is a log of our own*, below). Installed only where `IdbFiles` answers from a data directory: on the web and in the shared-ts sweep `indexedDB` stays undefined, as in Bun. |
| Navigator | none | `src/host/navigator.ts`: `platform` and `userAgent` from `nsh`'s `platform` in the browser's forms (`MacIntel`, `Win32`, `iPhone`), `language`/`languages` from `locale()`, `onLine` from `network()`, `maxTouchPoints`, `clipboard.writeText`/`readText`/`write` over `Clipboard`. No `locks`: one JS runtime serves every window, so there is no other page to coordinate with, and `lib/unconfirmedSends.ts` keeps its records in the page's `sessionStorage` (in memory, so a send left unconfirmed by a crash is not recovered after a restart) |
| Clipboard items | `Clipboard.write({ text, html })`, `Clipboard.writeImage(dataUrl)`; no `ClipboardItem` | `src/host/clipboard.ts`: a `ClipboardItem` global (`supports` text/plain, text/html, image/png) and `navigator.clipboard.write` of one item, as Chromium takes: image/png goes to `writeImage` as a data URL (it wins over text in the same item, since NSH puts one or the other on the clipboard), text and HTML to `write`; another type, several items or a refusal reject with `NotAllowedError`, as a browser's denied write |
| External addresses | `openUrl` (under `capabilities.openUrl`) | `src/host/open.ts`: `openExternal(url)` opens what packages/ui's `isExternalHttpUrl` or `isMailtoUrl` admits and refuses the rest with a warning that names no address (a pairing link or a URL's credentials would land in the log); it returns null as a `noopener` open does and never throws, the platform's refusal included. The window seam's `window.open` calls it for addresses outside the app; it is no global of its own |
| Focused text field | no `document`, so no `document.activeElement`; NSH tells JS nothing about focus | `src/host/focus.ts`: a signal of the port's focused text field (`kind`, `blur`, and `value` and the selection where the field reports them). The port's text fields (`ui/input`, `ui/textarea`, `ui/search-field`, the composer) report through `reportFocus(kind, reads)`, whose `ref`, `onFocus` and `onBlur` go on the field and which clears the focus when the field unmounts; underneath, `setFocused` on focus and `clearFocusedIfHeldBy` on blur, which changes nothing unless that field still holds the focus, so a late blur of the old field never clears the new one. The window seam's `document.activeElement` reads it |
| Compression | no `CompressionStream` or `DecompressionStream` | `src/host/compression.ts` defines both over openchamber-native's `Compression`, an incremental flate2 codec per stream (`src/compression.rs`), so each chunk is coded as it arrives: the formats `gzip`, `deflate` (zlib) and `deflate-raw`, anything else a `TypeError` at construction; `BufferSource` chunks in, `Uint8Array` chunks out. Decompression errors the stream with a `TypeError` on corrupt data, on input that ends early and on any byte after the end, a second gzip member included, as Chromium's does. Defined only where the runtime has none and the native codec is there; packages/ui's relay tunnel and terminal snapshots check `typeof DecompressionStream` and keep their uncompressed paths without it. A format is converted as WebIDL converts an enum (a Symbol throws a `TypeError`), and a chunk's bytes are taken without a copy; a view over shared memory or any other value errors the stream with a `TypeError`. Cases against Bun: `tools/shared-ts/cases/lib/relay/tunnel-client.cases.js` |
| File reading | `Blob`, `File`; no `FileReader` or `ProgressEvent` | `src/host/file-reader.ts`: `FileReader` and `ProgressEvent` globals (installed only when absent) on the native `Blob` and `EventTarget`, per the File API: `readAsDataURL` (`data:<type>;base64,`, `application/octet-stream` without a type, as browsers write it), `readAsArrayBuffer`, `readAsBinaryString`, `readAsText` (the label, else the type's charset, else UTF-8, a byte-order mark winning; a label NSH's `TextDecoder` lacks decodes as UTF-8); `loadstart`, `progress`, `load`/`error`, `loadend` each in its own task, `on*` handlers and listeners in registration order, `InvalidStateError` for a read while loading, `abort()` firing `abort` and `loadend` at once with an `AbortError`, `NotReadableError` for a blob that fails. The blob is read in one chunk, so one `progress`; events are untrusted. An `on*` handler is one listener, added where it was first set and removed when set to null, as the DOM's event handler attributes are; each read is numbered, so a queued task of a read that was aborted or replaced does nothing. Bun has no `FileReader`, so `tests/host/file-reader.test.tsx` holds it to the spec, WPT and the callers' own reads |
| Encoding | `atob`, `btoa`, a `Buffer` without `base64url` | `src/host/buffer.ts` teaches `Buffer.from` and `toString` `base64url` (`lib/connectionPayload.ts` prefers `Buffer` when one exists) |
| Build environment | `import.meta.env` is undefined | packages/ui reads it through the seam `@/lib/buildEnv`, which `nsh.json` aliases to `src/host/build-env.ts` (production values) |
| Toasts | `src/ui/toast.ts` drawn by `src/ui/sonner.tsx` | `src/host/sonner.ts`, aliased as `sonner` in nsh.json: `toast`, its kinds, `promise`, `dismiss` and `custom` put packages/ui toasts on the native toaster; React content becomes its text (a `custom` toast shows its text as a plain toast), `getToasts` lists the toasts on screen by id, and `getHistory` is empty, since the native toaster keeps no history; sonner's `Toaster` renders nothing |
| Secure storage | no keychain in NSH 0.9.0, ext/openchamber-native or the desktop shell | `src/host/secure-storage.ts`, aliased as `@aparajita/capacitor-secure-storage`: every method rejects with code `UNAVAILABLE` and nothing falls back to plain storage; packages/ui then reports a token or header write as failed, reads a saved token as a connection it cannot use (not one never paired), and the phone account read rejects instead of reading as empty. A real keychain needs an ext function per operation (get, set, remove, keys, clear) over the platform store (Keychain Services on iOS and macOS, the Android Keystore, Windows Credential Manager, the Secret Service on Linux), which this file's `internal*` methods then call |
| HEIC conversion | no canvas encoder and no conversion of arbitrary image bytes; `Picker.pickImages` already hands HEIC photos over as JPEG | `src/host/heic2any.ts`, aliased as `heic2any`: the conversion rejects with `ERR_FEATURE_UNAVAILABLE_ON_PLATFORM`, so a dropped or shared HEIC takes packages/ui's `HeicConversionError` path (held in the draft, the agent converts it) and the client sends the original. A native conversion needs an ext function (ImageIO, Android's ImageDecoder or libheif) that returns JPEG bytes |
| Packages | the bundler resolves the `browser` export condition, and a workspace package through its `exports`, which name a `dist` nobody builds here | `decode-named-character-reference` (micromark) is aliased to its plain entry; its browser one reads `document` at load. `@openchamber/sdk` and `@openchamber/account-core` are aliased to their sources |

`window`, `document`, `location` and the DOM observers are not provided: Bun has none of them either, so a module guarded by `typeof window` takes the same branch here as in its tests. Installing a `window` would switch every such guard to its browser branch, which then reaches `document`, `addEventListener` and the rest of the DOM.

### Why IndexedDB is a log of our own

packages/ui keeps its stores of record in IndexedDB (the phone pages documents, the transcript and config catalog caches, guest device storage, annotation screenshots, window attachment drafts, browser keys) and opens them itself through the global, with no seam a module alias could reroute; `lib/account/phonePagesNative.ts` names `indexedDB` with no guard. So the host gives the global, and packages/ui stays as it is. NSH's own stores do not hold that data: `Storage` keeps 5 MB of strings shared with localStorage, `fs/promises` writes at most 8 MiB per call, rewrites whole files and never syncs them, and the lockfile has no embedded database.

`ext/openchamber-native/src/idb_files.rs` is the disk half, std only: one file per database, a header with a random file id, then one checksummed frame per committed transaction, appended and synced (`sync_data`) before the call resolves. A frame a crash cut short fails its checksum and is dropped on the next read. When the file has grown to twice its live data, the JS side writes a snapshot through `replace`, which writes a new file, syncs it and renames it over.

Several VMs can hold one database. Every `IdbFiles` call runs under a process mutex and an exclusive `File::lock` on `indexeddb/.lock`, and every write names the file id and length the writer last saw; a file another VM or process changed since rejects with `ERR_IDB_STALE`. The overtaken transaction aborts with `UnknownError` and rolls back, and before the next transaction starts on an idle database the JS side reads and applies the frames the other VM wrote. A transaction that started before another VM's commit can read the data that commit replaced; it can never write over it. Only this VM's connections get `versionchange` and `blocked`.

### How the host IndexedDB is built

`src/host/indexeddb.ts` installs the globals and declares their types; the API is in `src/host/indexeddb/`:

- `events.ts`: requests, transactions and connections are event targets of their own rather than NSH's `EventTarget`, because an IndexedDB event travels a path the platform class does not model: a request's error goes on to its transaction and then its connection, where any of them may cancel it. `on*` handlers run before the listeners of the same target. A throwing handler is reported (`console.error`, the spec's "report the exception") and the others still run; for success and error events it aborts the transaction with `AbortError`, as does a throwing `upgradeneeded` handler, which also fails the open with `AbortError`.
- `clone.ts`: values are serialized when they are stored, as a browser's structured clone does, so later changes to the caller's object never reach the database, a read gives a fresh copy, and the same bytes go to disk. Kept: undefined, null, booleans, numbers, bigints, strings, `Date`, `RegExp` (source and flags), `ArrayBuffer`, `DataView` and the typed arrays (copies of their bytes), arrays (with their own enumerable properties), plain objects, `Map`, `Set`, `Error` (name and message), `Blob` and `File`, and shared or cyclic references. A function, a symbol or a platform object (a `CryptoKey`, a `Promise`, a `WeakMap`) throws `DataCloneError`; nothing is dropped silently. Blobs are immutable, so the clone holds the Blob itself and its bytes are read when a transaction is written to disk. `Cloneable` is the type of what can be stored; the IDB methods take it, and `IDBRequest<T>` defaults to it, where lib.dom has `any`. `IDBRequest.result` is `T | undefined`, since a failed request's result is `undefined`.
- `keys.ts`: a key is a number (not NaN), a valid date, a string, binary (an `ArrayBuffer` or a view's bytes) or an array of keys, and keys order number < date < string < binary < array, strings by code unit. A key path reads own properties, a string's or array's `length`, a Blob's `size` and `type` and a File's `name` and `lastModified`; a path that does not reach a value gives no key, one that reaches an invalid key is a `DataError` for a store and no entry for an index. A generated key is set on the stored copy at the store's key path, making the objects on the way.
- `backing.ts`: each database lives in memory once per VM (`backingFor`), its records sorted by key and each index sorted by (index key, primary key). Every committed read-write or version-change transaction becomes one frame of operations that `IdbFiles` appends and syncs before the transaction reports complete; opening a database replays its frames. When the file has grown to twice the data it holds (and past 1 MiB), a snapshot of the committed state, captured while no transaction holds uncommitted changes, replaces it; a failed compaction leaves the log valid and is tried again later. Disk work runs one call at a time per database, and opens and deletes run one at a time too. `hasNativeCode(cause, code)` matches a native rejection by its `code` property, or by that exact `ERR_` token in its message (or a bare string rejection): an error a test stand-in throws crosses the test bridge as its message only, and the bridge gives the app's promise its own `code` (`ERR_NSH_HOST_ERROR`), so the message is the only place the stand-in's code survives. No other error is classified.
- `transaction.ts`: a transaction's requests run in the order they were made, one per task: a request's success or error event fires, then the next request runs in a later task, so requests made in the event's handler, or in the promise reactions it starts (`await` of a request inside a transaction), join the same transaction as in a browser. The transaction is active while its creating task, or a request's event, has not handed back to the event loop; a request made after that throws `TransactionInactiveError`, and `objectStore()` on a finished transaction throws `InvalidStateError`. Once no request is left and the transaction is inactive, it commits. An error event nobody cancels, a throwing handler, `abort()` or a failed write roll every change back now and fire `error` on the pending requests and `abort` in a later task.
- `store.ts`: every read and write of a store, an index or a cursor runs as a queued request of its transaction, and a write records how to undo it and the operation that writes it to disk. A write looks the store's data up when its request runs, not when it is queued: a transaction that starts after another VM compacted the file rereads it into new store objects, and its writes must go to those. A cursor moves by searching its source again from where it is, so records added or deleted meanwhile are seen as a browser sees them.
- `database.ts`: open with its upgrade, `blocked` and `versionchange` events, `deleteDatabase`, `databases()` and a connection's transactions and object stores. A version change tells this VM's other open connections and waits until they close.

Installed only when this build's openchamber-native has `IdbFiles` and it answers from a data directory; elsewhere (the web, the shared-ts sweep, which runs without Rust) `indexedDB` stays undefined, as in Bun, and packages/ui takes its "no IndexedDB" branch. Every database lives in memory once per VM, so its size is bounded by memory, as its callers' caches already bound it. Not provided: `getAllRecords`, explicit durability options (every commit is synced), and the version change of a database open in another VM.

A failed append that `IdbFiles` could not cut back off the file (`ERR_IDB_UNCERTAIN`) may still be in it, so a later read could replay a transaction reported as aborted. That transaction aborts with `UnknownError` saying its outcome is unknown; the database then refuses every further write on every connection that holds it in this VM, and the next open of its name reads the file anew, so what callers see matches the disk again.

### What NSH keeps locked

NSH freezes the built-in prototypes. `Function.prototype.call` and `apply`, `Date.prototype.toLocaleDateString`/`toLocaleTimeString` and `String.prototype.localeCompare` are non-writable and non-configurable; `Number.prototype.toLocaleString`, `Date.prototype.toLocaleString` and `Object.prototype.toString` are accessors whose setter leaves the prototype as it was. Hence:

- `toLocale*String` cannot be replaced: they keep NSH's output (English for uk, ar, he, gl) where React writes the language's. Call the port's `Intl` (or `src/lib/i18n/intl`'s `formatNumberToLocaleString` and `dateTo*String`) instead.
- The runtime patch `patches/nsh-js-locale-compare-hook.patch` installs `localeCompare` before prototype hardening. The native extension registers the platform collator before the runtime starts. Without a supported platform collator, the method falls back to the engine's code-unit comparison.
- An assignment that shadows a frozen property throws in strict code. `@opencode/client` 2.5.1's `make2` still does `Object.assign(makeRpc2(raw, events), raw.rpc)`, and `raw.rpc` has a `call`, so it can fail with `'call' is read-only` when `lib/opencode/client.ts` loads. The package patch (`bun-patches/@opencode%2Fclient@2.5.1.patch`, `patchedDependencies`) defines those properties instead (`Object.defineProperties`). The smoke test is `tests/host/opencode-client.test.tsx`.

### The route bridge

packages/ui calls the OpenChamber server with relative paths through `fetch` (`runtimeFetch` keeps them relative where no browser origin is set). `Routes.request(method, path, headers, body)` (`ext/openchamber-native/src/routes/bridge.rs`) sends such a request through the connection `Data.connect` made: opencode-kit's agent, its trust and its credential. JS never holds the credential, names no host, and gets no network access it did not have:

- `path` is a path of the server: it starts with one `/`, and has no scheme, host, fragment, backslash, space or control character. A method other than GET, HEAD, POST, PUT, PATCH and DELETE is refused.
- Of the request's headers only the server's own go: `x-opencode-*`, `x-openchamber-*`, `accept`, `content-type`, `if-none-match`, `if-match`, `if-modified-since`, `last-event-id`. `authorization`, `cookie`, `host` and the rest stay behind, a value with a line break is dropped, and the connection adds its own `Authorization`.
- Redirects are not followed. The answer comes back whatever its status, without `set-cookie` and the `*-authenticate` headers; the body is read up to 64 MB within 60 s.
- Before `Data.connect` it rejects (`not connected`), as a request that never left.
- An event stream never ends, so `Routes.request`, which reads a whole body, cannot carry one. `Routes.openStream(path, headers)` starts a GET of the path on a thread of its own through `Server::forward_stream`, a second carried kit patch (`patches/opencode-kit/0002-forward-stream`), with the connection's credential and the same headers as `request` (`last-event-id` and `x-opencode-directory` among them); `Routes.readStream(id)` hands JS its steps as they come (`open` with the status and content type, `bytes`, then `end` or `error`), and `Routes.closeStream(id)` stops it. The stream has no overall deadline; 75 s without a byte ends it, more than twice the longest heartbeat the server sends (the control stream's is 25 s, 30 s on a phone, at most 30 s), so a quiet stream lives on and the app's own silence limit (twice its heartbeat) decides first. The native control-stream reader (`read_control_events`) reads through the same call: the preview transport it used before cut it after 20 s of quiet and at 120 s. A stream's steps wait in a queue of 16; when JS does not take them the reading thread waits too, so the upstream read pauses and memory stays bounded. nsh-core 0.9.0 tells a module nothing when the JS engine that opened a stream goes away, so the reads own the stream: one no read has waited on for 90 s (three of the longest heartbeats) is closed by its thread at its next step, a heartbeat at the latest; where the engine has `FinalizationRegistry`, a streamed `Response` body that is collected unclosed closes its stream too; the process's end takes the rest. A consumer that stops reading a body for 90 s therefore sees it end, and `EventSource` reconnects.

opencode-kit sends it through `Server::forward`, which a carried patch adds (`patches/opencode-kit`, with its upstream pull request text): `scripts/nsh-patches.sh` copies the opencode-rune checkout at the rev `ext/openchamber-native/Cargo.toml` pins to `$OPENCHAMBER_NSH_HOME/opencode-rune-patched/<revision>` (an APFS clone where it can), applies the series, and points `[patch."https://github.com/anomalyco/opencode-rune"]` at it in `.cargo/config.toml`.

### Why the bridge uses opencode-kit's transport and not NSH's fetch

NSH's `fetch`, from JS or from Rust, is held to `nsh.json`'s `capabilities.network`, so a bridge on it would need a grant of the server's `/api` paths, and that grant would let the app's JS reach them too, without the connection's credential but with no other limit. opencode-kit's agent is the one `Data` and `Workspace` already read the server through, outside those capabilities, so the bridge adds no network access; it only lets packages/ui's requests take the same road with the same credential.

### Proving it on packages/ui's own tests

`bun tools/host/nsh-run.ts <list> <out.jsonl>` runs packages/ui test files, one path per line, unchanged under `nsh test` with the adapters installed: it writes a wrapper per file into `tests/host/ui-gen` (`import` of the install, then of the test file; removed at the end) and runs the directory. The import checker admits only that two-import wrapper shape for test files; a failed NSH preflight exits the runner with an error and keeps the log. `bun:test` is `tests/support/bun-test.ts`, `nsh/test` with Bun's `mock`, `spyOn`, `jest` (fake timers included) and the matchers `nsh/test` lacks. `bun tools/host/ui-tests.ts bun <list> <dir>` runs the same files under Bun, each in its own process, for the comparison.

A file that throws while it loads fails at once with the exception's text (`patches/nsh/0003-load-error-fails-file.patch`: NSH 0.9.0 waited for such a file forever when a module of its graph awaits at its top level, as `src/state/storage.ts` does; `tools/host/load-error-proof.sh` shows the difference). The runner still kills its process group when nothing is printed for `STALL_MS` (60 s; 15 s after a load error), records the first file without a result as hanging and starts again on the rest, for a test that never ends.

On the 448 own test files of the class b modules (`d1726db391`'s ledger) Bun passes 446. Without adapters, 272 pass every test in QuickJS; the rest fail at load, mostly on the frozen `call` above.

### Why openExternal checks addresses with packages/ui's rules

`openExternal` admits what `lib/url.ts`'s `isExternalHttpUrl` and `isMailtoUrl` admit, so the addresses packages/ui hands to `window.open` and the ones the host opens cannot drift apart. App-link schemes (`openConfirmedAppLinkUrl`) are refused like every other scheme: opening one needs its own `openUrl` grant and a confirmed product path, neither of which exists yet.

### Why collation is the platform's

Chromium collates with the ICU it bundles: the locale's tailoring of the CLDR root order, tertiary strength (lowercase before uppercase, accents after base letters), punctuation not ignored, digits by value with `numeric`. QuickJS has no ICU, and a collator of our own would need ICU's data (`icu_collator` is not in the locks; `icu_collections`, `icu_normalizer` and `icu_locale_core` 2.4.0 are). Each platform already ships one, and `ext/openchamber-native/src/collation` maps the options onto it (its unit tests hold each mapping):

| Platform | Collator | Known differences from Chromium |
|---|---|---|
| macOS, iOS | `CFStringCompareWithOptionsAndLocale` with `kCFCompareNonliteral`, case, diacritic and width insensitivity by sensitivity, `kCFCompareNumerically` | Core Foundation runs ICU at primary, then secondary strength with the case level (`CFStringUtilities.c`), with no tertiary pass beyond case: at `variant`, full-width `ａ` equals `a` and `①` equals `1`. The system's ICU and CLDR versions, not Chromium's |
| Windows | `CompareStringEx` with `SORT_STRINGSORT` (hyphens and apostrophes count), `LINGUISTIC_IGNORECASE`/`LINGUISTIC_IGNOREDIACRITIC` by sensitivity, `NORM_IGNOREWIDTH` and `NORM_IGNOREKANATYPE` below `variant`, `SORT_DIGITSASNUMBERS` | Windows' NLS tables, not CLDR's: symbols order among themselves differently (`_`, `-`, `.`, `~`), some scripts tailor differently, and leading zeros may count with `numeric` |
| Linux | ICU from `libicui18n.so` or `libicui18n.so.<major>` (99 down to 44), functions found under the major's suffix (`ucol_open_74`), with V8's attributes | Only the ICU and CLDR versions. Without ICU every collator compares code units |
| Android | the NDK's `libicu.so` (Android 12, API 31, and later), unversioned | As Linux; before Android 12 none, code units |

`Collation.backend()` names the one in use (`core-foundation`, `compare-string-ex`, `icu`, or `""`). `tools/shared-ts/cases/components/views/files/previews/tableCells.cases.js` holds `Intl.Collator` to Bun's ICU on mixed case, punctuation, numeric runs, directory names, Cyrillic (Ukrainian `ґ є і ї`), CJK, Arabic and accents; `views/files/view/fileViewPaths.cases.js` does the same for `localeCompare`, which agrees only with the runtime patch above in place.

### Why the adapters are globals and not aliased modules

The modules read `localStorage`, `navigator.platform` and `Intl` as globals, often behind a `typeof` guard, and their tests replace the same globals. A global behaves as the browser's does for both, and one install covers every module; an alias works only for an import, which these modules do not have.

## Hooks

packages/ui's custom hooks run unchanged in NSH under `useHook(() => useSomething(a(), b()))` (`src/state/hooks/use-hook.ts`), which returns an `Accessor` of what the hook returns. `react` and `react-dom` are aliased to `src/state/hooks`, a React hooks runtime of our own: the hook's module, its imports from `react` and the hooks it calls are packages/ui's code.

### The contract

| React | Under `useHook` |
|---|---|
| Render | The hook runs inside a computed, so a signal it reads (an argument such as `a()`, `getRuntimeKey()`) makes it run again, as new props do. Its own state or a store slice that changed make it run again too, and pending passive effects of earlier renders run before it does, as in React. The accessor keeps its value while the result is `Object.is` equal, so views that read it run only when it changed. |
| `useState`, `useReducer` | React's queue: updates apply at the next render, a setter keeps its identity, an update that leaves the state equal schedules nothing, a set during render renders again at once (25 rounds at most). Updates in one turn of the event loop render once: they coalesce into one microtask. |
| `useEffect`, `useLayoutEffect`, `useInsertionEffect` | Deps compared with `Object.is`; cleanups before the next run and on dispose. Layout effects run synchronously after the render commits, passive effects in a microtask after it. |
| `useRef`, `useMemo`, `useCallback`, `useId`, `useImperativeHandle`, `useEffectEvent`, `useDebugValue` | As React. `useId` strings are unique and stable per host, but not React's position-based strings. |
| `useSyncExternalStore`, Zustand's `useStore` | Subscribes after commit, resubscribes when `subscribe` changes, renders again only when the snapshot changed (`Object.is`). A store's bound hook takes this path inside `useHook`, so a hook renders only when its selected slice changed, as with React. |
| `useContext`, `createContext`, `use(context)` | The second argument of `useHook` lists `provide(context, accessor)` values; while the hook renders, each pushes its accessor on its context's provider stack, so the hook and every hook it calls read it. A context nobody provides gives its default. |
| `useDeferredValue` | First the previous value, then a second render with the new one, as React does without concurrency. |
| `useTransition`, `startTransition` | Run at once; `isPending` is always `false`. |
| Lifetime | The host belongs to the component or effect that called `useHook`; when that goes, every cleanup runs, layout effects first. |

`useHook` costs nothing where it is not used: nothing in the chat window imports `src/state/hooks`, and the transcript's streamed text goes through Rust signals that no hook reads.

### What the layer does not do

- `lazy`, `Suspense`, `use(promise)`, `useOptimistic`, `useActionState`: no suspension. A hook that needs them is hand work.
- Rendering. `react-dom/client` renders elements into whatever DOM a test supplies (happy-dom under Bun), with native listeners per element and only the event-name mapping React's props need (`onChange`, `onFocus`/`onBlur` as `focusin`/`focusout`, `onDoubleClick`). It has no synthetic event system (no `mouseenter` emulation, no delegation, no `stopPropagation` across portals), and it mutates host nodes during render where React waits for commit. It exists so packages/ui's hook tests run against the layer; NSH views come from NSH components, never from these elements.
- `memo` does not bail out and there is no `StrictMode` double render, so a test that counts renders under `memo` can count more.
- A hook that reads `window`, `document` or DOM elements through its refs runs only where those exist. In NSH that is host-adapter or hand work (*Which modules the layer carries*).

### Proof

`bun tools/hooks/differential.ts <classes.tsv> <out.tsv>` (from `packages/nsh`) runs every test file of the class c modules the binding left as judgement or hand work, each in its own `bun test` process, once on React and once with `tools/hooks/bun-preload.ts` swapping `react` and `react-dom` for the layer. On `d1726db391`, 230 files pass on React and 227 of them pass on the layer, unchanged. The three that do not: `nativeMarkdown.parity` compares `useId` strings in the rendered markup, `useScrollDismissedTooltip` opens a Base UI tooltip through React's synthetic `mouseenter`, `chunkLoadRecovery` loads a part through `lazy`. They run under Bun because NSH cannot compile them: NSH's JSX transform rejects lowercase tags (`<span>`) in any bundled file and calls a component as soon as its element is written, and happy-dom imports Node's `vm`, `http` and `child_process`.

In NSH (`tests/hooks`), the hook tests without JSX or happy-dom run unchanged: `useProviderLogo`, `useExistingRepositorySummary`, `branchDiffScope`, and `useGitOperationRecovery`, including the cases that switch runtime through a test-provided `window`. `tests/hooks/use-hook.test.tsx` hosts real packages/ui hooks in an app with 20 hosts of `useExistingRepositorySummary` (a timer, an async read, cancellation on a changed argument and on a runtime switch), `useSessionRowMenuState` and `useShownLeadAvatar`, and counts what runs:

| Change | Hook renders | View bindings |
|---|---|---|
| One host's read answers | that host | that host |
| One host's argument changes | that host (and its new read) | none until it answers |
| The answer for the old argument arrives | none | none |
| An answer after a runtime switch | none | none |
| A hook's own setter | that hook | its own |
| A Zustand change outside the hook's selector | none | none |
| 1000 streamed updates of signals and a store no hook reads, in one press | none | the stream's text |

### react-dom in NSH

packages/ui takes four things from `react-dom` (38 files outside tests). What each becomes in NSH:

| packages/ui | Files | NSH |
|---|---:|---|
| `createPortal(children, document.body or the overlay container)`: menus, popovers, selection toolbars, mobile sheets and drawers (`ui/overlay-portal`, `MobileOverlayPanel`, `SelectionCommentPopup`, `ChatQuoteMarkPopover`, `TextSelectionMenu`, `GuestPopover`, `ModelPickerList`, `useInlinePicker`, `ModelMultiSelect`, `ZoneDropOverlay`, `ServerUnavailableScreen`, `MobileWorkspaceDrawer`, `MobileQrScannerOverlay`, `MobileSessionsSheet`, `MobileFullscreenSurface`) | 15 | `<Overlay>` from `nsh` (placed, flipped and shrunk within the window's safe area): the ported unit renders its content in an `Overlay` instead of portalling it |
| `createPortal(children, slotNode)` into a node another component owns (`contextPanelHeaderSlot`, `SidebarHeader`'s list controls, `CrossfadeZoneHeaders`, `SidebarRefLinks`, `ChatContainer`'s work status host, `MovablePane`, `ToolExpandedContent`'s header actions) | 7 | a slot signal: the owner renders `{() => slot()}` where the node was, the filler sets the slot to its content while it lives and clears it in `cleanup` |
| `createPortal(children, node)` into nodes a DOM renderer made (CodeMirror widgets in `CodeMirrorEditor` and `ComposerEditor`, Pierre diff in `PierreDiffViewer` and `PierreDiffCommentOverlays`, `MarkdownMermaid`, the native engine's `IslandHost`, `markdownIslands`, `toolRowIslands`) | 8 | no portal: the native view hosts its own children (a Rust component's slots, a text view's inline views); each is hand work with its view |
| `flushSync(fn)` | 10 | in hooks run by `useHook`, the layer's `flushSync` renders the hosts the update touched before it returns (`tests/hooks/flush-sync.test.tsx`). In a ported unit, NSH signals apply a write at once, so `flushSync(fn)` is `fn()`; where it exists to measure the DOM right after (`usePdfZoom`, `useMobileComposerShell`'s morph), the measuring step is hand work |
| `createRoot`, `renderToStaticMarkup` | entries and export | app entries (`main.tsx`, `apps/render*`, `share-document/entry`) are NSH's `mount`; `renderMarkdownForExport` renders HTML for export, which NSH has no counterpart for yet |

`findDOMNode` and `unstable_batchedUpdates` are not used.

### Why our own runtime and not React's

React itself loads in QuickJS, but its only renderer here, react-dom, reads the global `window` on every update (`window.event`), and giving NSH a `window` would send every packages/ui module that checks `typeof window` down its browser path. A renderer without a DOM, `react-reconciler`, is not a dependency of the repository. The layer's semantics are pinned by packages/ui's own hook tests, run against React and against the layer in the same process setup.

### Which modules the layer carries

`bun tools/state/classify.ts <ledger.tsv> <out.tsv> --layer [--window-map <map.tsv>]` sorts the class c modules again with the layer in place: covered when their own React is hooks the layer runs, they read no DOM element, every app-level context they read is one NSH provides (*App-level state*), and every hook they call or re-export is covered too. A hook imported through an index is followed to the module that defines it, so a barrel's other exports do not count. Without `--window-map`, any read of `window` or `document` makes a module author judgement. The map is the host adapters' per-reference classification (`~/.openchamber-nsh/evidence/host-adapters-window-147.tsv`): a read inside a `typeof` guard takes Bun's branch and counts as covered, a DOM read is hand work, and the rest wait for a named host seam.

On the ledger of `d1726db391`, with the map and the bridges below (`~/Documents/openchamber-nsh-gates-classes.tsv` has the reason per module): 837 covered, 148 author judgement, 200 hand work, of 1185.

- Judgement: 81 read `window` or `document` through a seam NSH does not have yet (45 window and document events such as `visibilitychange` and the app's own `openchamber:*` events, 21 timers called as `window.setTimeout`, 8 navigation, 7 other window properties), 1 reads `ThemeSystemContext`, and 66 call a hook of one of those.
- Hand work: 182 read DOM elements (a ref's node, an observer, an element type), 10 are DOM-bound through `document` or `window` (`createElement`, `matchMedia`, `innerWidth`), 8 need `lazy`, `Suspense`, `use(promise)`, a portal or `flushSync`.

## App-level state

React's App gives packages/ui's hooks a few providers at its root. `bridgePackagesUi()` (`src/state/app-bridges.ts`) gives NSH's hooks the same, from the native data layer the app already runs; call it once in the root component, after `src/host/install` and before a packages/ui hook runs.

| packages/ui reads | NSH gives | Source |
|---|---|---|
| `useI18n` (`I18nContext`), `useI18nStore` | NSH's locale and catalog, formatted by packages/ui's `formatMessage` | `src/state/i18n-bridge.ts` |
| `useSyncRuntime`, `useSyncSystem`, every hook over them (`useSessions`, `useSession`, `useSessionStatus`, `useDirectorySync`) | packages/ui's own `ChildStoreManager`, filled from `Workspace.sessions()` per directory; a directory a hook asks for is loaded by `Workspace.loadSessions` | `src/state/sync-bridge.ts` |
| `useProjectsStore` after a settings read | packages/ui's own settings read (`loadDesktopSettings`) handed to `synchronizeFromSettings`, at start and when the native settings or project signals change | `src/state/settings-bridge.ts` |
| `useThemeSystem` (`ThemeSystemContext`) | the theme preferences packages/ui stores per runtime (`contexts/theme-storage`), resolved against `colorScheme()` in system mode; the chosen family is drawn with `setTheme` from its generated `theme/themes/<family>.theme.json` and `setColorScheme` follows the mode. Only the themes the codegen generated are offered; importing or deleting a custom theme rejects, since NSH has no generated tokens for it. `src/state/theme-files.generated.ts` lists one `?url` import per generated family: regenerate it with the theme codegen's output | `src/state/theme-bridge.ts` |
| `useRuntimeAPIs` (`RuntimeAPIContext`, `runtimeAPIRegistry`) | packages/web's `createWebAPIs()`, with NSH's notifications (`Notifications`) and theme-file picking (`Picker.pickFiles`, the picker the composer's attachments use) | `src/state/runtime-apis-bridge.ts` |

Every request these make is a relative fetch, which the route bridge sends through the native connection; JS names no host. A session's record comes from opencode-kit's parsed session (`SessionRow`), which has no token counts: they are zero, and packages/ui reads all-zero tokens as no usage known. A session object is kept while its row is unchanged and its busy state lives only in `session_status`, so a session that went busy reruns only its status readers.

`tests/gates/bridges.test.tsx` hosts real packages/ui hooks behind each gate (`useI18n`, `useAgentStatusLabel`, `useSessions`, `useSessionStatus`, `useSession`, `useZoneProjectNames`, `useComposerGitStatus` with `useGitStore`, `useIsVSCodeRuntime`) and counts what reruns: a language switch reruns only the i18n readers, a session going busy only its status reader, a renamed session the list and that session's readers, the same rows nothing, a settings change only the projects reader. `tests/gates/*.test.tsx` run packages/ui's own tests of the modules behind the gates unchanged; those that replace modules (`mock.module`) or import a JSX component stay on Bun.

`packages/web/src/api` is checked against declarations `scripts/nsh` writes into `.nsh/web-api` (`tools/web-api/tsconfig.json`), as packages/ui's are.

### Which runtime NSH says it is

packages/ui decides "desktop", "mobile" and "VS Code" in two places. `RuntimeAPIs.runtime` is one; React's desktop (Electron) and mobile (Capacitor) apps both get it from `createWebAPIs()`, so both answer `platform: 'web'`, `isDesktop: false`. The other is a global on `window` each shell injects: Electron's bridge `window.__OPENCHAMBER_DESKTOP__` and `__OPENCHAMBER_PLATFORM__` behind `isDesktopShell()`, Capacitor's `window.Capacitor` behind `isCapacitorApp()`, and the window's size and pointer behind `useDeviceInfo()`. With the *Window seam* NSH has a `window`: the desktop shell's globals stay unset until the desktop bridge installs them (`installDesktopShell`), so `isDesktopShell()` answers false until then, and on phones `window.Capacitor` answers the native-platform identity.

| Check | What it gates | React desktop | React mobile | NSH desktop | NSH phone |
|---|---|---|---|---|---|
| `runtime.platform`, `isWebRuntime()` (8 sites) | update channel when no shell is detected, passkey and PWA settings (all also require no desktop shell or Capacitor), touch terminal input, browser-client file actions | `web` | `web` | `web` (label `nsh-desktop`) | `web` (label `nsh-mobile`) |
| `runtime.isDesktop` (4 sites) | image opening in the file viewer, file reads in the OpenCode client | false | false | false | false |
| `runtime.isVSCode`, `isVSCodeRuntime()` (346 sites) | VS Code webview behavior | false | false | false | false |
| `isDesktopShell()` (126 sites, 69 files), `isElectronShell()` (32, 14), `canUseElectronDesktopIPC()` (29, 13), `isDesktopLocalOriginActive()` (60, 32) | window controls and title bar, tray, app menu and its shortcuts, updater, launch at login, keep awake, mini chat and context windows, host switcher and remote hosts, local server service, open in app and reveal in Finder, desktop deep links (session, tracker item, workflow run), desktop sign-in token, diagnostics export, LAN address | true | false | **false: owed** | false |
| `isBrowserClientRuntime()` (4 sites: `platform === 'web'` and no desktop shell) | file tree and context panel act as a browser client (no reveal in Finder, no local paths) | false | true | **true: owed with the desktop shell** | true |
| `isCapacitorApp()` (93 sites, 44 files), `isMobileSurfaceRuntime()` (44, 36) | mobile app layout and navigation, keyboard handling, screen keep-awake, push registration | false | true | false | true (*Window seam*; plugins it lacks reject `UNIMPLEMENTED`) |
| `useDeviceInfo()` (76 sites, 71 files) | mobile and tablet layouts by window width, touch input | by window | by window | by window (*Window seam*) | by window (*Window seam*) |
| `runtime.clipboard` (`clipboard.selection`) | the terminal's select-to-copy and middle-click paste through Linux's primary selection | Linux only | none | **none: owed on Linux** (NSH's clipboard has no primary selection) | none, as React |

Owed, with what a user of the NSH app sees until it lands:

- **Desktop shell (Electron bridge), 59 IPC commands** (`invokeDesktop`: window state, close, minimize, maximize, drag, pin, fullscreen; tray and app menu; updater check, channel, download and install; launch at login, keep awake, minimize to tray; mini chat and context windows; local server service status, restart and stop; open path, reveal path, open in app, installed apps; pending session, tracker and workflow links; diagnostics; LAN address; markdown save) and the bridge's `openDialog` (2 sites) and `pathForFile` (1). Every packages/ui hook behind `isDesktopShell()` takes its browser branch in NSH: no desktop settings page, tray, updater or deep links through packages/ui. NSH's own shell has native counterparts for several of these (windows, menus, notifications, the picker), so the bridge is an NSH object answering these commands, found by these checks through a host seam instead of `window`.
- **Mobile identity**: answered by the *Window seam* on phones; what its Capacitor plugins lack is listed there.
- **Linux primary selection**: the terminal loses select-to-copy and middle-click paste on Linux; macOS and Windows match React.

### Why the storage mirror's wait is in the host install

packages/ui's modules import each other in cycles (`lib/persistence` and `lib/settings/registry` through `lib/directoryShowHidden`, among others), and QuickJS never finishes evaluating a cycle that contains a module waiting on a top-level await: the import stays pending with no error. `src/state/storage.ts`, which every module reaches through `safeStorage`, therefore awaits nothing; it exports `storageReady`, and `src/host/storage.ts`, which only an app's entry imports (through `src/host/install`), awaits it. Static imports after the install still run after the wait, so a persisted store hydrates before its first read.

## Window seam

packages/ui decides layout, lifecycle and platform from `window`, `document` and `window.Capacitor`, and NSH has none of them. `src/host/window.ts`, installed by `src/host/install` before any packages/ui module, makes `window` the global object (as in a browser, so `window.setTimeout`, `window.localStorage` and `window.fetch` are the globals NSH already has) and answers from NSH's own state. It installs nothing where a real `window` exists (NSH's web target).

| packages/ui reads | NSH answers from | Events it fires |
|---|---|---|
| `innerWidth`, `innerHeight`, `outerWidth`, `outerHeight`, `screen`, `visualViewport` | `windowSize()`; on a phone the visual viewport's height leaves out `keyboardFrame()` | `resize`, `orientationchange`, `visualViewport` `resize` |
| `devicePixelRatio` | `pixelRatio()` | |
| `matchMedia` | `prefers-color-scheme` from `colorScheme()`, `prefers-reduced-motion` from `reduceMotion()`, `pointer`/`hover` from the device idiom (coarse on phones and tablets), `orientation` and `min-`/`max-width`/`height` from `windowSize()`, `display-mode: standalone` true; any other feature does not match | `change` on each list whose answer changed |
| `document.visibilityState`, `document.hidden`, `document.hasFocus()` | `lifecycle()`: `background` is hidden, `active` is focused | `visibilitychange`, `freeze`, `resume`; `focus`, `blur`; `pagehide`, `pageshow` |
| `navigator.onLine` (host adapters) | `network()` | `online`, `offline` |
| the system waking | `wakeCount()` | `openchamber:system-resume`, as Electron sends it |
| `location`, `history` | an in-app history starting at `/`, on the server's origin (`getRuntimeApiBaseUrl()`; `http://nsh.invalid` until one is set, a reserved name that is never a real host); `assign`/`replace` of the app's own origin move it, another origin goes to `openExternal` (`src/host/open.ts`); `reload` restarts the desktop app (`Application.restart()`) | `popstate`, `hashchange` |
| `window.open`, `focus`, `close` | `openExternal` (http, https and mailto through `openUrl`); the desktop window's `focus`/`close` | |
| `requestIdleCallback`, `cancelIdleCallback` | a timer of at most 50 ms; its deadline's `timeRemaining()` counts down a 50 ms idle period and `didTimeout` is false | |
| `document.documentElement`, `document.body` | element stand-ins that keep attributes, classes, `lang`, `dir` and style properties; NSH does not draw from them. Their `focus` and `blur` do nothing, as nothing in them takes the focus; their and the document's `querySelector`/`querySelectorAll` take an element type, as the DOM's do, and find nothing | |
| `KeyboardEvent` | `src/host/keyboard-event.ts`: an `Event` that keeps `key`, `code`, `location`, the four modifier flags, `repeat`, `isComposing`, `keyCode`, `charCode` and `which` from its init (a browser's defaults without one) and answers `getModifierState` for Control, Shift, Alt and Meta, so packages/ui can build one (`lib/shortcuts/registry.ts` invokes a handler with `new KeyboardEvent("keydown")`) and test `instanceof KeyboardEvent`. NSH's own key input does not dispatch it | |
| `HTMLMetaElement` | a class like the seam's `Node` and `Element` (constructing one throws) that recognizes no node, since the seam makes no `<meta>` and `querySelector` finds none; `lib/mobileKeyboardMode.ts`'s viewport-meta update then does nothing, as there is no viewport to tune | |
| `DOMParser`, `Node`'s node type constants | `src/host/dom-parser.ts`: `parseFromString(source, "text/html")` builds a document of the seam's own nodes (`Node`, `Element`, `HTMLElement` recognize them): `html`, `head` and `body` always, head elements before the first content in `head`, raw text in `script`, `style`, `title` and `textarea` kept whole, void elements without children, the implied ends of `p`, `li`, `dd`/`dt`, `option` and table cells, an implied `tbody`, and character references decoded (named ones with their `;`). Nodes have `nodeType`, `nodeName`, `childNodes`, `parentNode`, `textContent`, `remove`; elements add attributes, `children`, `querySelector(All)`, `matches` and `closest`. Selectors are type, `*`, `#id`, `.class` and `[name]`/`[name=value]` joined by commas; a combinator, a pseudo-class or another attribute operator throws a `SyntaxError` instead of answering wrong, and another type than `text/html` throws a `TypeError`. There is no serialization (`innerHTML`, `outerHTML`) | |
| `window.Capacitor` (phones only), `@capacitor/core`, `app`, `keyboard`, `status-bar`, `push-notifications` | `src/host/capacitor/*`, aliased in `nsh.json`: the native-platform identity, `App` state from `lifecycle()` (`removeAllListeners` removes them all; an event it does not know rejects), launch and opened links from `UrlScheme`, the Android back button from `BackHandler`, `Keyboard` show/hide from `keyboardFrame()`, `ClipboardText` from `Clipboard`, `WindowLayout` edge-to-edge, both also in `Capacitor.Plugins` on phones; `PushNotifications` rejects every query (permission, register, delivered) with `UNAVAILABLE`, since the app has no push service, and its listeners hear nothing; `CapacitorHttp.request` over NSH's native `fetch` (an object body as JSON, a JSON answer parsed unless `responseType` is `text`, an `arraybuffer` or `blob` answer as base64, `disableRedirects` as `redirect: "manual"`, a refused request rejecting); every other plugin method (`FileShare`, `BarcodeScanner`'s absence included) rejects with `UNIMPLEMENTED`, as Capacitor does for a plugin the native app lacks | `appStateChange`, `resume`, `pause`, `appUrlOpen`, `backButton`, `keyboardWillShow`/`DidShow`/`WillHide`/`DidHide` |

The desktop shell's own globals (`__OPENCHAMBER_DESKTOP__`, `__OPENCHAMBER_ELECTRON__`, `__OPENCHAMBER_PLATFORM__`) come from `installDesktopShell(bridge, identity)`, and its native events reach packages/ui's `window` listeners through `emitToPackagesUi(event, detail)`, as Electron's preload dispatches them; the bridge itself is `src/desktop` (`createDesktopBridge`).

An injected desktop local origin identifies the local runtime even when the development proxy deliberately leaves the API base empty. The reserved `nsh.invalid` origin is only a base for in-app URLs; it must not initialize a connected runtime.

The native HTTP bridge sends requests through the connection owned by `Data`. Once the window names a runtime endpoint, relative and same-origin absolute requests are refused if that endpoint, including its base path, does not match the native connection. Absolute requests must be within that base path; the bridge removes the prefix because the native connection puts it back. Changing the window's runtime does not reconnect `Data`, and must never send a request meant for the next runtime through the previous connection.

What the seam does not answer, and what a user of the NSH app sees until something does:

- **DOM**: `document.createElement` and `createElementNS` give inert element stand-ins (attributes, classes, style, children accepted and kept, nothing drawn), so a library that injects a `<style>` when it loads (sonner) loads; `createRange`, `createTreeWalker`, `getComputedStyle`, `document.fonts` and measuring a node are absent or throw, and queries (`querySelector`, `getElementById`, `getSelection`) find nothing. Paths that build DOM to show or measure it (download links, text measurement) do nothing visible and stay hand work.
- **External links**: `location.assign`, `replace` and `window.open` to another origin go to `openExternal`, which opens http, https and mailto through `openUrl` and refuses the rest. Until the app's `nsh.json` grants `openUrl` (desktop-shell's grant), the platform refuses and the refusal is a warning naming no address.
- **Focus**: `document.activeElement` is the port's focused text field from `src/host/focus.ts` (`tagName` `INPUT` or `TEXTAREA`, `blur`, and `value` and the selection where the field reports them), one node for as long as that field holds the focus, and `null` otherwise. The node has no place in a tree: `closest` and `matches` find nothing, `contains` holds only itself, it has no attributes or children (setting one, or inserting into it, throws), and writes to its selection (`selectionStart`, `setSelectionRange`) do not reach the field. It is only as true as the port's inputs: a text field that does not report its focus reads as none, and no other element (a button, a list) is ever focused. The seam installs `Node`, `Element` and `HTMLElement` as classes that recognize exactly its own nodes (the document is a `Node`; `documentElement`, `body`, created elements and the focused field are `HTMLElement`s) and answer false for anything else; constructing one throws, as in a browser. So `instanceof` checks in packages/ui run instead of failing with a `ReferenceError`, and the focused field passes them.
- **Input events on `window` and `document`**: `keydown`, `keyup`, pointer, mouse, `click`, `scroll`, `wheel`, `selectionchange`, `focusin`/`focusout`, `paste` never fire: NSH delivers input to its views, not to a global target. packages/ui's window-level keyboard shortcuts (27 listeners) and outside-click dismissal do not run.
- **`beforeunload`** never fires; NSH's `quitRequest` is the desktop counterpart, not wired.
- **Audio**: `AudioContext` is absent, so packages/ui's text-to-speech playback reports itself unavailable.
- **Phone**: `location.reload()` throws (no app restart on phones); push registration, keep-awake, status bar, share, camera captures, shared files, widgets and the other plugins of OpenChamber's Capacitor app reject `UNIMPLEMENTED`.
- Events that never fire because NSH has no such source, which is the true answer: `storage` (one app, no other tabs), `message`, `appinstalled`, `beforeinstallprompt`, `securitypolicyviolation`.

`tests/window/seam.test.tsx` hosts packages/ui's `useDeviceInfo`, `useTabletLayout`, `useDebouncedValue`, `onSurfaceAttentionChange` and `subscribeWorktreeTopologyRevalidation` and checks what reruns on a resize, a lifecycle change, a network change and navigation, on a desktop and on a phone. `tests/window/load-graph.test.tsx` loads the 627 packages/ui modules NSH runs (class c, not hand work, no JSX in their graph; regenerate `load-graph.modules.ts` when the classification changes) with and without the seam and fails on any module that loads without it and not with it. `tests/window/own/` runs packages/ui's own tests of the modules behind the seam.

`bun tools/state/classify.ts <ledger.tsv> <out.tsv> --layer --window-map <map.tsv> --window-seam` judges each window or document read and event from the host adapters' map against what the seam answers.

NSH's headless test file defaults to iOS. Desktop-browser suites use `tests/support/desktop-browser.ts` to select their intended browser identity while keeping the window seam installed. The phone-account suite substitutes the secure-store boundary; it does not validate a native keychain in NSH.

The shared UI suite `packages/ui/src/apps/mobileConnections.test.ts` starts real loopback HTTP peers via `node:http`. It runs in the shared UI Bun suite and must not have a wrapper in NSH test discovery. For a focused run, use `bun test ./src/apps/mobileConnections.test.ts` from `packages/ui`.

## What to expect from NSH

The [D to O gallery](units/primitives-b.html) pairs each React fixture with the
native window in both appearances. `scripts/primitives-b-snapshots.sh` runs the
window tests as one batch. Regenerate the page with `node tools/units-gallery.mjs
primitives-b` from `packages/nsh`. The gallery passes `--skip <test-id regex>`
for native parts without matching test IDs (such as the scrollbar thumb);
their behavior tests still check them.

`KeepAlive` preserves each retained child's state. A hidden child's effects
stay active unless they read the `KeepAliveVisible` accessor and return their
cleanup when visibility changes. React's `Activity` disconnects them automatically.
The DOM overlay container and portal have no native node of their own: dialogs
and menus use the native overlay layer. The glass redraw guard only sets a
document attribute for Chromium's compositor and has no native counterpart.

| Unit | Native behavior and differences |
|---|---|
| Date picker, time pill, number input | Use platform locale and clock preferences. The numeric field commits or restores the draft on blur; its phone variant keeps the touch controls. |
| Dialog, HelpDialog, OpenCodeStatusDialog, OpenCodeHeapSnapshot | The same dialog hosts the shortcuts list, the diagnostics report and the heap snapshot controls. The host supplies diagnostics, copy and snapshot actions. |
| DropdownMenu and DropdownTrigger | The native menu owns the popup; the app adds disabled-reason groups and Ctrl+N/P navigation within the focused menu level. The focused controlled submenu takes its entry keys before the native binding and moves focus once the first enabled child has mounted. |
| Input, DiffCount and MatchHighlight | The text field uses native editing. Colored counts and matched ranges use styled text runs. |
| ErrorBoundary | Retrying recreates the failed subtree. The native stack can be copied; there is no React component stack. |
| FileContentSearchPalette | The host supplies search and open callbacks. An old result remains visible during a new search in the same directory. Changing directory invalidates the old selection. |
| JsonTreeView and JsonTreeViewer | Native rows show parsed JSON or JSONC. Expand/collapse changes the visible row list. Long unwrapped rows clip horizontally: NSH Scroll has one axis, and the vertical list virtualizes in its parent's viewport. A shared horizontal offset would need a second viewport and a content width that stays valid when wide rows are unmounted. |
| MemoryDebugPanel | The host supplies memory, streaming and in-flight request snapshots. Native canvases draw the request charts. |
| MobileOverlayPanel, MobileSheetList, mobile header and OverlayScrollbar | The sheet owns its backdrop and slide, and uses the native scroller. Its search, rows and footer handle their own presses. |
| OpenChamberLogo, LevitatingLogo, FireworksAnimation, shows and holiday ornaments | The tiered logo switches art on its timer. The levitating logo and fireworks use native canvases; their tests compare drawing commands and particle positions with recorded React frames. |

- `nsh test [PATH]` takes one path, the app's directory or one file. A directory without its own `nsh.json` is not a filter (`no App.tsx in …`), and a file not named `*.test.tsx` is taken as an app entry to drive from stdin. So plain `nsh test` runs every test file, and window-only files (`snapshots/`) check what they can headless and shoot only on a real host.
- `open(entry)` resolves `entry` against the test file. `tests/helpers/open-unit.ts` assumes test files two levels below the package (`tests/<group>/`, `snapshots/<group>/`).
- Headless runs lay text out with approximate glyph widths: heights, positions down a column and colors are exact, a text's width is not. `tools/layout-dump` lays text out with CoreText on macOS, so its widths are the window's; behavior tests compare heights and fills, never widths.
- Window screenshots on macOS come in the display's wide gamut (BT.2020 profile); `scripts/snapshot.sh` converts them to sRGB. Compared raw, they look washed out next to Chromium's.
- There is no cascade of CSS custom properties: every color a unit needs is a theme token with its light and dark value (`bg-btn-default-bg` switches with the appearance by itself, no `dark:` class). The tokens are resolved hex values for now; the theme file also takes `var()` and `color-mix()`, which the theme codegen can use. Text classes on a view (`text-*`, `font-*`) are inherited by the texts inside it.
- `<Text>` has no `numberOfLines`; `whitespace-nowrap` on the view keeps a label on one line.
- Web-only React concepts have no counterpart: Radix `asChild`/Slot, form `type="submit"`, `:has()` selectors (`has-[>svg]`). Say so in the unit's row of *Units*.
- A test file can import a JSON file (`units/<unit>/react.light.layout.json`).
- Text draws with the system's font smoothing unless a view says `antialiased`, which React sets for the whole page (`-webkit-font-smoothing`); without it every label looks bolder than React's. Native text fields (`Input`) keep the system's smoothing whatever the class.
- `inset-ring-*` and spread shadows blur over three device pixels; a hairline is a bordered overlay (`src/ui/edge.tsx`).
- A `backdropFilter` blur on macOS is an `NSVisualEffectView` material that blurs far more than its radius and tints, unless the view also has a mask image: then it blurs at its own radius, as CSS. The settings backdrop sets a solid `maskImage` for that.
- Layout rounds boxes to whole points (a dialog centred at 67.5 sits at 68), and a fractional line height rounds up; pick whole line heights that add up to React's.
- A span with horizontal padding (inline code) makes its line 1 pt taller than the line height, and its padding can stay on the line before a wrap.
- An open `Dialog` does not hide the screen behind it from the accessibility tree; wrap that screen in `accessibilityElementsHidden`, as a web modal makes the page inert.
- `Switch`'s role sits on its outer view (`class`), not the track; style the outer view as the track to give the switch React's box.
- The headless accessibility tree reports an `Input` without a role; the layout dump names it `textbox`.
- In a shared `Dialog`, use `Input` for a framed field or `NativeInput` from `src/ui/input/input.tsx` for a field with its own styling. The focused field forwards Escape to the dialog because NSH otherwise consumes the first press. While the field is composing text it leaves Escape to the IME. A field with an open autocomplete can supply `onEscape` while its suggestions are visible.
- The first `--target macos` run after a rebuild has placed the window half a device pixel off once, blurring every hairline; a second run was sharp. Compare edges on a repeated run.
- Headless, an `Input` keeps no caret: `setSelection` is not kept and `insertText` appends at the end, and `keyboard.press` of a letter reaches no `onKeyDown` while no input has the focus. Tests of replacing a range (a picked suggestion, a removed citation) and of keys typed outside an input run on `--target macos` only; they return early headless (`headless(app)` in `tests/helpers/open-unit.ts`).
- With `--target macos`, `app.paste` of an image file reaches `onPaste` as `image.png`, as AppKit names image data on the clipboard; headless keeps the file's name.
- A real input method cannot be driven by `nsh test`, and switching the system's input source would reach the user's own typing. `TextProbe` (`ext/openchamber-native/src/text_probe.rs`) plays an input method's `NSTextInputClient` calls on the focused text view and types keys timed on the main thread; the composer harness reaches it through host events (`ime.compose`, `probe.type`). It drives AppKit only.
- A Rust module function without `cx` runs outside the reactive graph: making a signal there throws ("no reactive runtime"), and so does `spawn`. Make signals lazily in a component, or take `cx: &mut ModuleCx` (the call then runs as an op, in order with the UI, and a value it returns becomes a Promise).
- A signal written while a store's `RefCell` is borrowed notifies at once, and a binding it wakes may read the store: hold the writes and run them in a `batch` after the borrow ends (`store.rs`, `apply`).
- Headless `drag` does not select text in a `TextView`, and on `--target macos` the test driver's drag does not reach AppKit's text selection either; a selection is proven in the packaged app with real mouse events (`tools/perf-transcript`, `--probe selection`).
- The repository's `.gitignore` ignores every `data/` directory, so source directories here are not named `data`.
