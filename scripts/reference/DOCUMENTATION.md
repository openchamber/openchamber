# Reference stand

The React app is the reference the NSH port is checked against. This tool keeps one copy of it running per machine, on the fixture model, and gives any agent a state of it as three files: a screenshot, a layout tree and an owner map. A state read once is cached, so the next caller reads files and starts nothing.

Sections: *Using it*, *Ownership*, *The key and the cache*, *The tree*, *Comparing an NSH tree*, *Namespaces*, *Invariants*, *Decisions*.

## Using it

```bash
node scripts/reference/ref.mjs get screen:chat                       # cached: well under a second
node scripts/reference/ref.mjs get screen:chat --theme light --lang uk --width 1100
node scripts/reference/ref.mjs get scenario:composer.send.enter@6     # the state after step 6 of a net scenario
node scripts/reference/ref.mjs get screen:chat --crop owner=ChatInput.tsx
node scripts/reference/ref.mjs get screen:home --crop 'ax=button[New session]'
node scripts/reference/ref.mjs unit button                             # a packages/nsh unit's React evidence, light and dark
node scripts/reference/ref.mjs compare <tree.json> <nsh-layout.json> # hints, exit 1 when any
node scripts/reference/ref.mjs screens                                # named screens and their states
```

`get` prints JSON with absolute paths: `shot` (PNG at DPR 2), `tree` (*The tree*), `owners` (which component drew which region), `meta` (the key, the steps played, timings, whether the page settled), `cached`, and `ms`, the whole command's time. With `--crop`, `crop` holds the same files cut to one component.

When nobody has read a state yet, `get` needs the stand running. It is one per machine, shared by every agent, and is started and stopped by:

```bash
node scripts/reference/ref.mjs up       # starts it in the background, or reports the one running; waits until ready
node scripts/reference/ref.mjs status   # state, namespaces, reads in progress, memory of its process tree
node scripts/reference/ref.mjs down
```

`up` is safe to call when the stand is up or starting: it reports it and waits for it. The stand takes a slot in the machine's heavy-run queue (`packages/web/server/lib/heavy-runs`) only for its heavy moments: the cold start with Vite's warm-up ("Reference stand", released once it is ready) and starting another namespace ("Reference stand: namespace N", released once it answers). Reads on a warm stand and cache reads take none, so an idle stand never keeps the queue waiting; `up` waits behind whatever holds the queue at start. Start it with `up`, not under the queue's `claim` wrapper: a claimed ticket lives as long as the wrapped command, which for the stand is its whole life, and `serve` ignores it.

Targets:

- `screen:<name>` with an optional `--state <name>`: the named screens in `screens.json`, each a list of steps with states that add steps on top (`screen:chat --state typed`). Add a screen there when several writers need the same state.
- `scenario:<zone.feature.scenario>[@<n>]`: a behavior-net scenario from `scripts/verify/zones`, whole or up to step `n`. `bun run verify -- --list` prints them.
- `unit:<name>`: a unit's fixture page of packages/nsh (`packages/nsh/reference/react`), light or dark, 1280×800 by default, with no steps. Its read also holds `unit-layout.json`, the unit dump packages/nsh's tests and theme writer read, and `window.png`; `shot.png` and `tree.json` are cut to the fixture. `ref.mjs unit <name>` writes both schemes into `packages/nsh/units/<name>/` as `react.{light,dark}.png` and `.layout.json` (`--out` elsewhere). The stand serves the fixture page of the checkout that asks, with one Vite per checkout started on its first unit read and stopped after `--idle` minutes, so a writer's worktree reads its own fixtures; the cache key is the content of that page (packages/ui, packages/sdk, packages/nsh/src and the page) and of this tool's reader.
- `--steps <file.json>`: steps played after the target, in the net's step language (`scripts/verify/DOCUMENTATION.md`, *Steps*), for a state no screen or scenario reaches.

`--theme` is `dark` (default), `light`, or a theme id such as `openchamber-low-contrast-light`; `--lang` is a locale code the app knows (`en` default, `uk`, `ar` and so on); `--width` and `--height` set the window in CSS pixels (1440×900 default).

