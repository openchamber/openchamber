# Desktop app memory

How to read the memory of the installed desktop app, why the figure a user sees follows the heap's peak, and what is known to hold or move it.

Sections: *Read the processes*, *The figure follows the peak*, *What the JS heaps hold*, *V8 flags*, *GPU process*, *Measuring a change*, *Reference figures*.

## Read the processes

Inspect existing processes for footprint. For a heap trace use the [packaged launch in desktop-shell](../../desktop-shell/SKILL.md#validation). Its example uses port 9339 for window CDP and 9229 for the main process inspector. `open -a OpenChamber` can reuse the running app. The temporary profile example runs the server in process, which changes heap attribution. For the default packaged setup include the separate server and attribute its heap separately, as described in `packages/electron/server-service/DOCUMENTATION.md`.

- `footprint -p <pid>` is the figure Activity Monitor shows. `ps` RSS understates it several times.
- In `footprint`, `App-Specific Tag 16` is V8 plus Blink's GC heap (Oilpan), `Tag 14` is PartitionAlloc (malloc, strings, vectors), and in the GPU helper `IOSurface` is tiles and compositor buffers.
- `vmmap <pid>` splits Tag 16 by region. `rw-` regions in the 4 GB cage are the JS heap, a second `rw-` group of 128 KB regions is Oilpan, `rwx` is machine code, and `---` regions are pages V8 gave back.
- A memory-infra dump (`Tracing.requestMemoryDump`, category `disabled-by-default-memory-infra`, on the browser target) names the rest: `v8/main/heap/*` per space, `blink_gc`, `malloc`, `gpu/shared_images/*` with each surface's size and usage.
- `Runtime.getHeapUsage` (window) and `process.memoryUsage()` (main, through the inspector) give the live heap without a snapshot.

`Memory.forciblyPurgeJavaScriptMemory` destroys the page's JS context and forces a reload. Use it in your own disposable window where losing page state is acceptable. Keep it away from live sessions and other people's windows.

## The figure follows the peak

On a machine that swaps, the footprint of both V8 processes tracks the largest heap they ever had, and a heap snapshot explains about half of it.

macOS compresses pages nobody touched for a few seconds once free memory is short. V8 returns heap pages with `MADV_FREE_REUSABLE`, which releases a resident page and leaves a compressed one charged to the process. `vmmap` shows the result as `---` regions with `swapped` bytes: 50 to 70 MB in the window and about 30 MB in the main process right after startup. The pages are released only when V8 reuses that address range and frees it again while resident.

A peak that ends within seconds leaves little behind, because its pages are still resident when V8 frees them: the main process peaks at about 325 MB while the server loads and reads about 160 MB a minute later, and the window's heap reaches 184 MB in its first three seconds and settles at 92 MB. What stays charged is what was freed after sitting untouched, such as the heap grown by a long agent turn.

So a change that lowers the live heap and leaves the peak alone moves the figure little. Lower the peak: allocate less in bursts at startup, on a session switch and while a reply streams, and keep the young generation small (*V8 flags*).

How long the grown heap sits untouched matters as much as its size. A per-second trace of the main process shows the startup burst ending by about 3 s with the heap at 140 MB (58 MB young generation, 60 MB old generation, about 57 MB of it live), and V8's memory reducer giving it back only at about 30 s. On a machine under memory pressure those 27 s are enough for macOS to compress the pages, and the same build then read anywhere from 145 to 240 MB a minute after launch. `packages/electron/idle-heap-trim.mjs` runs V8's low-memory collection about 3 s after the burst instead (`packages/electron/DOCUMENTATION.md`, *Why the main process trims its heap when it goes quiet*), and the figure stays at 140 to 150 MB whatever else the machine is doing.

## What the JS heaps hold

Group a heap snapshot by constructor together with its property names, and strings by the property that references them. Dominator trees attribute almost nothing here, because module scopes own everything.

- **zod schemas.** The app builds about 10,000 schemas in each process. The zod release in use keeps methods on the prototype (about 1.2 KB a schema); one release earlier each schema carried a hundred closures of its own, 11 KB, which was 30 to 60 MB per process. `packages/ui/src/lib/zodContract.test.ts` fails if a bump brings that back. The bump carries `bun-patches/zod@*.patch`: zod 4.4 and later reject an absent object key whose schema accepts `undefined` (`z.unknown()`, `z.undefined()`, a union with it), the app's schemas were written against the earlier rule, and the patch keeps it. Carry the patch over on the next bump, or add `.optional()` to every such field and drop it.
- **Per-session fields in the session list.** Every field of every session is parsed and kept in the window, and re-serialized in the main process on each list request. `sanitizeSessionListItem` (`packages/web/server/lib/opencode/proxy.ts`) is the gate, including keys retired from `metadata.openchamber` that old sessions still store.
- **Script text.** The main process loads about 1,600 scripts and keeps their sources, about 17 M characters. A file with one character above U+00FF is held at two bytes per character. `build:server` and `bundle-main.mjs` rewrite such characters as escapes (`packages/web/scripts/one-byte-source.mjs`; `packages/web/DOCUMENTATION.md`, *Why the emitted server is rewritten to one byte per character*), which took about 2.5 MB off. Packages in `node_modules` are not rewritten: zod, luxon and the SDK still hold about 1.2 MB of two-byte text.
- **Catalogs and clients loaded for rare use.** The models.dev catalog was kept whole (14 MB of heap with its projection) until only the projection's JSON text was cached (4 MB). `@gitbeaker/rest` built 3 MB of resource classes at startup for every user until it loaded on first use. Look for these by grouping objects by their property names: thousands of objects with the same keys are a catalog someone keeps.
- **Two copies of one package.** A CommonJS dependency that `require`s a package the server `import`s loads that package's CommonJS build next to its ES module build (luxon through cron-parser, 0.7 MB), and a package bundled into `main.mjs` that the server also imports is held twice (zod). Check the loaded script URLs (`Debugger.scriptParsed` on the main process) for the same package under two paths.
- **Worker isolates.** Each `worker_threads` worker is a separate V8 heap in the same process that `process.memoryUsage().heapUsed` does not count: read it with `v8.getHeapStatistics()` inside the worker through the inspector's `NodeWorker` domain. The message search worker holds about 4 MB of heap plus 3.5 MB external and its SQLite cache; with search off the main process read about 10 MB less. Every import there is loaded a second time (zod alone was 3 MB).
- **Source maps.** `setSourceMapsSupport` makes Node keep an entry with every line's length for each module loaded afterwards (about 2 MB for the server's 836), and a module's map, once a stack trace passes through it, is parsed and kept at about 11 times the map file's size (10 MB for the maps of `git/service`, `runtime` and `proxy`). Inside the packaged app's asar Node finds no map at all, so the server leaves support off there.
- **The window's session list.** With 5,652 sessions the window's V8 heap read 87 MB at idle against 69 MB with the newest 500 of the same list, about 3.5 KB a session for about 0.9 KB of JSON. Each record is held about 1.5 times (8,719 session objects for 5,652 sessions: the global list plus the directory stores' own parse of the same pages), and dozens of session-keyed `Map`s and derived lists point at them; strings (250,000 for the extra 5,152 sessions) and Map tables are the largest parts. No single index is worth more than 2 to 4 MB. The assist recap and suggestion text is not one of them: a heap snapshot after records were shared counted 1,508 such strings at 0.38 MB, and serving the list with only a has-recap marker and reading the text when shown left the window's heap where it was (75.0 to 75.9 MB before, 75.9 to 76.3 MB after, four alternating pairs), so it was not shipped.
- **Workers and hidden DOM in the window.** The file-type icon sprite, mounted whole, held about 14 MB of Oilpan (5,800 SVG elements and the shadow trees of its internal `<use>` elements); only the symbols a page asks for are mounted now (`assets/icons/file-types/README.md`). The three diff workers warmed at startup idle held about 20 MB; the pools now start with the first diff or file view (`contexts/DOCUMENTATION.md`).
- **Garbage the tray made.** The desktop tray's snapshot, rebuilt every 500 ms while a turn streams, accounted for about 310 of the 722 MB a fixture agent turn allocated (410 MB after its fix) by resolving every session's project against every worktree with a new string per comparison. A heap sampling profile over the turn (`HeapProfiler.startSampling` with both `includeObjectsCollectedBy*GC` flags) finds such a loop; the live heap after a forced GC does not, because nothing of it is retained.
- **Compiled code.** About a third of the window's heap. Sparkplug's baseline code was 14 of its 18 MB of machine code (*V8 flags*).
- **Unused code is cheap.** Of 12.9 MB of script text the window loads at startup, 7.3 MB is in functions that ran (precise coverage over a reload). Functions that never ran are not compiled, so splitting the startup chunks further could return at most the 5.6 MB of text and its copy in Blink's resource cache.

- **Startup work in the main process.** In the first 25 s the main process allocates about 380 MB and spends about 1.8 s of CPU. With 5,652 sessions it fetches the session list 94 times (30.7 MB of JSON in 1.5 s): 27 pages for the window through the proxy, and four walks of its own (chat directory cleanup reads every session, the lead scheduler and message search each read the root sessions, the hidden-session registry reads the newest 2,000). A failed zod parse builds its issue list, so a schema that nearly every item fails (a flag only hidden sessions have) costs more than one that passes; read the field the schema requires first and run zod only when it can pass. Find who issues a request by wrapping `fetch` over the inspector before `Runtime.runIfWaitingForDebugger` and recording `new Error().stack` per call.
- **Feature modules nobody uses yet.** Each server subsystem costs its script text plus its functions' metadata, measured in the heap snapshot by grouping SharedFunctionInfos by script (count each ScopeInfo once: inner functions share their module's): spaces 0.54 MB in 46 modules, guests 0.44 MB, GitLab 0.23 MB, relay, tunnels and dictation about 0.12 MB each. Loading one on first use returns no more than that, which is about the run-to-run spread of the heap figure.

