---
name: performance-engineering
description: "Measure performance, investigate slow startup, lag, freezes, CPU, memory or network use, or change repeated work in render, scroll, sync, polling, selectors, caches and indexes. Includes iOS motion, keyboard and focus."
---

# Performance Engineering

**Core principle:** Make expensive work structurally unnecessary. A fast inner function still freezes the app when called millions of times on the main thread.

See [sync rules](../openchamber-change-discipline/references/sync-state-invariants.md) when an optimization changes state authority, reconciliation, optimistic data, event ordering, cache lifecycle, or destructive cleanup. This skill owns measured cost; [sync rules](../openchamber-change-discipline/references/sync-state-invariants.md) owns state correctness.

For correctness work on a hot path, apply the relevant cost and stability constraints. Use the measurement workflow and performance verification for optimizations, performance claims and changes to how work scales. Keep behavior proof under `openchamber-change-discipline`.

## Performance targets

Identify the interaction, reported and worst-known scale, budget (time, CPU, memory or operation count), where work runs and which state semantics must hold.

Once the mechanism is understood (cost that grows with history, a missing window, unbounded memory), fix it so the cost stops depending on scale rather than sizing the fix to one report. Choose test scales from what the code keys on (multiples of the cold-open window), because the reporter's hardware is not yours and the same count is heavy on one machine and nothing on another. Ask a reporter only for what would change the fix.

## Workflow

A claim that something got faster or slower needs the same representative scenario measured on both versions. A fixed budget needs only the current build. A gain can still fall short of the target. Check correctness separately. For a code review, use the relevant constraints below and identify what evidence is missing.

### Validate and reproduce

[Measurement validity and attribution](references/measurement.md) covers probe checks and tracing. Compare the exact interaction on equivalent builds. Check throttling, probe liveness, workload, hardware and where the user’s wait ends.

### Cost at scale

For repeated work estimate cost at production scale (e.g. consumers × events × projects × sessions × candidate paths). Include frequency, main-thread work and repeated derivation by independent consumers.

Treat hidden fanout as real work. Equality checks may prevent renders while selectors, aggregation, sorting, and allocation still execute.

### Sources, derived state and lifetimes

Cache correctness depends on authority, frequency, freshness, scope and invalidation. For destructive consumers distinguish complete, partial, failed and empty reads per scope ([sync rules](../openchamber-change-discipline/references/sync-state-invariants.md), *Failure Is Not Empty*).

### Ways to reduce work

Start with the multiplier the trace exposes. These options run from eliminating work to making unavoidable work cheaper. A measured bottleneck can justify going straight to the relevant technique.

1. **Skip:** gate disabled paths and return on no-op updates.
2. **Narrow:** subscribe to the exact entity/field that can affect the result.
3. **Share:** compute identical derived data once for all consumers.
4. **Index:** represent the lookup direction the UI actually needs.
5. **Increment:** update only affected buckets/entities and preserve other references.
6. **Cache:** reuse pure results with explicit keys, invalidation, and memory bounds.
7. **Schedule:** defer, chunk, or move genuinely unavoidable CPU work off the interaction path.
8. **Micro-optimize:** tune regexes, loops or allocations when they account for the cost.

A worker moves cost and a global store extends retention. Prefer the smallest owner that can remove the repeated work.

### Timing dependencies

An optimization that changes timing can expose latent races. Exercise flows that depend on the changed order. Examples include first visit with empty storage, cold start before the backend is ready,
restore and revert, and session open, each with a frame trace or in the app.

Resolve session ownership once into project buckets instead of filtering all sessions for every project.
Prefer indexes keyed by stable IDs. Keep high-frequency runtime state out of metadata indexes unless it changes membership.

## React And Store Hot Paths

- Subscribe to leaf values, not broad collections.
- Preserve references for unaffected entities and buckets.
- Keep streaming state out of broadly consumed stores.
- Never rely on `React.memo`, `useMemo`, or Zustand equality to prevent selector execution upstream.
- Treat every custom memo/equality comparator as a correctness boundary. Track the identity or semantic version of each value the gated render reads.
- Do not compare a proxy, aggregate, fallback, or differently resolved identity when the gated render path uses another source. Stable entity IDs do not imply stable rendered content; changes to comparator-gated semantics under the same ID must invalidate affected consumers, while semantically equivalent replacements may remain stable.
- Prefer leaf subscriptions for isolated high-frequency state over threading broad state through custom comparators. Keep comparator work bounded so render fanout is not merely replaced by recursive comparison fanout.
- Do not sort structural lists from token/delta-frequency fields.
- Coalesce repeated same-entity events and skip no-op reducer updates.
- Pause display work on hidden or disabled views. Keep required background state updates with their owner.
- Preserve scroll position synchronously with `useLayoutEffect`; do not wait visible frames before compensation.
- Distinguish viewport resize from content growth and avoid fighting browser scroll anchoring.
- Avoid textarea auto-size shrink/expand cycles when content only grows.
- Freeze structural ordering during high-frequency updates and reorder at an explicit lifecycle edge.
- Compiler coverage alone is a poor predictor of cost. The compiler skips much of the chat and sidebar hot path (`try`/`finally`, refs read during render), and measured with `--render-probe` under 4× CPU throttle the render bodies of all skipped hot-path components came to about 1% of streaming main-thread time; reconcile, commit and native layout/style/paint carry the rest. Use a measured change in render cost to judge a rewrite.