Crop selectors pick in the read's tree, so a crop of a cached read needs no stand: `owner=<component or file>` (a file matches by its end: `ChatInput.tsx`, `chat/ChatInput.tsx`), `ax=<role>[<name>]` (either part may be left out), `text=<text>`, `testid=<id>`; names and texts take `/regex/flags`. `--index n` picks the n-th match in tree order; the result says how many matched.

## Ownership

- `ref.mjs` is the command; it imports only what a cached read needs, so a cache hit starts no stand code.
- `key.mjs` owns the key, the React revision and the cache paths; `home.mjs` the daemon's files.
- `daemon.mjs` is the stand: the pid file, the control socket, the heavy-run slots of its heavy moments, the pool, Chrome, the warm-up and the reads in progress.
- `pool.mjs` owns the namespaces and the proxy in front of each (*Namespaces*).
- `capture.mjs` plays one read, of the app or of a unit's fixture page; `unit-dump.mjs` writes packages/nsh's unit dump, with the platform fonts Chromium drew each text with (`fonts`) (moved here from `packages/nsh/reference/capture.mjs`); `collect.mjs` reads a page (screenshot, accessibility, tree, owners); `crop.mjs` and `png.mjs` cut a read to one component; `compare.mjs` compares an NSH tree with a reference.
- `memory.mjs` sums the stand's process tree for `status`.
- The stand itself is `scripts/verify/stand.mjs` and `browser.mjs`, the steps are `scripts/verify/steps.mjs`, the page's fixed clock and the wait for a still page are `scripts/lib/steady-page.mjs`, shared with `scripts/design/shots.mjs`.

## The key and the cache

The cache lies outside the repository, in `~/.cache/openchamber-reference/cache/<rev>/<slug>-<hash>/` (`OPENCHAMBER_REFERENCE_HOME` moves the whole home). `<hash>` covers the steps the target resolves to (not its name: a scenario edited in the net is a new key), the theme, the language, the window and the DPR. `<rev>` is the content of what draws the reference: the committed trees of `packages/ui`, `packages/web`, `scripts/verify`, `scripts/perf`, `scripts/lib` and `scripts/reference` plus their uncommitted and new files. A commit elsewhere (the port package) keeps the cache; an edit to the React app, even uncommitted, starts a new one. `meta.json` names the commit (`head`) and whether the tree was dirty.

A read is written to a staging folder and renamed into place whole, so a reader never sees half of one. Two callers asking for the same key at once share one read. Old revisions are not removed automatically; `rm -rf ~/.cache/openchamber-reference/cache/<rev>` is safe while the stand runs.

## The tree

`tree.json` is a flat list of nodes in tree order, the shape the NSH side dumps as well (`format: "oc-layout/1"`), close to `LayoutNode` of `nsh-testing` so a Rust dump is a direct mapping:

```json
{
  "format": "oc-layout/1",
  "viewport": { "width": 1440, "height": 900, "dpr": 2 },
  "tokens": { "--foreground": "#ecececff", "--muted-foreground": "#9a9a9aff" },
  "owners": [{ "id": 3, "component": "ChatInput", "file": "packages/ui/src/components/chat/ChatInput.tsx" }],
  "nodes": [
    { "id": 0, "parent": null, "kind": "Root", "bounds": [0, 0, 1440, 900] },
    { "id": 7, "parent": 0, "kind": "View", "tag": "button", "role": "button", "name": "Send",
      "states": ["disabled"], "testID": "send", "bounds": [1004, 845, 28, 28], "corners": [14, 14, 14, 14], "clips": true,
      "style": { "background": "#2a2a2aff", "backgroundTokens": ["--muted"], "border": { "widths": [1, 1, 1, 1], "color": "#ffffff1a", "colorTokens": ["--border"] },
                 "padding": [4, 8, 4, 8], "gap": [0, 6], "opacity": 0.5, "shadow": true },
      "owner": 3, "chain": [3, 1] },
    { "id": 8, "parent": 7, "kind": "Text", "bounds": [16, 16, 120, 20],
      "text": { "content": "Projects", "box": [16, 18, 58.4, 16], "lines": 1, "align": "start",
                "font": { "family": "Inter", "size": 13, "weight": 500, "lineHeight": 20, "letterSpacing": 0 },
                "color": "#9a9a9aff", "colorTokens": ["--muted-foreground"] } }
  ]
}
```

