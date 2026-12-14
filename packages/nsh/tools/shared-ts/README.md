# tools/shared-ts: packages/ui modules in QuickJS

Proves that a packages/ui module gives in NSH's QuickJS what it gives in Bun, so NSH imports it instead of keeping a copy (`DOCUMENTATION.md`, *Shared modules from packages/ui*).

```sh
bun tools/shared-ts/sweep.ts --modules tools/shared-ts/candidates.tsv            # from packages/nsh
bun tools/shared-ts/sweep.ts --modules tools/shared-ts/candidates.tsv --write-registry
bun tools/shared-ts/check-imports.ts                                             # scripts/nsh runs it before check and test
bun tools/shared-ts/record.ts <test file> <out.json>                             # what the sweep runs per file
bun tools/shared-ts/record.ts <module> <out.json> --graph
```

`sweep.ts` takes `--out <dir>` (default `~/.openchamber-nsh/shared-ts`), `--jobs <n>` (default 3) and `--install <module>`: a module every generated QuickJS test imports before the packages/ui file, for the host adapters (`src/host/install.ts`), which also lets `new Intl.DateTimeFormat`, `NumberFormat`, `RelativeTimeFormat`, `ListFormat`, `PluralRules` and `structuredClone` through the graph scan. The generated test app takes the root app's `dependencies` from `nsh.json` (the real `openchamber-native`, its path resolved), because the host adapters reach it since the window repair (`Routes`, `Data`); there is no stub. As `scripts/nsh` does for the app, the sweep then runs `scripts/nsh-patches.sh` and gives the generated app that package's `.cargo/config.toml` (the patched NSH crates, Rune's `parley_engine`, the patched opencode-kit, all by absolute path) and `nsh-rust.lock` as its `.nsh/rust/Cargo.lock`; the app lives outside the package, so Cargo would not find them otherwise. With `--install` and that dependency, the sweep first runs a native control: a QuickJS test that imports the install and the real `Routes` and `Data`, checks their functions and calls `Routes.connectedBase()`. The first run builds the native module with Cargo (give it private `CARGO_TARGET_DIR` and `CARGO_BUILD_BUILD_DIR`); `--native-timeout <s>` (default 2700) bounds it. If the control fails, the sweep writes only that to `report.md`, keeps `native-control.log`, takes no verdicts, writes no registry and exits 3. The list is a TSV: a path under packages/ui/src, then the test files that cover it, `;`-separated, or `none linked`.

No Cargo and no window: the sweep runs Bun, `nsh test` of a TSX app without Rust, and TypeScript from the repository's `node_modules`. It needs `.nsh/tsconfig.json`, which the first `./scripts/nsh check` writes. On the M5 with `--jobs 4` the whole list (2597 modules, 910 test and case files that run in QuickJS) took 270–280 s in Bun, 38 s in QuickJS and 8 s of type checks. Queue it through the machine's heavy-run helper like any test run.

## What a run does

1. **Graph.** `record.ts --graph` bundles each candidate with Bun, `@/` resolved as NSH resolves it, and lists its runtime graph: the packages and Node modules it imports, and the files that call what QuickJS answers differently (`Intl`, `localeCompare`, `toLocale*String`, `structuredClone`). A package `nsh.json` aliases to an NSH host module (`zustand`, `react`) runs as packages/ui's own copy under Bun and as the host module under QuickJS; a package `packages.json` lists is bundled on both sides. A module whose graph has any other package, a divergent call, or a call of a React hook the module `react` is aliased to refuses (read from that module's `needsLifecycle` stand-ins; the hooks layer in `src/state/hooks` refuses none, and hooks run there under `useHook`) is reclassified, whatever its tests say: a test can match on its inputs while other inputs differ, and a module's tests may cover its helpers but not the hook it also exports.
2. **Bun.** `record.ts` bundles each test file with `bun:test` pointed at `runner.ts` and runs it, one process per file as packages/ui's own runner does. The runner records every value handed to `expect`, every thrown error and settled promise, in one text form (`serialize`). Each file runs twice; a value that differs between the two runs (a timing) matches anything. `Math.random` and `crypto.randomUUID` draw from a generator seeded per case, so ids come out equal in both runtimes.
3. **QuickJS.** The sweep writes an NSH app into `~/.openchamber-nsh/shared-ts/app` with the package's `nsh.json` aliases and `bun:test` pointed at the runner, one test file per tested file that imports it, runs the same cases and compares the records with Bun's. `nsh test` runs once per file, one at a time (runs side by side in the same app share its build output, and one once ran another's bundle), with a 60 s limit: a file that throws while it loads after the host adapters' install never finishes in NSH's runner, and alone it hangs only itself. `nsh test` there exits 1 on any difference.
4. **Types.** One TypeScript run with NSH's globals and no DOM library, over the sources of every module that ran the same, finds the files that use at run time what only a browser has: a name the file's JavaScript still holds once types are stripped (`window`, `document`, `localStorage`), a DOM property on an element (TS2812), `globalThis[...]` (TS7017), a type used as a value (`instanceof Element`), or an export an NSH host module does not have (TS2305). A module is reclassified when such a file is in its runtime graph; the host modules `nsh.json` aliases stand in for their packages/ui files (below). With `--install`, the install file and packages/ui's app-global declarations (`types/desktop.d.ts`, `types/runtime-surface.d.ts`) join the run, so `window` and the rest are the window layer's declared surface; a property read off `window`, `globalThis`, `document`, `location`, `navigator`, `self` or `history` that the layer does not declare (TS2339, TS2551, TS7017) blocks the module, and `controls/host-property.ts` (`window.AudioContext`, `window.noSuchMethod`) must be caught or the sweep stops without verdicts.
5. **Verdicts.** `report.md` and `report.json` beside the app: per module passed, failed with the first differing case and both values, or reclassified with the reason. `--write-registry` merges this run's verdicts into `../../shared-modules.json`: a module that passed is added or updated, a module of this run that did not pass is removed, and every other entry stays. `tools/shared-ts/admit.ts <report.json> <module>...` admits named passed modules from a report without touching the rest.

The tests are packages/ui's own (the files `candidates.tsv` links to a module that also load it). A module without one, or whose tests render React or import packages, gets `cases/<module path>.cases.js` (`lib/foo.ts` → `cases/lib/foo.cases.js`): inputs read off the source, in `bun:test` form, mostly `expect(value)` with no matcher, which records the output; Bun's output is the reference.

## Files

| File | What it holds |
|---|---|
| `runner.ts` | `describe`/`test`/hooks/`each`, running the cases, `compareRecords`; re-exports the rest of `bun:test` |
| `expect.ts` | `expect` and its matchers |
| `equality.ts` | Jest's equality, `toMatchObject`'s subset match and the asymmetric matchers |
| `mocks.ts` | `mock`, `spyOn`, `jest`/`vi` |
| `serialize.ts` | The text form of a value and the recording of the current case |
| `kinds.ts` | What a value is (string, number, function, object, mock) without `typeof`, and property reads of a value of any kind |
| `determinism.ts` | The seeded `Math.random` and `crypto.randomUUID` |
| `errors.ts` | `Unsupported` and `AssertionError` |
| `bun-test.ts` | What `bun:test` resolves to in both runtimes |
| `record.ts` | The Bun side of one file |
| `sweep.ts` | The run above |
| `check-imports.ts` | NSH imports packages/ui only through `@/` and only modules `shared-modules.json` lists: one the sweep proved (`modules`) or one taken knowingly with its reason (`known`); `App.tsx` and `src/` reach no `hot` module unless `hot-allowances.json` lists the reach with its chain, reason and proof (DOCUMENTATION.md, *Shared modules*). Its own tests: `bun test ./tools/shared-ts/check-imports.rules.ts` |
| `candidates.tsv` | The candidates and their linked tests: the port ledger's classes a, b and c at `d1726db391`, less the wave-3 units' modules, plus the modules NSH had copied |
| `packages.json` | The packages a shared graph may hold, each plain JavaScript without a DOM, with why |
| `excluded-cases.json` | Cases QuickJS cannot run as written, each with why and the module it blames, or `null` when the difference is the test's environment or the engine's own text |
| `cases/` | Cases written from the source, JavaScript |

## Why the runner is our own and not `nsh/test`

`nsh/test`'s `expect` has no `toStrictEqual`, `toHaveProperty`, `toBeInstanceOf`, mocks or asymmetric matchers, which packages/ui's tests use, and Bun's runner cannot record what a test saw. One runner in both runtimes makes the tests run under the same semantics, so the only difference left is the engine, and the recorded values compare exactly, also where a test asserts loosely (`toBeTruthy`, `toContain`).

## Why the cases are JavaScript

A case hands a module partial inputs (a session with only the fields the function reads, a stand-in for a DOM element or a CodeMirror state) and records what comes back; the reference is what Bun computes, not a type. Written in TypeScript, each such input needs a cast to the full type, about 700 of them in 266 files, which say nothing a reader needs. Without types the files hold only the inputs and the calls.

## Why the app is written outside the package

`nsh test` collects test files in nested directories with their own `nsh.json` too, so an app under `packages/nsh` would run with every `nsh test` of the package, and its files would need `bun:test` resolved there.

## Why only the runtime graph's types count

`nsh check` reads packages/ui through its declarations (`packages/ui/.tsbuild`), so a type the app takes from a DOM-typed file costs nothing at run time; what matters is code that runs and needs a browser. A check of the whole type graph blocked `lib/api/types.ts` for `import type { DesktopSettings }` from the settings registry, 54 modules behind it, though no line of the registry runs. Only an error in a file the module executes, and of a kind that runs (above), reclassifies it. One program serves all modules: `@types/react`'s global stubs (`interface HTMLElement {}`) can hide a DOM name used as a type there, which is a type and runs nothing, while a DOM name used as a value still fails.

## Why some packages count as shared

`zod` alone kept 1496 modules out, `@openchamber/sdk` 898, with `fuse.js`, `unified` and `remark-parse` close behind. They are plain JavaScript that NSH's bundler resolves from `node_modules` like any import, so the sweep proves them with the modules that use them instead of reclassifying every module they reach. A package enters `packages.json` only without a DOM in its sources; React, `react-dom`, Base UI, Capacitor, `sonner` and the CodeMirror view stay out, and so does `@opencode/client`: it assigns to a function's `call`, which NSH's frozen built-in prototypes refuse, so it throws as it loads.

## Why `Intl` and `localeCompare` reclassify a module that passed

QuickJS's `localeCompare` compares code points (`"a".localeCompare("B")` is 1, Bun's ICU says -1) and ignores `numeric`; NSH's `Intl` has no PluralRules, Collator or Segmenter, `Intl.DateTimeFormat()` without `new` throws, and some locales format as English. A module calling them diverges on inputs its tests do not try. It stays with class b until NSH's own formatters (`src/lib/i18n/intl`) back it: with `--install` and the host adapters' install, the five constructors and `Intl.Collator` (on the platform collator, `src/host/collator.ts`) called with `new` are let through and the module is proven like any other; `localeCompare` is let through only once `patches/nsh/series` holds `nsh-js-locale-compare-hook.patch` and `ext/openchamber-native` turns on `locale-compare-hook` by default, which put the platform collator behind it; `toLocale*String`, `Segmenter` and calls without `new` stay out, since NSH's hardened bundles freeze the prototypes they live on or the host has no replacement.

