# packages/nsh: OpenChamber on Native Shell

The port of OpenChamber's UI from React and Electron to [Native Shell](https://nsh.dev) (NSH), pinned to **NSH 0.9.0**. It is a mixed NSH app: the UI in TSX (`App.tsx`, `src/`), our own Rust in the nshm crate `ext/openchamber-native`, which TSX imports as `openchamber-native`. Data, sync, parsing and anything that runs per streamed character go to Rust; screens and their state stay in TSX.

It is not a Bun workspace and has no `package.json`, on purpose: `nsh` bundles, type checks (TypeScript 7, downloaded by `nsh`) and builds the app itself and needs no npm packages, while a `package.json` here would join the root `packages/*` workspaces, change `bun.lock` and pull TSX written against NSH's types into the repo's `tsc`, lint and dead-code gates, which cannot resolve `nsh`. The React reference page (`reference/react`) is the only part that uses the repo's `node_modules`, through the root ones.

## Layout

| Path | What it holds |
|---|---|
| `nsh.json` | The app: name, window title, the NSH version (`"nsh": "=0.9.0"`), theme, the `openchamber-native` dependency |
| `App.tsx`, `App.test.tsx` | The app's entry (one window titled OpenChamber) and its smoke test |
| `src/ui/<unit>.tsx` | Ported units. `src/ui/<unit>.states.ts` lists a unit's fixture states, shared with the React fixture |
| `src/lib/` | Ported logic. `src/lib/i18n` is the language runtime and `t()`, `src/lib/i18n/intl` the number and date formatting (*Translations and formatting*) |
| `locales/`, `src/lib/i18n/catalogs/` | The app's translations, English bundled and the other languages fetched on demand, generated from packages/ui and not committed (*Translations and formatting*) |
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
| `tools/i18n` | The translation codegen and its check, the formatting tables' extractor, the differential run against React |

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

## Translations and formatting

### Text

The React app's catalogs (`packages/ui/src/lib/i18n/messages`) are the only source of UI text. `tools/i18n/codegen.mjs` imports each locale's assembled dictionary, as the React app loads it, and writes `locales/en.json` (rust-i18n's format: NSH bundles it, and its `t`, `setLocale` and `translations.d.ts` read it), `src/lib/i18n/catalogs/<locale>.json` for the other 16 languages, and `src/lib/i18n/catalog.generated.ts` (the locales, their catalogs' asset URLs, every key's parameters). None is committed: `scripts/nsh` regenerates them before every command when a catalog is newer (9 ms when nothing changed, 0.4 s when something did), so the port's text cannot drift from React by hand. The first command in a checkout needs `bun`.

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

The tables cover what the React app formats: decimal, percent, USD and compact numbers, units (byte to gigabyte, millisecond to week; short and narrow), relative times, lists, plurals, and the date shapes in `DATE_SHAPES` in `tools/i18n/intl.mjs`. Anything else throws a `RangeError` that names the list to extend. A new date shape, unit or currency goes into that list, then:

```sh
bun tools/i18n/intl.mjs               # rewrite the tables; needs `bun install` at the repository root for Electron
bun tools/i18n/intl.mjs --check       # exit 1 when the tables differ from what Electron writes now
```

Time zones: the local one, `UTC` and offsets (`+08:00`) always; a named zone (scheduled tasks pick one) goes through NSH's `Intl`, which knows only the zones `nsh.json` `timeZones` lists. `Intl.Collator` (numeric table sorting), `Segmenter` and non-Gregorian calendars (the easter eggs' Chinese, Hebrew and Islamic dates) are not ported.

### The differential run

```sh
bun tools/i18n/differential.mjs       # 17204 cases through the React code under Electron and the ports under nsh test
```

It bundles `tools/i18n/differential/react-runner.ts`, which calls the React app's own `formatMoney`, `formatCompactNumber`, `formatTimeForPreference`, `formatDateTimeForPreference`, `formatRetryCountdown`, `applyPlural`, `formatMessage` and the exact `Intl` calls its components make, for all 17 locales, under Electron's Node; then `nsh test` runs the same cases through the ports and fails on any difference. 200 of the cases are committed (`tests/i18n/differential.fixture.json`) and run with every `nsh test`; the full sweep is written beside them, not committed. Local times compare only on a machine in the zone the fixture was written in (the test skips them elsewhere).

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