- `bounds` and `text.box` are `[x, y, width, height]` in CSS pixels (points) from the window's top left. `text.box` is the extent of the laid-out text, its lines' union, not the box it was given.
- Colors are `#rrggbbaa`, read through a canvas whatever color space the CSS used. `*Tokens` lists every theme token (a custom property on the root that is a color) with exactly that value, sorted; several tokens often share one.
- `role`, `name`, `value` and `states` come from Chrome's accessibility tree; roles that mean nothing (`generic`, `none`, `paragraph`, `group`) are left out.
- `text.partial` marks an element's own text beside children that paint (inline code in a sentence); its extent is not the whole text's. `text.runs` lists the parts of a text styled apart (bold, a link's color, tabular figures), as the spans of NSH's `AttributedText`; when all of a text is one such part, its style is the text's. `font.features` holds `font-variant-numeric` and `font-feature-settings` when set.
- A node is kept when it has a role or name, text, paint of its own (background, border, shadow), is an icon (`kind: "Icon"`, with `icon.color`), an image, an input, a scroll view (`scroll`) or has a `data-testid`; the others are dropped and their children hang from the nearest kept ancestor. A text leaf (only text and inline elements that paint nothing) is one `Text` node with all its text.
- Only what intersects the window is in the tree. Text CSS generates (`::before` content, such as an editor's placeholder) is not a text node; a field's placeholder shows as its accessible name.
- A link or another control inside a sentence breaks the sentence up: the control is a node of its own, the sentence's own text is `partial`.
- `owner` is the app component whose render wrote the node's JSX, or hosts the DOM React did not render (CodeMirror's lines, a diff's shadow root); library components (Radix and the like) are left out; `chain` is the owners up to 16 levels, nearest first, indices into `owners`. An owner entry is one instance: two rows of the same component are two entries with the same `file`.

What the NSH side writes: the same shape, `source: "nsh"`, a root with `parent: null`, `kind` as `ViewKind`, `testID`, `bounds`, `corners`, `clips`, `scroll` from `LayoutNode`; `role` and `name` as the accessibility role and label; `text` with `content`, `box` (measured with the engine that laid it out), `lines`, `font` and `color`; `style` with what the view paints. A color the NSH code takes from a theme token may say so, as `colorToken` (or `backgroundToken`, `colorToken` inside `border`); the comparer then checks the name, not the value. Fields the NSH side cannot fill are left out and not compared.

`owners.json` lists each owner instance with the union of the nodes it drew, in tree order: `{ "id", "component", "file", "bounds", "nodes", "firstNode" }`.

## Comparing an NSH tree

`ref.mjs compare <reference tree.json> <nsh layout.json>` prints one hint per line and exits 1 when there is any:

```
button "Send message" [ComposerActionButtons ComposerActionButtons.tsx]: x +6 px
button "Start dictation" [ComposerDictation ComposerDictation.tsx via TooltipTrigger]: missing in NSH (reference at 695,62, 24×24)
text "Build" [ModelControls ModelControls.tsx]: font 13 instead of 12.5
text "Build" [ModelControls ModelControls.tsx]: color #8a8a8aff not from token --foreground --tools-title (+13 with that value), #ebe7dcff
4 hints; matched 8 of 9 controls and 4 of 4 texts
```

`--skip <test-id regex>` omits nodes with matching test IDs on both sides.

`triage.mjs` prints a unit's comparer output as the triage table packages/nsh accepts units by (packages/nsh/DOCUMENTATION.md, *Accepting UI differences*): one row per hint with both boxes and its class, class B decided by measurable criteria. Each hint in `compareTrees`'s result carries the two boxes it compared (`reference`, `nsh`) for it. Use it for known native parts that cannot be tagged, and check their behavior separately.

A label names the nearest owner outside the shared primitives (`components/ui`), the component a writer ports, and the primitive it went through. Both files may be this tool's trees or packages/nsh's unit dumps as they are: the React one (`units/<unit>/react.*.layout.json`) and the NSH one (`tools/layout-dump`); the comparer converts them (`normalizeTree`). The NSH dump has no borders or padding, so those are not compared against it. Nodes are matched in tree order by `testID`, else by role and name (controls), and separately by text (texts), so a button and the label inside it are each compared once. A text pairs first with the same text under the same nearest `testID` (in the unit dumps, the element that holds it), then by content alone in tree order: two trees create a repeated text ("Line 1" in every section of a matrix) in different orders, and only its place says which copy is which. Positions are taken from each tree's root, or from the crop's box for a crop, so a component rendered alone on the NSH side compares with its crop; `--absolute` compares window positions. `--json` prints the hints with their kind and position.

| What | Allowed difference |
|---|---|
| A control's x, y, width, height | 1 px (`--width-tolerance` widens widths) |
| A control's effective opacity, hidden | 0.001; hidden only on the NSH side is a hint |
| A text's x and vertical middle | 1 px; its height is not compared, since one side may give the glyphs' extent and the other the line box |
| A text's width | the larger of 1 px and 3.5 % (*Why text width has a tolerance*); none for a partial text |
| Font size, weight, family | none |
| Line height | 0.5 px |
| Letter spacing | 0.05 px |
| Colors | none: equal value as a canvas stores it (*Why translucent colors compare as a canvas stores them*), or the same token when the NSH side names one |
| Corner radius | 0.5 px; padding 1 px |

## Namespaces

The app keeps theme and language on the server, not in the tab: a theme or language saved through the settings route reached an already open second tab within 3 s, and a new tab opened with them (measured on the stand: `--background` went from `#120f0e` to `#eeedeb` and the sidebar's labels to Ukrainian in both tabs). Sessions, the sidebar's folders and the project's files are the server's too. So a read that ran next to another one in the same server would see its sessions, its theme and its language.

Each read therefore runs alone in a namespace: a stand of its own made by `scripts/verify/stand.mjs` (API server, OpenCode, fixture model, project, settings, all under its own `/private/tmp/oc-verify-*`), reset before the read as a behavior-net scenario is. All namespaces share the first one's Vite, the heavy part, and the one Chrome. A namespace's page loads from a loopback proxy on its own port that sends the routes Vite proxies to the server (`/api`, `/auth`, `/health`, `/linear`, WebSockets included) to that namespace's API and everything else to Vite; the separate port is also a separate origin, so the browser's storage is the namespace's.

The pool starts with one namespace, starts another when a read finds none free (about 10 s on a busy laptop), up to `--max` (4), and stops an extra one after `--idle` minutes (10) without a read. A read waits for a namespace when all are busy. Two reads of the same key share one.

Measured on the M5 laptop with another session building NSH beside it (load average about 20): the stand idles at 0.8 to 1.3 GB with one namespace (Vite, one API with its OpenCode, Chrome without tabs), each further namespace adds about 0.35 GB, and four reads at once peaked at 3.6 GB with four namespaces and four tabs. Four different states read at once took 55 s together; one read of a screen takes 4 to 6 s on a quiet stand, of which the read itself (screenshot, accessibility, tree, owners) is 0.2 to 0.9 s, and a scenario that waits for the fixture model's answer 25 to 35 s. A cached read is 0.09 to 0.13 s for the whole command, and a crop of a cached read 0.4 s the first time.

## Invariants

- One stand per machine: the pid file in the reference home is created exclusively and taken over only from a dead process. `up` on a running or starting stand reports it and waits.
- The stand holds a heavy-run slot only while it starts and while it starts a namespace, never while it reads or idles.
- Nothing a namespace runs reaches the network or the user's data: each is a verify stand with its isolation (`scripts/verify/DOCUMENTATION.md`, *Invariants*), and Chrome is the verify browser, behind the same sandbox.
- A read starts from a reset namespace and a fresh browser context; nothing of an earlier read reaches it.
- A read is cached whole or not at all, and never when the app's source changed while it waited or ran: the revision is taken again once its namespace is reset and before it is published, and a page Vite reloaded or hot-updated is refused too.
- The stand draws the app of the checkout it started from; a read asked from another checkout is refused with the way out, so no caller gets another checkout's app under its own name. A cached read needs no stand and is looked up under the caller's own revision.
- The cache key changes with any change to what draws the reference, committed or not (*The key and the cache*).
- The stand refuses reads once its own code (the server, the stand, this tool's daemon side) differs from what it started with, and says to restart it; UI edits need no restart.
- `down`, Ctrl-C and SIGTERM stop Chrome and every namespace and remove the socket, state and pid files; a killed daemon's stands are reaped by the verify guardian like any abandoned stand.

## Decisions

### Why one Vite and an API per namespace

A whole stand per reader costs what the measurement behind this tool found (62 s and a 3.8 GB peak for one scenario, most of it Vite's warm-up). Vite serves the same UI to every namespace, so it is shared; the API and OpenCode are what hold a namespace's state and are the small part, about 0.35 GB each.

### Why the language changes after the steps

The steps find controls by their English accessible names, as the behavior net does: with Ukrainian set first, a read of Settings failed on "the Settings button is not visible". The app takes a language from the server live, so the read saves it once the steps are done and waits until the page's `lang` says so. A theme does not rename anything and is set before the steps.

### Why the owner's file comes from the function

React 19 has no `_debugSource`; the creation stack of an element names the module that wrote its JSX, which is the wrong file for a component that clones a child (a Radix trigger with `asChild` came out as the file of whoever used it). The function itself knows where it is defined (`[[FunctionLocation]]`), and the page's scripts are known by id once the debugger is on. Turning the debugger on at read time replays every module Vite served and took 4.7 s; turned on before the page loads, it costs nothing measurable and the lookup takes 30 to 90 ms.

### Why text width has a tolerance

Chrome on macOS shapes with HarfBuzz on CoreText's glyph advances; NSH lays out with CoreText. Over 133 single-line texts of the system font from four reads, CoreText's line width (`CTLineGetTypographicBounds`) differed from Chrome's by a median of 0.01 px (0.02 %), 0.19 px at the 90th percentile, and at most 1.44 px (3.4 %, the word "Default" at 12.5 px weight 500; "/ Default" 2.9 %). Texts with styled runs, OpenType features or partial text were left out of that count, as the comparer compares those differently. So the width of a text may be off by the larger of 1 px and 3.5 %; sizes, weights, families and features are compared exactly, which is where a wrong font shows anyway.

### Why translucent colors compare as a canvas stores them

The reference reads every color by painting it on a canvas, which keeps it premultiplied in 8 bits, so a translucent color comes back with its channels rounded: NSH's `bg-muted/30` is `#f7f6f44d`, the same color read by Chromium is `#f8f5f54d`, and the pixels both paint over a background are the same. Holding the NSH value to the read one would demand a theme token per opacity modifier that only reproduces the canvas's rounding. The comparer passes both values through the same premultiply and read back (`asCanvasStores`) before comparing; an opaque color is unchanged, and two translucent colors the canvas tells apart still differ.

### Why the unit dump leaves out text nobody sees

A DOM range reports text the page does not paint: a closed `<details>` keeps its content laid out below the summary (`content-visibility: hidden`), and text cut by `text-overflow: ellipsis` reports its glyphs past the box. The NSH side has neither (a closed section is not mounted, an ellipsis ends the line), so the comparer saw a text missing in NSH or 500 px too wide. The dump keeps a text only when its element is painted (`checkVisibility`, which covers `display`, `visibility` and `content-visibility`) and clips each range box to the content box of an ellipsis container above it.

### Why a control socket and not a port

On Linux the stand runs in a network namespace that holds only loopback, so a TCP port inside it is out of reach for callers outside; a Unix socket in the reference home is reachable from both and is guarded by the folder's permissions (0700). Windows uses a named pipe.

### Why the cache is keyed by content and not by the commit

The port commits to the same branch many times a day without touching the React app; keyed by `HEAD`, every one of those commits would empty the cache. The committed trees of what draws the reference, plus the uncommitted changes under them, change exactly when a reference could.

### Why DPR 2

The NSH window's screenshots on a Mac are at 2x, so a reference at 2x compares pixel for pixel without scaling. Bounds in the tree are CSS pixels either way.