## Why some linked tests are left out

A linked test is left out of a module's row in `candidates.tsv` when QuickJS cannot load or run it for a reason in the test itself, and the module's other linked tests run.

- `components/session/sidebar/sessions/sessionNodeItemUtils.test.ts` and `sync/session-ui-store.test.js` (unlinked from `lib/sessionPins` and `stores/useSessionDisplayStore`): each file sets `opencodeClient.getFilesystemHomeInfo` to a fixed home at its end and then awaits `ensureChatsRootDirectory()`. Where `window` exists, `stores/useDirectoryStore` already asked for the chats root while the file's imports loaded, and `lib/chatDirectories` caches that request, so the file awaits the runtime's answer instead of its own home. Bun has no `window` and never asks. No answer from the host can match: with no server the request fails and the file throws while it loads, and with a home the cases that hold paths under the fixed home record other values.
- `sync/session-pins.test.ts` (unlinked from `lib/sessionPins`): it replaces an export of `./session-archive-batch` with `spyOn` on the module's namespace object. Bun allows that; in NSH's bundle the export is not configurable, so the case fails with `TypeError: property is not configurable` before it reaches the module.

## The runner's edges

- A runtime whose `crypto` is frozen keeps its own `randomUUID`; cases that call it record different ids in the two Bun runs and show up as unstable.
- A failing `afterAll` hook does not change the cases that already finished.
- `compareRecords` holds each case that passed under Bun to the case of the same name in this runtime. A mismatch is a case that failed here, is missing, or recorded another value; it carries the first differing value from both sides.