Outside the JS heaps, the main process holds about 43 MB of `malloc` objects and the window about 58 MB of `malloc` and 60 MB of PartitionAlloc (32 MB of it string and buffer data, 24 MB the resource cache's script bytes). A memory-infra dump attributes little of it: in the main process 7 to 8 MB is the window's IndexedDB (`leveldatabase`, mostly a 7 MB block cache). The server's own share is about 16 MB: the same server started from a bare Electron with no window held 16 MB of `malloc` objects and a 99 MB footprint, and a bare Electron with an `about:blank` window reads 42 MB. Forcing a full collection does not lower the figure, so these are live objects, not ArrayBuffers waiting for a GC. Running the server in system Node with `MallocStackLogging=1` lets `heap` and `malloc_history` name the native allocations, which PartitionAlloc hides in Electron.

## V8 flags

`packages/electron/entry.mjs` appends `js-flags` for renderers; a `--js-flags` on the command line replaces it, which is how other values are measured on the installed app.

- `--max-semi-space-size=4` is set. The default young generation grows to 64 MB under churn. With the cap the window read about 300 MB after an agent turn against about 370 MB, its peak 80 MB lower, and streaming main-thread time and session-switch time were unchanged on the stand.
- `--heap-growing-percent=50` is set. V8 lets the old generation grow to a multiple of what survived the last full GC before it marks again, and on the desktop that multiple came out near 2.3: with about 95 MB live, a fixture agent turn on a 5,652-session stand took the window's heap to 225 to 240 MB, nearly all of it garbage waiting for the next full GC. Fixed at 1.5 the turn peaked at 138 to 142 MB and the window read about 251 MB two minutes after the turn against about 269. The turn ran 4 full GCs instead of 2, which added about 7 ms of finalization and 29 ms of incremental marking on the main thread over a 30 s turn, and renderer CPU per turn did not move. Oilpan follows the same GCs, so `blink_gc` after the turn fell from about 42 to 30 MB as well. 25 lowered the peak to about 120 MB for about 17% more renderer CPU per turn; 100 left it at about 175 MB.
- `--memory-saver-mode` held the turn's peak at about 108 MB and roughly doubled renderer CPU (idle and during the turn), so it is not set.
- `--no-sparkplug` is not set for the window. It took the window's machine code from 18 MB to 4 MB and its footprint down by about 29 MB, for about 2% more main-thread time while streaming and 4 ms on a session switch.
- `--optimize-for-size` lowers the peaks further and costs about 38% more renderer CPU.
- The main process takes V8 flags only from its real command line. `v8.setFlagsFromString` after startup does not change the young generation's limit, and packaged Electron ignores `NODE_OPTIONS` for it.
- `v8.setFlagsFromString('--semi-space-growth-factor=1')` at the top of the entry module does hold the main process's young generation at 2 MB, and is not set. With the flag the process ran 435 scavenges during startup against 20 and promoted the burst into the old generation instead, 97 MB at 10 s, with the same peak. What the young generation costs after startup is how long it is held, which `idle-heap-trim.mjs` shortens (*The figure follows the peak*).
- `--no-sparkplug` is set in the main process, through `v8.setFlagsFromString` at the top of `entry.mjs`; unlike the young generation's limit, V8 reads this flag every time it considers compiling a function, so setting it at runtime works. Code space went from 7.1 to 2.8 MB with startup CPU time unchanged.
- To try a flag on the main process without a build, launch with `--inspect-brk`, evaluate `process.getBuiltinModule('v8').setFlagsFromString(...)` over the inspector, then `Runtime.runIfWaitingForDebugger`.

To put the same flags in the stand's Chrome, pass `--chrome` a wrapper script that execs Chrome with `--js-flags=...` in front of its arguments.

## GPU process

At a 1904x968 window on a 2x display the GPU helper holds about 210 MB of surfaces when idle: three window-sized compositor buffers (84 MB), the root layer's tiles (30 MB), and one set of tiles per composited layer on top.

- Every composited layer adds tiles for the screen area it covers, so a layer that only repeats what its scroller already paints is pure cost. Messages once carried `translateZ(0)`, a layer each, about 10 MB for a screen of chat.
- `mask-image` on a scroller (a scroll shadow) costs a render pass texture the size of the scroller plus its tiles, about 15 MB for the session sidebar. A scroller on an opaque surface draws its fades as gradient bands instead (`surface` on `ScrollShadow`, `scrollShadowSurface` on `ScrollableOverlay`), as the transcript, the sidebar, the Git panel and the docked work status panel do. Scrollers on glass or on a translucent tile (popups, tool output, reasoning) keep the mask, because no single colour is behind them.
- Virtual rows positioned with `transform` become a layer each when they overlap something composited: 143 layers with the file tree open against about 50 without.
- A finished CSS animation with `animation-fill-mode: both` or `forwards` stays attached to its element, and Chromium keeps the element composited (`ActiveOpacityAnimation`, `ActiveTransformAnimation`) for as long as it is mounted, with everything painted above it promoted by overlap. Every streamed markdown block kept a layer this way (12 for one fixture reply). An entrance animation whose end state is the element's own style takes `backwards`, which still holds the first keyframe through a delay.
- A popup stuck mounted in its closing state keeps `GlassRedrawGuard` on, and its viewport-wide blur composites everything above it: about 230 MB in the GPU process for one stuck tooltip on Base UI 1.4 (`components/ui/DOCUMENTATION.md`, *Why Base UI stays at 1.7 or later*). Check `[data-ending-style]` elements when the GPU figure stays high.
- Surfaces left from a transition (a reload, a session switch, a menu with a backdrop filter) are freed about 20 s after the last frame, so read the idle figure after that. During a session switch the helper peaks at 450 to 600 MB.

List layers with `LayerTree.enable` and `LayerTree.compositingReasons`; the layer tree is reported only on a change, so nudge the page (append and remove a 1 px element). Find what a surface is for by injecting a stylesheet that removes one property (`border-radius`, `mask`, `backdrop-filter`, a transform) and reading `gpu/shared_images` again.

## Measuring a change

- For comparison with the reference runs, use the same packaged launch protocol on each side. Restart the test instance, wait 60 s, run the workload, wait 120 s, then read `footprint` for all relevant processes, `phys_footprint_peak` and CPU time. Startup alone varies by 30 to 50 MB between launches because of the compressed pages, so run each side at least twice.
- The footprint of the main process depends on what the rest of the machine does in the minute after launch: a type-check or build running meanwhile added 60 to 90 MB to one launch. Interleave the two builds, run nothing else heavy during a launch, and read figures that do not depend on it next to the footprint: `process.memoryUsage()` and `v8.getHeapSpaceStatistics()` through the inspector, and the `malloc/allocated_objects` size of the browser process in a memory-infra dump (`Tracing.requestMemoryDump` on the browser target, matched by process id). Those repeat within 1 MB between launches.
- A scale stand for the main process: seed a home with `scripts/perf/seed-session-list.mjs`, launch the packaged build on it once for a few minutes so message search finishes its first index, and copy that home as the seed for every launch. Without the index each launch backfills every session, which is a first-launch cost, not the daily one. Keep the Electron user data directory between launches of one build, or every launch runs without its compile cache.
- A workload of real clicks on sidebar rows (`Input.dispatchMouseEvent`) exercises session switching. For an agent turn, create a session on a fixture provider or the requested model or a global test default with the `plan` agent through the managed OpenCode (`POST /api/session`, then `/api/session/:id/prompt`), open it in the window, and wait for the `idle` message.
- When matching processes with `ps`, anchor on the executable path at the start of the command: a shell whose command line quotes the app's path matches a loose pattern and reads as a 2 MB process.
- In a Node server-only comparison, set skip-start with an explicit loopback fixture `OPENCODE_PORT`. Run every launch in its own process group, track detached children by a unique run marker, and verify the process table is clean before the next launch. A stray OpenCode process can change memory pressure and invalidate the series.
- Startup allocations of the main process: launch with `--inspect-brk=127.0.0.1:9229`, start `HeapProfiler.startSampling` with both `includeObjectsCollectedBy*GC` flags, then `Runtime.runIfWaitingForDebugger`.

## Reference figures

What the installed app read in November 2026, before and after the memory work of that month, to compare a later build against. `footprint` in MB on an Apple Silicon Mac that swaps, a 1904x968 window on a 2x display, a profile with over 2,000 sessions.

| Process | Before, 3 min after launch | After, 3 min after launch | After, following an agent turn |
|---|---|---|---|
| Window | 407 | 264 to 277 | 307 |
| Main | 268 | 156 to 178 | 171 |
| GPU helper | 285 | 104 to 160 | 243 to 267 |

Window and main together went from 675 to about 440 at idle. The GPU helper's figure moves by 100 MB and more with what was on screen in the last 20 s, so compare its idle surfaces instead: about 210 MB before, about 157 MB after. In Activity Monitor on the same machine, in daily use:

| Process | Before any memory work | After the allocation work, before the changes above | After, with an agent working |
|---|---|---|---|
| Window | 480 to 690 | 533 | 344 |
| Main | 225 | 329 | 167 |
| GPU helper | 270 to 410 | 269 | 243 |

The middle column follows the earlier pass that cut what the window allocates during an agent turn (2.55 GB to 0.43 GB on the stand with 3,763 sessions, peak JS heap 323 to 357 MB down to 145 to 150 MB). It lowered CPU and peaks, and the held figure barely moved until the changes below.

What each change returned:

| Change | Process | Returned |
|---|---|---|
| zod 4.3.6 to 4.6.7 (methods on the prototype) | window and main | 141 MB at startup |
| `--max-semi-space-size=4` | window | about 70 MB after an agent turn (370 to 300) |
| `--heap-growing-percent=50` | window | turn peak of the JS heap 230 to 140 MB; about 18 MB after an agent turn (269 to 251) |
| File-type icon sprite mounted per symbol | window | about 15 MB of Oilpan; 20 MB at idle |
| Diff worker pools started on first use | window | about 9 MB of worker heaps; 10 to 15 MB |
| Retired `knowledge_context_delivered` key dropped from the session list | window | 7.5 MB of live heap |
| No `translateZ(0)` layer per message | GPU | about 10 MB |
| Scroll fades as bands in the sidebar, Git panel and docked work status panel | GPU | about 15 MB |

The main process alone, measured later in November 2026 on packaged builds in an isolated home with the user's 5,652 sessions and a warm search index, three interleaved launches each: 60 s idle, an agent turn on the fixture provider (20 tool calls), 120 s idle.

| Main process | Before | After |
|---|---|---|
| Footprint 60 s after launch | 165 to 233 (median 169) | 140 to 148 (median 142) |
| Footprint 120 s after the turn | 170 to 228 (median 171) | 147 to 153 (median 148) |
| Footprint during the turn, highest | 208 to 269 | 176 to 184 |
| JS heap used | 65.8 | 51.9 |
| `malloc` objects | 54.5 | 44.1 |

| Change | Returned in the main process |
|---|---|
| Heap trim once quiet (`idle-heap-trim.mjs`) | median footprint 170 to 146 MB 60 s after launch, worst launch 216 to 152 MB |
| models.dev cache: projection text instead of the catalog | about 10 MB of heap |
| No Sparkplug | 4.3 MB of code space |
| One byte per character for the server and the main bundle | about 2.5 MB of script text |
| `@gitbeaker/rest` on first use, luxon once | 3.7 MB of heap measured in Node; in the app 3 MB of heap total and 1.7 MB of `malloc` |
| Message search worker without zod | 3.2 MB of worker heap |
| No source map support inside the asar | about 1 MB of heap and 1 MB of `malloc` |

### Desktop server bundling, second round

Six interleaved launches of the packaged ARM64 app on an M5 Mac, two per
variant, with 5,652 synthetic sessions and a warm search index. Each launch
settled for 60 seconds, ran the same 20-tool fixture turn, then settled for
120 seconds. The table contains main-process medians.

| Metric | Original | Compaction only | Split bundles and compaction |
|---|---:|---:|---:|
| Peak startup footprint (MiB) | 290.4 | 275.4 | 250.5 |
| Footprint at 60 seconds (MiB) | 136.2 | 141.1 | 128.6 |
| Footprint after the turn, 120 seconds and GC (MiB) | 133.3 | 131.7 | 124.2 |
| RSS after the turn, 120 seconds and GC (MiB) | 345.1 | 343.0 | 331.5 |
| Startup CPU to OpenCode readiness (ms) | 1,361 | 1,446 | 1,376 |

Both split launches had a lower startup peak than either original launch
(247.7 to 253.2 vs. 287.2 to 293.7 MiB). The startup CPU gain seen in Node
did not carry over to the packaged app. In the Node heap snapshots, split
bundles and compaction cut the total loaded script count from 1,528 to 802
and the server's own count from 815 to 124.

One large bundle lost on process memory in the clean Linux Node runs: median
peak RSS rose from 220.0 to 237.4 MiB despite a smaller JS heap. The ASCII-only
monolith brought the peak back to 228.7 MiB, still above baseline. For split
bundles, a separate printer-only experiment left 68 non-ASCII characters in
the main chunk, mostly in regex literals, so it remained wide. The shipped
build keeps modules with observable non-ASCII regex or tagged-template text
out of the large chunks and uses the ASCII printer on the rest.
