# Transcript engine: handoff (branch `explore/transcript-engine`)

Working state of the rewrite, for whoever continues it. Design and rules are in
`DOCUMENTATION.md` next to this file; this file is the state and the plan, and
it is deleted when the branch lands in `bohdan/dev`.

## Goal

Replace the React transcript (LegendList, `TimelineList`, `TimelineRow`,
`TurnRow`, `MessageRow`, the LegendList scroll workarounds) with the DOM engine,
no flag and no parallel path, every feature and the look unchanged in web,
desktop, VS Code webview, iOS and Android Capacitor, DOM memory bounded. Land
the branch whole into `bohdan/dev`.

Proof required before landing:
- `bun run verify -- chat ui-blocks` green on the branch (baseline on unchanged
  code: 90/90).
- Before/after against `bohdan/dev` in the packaged desktop app with
  accessibility on (`--force-renderer-accessibility`), on the M5 and at 4x CPU
  throttle: renderer %CPU while streaming and while scrolling, main thread
  ms/s, long tasks, dropped frames, layout shift, renderer footprint.
- `review-changes` (model `openai/gpt-6.2-sol`) on each phase; gate
  `bun run check:changed -- --fast` on each commit.

## Phases

1. **List engine.** Done and committed (`feat(chat): draw the transcript
   through a DOM list engine`). LegendList, its bun patch, `TimelineList`,
   `useTimelineListBinding`, `lib/scroll/selectionRowHold.ts`, the prototype
   flag are gone. Row chrome (nesting, turn row wrapper, fold, group, superseded
   and earlier-answers lines) is native; other row kinds rendered today's
   components through one island per row (`RowContentIsland.tsx`).
   Proven on the committed tree: gate green, verify chat + ui-blocks 90/90
   (`ui-blocks.decisions.phone` flaked once on "page reloaded" and passed on
   replay), `packages/ui/tests/chat-history-scroll.browser.mjs` green, unit tests
   `MessageList.navigation`, `lines.parity`, `LiveTurnActivity`,
   `useChatTimelineScroll` 66 pass. Phase-1 review (9 findings) fixed.
2. **Native rows.** In progress, uncommitted in the working tree (see below).
3. **Runtimes and proof.** VS Code webview, iOS simulator (`serve-sim` skill),
   Android; scroll hook cleanup of LegendList-era code; rebase onto
   `bohdan/dev`; perf before/after; final review; land.

### Next concrete step

The maintainer's order: fix the island boundary and API first (written in
`DOCUMENTATION.md`, *Islands*), settle its *Open questions* (at least the
tooltip host and lazy mounting of action strips), and only then hand
mechanical island porting to sol workers on the Linux VM (`workers-pool`
skill). Then:

1. Read the pause reply of the TurnFold worker (session
   `ses_dd8095ac5ffe5PAiv7uD5BRs01`) for half-done files.
2. Integrate phase 2: check every native module against the API in
   `DOCUMENTATION.md` (lazy islands, `display: contents` hosts, no state in
   islands that must survive release), run all `native/**/*.parity.test.tsx`,
   `bun check -b` in `packages/ui`, both oxlint configs.
3. `review-changes` on phase 2, fix, verify chat + ui-blocks, commit.

## Working tree (uncommitted phase 2)

Written by sol workers (`openai/gpt-6.2-sol`), each with a parity test and a
module `DOCUMENTATION.md`; their own nested reviews could not run, so none of
it has been reviewed:

- `native/markdown/`: native Markdown from Streamdown's HAST, incremental
  while streaming; widgets (code actions, tables, Mermaid, media) are islands.
  Needs `bun-patches/streamdown@2.7.1.patch` (modified in the working tree) to
  export `parseMarkdownTree`, `renderMarkdownTree`, `prepareStreamingMarkdown`,
  `hasIncompleteCodeFence`, `suppressMarkdownCaret`; `bun install
  --frozen-lockfile` applies it. Worker session `ses_dd819b945ffelhhCV7oH2ESSGz`.
- `native/tools/`: static and expandable tool rows; bodies and shell/subagent
  controllers are islands. `ses_dd81947f6ffejyirViD5kzlczL`.
- `native/user/`: user message, body, text and context parts.
  `ses_dd818ef06ffew47g7hYiqjBnRK`.
- `native/assistant/`: assistant message, parts, footer; controls and
  selection menu are islands. `ses_dd8095ac5ffe5PAiv7uD5BRs01`.
- `native/rows/turnItem.ts` (turn head with the native user message),
  `turnFold.ts`, `activityCollapse.ts`, `foldIslands.ts`, `turnPages.tsx`,
  `timelineNotice.ts`, `turnFold.parity.test.tsx`: the TurnFold port, paused
  mid-work. In the working tree it already deleted `RowContentIsland.tsx`,
  `timeline/TurnRow.tsx`, `TimelineRow.tsx`, `MessageRow.tsx`,
  `UngroupedMessageRow.tsx`, `useTurnMessageRenderer.tsx`,
  `turnMessageRows.test.ts` and `components/useActivityRowGlide.ts`.