## Virtualization Contracts

Virtualization changes layout, mounting, measurement, focus, and scroll semantics. It is not behaviorally equivalent merely because steady-state visible rows look the same.

A virtualized list needs to preserve:

- the actual scrolling element and whether it directly contains the virtualizer or is an ancestor;
- how total virtual height and the final item remain reachable from that scroller;
- estimated versus measured sizes, including expanded, nested, and dynamically resized items;
- initialization, remount, and activation-threshold behavior;
- interactions that depend on mounted DOM, including incremental reveal, focus, selection, drag-and-drop, menus, and accessibility traversal.

For `@tanstack/react-virtual` lists, apply the rules below. The chat transcript uses `components/chat/engine/transcriptList.ts` (`components/chat/lib/scroll/DOCUMENTATION.md`). Known traps: a virtualizer enabled before its scroll element exists caches offset 0 and scrolls the scroller to the top on attach, so enable it only once the element is known; row margins collapse in plain flow but not across virtual wrappers, so spacing doubles when virtualization kicks in; `getVirtualItems()[0]` is the overscan boundary, not the first visible row; a scroller hosting a virtualizer sets `overflow-anchor: none`. Upstream `@tanstack/virtual-core` clamps the render range to real scroll bounds inside a shared scroller, and `bun-patches/@tanstack+virtual-core+*.patch` gives a full measurement rebuild a fresh array so `measurementsCache` read before the rows changed keeps its numbers (the sidebar's header motion reads it): carry the patch over and check the clamp when bumping the dependency.

When activation is threshold-based, test threshold minus one, threshold, and threshold plus one. Also test applicable collapsed/expanded, hidden/visible, filtered/unfiltered, and short/long transitions. If the current DOM or scroll topology cannot expose the virtual tail reliably, correct that topology or retain normal rendering rather than virtualizing solely by item count.

## Caching Rules

For a cache that removes repeated work, establish:

- exact key and source identity;
- invalidation events;
- stale-result behavior;
- memory count and byte bounds where values can grow;
- runtime/project/user isolation where identities can collide;
- the work saved toward the overall budget.

Keep the cache with the narrowest owner and lifetime that can invalidate it correctly. Use the real path to decide whether the savings justify retention.

A cache inside an `O(consumers × entities × candidates)` loop is a mitigation, not automatically a complete fix.

## Known Costs In This Codebase

- **Panel toggles, list rows and width animations:** for render cascades, retained DOM and chat reflow see `references/ui-interaction-costs.md`: how to measure it at scale, find who renders, stop the cascade, window rows, and which changes measured as no gain.
- **On-demand surfaces load through `useOnDemandComponent`** (`hooks/useOnDemandComponent.ts`): import first, then render. A `React.lazy` component behind `Suspense` holds its real content at least 300 ms after the fallback shows (React's fallback throttle), whatever the CPU.
- **A whole-UI freeze with a fast server and no event-loop lag can indicate browser connection-pool starvation.** Server timing starts when Express receives a request; the browser's queue is invisible there. Background fan-out goes through the `lib/background-network.ts` gate (a cap, not `priority: 'low'`, which changes nothing), and slow third-party reads get a cap and a timeout.
- **Prefer existing signals for refresh.** Idle polling costs relay traffic. Where a signal covers the change, refresh from events the client already gets (agent tool calls, git status, own operations), only for what is visible, batched (the Files tree re-lists at most once per 2 s per surface and never auto-re-lists a folder whose last listing had over 1000 entries).
- **A repeated read asks for what it needs.** Before a timer reads a list, check the OpenCode route for a filter. `parentID` returns child sessions without paging through the directory's full session list. To measure what the installed app sends, or trace which code keeps waking an OpenCode location, see `references/loopback-traffic.md`.
- **An inherited custom property on a transcript ancestor restyles the whole transcript.** Write `--scroll-shadow-*`, `--chat-composer-*`, and `--oc-titlebar-controls-width` on the elements that read them (`composer/state/composerInsetReaders.ts`) or register them with `@property` and `inherits: false`.
- **Hidden-state flips beside the transcript cost a frame when an accessibility client is on.** Changing `aria-hidden` or `inert` on the sidebar column re-serializes the transcript. Flip them on a small subtree inside it (`Sidebar.tsx` hides only its content, with `inert`). Measure with `--force-accessibility` (`scripts/perf/DOCUMENTATION.md`, "When An Accessibility Client Is On").
- **Focus and inherited flips on a large subtree restyle all of it.** Tailwind's group variants compile to `:is(:where(.group):focus-visible *)`, so a focus change on an element restyles its whole subtree. `inert`, `pointer-events` and `user-select` flips have the same cost. Measure on a real repository, because the small perf fixture hides costs that scale with rows.
- **A closed surface still pays for its subscriptions.** An always-mounted dialog that reads session messages rebuilt itself on every streamed flush. Put the reading body inside `DialogContent` so it mounts only while open or closing (`TimelineDialog`, `SessionGoalDialog`).
- **Whole-record session hooks re-render on every streamed step.** `useSession` and `useSessionMessages` change identity on each `session.updated` and flush; components that show one field read it through the leaf selectors in `sync/sync-context.tsx` (rule in `sync/DOCUMENTATION.md`).
- **Transcript geometry:** `getState()` reads the DOM. Use `scrollHeight - clientHeight` for the end. Preserve pending touch corrections and the follow controller; per-change `scrollToEnd()` adds bookkeeping (`components/chat/lib/scroll/DOCUMENTATION.md`).
- **The iOS app runs a different WebKit.** Focus, compositor motion, frame rate and scrolling cost there what they do not in Chrome, and only a device measures it. See `references/ios-webkit.md` for iOS measurement, motion, keyboard and focus.
- For desktop memory, heap contents, V8 flags or GPU layers see `references/desktop-memory.md` for footprint, compressed pages and peak costs.
- **Script text is memory, two bytes per character once one character is wide.** Chromium keeps every loaded chunk's source, and a single character above U+00FF makes V8 hold the whole chunk at UTF-16. The web build writes such chunks as ASCII (`packages/web/vite-one-byte-chunks.ts`) and gives each locale dictionary only its own locale of the feature string files (`vite-locale-slices.ts`); together they took the loaded script text from 27.6 MB to 12.1 MB. Check a build with a heap snapshot (`Script` nodes' `source`), not the file sizes.
- **Validation on a per-entity hot path allocates per entity.** A failed zod `safeParse` builds a `ZodError` with a formatted message; asked of 3,700 sessions on each sidebar rebuild it was the largest single source of garbage. Read session metadata through `parseMetadata` (`lib/metadataParse.ts`), one parse per object and schema. The same goes for building a string or array per entity in a predicate: `split`, `` `${path}/` ``, `JSON.stringify` of a key, `for (const [k, v] of map)`.
- **A field every step changes must not publish the global session list.** OpenCode reports usage after each step; publishing it rebuilt the whole sidebar per step. Spend waits with `time.updated` for the turn's end (`sync/DOCUMENTATION.md`).
- **localStorage is read whole and lives in renderer memory.** One value that grows per entry (a cache keyed by directory) gets parsed and rewritten on every update, and the origin's quota is about 10 MB. The branch cache reached 11 M characters this way and cost about 40 ms per write; it now keeps one key per directory (`stores/DOCUMENTATION.md`). On a real app, list keys by size over CDP and read the renderer's memory-infra dump (`site_storage`, `cc/tile_memory`, `partition_alloc`): a heap snapshot sees none of them.
- **Count processes on server Git paths.** Look for a git spawn per item, the same read repeated within one operation, and network calls (`ls-remote`, `fetch`) where local refs answer. Batch into one read (`git remote -v`, not `get-url` per remote), keep a fallback when the batched read fails, prove the output matches the old method, and parse with `/\r?\n/`: Git for Windows may print CRLF, and spawns cost more there.

## Motion That Stays On Screen

An infinite CSS animation is paid for as long as it is on screen, and the bill
lands outside the page: the GPU process and the OS compositor draw every frame.
Main-thread busy time, style recalcs and `profile:idle`'s CPU budget all read
it as free. Measure the cost with process CPU and frames drawn.

- **`steps()` still pays.** A stepped animation keeps the compositor ticking
  every frame, whatever it draws. CodeMirror uses a timer for its caret
  (`lib/codemirror/caretBlink.ts`).
- **Layer promotion changes nothing.** `will-change`, `translateZ(0)` and
  `contain` measured no different.
- **Cost follows changes per second.** Driven from a JS timer, each change
  is one drawn frame.
- **One clock for every indicator** (`hooks/useDurationTicker.ts`): spinners
  step four times a second, blinks, dots and counters once, on the same
  beats, so the page pays for the fastest indicator on screen, not the sum.
  The styling rules live in [theme system](../openchamber-ui-guidance/references/theme-system.md), "Animation Contract".
- **A tick re-renders its subscriber and everything under it.** Call the
  clock hook in the leaf that shows the change (the dot, the counter), make
  `active` true only while the readout moves, and keep it out of a page or a
  preview. Labels that change by the minute
  ("5m ago") use `useMinuteTickerNow`, which re-renders only when the minute
  turns.
- **Native images count too.** Repeated `setImage` calls for the macOS menu bar
  icon consume Electron main process CPU (`tray.mjs`).
- **Hidden surfaces stop.** A closed panel, a background tab or an element
  under `opacity: 0` or `inert` neither animates nor polls. Gate on the
  surface's own visibility prop (`PauseClock` for clock-driven indicators):
  desktop windows run with `backgroundThrottling: false`, so
  `document.visibilityState` stays `visible` there, and macOS keeps drawing a
  minimized window at full cost.
- **Measure motion with frames and process CPU, headed, with an ablation.**
  `profile:animation` isolates one technique; `profile:idle` reports frames
  drawn per second and fails `--budget-frames` (its positive control is
  `scripts/perf/controls/pulse-dot.js`). Quote CPU only from headed runs.

## Repository Tooling

`scripts/perf/DOCUMENTATION.md` is the entry point: it covers every capture
command, how to stand up a production build to measure against, how to read the
artifacts, and the validity guarantees these scripts enforce. Use an existing capture when it measures the interaction. A focused probe can isolate a missing case. Keep repeatable scenarios in the shared tools.

Use `profile:switch` for sidebar, header, chat container and Markdown first paint. `profile:soak` uses the installed app and real profile. Use `build:web:diag` only for attribution.

The automated commands fail loudly rather than reporting a clean result when
the renderer was throttled, the trace collected no tasks, or the scenario never
rendered. Keep that property when extending them.

### Before/after with `profile:compare`

```bash
bun run profile:compare -- --scenarios <what the change can affect>                 # working tree against HEAD
bun run profile:compare -- --before <ref> --after <ref> --scenarios release         # the full set, for a release
bun run profile:compare -- --before HEAD --after HEAD --scenarios <name>            # A/A: this machine's noise
```

- Select scenarios that exercise the changed paths. The table of which change needs which is in `scripts/perf/DOCUMENTATION.md`, *Comparing Two Builds*.
- Base a comparison on the bold primary row, its change, interval and verdict. `better`, `WORSE` and `same` are verdicts. A primary with no word has none: it never means "no change", so the comparison is undecided.
- Other work can hide a change under about 10% in a streaming scenario. Coordinate a quiet measurement window with other sessions. If the result is still undecided, raising `--max-minutes` can narrow the interval.
- Secondary rows without a word are descriptive. `exact` rows are counts and need no test.
- Why it moved: `<output>/why/` holds one instrumented run per side for `profile:analyze`. Those timings are perturbed, so never quote them. Process CPU and wakes come only from the pairs.
- `--dry-run` shows the plan. `timing.json` shows where the time went.

## Verification

Verify the budget at representative scale and check correctness separately. A type-check or a unit test cannot establish that a UI freeze is fixed. Use a production build or equivalent profile for UI timing. For repeated timings check the median and tail across comparable runs. For deterministic work, an operation count can expose growth directly.

- For streaming or polling, check repeated events, no-ops and unrelated entities. Check unaffected references where consumers depend on them.
- For new memoization or comparator changes, exercise both directions. Rebuilt containers and same-ID replacements should preserve equivalent results while changes in identity, membership, content or source semantics reach the view.
- For changes to mounting or activation, measure each affected transition separately from steady state. For virtualization use the real scrolling ancestor and verify tail reachability, focus, scroll and affected interactions across activation.
- For data handling, exercise relevant failures, partial responses, empty success and stale completions. For caches compare cold and warm paths. Check long-running retention where state accumulates.

## Revert What You Cannot Measure

Remove your experimental changes if valid measurements show no gain and they have no independent purpose. Keep a useful negative result with the evidence. An invalid baseline or a probe that missed the path leaves the result open. Correct the measurement and continue. Preserve independent fixes and other people's edits.

## Know When To Stop

Compare the remaining cost with the requested budget. When one path is comfortably within budget, focus on remaining delays. If the user still sees the problem, check that the measurement covers the reported path. Removing intentional behavior needs a product decision.

## Hotfix Policy

A local mitigation can meet the goal if it reaches the budget at reported scale, preserves agreed behavior and keeps invalidation and memory bounded. Record remaining scaling risks where they affect future work. If the goal is still unmet, continue investigating and describe any blocker precisely.
