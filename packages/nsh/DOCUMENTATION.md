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
| `theme/themes/<family>.theme.json` | Every OpenChamber theme as NSH tokens, light and dark, written by `theme/codegen.mjs`; `nsh.json` names `openchamber` |
| `theme/derived.json` | Colors the React app computes in component classes and CSS rules, as the React expressions; the codegen resolves them per theme |
| `harness/` | The test harness app: `Harness.tsx` mounts the fixture `host.params.unit` names (`harness/fixtures/<unit>.tsx`); `probe.ts` records handler calls |
| `tests/<group>/<unit>.test.tsx` | Behavior tests, headless. `tests/helpers/open-unit.ts` opens the harness on a unit |
| `snapshots/ui/<unit>.snapshot.test.tsx` | Real-window screenshots of a fixture (run with `--target macos`) |
| `reference/` | The React side: `react/` is a Vite page that renders packages/ui's component in the same fixture (`react/fixtures/<unit>.tsx`), `capture.mjs` screenshots and dumps it, `tokens.html` is the page the theme codegen reads tokens from |
| `tools/layout-dump` | Rust tool: the layout tree of a mounted fixture as JSON |
| `tools/compare-layout.mjs` | Compares an NSH dump with the React dump, by test id |
| `units/<unit>/` | Each unit's evidence: `react.{light,dark}.png` and `.layout.json`, `macos.{light,dark}.png`, `nsh.{light,dark}.layout.json` |
| `scripts/` | `nsh` (the pinned CLI), `setup.sh`, `worktree.sh`, `snapshot.sh`, `layout-dump.sh` |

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
2. **Tokens.** A color the unit needs is a theme token. When React computes it in a class or a CSS rule (`color-mix()` in `button-variants.ts`, `.oc-action-disc` in `design-system.css`), add it to `theme/derived.json` as that expression, then run `node theme/codegen.mjs` (*Theme codegen*).
3. **Port.** `src/ui/<unit>.tsx`. Colors come from theme tokens (`bg-btn-default-bg`), sizes from the React computed values. Product code here takes no comments (the repo's `no-comments` lint): the React source, what was not ported and why, and which React tests have no counterpart go in a row of *Units* below.
4. **Fixture.** `harness/fixtures/<unit>.tsx` draws the same states as the React fixture, from the shared `src/ui/<unit>.states.ts`, with the same test ids; register it in `harness/Harness.tsx` and `reference/react/fixtures/index.ts`.
5. **Behavior test.** `tests/ui/<unit>.test.tsx`: port the React tests' intent, plus the unit's contract: presses, disabled, accessibility, and every state's height and fill against `units/<unit>/react.*.layout.json`, which the test imports. A fixture's handlers are `probe("<name>")` (`harness/probe.ts`); `probeCount(app, name)` reads how often each ran.
6. **Layout tree.** `scripts/layout-dump.sh <unit> light > units/<unit>/nsh.light.layout.json` (and `dark`), then `node tools/compare-layout.mjs units/<unit>/react.light.layout.json units/<unit>/nsh.light.layout.json`. The dump is every view of the mounted fixture: id, parent, kind, test id, bounds in points, fill, opacity and effective opacity (its own times its ancestors'), hidden, corner radius, and for a text its string, color, size, weight and line height. The comparison matches nodes by test id, relative to the fixture's origin (`#fixture`, test id `fixture`); it holds boxes, radii and line heights to ±1 pt (`--tolerance`) and widths to ±4 pt (`--width-tolerance`), and fills, effective opacity, hidden, text, text color, size and weight exactly. It exits 1 on any difference. NSH rounds each box's width up to a whole point, so a long row drifts by a fraction of a point per item.
7. **Window.** `scripts/snapshot.sh <unit>` takes `units/<unit>/macos.{light,dark}.png` in a real AppKit window sized to the fixture, converted to sRGB.
8. **Green.** `./scripts/nsh check` and `./scripts/nsh test`, then commit on the worktree's branch.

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
| `node reference/capture.mjs button` (Vite, headless Chrome, both schemes), warm | 3.2 s |

Without the committed lock (above) the same new worktree took 24 s for its first check and 163 s for its first test, and the shared target grew to 11 GB with the second set of artifacts.

## Units

| Unit | React source | NSH | Not ported, and why |
|---|---|---|---|
| Button | `packages/ui/src/components/ui/button.tsx`, `button-variants.ts` | `src/ui/button.tsx`: every variant and size, disabled, a toggle that is on (`pressed`, `aria-pressed`), `label` or `children` | `asChild` (Radix Slot: an NSH element cannot lend its props to a child); `type` and form submission (NSH has no forms, a press only calls `onPress`); `has-[>svg]` padding and `[&_svg]:size-4` (no icons ported yet; `icon` is a 32-point square for any child). The React tests (`button.test.tsx`) check only the DOM `type` attribute, so none carries over; what they protect, that a press submits nothing, holds by construction |

## What to expect from NSH

- `nsh test [PATH]` takes one path, the app's directory or one file. A directory without its own `nsh.json` is not a filter (`no App.tsx in …`), and a file not named `*.test.tsx` is taken as an app entry to drive from stdin. So plain `nsh test` runs every test file, and window-only files (`snapshots/`) check what they can headless and shoot only on a real host.
- `open(entry)` resolves `entry` against the test file. `tests/helpers/open-unit.ts` assumes test files two levels below the package (`tests/<group>/`, `snapshots/<group>/`).
- Headless runs lay text out with approximate glyph widths: heights, positions down a column and colors are exact, a text's width is not. `tools/layout-dump` lays text out with CoreText on macOS, so its widths are the window's; behavior tests compare heights and fills, never widths.
- Window screenshots on macOS come in the display's wide gamut (BT.2020 profile); `scripts/snapshot.sh` converts them to sRGB. Compared raw, they look washed out next to Chromium's.
- There is no cascade of CSS custom properties: every color a unit needs is a theme token with its light and dark value (`bg-btn-default-bg` switches with the appearance by itself, no `dark:` class). The tokens are resolved hex values for now; the theme file also takes `var()` and `color-mix()`, which the theme codegen can use. Text classes on a view (`text-*`, `font-*`) are inherited by the texts inside it.
- `<Text>` has no `numberOfLines`; `whitespace-nowrap` on the view keeps a label on one line.
- Web-only React concepts have no counterpart: Radix `asChild`/Slot, form `type="submit"`, `:has()` selectors (`has-[>svg]`). Say so in the unit's row of *Units*.
- A test file can import a JSON file (`units/<unit>/react.light.layout.json`).