- Many React components under `components/chat/markdown`, `message/` and new
  hooks in `src/hooks` changed so native views can share their helpers (split
  pure helpers out, e.g. `markdownCodeSource.ts`, `changedFileChip.ts`,
  `formatDuration.ts`).
- `native/types.ts` and `native/useNativeContext.ts` in the working tree carry
  the phase-2 fields (`user`, `assistant`, `toolRows`, more `settings`); the
  committed versions are trimmed to phase 1.

At the time of writing `bun check -b` in `packages/ui` passes on the working
tree; lint, parity tests and verify were not run on the combined tree.

## Measurements

Prototype (web stand, headless Chrome, M5, before the real engine):

| | React (LegendList) | engine prototype |
|---|---|---|
| renderer CPU, agent turn streaming | 11.7% | 6.5% |
| renderer CPU, scrolling a long session | 20.9% | 11.3% |

No numbers yet for the real engine or the packaged desktop.

How to rerun:
- Web stand: `tmp/perf-serve/` (project, state with a 321-message session
  `ses_dd867f503ffevQnPaBchTxQLfP`, fixture provider on port 4898).
  `tmp/te/pairs.sh <out> <n>` runs `scripts/profile-session.mjs` streaming
  pairs; `tmp/te/scroll-probe.mjs <url> <session> <engine> <out.json>
  [--headed] [--throttle N]` measures scrolling.
- Packaged desktop: `tmp/te/desk-bench.mjs --app <OpenChamber.app> --label
  <name> --scenario stream|scroll [--throttle 4] [--ax]` (written, never run).
  It clones `tmp/perf-serve/state` and launches the app with its own HOME, data
  dir and CDP port 9481. Build the two apps by putting each branch's
  `packages/web/dist` into a packaged app (`../perf-window-memory/tmp/winmem/
  mkapp.sh` clones a base app and swaps `Contents/Resources/web-dist`).
- `tmp/` is gitignored; those scripts live only on the laptop.

## Gotchas

- Never edit `packages/ui/src` while a verify run serves the same checkout:
  Vite hot-updates and scenarios report "page reloaded". Run verify, the gate
  and browser tests in a detached worktree snapshot:
  `git worktree add --detach <dir> HEAD`, own `bun install`, apply the diff
  under test with `git diff --binary | git apply`.
- The gate in a snapshot picks up stray files: delete
  `packages/ui/tmp/history-scroll-*` (Chrome profiles left by the browser
  test) before `check:changed`, or the ratchet and file size fail on Chrome's
  own JS.
- Chrome scrolls a wheel before the passive JS wheel handler runs. With the
  list's state read from the DOM, `onManualNavigation` must also unpin
  (`setIsPinned(false)`), or history auto-load (gated on not pinned) never
  starts (`chat.scroll.older`).
- `touchLayout` must be read live (a function), not once at construction:
  `mobile-pointer` can be set after the list is created.
- Summing row growth above the viewport broke prepends (638 px jump); the
  anchor model in `DOCUMENTATION.md` replaced it. A scroll moves the anchor's
  offset by the scroll delta instead of reading positions, or it absorbs
  pending size changes.
- `content-visibility: auto` on rows inside the build window paints one frame
  with the reader's row moved; it applies only to `[data-row-far]`.
- Gate rules that bite ported code: no comments in product code except
  `// external:` and `// SAFETY:`; no `as` without `SAFETY`; no effects in
  components (named hooks in `src/hooks`); timers via `lib/timing`; no
  `mock.module` in tests; file-size ratchet (`useChatTimelineScroll` may not
  grow, hence `useActiveTurnSpy`, `useTranscriptSelectionHold`).
- Nested subagents cannot start `review-changes`; run reviews from the
  coordinating session.
- Laptop: one heavy job of this work at a time, at most two across sessions;
  check running stands, Chrome and test apps first. The fixture provider on
  4898 and the app on CDP 9471 belong to the perf-window-memory session.

## What the code told me that the docs do not

- `lib/turns/rowSizeEstimate.ts` gives per-kind estimates good enough for
  shells; remembered heights must be keyed by list width, since a narrower
  column wraps differently.
- `useChatTimelineScroll` was written against LegendList's lagging state
  (pinning, `isAtEndRef`); with exact DOM state some branches may no longer
  fire. Checking them is part of the phase-3 cleanup.
- Search highlighting, quotes, selection-to-Markdown, image export, follow
  stops and the scroll spy all read the DOM by classes and `data-*`; parity of
  attributes is what keeps them working, which is why parity tests compare
  canonical HTML and not snapshots of text.
- `TextSelectionMenu`, `ToolOutputDialog` and action strips were mounted per
  message in React; mounting them only when needed is where most island cost
  can be saved.
- Exploration maps of every transcript feature: sessions
  `ses_dd8a7432dffervI615A06m9gIE` (checklist) and
  `ses_dd8a69c2effeuWRG6c3R9iOLb1` (analysis), row inventory
  `ses_dd82d6117ffe0QPBYQOBRK0Dgj`. Lead session
  `ses_ddbdbd8e4ffe4pgiuDt85wnM58`.