## How `record.ts` finds a graph

Bun resolves its own `bun:test` and Node's modules before a plugin sees the import, so `record.ts` finds both in the file's text. It scans packages/ui files for the divergent APIs after transpiling them to JavaScript, so a type such as `Intl.DateTimeFormatOptions` does not count as a call; `structuredClone`, which NSH lacks, counts with them. `localeCompare` runs on the platform collator only when `patches/nsh/series` holds the nsh-js hook patch and the `openchamber-native` ext turns on its `locale-compare-hook` feature by default (`patches/nsh-js-locale-compare-hook.md`); until both, QuickJS compares code units, so `record.ts` reads both files and counts `localeCompare` as divergent while either is missing.

## Why some cases record less than the module does

A case covers what both runtimes can run the same way. Where a module reads a browser, a server or a timer, the case leaves that path out, or gives it a stand-in, and the reason is here.

- `components/chat/composer/state/composerText`: `useComposerTextValue` passes no `getServerSnapshot` to `useSyncExternalStore`, which `renderToString` requires, and `useComposerTextEffect` works only in an effect. The store is covered, the hooks are not.
- `components/chat/composer/state/promptHistorySearchRoute`: the module walks `target.parentElement` from an `Element`. Neither runtime has an `Element` global here, so each case installs a stand-in class and removes it afterwards; the route itself runs unchanged.
- `components/chat/hooks/useChatTurnNavigation`: a server render runs no effects, so the hash listener is not covered. Every path that writes the hash (a jump with `updateHash`, a turn offset that lands on a turn or past the end) calls `window.history.replaceState`; Bun has no window and returns early, NSH's host window has a history, so the hash would differ. The cases take only the paths that leave the hash alone.
- `components/views/files/previews/tableCells`: `Intl.Collator` as packages/ui constructs it (tableCells: numeric and base, TableArtifact: numeric) and the default one, over names in many scripts. Under NSH it is `src/host/collator.ts` on the platform collator; the reference is Bun's ICU. Mixed scripts take an explicit locale, because the default one may differ between the runtimes and reorders scripts (uk puts Cyrillic first). Full-width and ligature forms appear only under base sensitivity: Core Foundation counts them equal at variant, a documented difference.
- `components/views/files/view/fileViewPaths`: `String.prototype.localeCompare` as packages/ui calls it, `a.localeCompare(b)` and `a.localeCompare(b, undefined, { sensitivity: "base" })`, which must agree with Bun's ICU. Under NSH the method is the runtime's hooked one on `openchamber-native`'s platform collator (above); without the hook QuickJS compares code units and these cases differ. Mixed scripts take an explicit locale for the same reason as in tableCells.
- `hooks/useDebouncedValue`: the debounce runs in an effect through `window.setTimeout`, which `renderToString` never runs; only the first render's value is recorded.
- `hooks/usePermissionModesLock`: the refresh runs in an effect and needs a live server, so the cases seed the store's known locks and record the first render. A seeded lock is read through the store during render: Bun's `renderToString` reads the server snapshot (no locks), NSH's `react-dom/server` shim reads the live store.
- `lib/closeTabTarget`: the module listens on `window`. NSH's host layer is the window (`globalThis`); Bun has none here, so a bare event target stands in only when there is no window. Which zone the user used last comes from `pointerdown` and focus events on DOM nodes, which neither runtime has here; the cases register targets without an area, so recency is the order of registration.
- `lib/device`: every export reads the window itself (`innerWidth`, `matchMedia`, `navigator`, `document`, in the functions and in the hooks' state initializers). Bun has no window here and NSH's host layer has one sized to its window, so any call records a different device on each side. Only the export list is shared.
- `lib/dictation/composerRecording`: what a hook returns after a publish needs a client render. Bun's `renderToString` reads the store's server snapshot (the initial state); NSH's `react-dom/server` shim reads the live one.
- `lib/guests/mentions`: `searchGuestMentions` and `resolveGuestMention` go through `runtimeFetch` to the OpenChamber server; with no server their answer depends on how each runtime fails a relative fetch, so only `guestsOfferMentions` is covered.
- `lib/guests/run-command`: a guest without a registered resolver waits `GUEST_REQUEST_TIMEOUT_MS` (20 s) on a timer, so only the registered-resolver paths run.
- `lib/magicPrompts`: the React test parses each request URL without a base. packages/ui's runtime switch makes them absolute; NSH sends same-origin paths, which the host fetch carries over the Routes bridge. The cases parse against a base, so both record the same path, query and headers.
- `lib/platform`: `nsh test`'s headless runtime is iOS, where the window layer installs Capacitor. The desktop-browser case repeats `tests/support/desktop-browser.ts` by hand, because Bun cannot load the host install: no Capacitor, the desktop surface. In Bun both steps change nothing.
- `lib/runtime-auth-expiry`: a 401 on a classifiable path starts a probe through `runtimeFetch`, and `installAuthSessionFocusWatch` needs `document`; the cases cover only the paths that return before both.
- `lib/runtimeSurface`: `resolveHostedSurface`, `isMobileSurfaceRuntime` and `watchHostedSurfaceViewport` read `window.__OPENCHAMBER_SURFACE__`, `location.search`, `screen`, `matchMedia` and `navigator` themselves. Bun has no window and always answers "desktop" through the early return; NSH's host window answers from the host's idiom and size, which on a phone host is "mobile". Neither is the module's logic, so only the constant is recorded.
- `lib/unconfirmedSends`: neither runtime has `navigator.locks` here, so the module keeps its records in session storage and recovers without page locks. Ids and page ids hold `Date.now` and random parts, so stored records are recorded without them, and server calls are sorted, because records come back in the storage's key order.
- `stores/contextStore`: `Map` fields are recorded as entry arrays, and `hasHydrated` is left out because it depends on whether the host defines `window`. Edit-mode calls pass an explicit default, so the agent registry's defaults do not enter the record.
- `stores/useRoutingStore`: requests are parsed against a base, as in `lib/magicPrompts`, so packages/ui's absolute URLs and NSH's same-origin paths record the same path.
- `cases/components/chat/chatColumnSession.cases.js`: the main column's live session and expanded flag come from persisted stores, so the cases record only their shape. A column's own values are recorded whole.
- `cases/components/chat/composer/input/recordLinkedReferences.cases.js`: linking an issue stamps it with `Date.now()` and sends a session update through `sync/session-actions` without awaiting it. The cases cover only paths that send nothing.
- `cases/components/chat/composer/input/saveAttachmentsHeldForSend.cases.js`: saving a held file uploads it through the runtime's file routes and replaces it with a prepared reference. The cases keep the composer empty to record the outcome decisions without uploading a file.
- `cases/components/chat/composer/state/usePendingComposerText.cases.js`: the hook acts in an effect, which `renderToString` skips. After an input-store write, Bun reads the server snapshot and NSH reads live state. The cases record that rendering consumes no pending text and calls no callbacks.
- `cases/components/chat/sharePages/received/takeShareLink.cases.js`: the cases parse request URLs against a base so packages/ui's absolute URLs and NSH's same-origin paths record the same path and query.
- `cases/components/session/sidebar/sessions/collapsedActivityState.cases.js`: `useCollapsedSessionActivityState` reads seven sync stores through hooks. Rendered with `renderToString`, Bun reads each store's initial state (the server snapshot) and NSH reads live state, so the stores stay untouched and the cases record the hook with no activity; the collectors and `getSessionNodesActivityState` are recorded whole.
- `cases/hooks/useHeldQueuedSendRestore.cases.js`: restoration runs in an effect, which `renderToString` skips. If a send is held before rendering, Bun reads the server snapshot and NSH reads live state. `cases/stores/useHeldQueuedSendStore.cases.js` covers holding and taking a send.
- `cases/hooks/useSendWhenSpaceReady.cases.js`: settling the pending send runs in an effect through `lib/spaces/space-send`. `renderToString` skips effects, so the cases record what the reader sees right after rendering and that nothing settles during the render.
- `cases/lib/cycleThinkingVariant.cases.js`: a model with variants needs a provider catalog in the config store. Writes to that store persist and notify runtime subscribers, so the cases record only the empty-catalog path.
- `cases/lib/relay/tunnel-client.cases.js`: QuickJS uses the compression streams from `src/host/compression.ts`, while Bun supplies its own. Compressed bytes can differ, so the cases record round-trip output and use the fixed zlib level 6 vectors only for decoding. They record error classes because each runtime supplies its own messages. The mixed-chunk fixture copies the encoded text so its buffer starts at the first byte of the text.
- `cases/lib/spaces/useComposerFollowsSpace.cases.js`: following a model runs in an effect, which `renderToString` skips. A held offer also needs a spaces-store write, after which Bun reads the server snapshot and NSH reads live state. `cases/lib/spaces/space-model-offer.cases.js` covers the offer itself.
- `cases/stores/messageQueueAttachments.cases.js`: the cases record each `File` by name, type and size. Bun gives a file built from a string the type `text/plain;charset=utf-8`, while browsers and NSH keep `text/plain`, so the record drops the charset suffix.
- `cases/stores/useSessionDisplayStore.cases.js`: the default `detailedZoneRows` follows the settings surface, which is mobile in NSH's headless runner, so the cases set every field they read; section owners are the runtime key, so the cases switch both runtimes to the same endpoint first; `useSidebarRowDisplay` renders against the store as created, for the server-snapshot reason above.
- `cases/sync/use-session-permission-mode.cases.js`: live subscriptions start only when a client mounts the hook. `renderToString` takes one snapshot, so the cases record that snapshot and the missing-provider error. A server render never subscribes, so the provider's child stores are an empty object.
