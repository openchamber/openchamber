# Shared UI contexts

## Ownership

This module owns React providers for runtime APIs, cached file reads, theme preferences, diff worker pools, and fireworks. Runtime adapters own platform I/O. Theme parsing, palettes, and CSS generation belong to `../lib/theme`; persistence owns settings synchronization.

## Invariants

- Theme storage is scoped by runtime endpoint so windows connected to different instances cannot overwrite or adopt each other's preferences through shared localStorage.
- Malformed or partial scoped theme entries are failures. They allow the caller to use the legacy seed or retain current preferences without treating corruption as a valid default.
- Cross-window adoption preserves current preferences when values already match, preventing adoption loops. Storage events for another runtime leave the current theme unchanged.
- Boot uses the scoped theme entry or seeds it from legacy global keys, preserving the last-known theme on the first scoped write. An endpoint switch uses the destination's stored theme when available and otherwise preserves the current object until authoritative settings arrive.
- Before a server connects, the mobile app has no theme entry of its own and uses the global keys, the theme it last showed. Its page is bundled, so `initializeRuntimeEndpoint` gives it no runtime key, although Android serves it from `https://localhost`. An entry stored under that origin would keep an old mode: it would color the connecting screen, and the Android app saves that mode for its next launch. `runtime-switch.ts` detects the app itself because `isCapacitorApp` would import it back through `desktop.ts`.
- Only settings syncs with `adoptTheme` apply theme values: the bootstrap read, and the live refresh that follows a settings-file change or a control-stream reconnect (`hooks/useSettingsFileSync.ts`). Mid-session save echoes never set `adoptTheme`, because they can contain another window's theme, defaults, or stale values. Absent theme fields independently retain current preferences; the incoming settings document is already sanitized.
- An adopted selection whose palette is not loaded yet keeps the current theme on screen and stays pending while custom themes reload; it applies when the palette arrives, and a local pick, another window's selection, a newer settings read or a runtime switch cancels it. A save echo leaves it pending.
- Only explicit UI theme changes authorize server writes. Mounting, runtime switches, OS mode changes, and adopting synchronized preferences must not write a default or adopted theme back to the server.
- Global theme keys remain cosmetic last-writer-wins hints for pre-React splash pages and the Android status bar, plus a migration seed. Scoped preferences and per-instance server settings own the app's theme. Desktop startup colors go directly to the shell because they belong to that installation.
- Custom themes take precedence over built-ins with the same ID. Development theme events apply validated built-in edits without reloading the page.
- The selected light and dark custom themes are kept per runtime in localStorage (`customThemeCache.ts`, `oc.custom-themes.v1.<runtime>`) and are the custom theme list until the server's list arrives, so the first render already uses them; a desktop launch paints before its local server answers. The server's list then replaces them: an identical theme changes nothing on screen, and one edited or removed while the app was closed switches once. Only the two selected themes are kept, written after each load and each selection, and removed when neither is a custom theme the server lists. VS Code takes its theme from the editor and keeps none.
- Theme reloads run after event-stream reconnection because folder-change events can be missed. A missing selection triggers one fetch per runtime and missing-ID set so another window's import can appear without endless polling for deleted or invalid IDs. The UI auth gate owns prompting after a 401; theme loading adds no retry loop.
- The root's inline `color-scheme` follows theme changes after the splash. A stale scheme leaves native controls in the previous mode and can make extension frames paint an opaque canvas when their scheme differs from the page.
- A successful theme import invalidates older reloads so they cannot erase the saved item. A selection or newer import made during an upload takes precedence over that upload's activation.
- Disposed file-cache owners reject reads. Endpoint changes invalidate cached content and advance its generation while keeping the owner active because `apis.files` usually retains its identity across switches.
- Diff theme registration uses deferred imports to keep the Pierre runtime out of the eager startup graph. Each diff view also registers its own themes so rendering order remains valid before provider registration resolves.
- Fireworks calls without a mounted overlay are no-ops, allowing Mini Chat and other consumers to use the same hook without displaying celebrations.

## Decisions

### Why retain all runtime theme entries and not cap the index

Each entry is about 150 bytes and there is at most one per distinct runtime visited from the origin. Eviction saves trivial space while discarding the last-known theme of rarely visited instances, so retention stays unbounded even though the settings mirror caps its index at 5 runtimes.

### Why create cache owners in an effect and not useMemo

React Strict Mode disposes and remounts effects, so each effect setup creates a fresh owner. Memoizing an owner across cleanup reuses a disposed cache and breaks subsequent text-file opens, while binary files can conceal the failure because they skip the pre-read.

### Why defer diff warmup and not initialize pools during mount

Static Pierre runtime imports pull Highlights and fallback Shiki into the eager graph, and pool initialization creates workers and a main-thread highlighter before a diff is visible. Heavy modules load on demand, chat Highlights warmup waits for startup idle to avoid competing with initial load, and language preloading stays small because workers load other languages on demand.

### Why the worker pools start with the first diff or file view and not at startup idle

The chat never uses the pools; only diff and file views do (`useWorkerPool`). Warmed at startup idle, the unified pool's worker and the split pool's two held about 20 MB of the desktop window (each worker's V8 heap, its Highlights runtime and its script) for a user who only chats. A pool now starts when the first view asks for it, and stays for the rest of the session. Every request also starts the unified pool: a split diff whose expanded context grows past the large-content limit switches to the unified pool, and `useDiffSwapAfterHighlight` primes the full diff only through a pool that already exists. Until it is ready that view highlights on the main thread, which is also how inputs under the 64 KiB threshold always render.

### Why a pool is created with the app theme and not switched to it afterwards

A pool created on Pierre's default themes and then switched with `setRenderOptions` changes theme only after its workers start. A view gets the pool before that, so the first diff after load painted in Pierre's colours and repainted in the app's a few frames later, loading two themes nobody asked for. A diff instance replaced during that first highlight loses its pool and falls back to its own `theme` option, the app theme, which nothing had resolved yet, and the library logged `Theme "…" has not been resolved`. The provider records the app's themes in its effect, synchronously, and `ensurePool` names them when it constructs the pool, so the first highlight resolves the theme every instance uses, whichever of the provider's module load and the view's request finishes first. `setRenderOptions` is left for a theme change while a pool exists; the library resolves the new theme before it switches.

### Why tests terminate the pools and not leave them for the process to drop

The pools live as long as the app, so nothing in the product stops them. A test that installs happy-dom globals and removes them afterwards must call `terminateWorkerPoolsForTests()` after unmount and before the removal: a worker reply that arrives later makes the Pierre pool schedule a stats broadcast with `requestAnimationFrame`, which no longer exists, and Bun reports it as an error between tests. The helper first awaits the module load, so a pool creation already in flight finishes and is terminated too instead of starting after the teardown.

### Why highlight small inputs on the main thread and not send every input to a worker

The 64 KiB threshold lets small files and diffs paint highlighted in their first frame: Highlights tokenizes that amount in about a millisecond, less than a worker round trip. Shiki is slower, so the threshold remains small.
