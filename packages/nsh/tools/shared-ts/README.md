# tools/shared-ts: packages/ui modules in QuickJS

Proves that a packages/ui module gives in NSH's QuickJS what it gives in Bun, so NSH imports it instead of keeping a copy (`DOCUMENTATION.md`, *Shared modules from packages/ui*).

```sh
bun tools/shared-ts/sweep.ts --modules tools/shared-ts/candidates.tsv            # from packages/nsh
bun tools/shared-ts/sweep.ts --modules tools/shared-ts/candidates.tsv --write-registry
bun tools/shared-ts/check-imports.ts                                             # scripts/nsh runs it before check and test
bun tools/shared-ts/record.ts <test file> <out.json>                             # what the sweep runs per file
bun tools/shared-ts/record.ts <module> <out.json> --graph
```

`sweep.ts` takes `--out <dir>` (default `~/.openchamber-nsh/shared-ts`) and `--jobs <n>` (default 3). The list is a TSV: a path under packages/ui/src, then the test files that cover it, `;`-separated, or `none linked`.

No Cargo and no window: the sweep runs Bun, `nsh test` of a TSX app without Rust, and TypeScript from the repository's `node_modules`. It needs `.nsh/tsconfig.json`, which the first `./scripts/nsh check` writes. On the M5 with `--jobs 4` the whole list (517 modules, 507 test and case files that run) took 56–72 s in Bun, 2 s in QuickJS and 22 s of type checks. Queue it through the machine's heavy-run helper like any test run.

## What a run does

1. **Graph.** `record.ts --graph` bundles each candidate with Bun, `@/` resolved as NSH resolves it, and lists its runtime graph: the packages and Node modules it imports, and the files that call what QuickJS answers differently (`Intl`, `localeCompare`, `toLocale*String`, `structuredClone`). A module whose graph has either is reclassified to class b, whatever its tests say: a test can match on its inputs while other inputs differ.
2. **Bun.** `record.ts` bundles each test file with `bun:test` pointed at `runner.ts` and runs it, one process per file as packages/ui's own runner does. The runner records every value handed to `expect`, every thrown error and settled promise, in one text form (`serialize`). Each file runs twice; a value that differs between the two runs (a timing) matches anything. `Math.random` and `crypto.randomUUID` draw from a generator seeded per case, so ids come out equal in both runtimes.
3. **QuickJS.** The sweep writes an NSH app into `~/.openchamber-nsh/shared-ts/app` with `bun:test` and `@` aliased in its `nsh.json`, one test file per tested file that imports it, runs the same cases and compares the records with Bun's. `nsh test` there exits 1 on any difference.
4. **Types.** NSH type checks with its own globals and no DOM library, so a module whose type graph names `window`, `HTMLElement` or `Storage` fails `nsh check` however it runs. One TypeScript run over every module that ran the same finds which packages/ui files fail and names, per module, the first one its imports reach; each module that run leaves clean is then checked alone (below).
5. **Verdicts.** `report.md` and `report.json` beside the app: per module passed, failed with the first differing case and both values, or reclassified with the reason. `--write-registry` writes the passed modules into `../../shared-modules.json`.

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
| `check-imports.ts` | NSH imports packages/ui only through `@/` and only modules `shared-modules.json` lists: one the sweep proved (`modules`) or one taken knowingly with its reason (`known`) |
| `candidates.tsv` | The candidates and their linked tests: the port ledger's class a at `d1726db391`, less the wave-3 units' modules, plus the modules NSH had copied |
| `excluded-cases.json` | Cases QuickJS cannot run as written, each with why and the module it blames, or `null` when the difference is the test's environment or the engine's own text |
| `cases/` | Cases written from the source, JavaScript |

## Why the runner is our own and not `nsh/test`

`nsh/test`'s `expect` has no `toStrictEqual`, `toHaveProperty`, `toBeInstanceOf`, mocks or asymmetric matchers, which packages/ui's tests use, and Bun's runner cannot record what a test saw. One runner in both runtimes makes the tests run under the same semantics, so the only difference left is the engine, and the recorded values compare exactly, also where a test asserts loosely (`toBeTruthy`, `toContain`).

## Why the cases are JavaScript

A case hands a module partial inputs (a session with only the fields the function reads, a stand-in for a DOM element or a CodeMirror state) and records what comes back; the reference is what Bun computes, not a type. Written in TypeScript, each such input needs a cast to the full type, about 700 of them in 266 files, which say nothing a reader needs. Without types the files hold only the inputs and the calls.

## Why the app is written outside the package

`nsh test` collects test files in nested directories with their own `nsh.json` too, so an app under `packages/nsh` would run with every `nsh test` of the package, and its files would need `bun:test` resolved there.

## Why each module's types are checked alone

In one program, a module whose graph reaches React's types brings `@types/react`'s global stubs (`interface HTMLElement {}`), and those satisfy every other module's DOM names: `transcriptWindow.ts` checked clean beside 350 others and fails alone. The shared run only names the blocking files; the verdict is each module's own program.

## Why `Intl` and `localeCompare` reclassify a module that passed

QuickJS's `localeCompare` compares code points (`"a".localeCompare("B")` is 1, Bun's ICU says -1) and ignores `numeric`; NSH's `Intl` has no PluralRules, Collator or Segmenter, `Intl.DateTimeFormat()` without `new` throws, and some locales format as English. A module calling them diverges on inputs its tests do not try. It stays with class b until NSH's own formatters (`src/lib/i18n/intl`) back it.

## The runner's edges

- A runtime whose `crypto` is frozen keeps its own `randomUUID`; cases that call it record different ids in the two Bun runs and show up as unstable.
- A failing `afterAll` hook does not change the cases that already finished.
- `compareRecords` holds each case that passed under Bun to the case of the same name in this runtime. A mismatch is a case that failed here, is missing, or recorded another value; it carries the first differing value from both sides.

## How `record.ts` finds a graph

Bun resolves its own `bun:test` and Node's modules before a plugin sees the import, so `record.ts` finds both in the file's text. It scans packages/ui files for the divergent APIs after transpiling them to JavaScript, so a type such as `Intl.DateTimeFormatOptions` does not count as a call; `structuredClone`, which NSH lacks, counts with them.
