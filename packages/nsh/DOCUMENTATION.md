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
| `harness/` | The test harness app: `Harness.tsx` mounts the fixture `host.params.unit` names (`harness/fixtures/<unit>.tsx`); `probe.ts` records handler calls |
| `tests/<group>/<unit>.test.tsx` | Behavior tests, headless. `tests/helpers/open-unit.ts` opens the harness on a unit |
| `snapshots/ui/<unit>.snapshot.test.tsx` | Real-window screenshots of a fixture (run with `--target macos`) |
| `reference/` | The React side: `react/` is a Vite page that renders packages/ui's component in the same fixture (`react/fixtures/<unit>.tsx`), `capture.mjs` screenshots and dumps it, `write-theme.mjs` turns the dumps into theme tokens |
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
├── home/             NSH_HOME: installed nshm, NSH's shared nshm builds, its TypeScript
├── target/           CARGO_TARGET_DIR for the app, shared by every checkout and worktree
├── target-tools/     CARGO_TARGET_DIR for tools/layout-dump
└── worktrees/<name>  writers' worktrees (scripts/worktree.sh)
```

`nsh` writes the app's Cargo workspace into `.nsh/rust` (describe program, headless test runner, a host per platform) and builds it in `CARGO_TARGET_DIR`. Two checkouts of this repo generate the same workspace except for the absolute path of `ext/openchamber-native`, so NSH's crates are the same artifacts for both and only our crate and the programs linking it compile again.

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
6. **Layout tree.** `scripts/layout-dump.sh <unit> light > units/<unit>/nsh.light.layout.json` (and `dark`), then `node tools/compare-layout.mjs units/<unit>/react.light.layout.json units/<unit>/nsh.light.layout.json`. The dump is every view of the mounted fixture: id, parent, kind, test id, bounds in points, fill, opacity, corner radius, and for a text its string, color and font. The comparison matches nodes by test id, relative to the fixture's origin (`#fixture`, test id `fixture`), holds boxes to ±1 pt (`--tolerance`) and widths to ±4 pt (`--width-tolerance`), colors exactly, and exits 1 on any difference. NSH rounds each box's width up to a whole point, so a long row drifts by a fraction of a point per item.
7. **Window.** `scripts/snapshot.sh <unit>` takes `units/<unit>/macos.{light,dark}.png` in a real AppKit window sized to the fixture, converted to sRGB.
8. **Green.** `./scripts/nsh check` and `./scripts/nsh test`, then commit on the worktree's branch.

## Measured (M5, 10 cores, 16 GB, NSH 0.9.0)

MEASUREMENTS

## Units

| Unit | React source | NSH | Not ported, and why |
|---|---|---|---|
| Button | `packages/ui/src/components/ui/button.tsx`, `button-variants.ts` | `src/ui/button.tsx`: every variant and size, disabled, a toggle that is on (`pressed`, `aria-pressed`), `label` or `children` | `asChild` (Radix Slot: an NSH element cannot lend its props to a child); `type` and form submission (NSH has no forms, a press only calls `onPress`); `has-[>svg]` padding and `[&_svg]:size-4` (no icons ported yet; `icon` is a 32-point square for any child). The React tests (`button.test.tsx`) check only the DOM `type` attribute, so none carries over; what they protect, that a press submits nothing, holds by construction |

## What to expect from NSH

- `nsh test [PATH]` takes one path, the app's directory or one file. A directory without its own `nsh.json` is not a filter (`no App.tsx in …`), and a file not named `*.test.tsx` is taken as an app entry to drive from stdin. So plain `nsh test` runs every test file, and window-only files (`snapshots/`) check what they can headless and shoot only on a real host.
- `open(entry)` resolves `entry` against the test file. `tests/helpers/open-unit.ts` assumes test files two levels below the package (`tests/<group>/`, `snapshots/<group>/`).
- Headless runs lay text out with approximate glyph widths: heights, positions down a column and colors are exact, a text's width is not. `tools/layout-dump` lays text out with CoreText on macOS, so its widths are the window's; behavior tests compare heights and fills, never widths.
- Window screenshots on macOS come in the display's wide gamut (BT.2020 profile); `scripts/snapshot.sh` converts them to sRGB. Compared raw, they look washed out next to Chromium's.
- No `color-mix()` in classes and no CSS cascade of custom properties: every color a unit needs is a theme token with its light and dark value. Text classes on a view (`text-*`, `font-*`) are inherited by the texts inside it.
- `<Text>` has no `numberOfLines`; `whitespace-nowrap` on the view keeps a label on one line.
- Web-only React concepts have no counterpart: Radix `asChild`/Slot, form `type="submit"`, `:has()` selectors (`has-[>svg]`). Say so in the unit's header comment.
- A test file can import a JSON file (`units/<unit>/react.light.layout.json`).
