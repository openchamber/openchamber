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
2. **Native rows.** Committed (`feat(chat): build transcript rows natively`).
   Row kinds, Markdown, tool rows, user and assistant messages, the turn fold,
   pages and notices are native views; the remaining React pieces are row
   islands. Proven on the committed tree: gate green, verify chat + ui-blocks
   90/90, every `native/**/*.parity.test.tsx` green when run alone. Reviewed
   on gpt-6.2-sol; the 7 findings (waiting notices, sticky prompt focus,
   streaming code lines, unpublished shared-page card, export overflow from
   island hosts, loopback preview setting, island hosts sharing native
   parents) are fixed with tests.
3. **Island API to the decided shape** (`DOCUMENTATION.md`, *Islands*):
   engine infrastructure, kept by the coordinator (it touches the list and the
   scroll contract), then porting units for sol workers. See below.
4. **Runtimes and proof.** VS Code webview, iOS simulator (`serve-sim` skill),
   Android; scroll hook cleanup of LegendList-era code; parity oracles turned
   into fixtures; rebase onto `bohdan/dev`; perf before/after; final review;
   land.

### State on 2026-11-30 and the next concrete step

Branch head on origin: `85414184be` (U12) plus the docs commits after it.

- **Units picked:** U1-U12 are all on the branch (U2 and U3 included; nothing
  left to pick from `engine/port-*`). Seams fixed while picking: shared
  tooltip normalization (`dropTooltipWiring` in `native/testing/parity.ts`),
  optional runtime APIs in the assistant environment, a menu trigger closing
  its own menu (`native/overlayDismiss.ts`), browser titles kept on
  changed-file pills, the session-notice presentation shared by React and
  native (`message/sessionNoticePresentation.ts`).
- **Verify units on Windows:** the lead runs V1-V13 (below) on the Windows
  laptop with sol, in two chained queues (V1..V7 and V8..V13), branches
  `engine/verify-V<n>`, each carrying the earlier units of its chain. Windows
  never pushes: the lead fetches them by bundle into
  `refs/remotes/win/engine/verify-*` and says so. Pick them with
  `git cherry`; product bugs they find come back as reports to fix here.
- **Scroll regression (open, top priority):** the CPU session
  (`ses_ddb01a4c4ffe8WJihibYi49zbP`, worktree `perf-long-session-cpu`)
  benchmarked pushed `1abb8ad1f5` against `8ae8bf4f4e` (bohdan/dev) in the
  same packaged Electron shell, native accessibility on, 8 pairs per
  scenario. Scroll (~33.7k px): M5 renderer CPU 25.08 -> 30.28% (paired
  +38.4% [5.6, 76.3]); at 4x main thread 349 -> 678 ms/s, p95 frame gap
  17.7 -> 33.3 ms, frames over 20 ms 29.5 -> 62.5; footprint 332 -> 392.5 MiB
  (+21.3%). Leading hotspot: Blink
  `IntersectionObserverController::computeIntersections`, 93 ms/s at 1x and
  238 ms/s at 4x, about 43% of the main thread (126 passes/s); the base has
  no intersection work. Streaming: 4x long tasks 24 -> 7 (-60.6%), JS heap
  -15%, M5 CPU +8.7% [-8.3, 27.9] (not significant). V8 GC marking is most of
  the remaining background cost (~11-17 ms/s); mapped allocation: shared UI
  3.82 MB/s, engine 1.16 (assistantParts.update, assistantMessage,
  nativeMarkdown.build). Raw traces: `tmp/engine-paired/` in the
  `perf-long-session-cpu` worktree (`profile-{scroll,stream}-{1,4}/`,
  `mapped-stream/`, `mapped-dist/`, script `map-stream.mjs`).
- **Fixes pushed:** `f76054c44d` replaced the list's two IntersectionObservers
  with `RowWindow` (`transcriptWindow.ts`; binary search over row positions
  once per frame, keep window 10 -> 6 viewports, sticky heads kept, one frame
  of wait after a change of rows). The CPU session's rerun of it: M5 stream
  CPU 15.31 -> 13.50% (-7.1%, not significant), 4x stream long tasks -59.6%;
  M5 scroll still +39.5% [28.5, 68.3] (main 173 -> 280 ms/s), footprint
  +19.8%, and `computeIntersections` still 103 ms/s at 1x, 203 ms/s at 4x.
  Cause: Chromium watches every `content-visibility: auto` element with an
  internal intersection observer, and every shell carried `data-row-far`.
  `dcc9b8539c` limits the skip to built rows (`[data-row-far][data-row-built]`
  in `index.css`). Its paired rerun was requested; the next costs in the
  f76054c44d traces are Layerize (23 ms/s at 1x, 89 at 4x), style (24 / 63)
  and `updateWindow` (10 ms/s inclusive, likely forced layout in its geometry
  reads).
- **How to ask for a rerun:** after pushing, send to the CPU session with
  the openchamber tool (`session.send`, session
  `ses_ddb01a4c4ffe8WJihibYi49zbP`): the pushed head, "rerun the paired
  harness in tmp/engine-paired/ against bohdan/dev, scroll and stream, M5 and
  4x, native AX on", and what changed. Run nothing heavy on the laptop while
  it measures.

Next concrete step:

1. Read the CPU session's numbers for `dcc9b8539c`; iterate until scroll and
   streaming are clearly below bohdan/dev on M5 and at 4x (renderer CPU,
   main thread, frames over 20 ms, footprint). Candidates: Layerize, style,
   `updateWindow` geometry reads, ResizeObserver on every carrier (unbuilt
   shells have a known style height), GC from per-update allocations in
   assistant parts and Markdown.
2. Scroll-contract scenarios: `chat.window.keeps-opened` (released rows keep
   store state), `chat.window.keeps-selection` (selection across released
   rows) and `chat.window.keeps-focus` (focus in a sticky prompt while its
   answer streams), `chat.notices.waiting` (a plugin notice before the
   first step under its prompt) and `chat.selection.across-slices` (a
   backward drag across the Step 25/26 slice cut of the long plan) are on
   the branch; the five are done.
3. Verify units picked: V1, V2 (rewritten: a tool's attachments show as
   compact tiles in its opened row, as on bohdan/dev; read never opens),
   V5, V6, V7, V12, V13, V3 (the pull request step checks the link: opening it needs a GitHub
   sign-in the Mac stand lacks), V4, V8, V9, V10, V11. On macOS the verify browser now sends Cmd+V with the paste
   command, or nothing pastes.
4. Runtimes checked on the rebased branch (onto bohdan/dev a44ce83292):
   VS Code webview (`vscode:dev` with a debugging port, isolated XDG, fixture
   provider) draws the transcript in the VS Code theme; opening a session at
   its end builds only the last row because that row, one answer holding a
   long code block, is 14,535 px (about 20 viewports) and fills the whole
   build window; wheel jumps of up to 40 notches either way leave no unbuilt
   or empty row on screen. iOS simulator (iPhone Duo folded, WKWebView,
   connected to a `verify --keep` stand) scrolls the 300-step plan across
   its slices and jumps back to the end with no blank area.
   Android (emulator `ocpush` read-only, debug APK, `profile:serve` server)
   streams the plan, scrolls it forward and back to the prompt with no blank
   area.
5. Scroll hook cleanup, first pass (uncommitted until verify after the CPU
   pair): the measured end rebuilt from rows (`resolveRealContentEndOffset`),
   the past-the-last-row snap, the `undefined` at-end fallbacks and the
   duplicated glide end are gone. Kept on purpose, from an `analyze` map and
   a review: the 150/400/800 ms return-to-end reasserts (a row the engine
   builds in a queued frame can grow the end after the jump; a reassert
   leaves a follow glide still aimed at the end), `confirmEndArrived`, the restore frame loop, the
   animation end correction, the `listen('totalSize')` channel (it offers the
   return pill; moving that to the content observer is its own change).
   The touch at-end bug is fixed on perf/engine-polish (one visual end
   distance in `reportAtEnd` and `getState()`, engine DOCUMENTATION).
6. Phase 4: scroll hook cleanup,
   parity oracle units P1-P4 below (VM workers), dead code (list below), rebase
   onto bohdan/dev, final review, land. On Windows,
   `scripts/verify/browser.test.mjs:74` sees the temporary Chrome profile
   right after shutdown with no process left (a teardown race in the verify
   harness, Windows only); look at it when the net runs there.

## Polish toward the 8% renderer bar (perf/engine-polish)

The engine landed in bohdan/dev at `6193c30db6`; polish continues on
`perf/engine-polish` from `origin/bohdan/dev`. `explore/transcript-engine`
stays as history.

Measuring protocol:

- A series is 3-4 variants of one question, each a packaged build: one
  commit apart on branches `perf/engine-polish-s<N>-<X>` from the same base,
  or one build with a runtime toggle. The coordinator hands the whole series
  to the CPU session (`ses_ddb01a4c4ffe8WJihibYi49zbP`, harness in
  `tmp/engine-paired/` of the `perf-long-session-cpu` worktree) at once; it
  rotates the variants against the reference and stops a pair early once the
  interval excludes zero or clearly will not.
- The Mac is for measurements. Verify, the browser scroll test and test
  suites run on the Linux VM (`workers-pool` skill), one detached worktree
  per stand from `origin/<branch>` (never a shared `FETCH_HEAD`: three
  parallel fetches once put one commit in all three worktrees).
- A bug Bohdan reports from daily use goes before the series.

Series S1 (base `e169d3fffb`): A as shipped (rows `contain: layout style
paint`), B `contain: layout style` (`perf/engine-polish-s1-B`), C `contain:
none` (`-s1-C`), D the scroll spy reading live rects (`632409fb0f` on
`perf/engine-polish`). Result (12 M5 rounds, AX on): no variant moved
renderer CPU beyond noise (scroll 30.9-31.3%, stream 15.2-15.6%); D removed
getBoundingClientRect 11.5 -> 2.9 ms/s with no CPU change and stays; the
contain variants were not taken.

Series S2 (base `94c0c37583`), the overlay scrollbar thumb: in the S1 trace
its rAF transform write scheduled 662 of 852 style recalculations, and every
scroll frame re-layerized (Layerize was the top main-thread item, 65 ms/s).
M5 scroll, 12 rounds, renderer % / GPU % / Layerize ms/s / style recalcs per
second: A2 as shipped 29.4 / 8.8 / 52 / 75; E thumb frozen (bound) 25.4 /
9.8 / 11 / 23, -18.5%; G thumb written only on a device-pixel change
(`8fb30ccec6`) 25.7 / 9.4 / 18 / 30, -13.3% [-28.5, -1.4]; H native styled
scrollbar 25.7 / 10.0 / 11 / 22, -12.5%. Stream unchanged for all. G is on
`perf/engine-polish`. H is a look change waiting for Bohdan's decision
(screenshots requested). F, a scroll-timeline thumb, was withdrawn: it
repeats `53dd5c30db`, reverted in `2125c31e7d`.

Series S3 (base `ca4dac30c9`): G2 thumb rounded to CSS pixels and J rows off
screen built a viewport per frame; both within noise (renderer 27.1/27.3% vs
27.1%), frames over 20 ms unchanged at ~16. An invalidation-tracking trace
named the long frames' cause: Tailwind v4 compiles `group-hover` to
`.x:is(:where(.group):hover *)`, so a `:hover` change restyles the whole
subtree of the hovered element (106 such selectors on `group/message`).

Series S4: K (`c1e329ddda`, `useScrollHoverPause`) takes pointer events off
the transcript content while a mouse or trackpad scrolls it. M5 scroll,
pointer held over the transcript, 8 pairs: frames over 20 ms 18 -> 11.5
(-34%, [-40.5, -25.7]), tasks over 50 ms 5 -> 2, UpdateLayoutTree 35.4 ->
22.2 ms/s; renderer unchanged (29.0 -> 29.1%), GPU 10.6 -> 11.7%. K is on
`perf/engine-polish`; visible effect: message hover states do not change
while the wheel scrolls and come back 150 ms after.

Series S5 (base `e7d56dc151`): K2 (a sticky shield instead of
`pointer-events: none`) cut HitTest 12 -> 1.4 ms/s but not renderer CPU, and
its click forwarding lost focus and clicked the wrong button after a drag;
M (scroll spy read after the frame) within noise. Neither landed; K landed
with wheel-only arming (no pause for app scrolls, nested scrollers or a held
button).

Series S6 (base `a49500b854`): K3 (Tailwind group variants rewritten to
descendant selectors at build time, no hover pause) made frames over 20 ms
+46% and style +62% against K; M within noise on scroll and stream. Both
dropped.

Series S7 (stream, base `f692c66034`): R (reasoning text read
incrementally), L (no prepend-tracking layout read under the engine) and P
(turn head skips a redraw with the same inputs) together: renderer 15.95 ->
15.75%, -1.8% [-3.4, -0.3], turn head update 1.00 -> 0.16 ms/s; the fixture
carries no reasoning, so R's share is not measured. Of the 17.4 ms/s under
React on stream only ~0.6 is React's reconciliation; the rest is the row
drawing it calls.

Series S8 to S16 (scroll and stream variants, details in the CPU session's
`tmp/engine-paired/`): none of X, F66/F100, H/V, Q/W, W2, SN or the E1 bound
(no group classes in rows, no hover pause: +1.0% at best) moved renderer CPU
beyond noise. Selector matching is ~3% of style time, so cheaper selectors
are not a lever.

Series S9/S18, the stream follow: landing each streamed block at once instead
of the spring glide (G) cut stream renderer CPU 7 to 9% and landed with an
opt-in setting for the glide; Bohdan judged it broken in use and it was
removed with its setting. **The follow spring stays.** Do not propose
replacing it with a jump or a native smooth scroll again
(`lib/scroll/DOCUMENTATION.md`). B (streamed Markdown blocks without a fade-in,
-6.5% [-8.8, -3.1] on stream) landed.

Series S17 to S20, UI (rows ahead of the screen built in idle time, a window
pass per quarter viewport, 4 ms idle slices; `perf/s17-UI` `b07ce1b9c1`):
the first version measured -4.4% scroll renderer; after review fixes (urgent
rows within a viewport built in the pass's own frame, sticky heads always
urgent, repeat until no shell is on screen) 26 pairs gave renderer -7.3%
[-13.1, -2.0] (adjusted for 4 looks and 2 metrics), frames over 20 ms -6.1%
[-11.8, +0.5] with the median unchanged at 15; landed.

Series S19/E2b and E3, where the scroll's main-thread time goes (M5,
pointer over the transcript, ~185 ms/s main). Chromium runs a main frame per
vsync while the scroller moves whatever the page does (scroll offset sync):
with no scroll listener on the chat scroller (E2b) rAF fell 160 -> 14/s and
BeginMainFrame stayed ~56/s. E2b took main 193 -> 151 ms/s, renderer 27.5 ->
23.5% (an upper bound, a broken UI): FunctionCall -17 ms/s, HitTest -9,
Layerize -6, BeginMainFrame own -6, style -6. Single parts (E3): scroll spy
off ~0; overlay scrollbar off Layerize -7 ms/s, renderer -3.9% [-22, +26];
every scroll listener but the engine's off renders hover again (it also
drops K's listener), so its style rose 23 -> 38 ms/s. The HitTest is K's own:
`pointer-events: none` on the content makes Chromium's per-frame hover hit
test walk every row; a shield removes it (K2 in S5) without moving renderer
CPU. Before building a scroll variant, check S1 to S7 above: K2 (shield) and
F (scroll-timeline thumb) were built twice. What is left for scroll is the
JavaScript the scroll listeners run per frame (~17 ms/s) and lighter rows
(255 elements per 1000 px; svg+use icons ~20% of them, hidden action buttons
7.5%).

Both were then checked and are not levers (base `08500397b5`, M5, AX on,
6 pairs each). A source-mapped CPU profile of a scroll: every scroll listener
together is ~4 ms/s; the rest charged to JavaScript is forced style in the
first layout read after the engine inserts rows (the scroll spy's
`scrollHeight` read, ~8 ms/s), which the frame would pay anyway (M, E3s).
Bounds on row weight: E4 icons without `<use>` +5.7% [-19, +15], E5 no
hover action rows +6.1% [-4, +26], E6 code lines without the line counter
(float, `::before`, `:has` gutter) +1.8% [-25, +98]; style, layout and
paint barely moved. An invalidation-tracking trace (it about doubles forced
style, so read its counts, not its costs) shows style and paint per frame
coming from rows entering the window and Layerize in every main frame.
Scroll renderer on the M5 sits at ~24% and what remains is Chromium's frame
pipeline for content entering the screen, not a consumer of ours.
Bohdan declined the two changes that would go below that: a native styled
scrollbar (H in S2) and less content on screen. Do not propose them again.

## Porting units

All units U1-U12 have landed on the branch; the briefs below stay as the
record of what each one covered.

Every unit: read `DOCUMENTATION.md` (*Islands*, *Boundary*, *Porting
contract*) and the module `DOCUMENTATION.md` of the folder it changes; keep the
DOM identical to the React component (parity test), mount zero row islands for
idle interactivity, run its parity files alone with `bun test <file>` in
`packages/ui`, `bun check -b`, and `bun run check:changed -- --fast` from the
repo root. No browser is needed. Paths are under
`packages/ui/src/components/chat/`.

- **U1 Assistant action strip native.** Replace the `AssistantControls` row
  island (`engine/native/assistant/assistantIslands.tsx`, mounted in
  `assistantMessage.tsx`) with native buttons and footer meta built from
  `message/body/AssistantMessageBody.tsx` and `message/body/AssistantTurnFooter.tsx`:
  copy, copy turn, copy link, fork/revert entries, context pin, select
  messages, guest actions, model/agent/duration labels. Menus and the mobile
  action sheet (`message/body/useFooterSheetActions.tsx`) open through
  `context.overlays.open`. Store reads (pin state, guest actions, selection
  entry) come from `useNativeAssistantEnvironment`. Proof: extend
  `assistantMessage.parity.test.tsx` with desktop, tablet and mobile strips,
  each button's store call, the menu and sheet opening as overlays, and zero
  row islands for a completed text-only message.
- **U2 User action strip native.** Same for `UserMessageActions` and
  `PromptOriginTitle` (`engine/native/user/UserMessageIslands.tsx`, mounted in
  `userMessage.tsx` and `userMessageBody.tsx`); reference behavior in
  `message/MessageBody.userActionsRow.test.tsx`. Proof:
  `userMessage.parity.test.tsx` plus the scenarios of that test against the
  native view.
- **U3 Tooltips to the singleton.** Replace `nativeTooltip`
  (`engine/native/tools/toolDom.tsx`) and every `NativeHoverTooltip` /
  `HoverTooltip` inside native views (tool rows, patch files, changed-file
  chips, the changed-file overflow in `assistantFooter.tsx`, which becomes a
  native button) with a `data-row-tooltip` attribute read by the list's
  `DelegatedTooltip`. Proof: parity HTML plus the label
  and side attributes per button in `toolRows.parity.test.tsx` and
  `assistantMessage.parity.test.tsx`.
- **U4 Dialogs to overlays.** The per-message `ToolOutputDialog` popup in
  `assistantMessage.tsx` (`AssistantPopup`), the user message popup and image
  previews, and every `onShowPopup` from tool bodies go through
  `context.overlays.open`. Proof: opening mounts one overlay and holds the
  row, closing releases both, `setImagePreviewOpen` keeps its current calls.
- **U5 Assistant error content native.** `AssistantErrorText`,
  `LongErrorText` and `ErrorResponseDetails` (`message/body/AssistantMessageBody.tsx`)
  rendered natively, with the error text through `NativeMarkdownView`. Proof:
  parity against `AssistantErrorContent` for short, long (expand) and
  response-body errors.
- **U6 Code block actions native.** `MarkdownCodeActions`
  (`markdown/MarkdownCode.tsx`: copy, wrap, proposal actions) native inside
  `engine/native/markdown/nativeMarkdown.ts`; only the runnable reply command
  (`ReplyCommandCode` in `engine/native/markdown/markdownIslands.tsx`) stays a
  row island, for settled runnable blocks. Proof: `nativeMarkdown.parity.test.tsx`
  fences corpus static and streamed, copy writes the same text, the
  streaming-code test keeps passing.
- **U7 Timeline notices native.** `message/TimelineNotice.tsx` and
  `SessionPromptNotice` native (buttons native, tooltips through
  `data-row-tooltip`, session reads through an environment), used by
  `engine/native/rows/timelineNotice.ts`, `turnItem.ts`, `turnFold.ts`,
  `rowView.ts`. Proof: a new `rows/timelineNotice.parity.test.tsx` covering
  every notice kind the component renders, first-row and in-turn.
- **U8 Session notice block native.** `message/SessionNoticeBlock.tsx`
  (mounted from `engine/native/assistant/assistantParts.tsx`) native, with the
  repository URL matcher and chat link opener from an environment. Proof:
  parity per notice kind.
- **U9 Reasoning header native.** `message/parts/ReasoningPart.tsx`: the
  collapsed disclosure and header native; the expanded body with
  `ScrollableOverlay` stays a row island mounted only while expanded. Proof:
  parity collapsed, expanded, streaming, and the search reveal
  (`search/reasoningReveal`).
- **U10 Assistant file attachments native.** `MessageFilesDisplay` in
  `assistantMessage.tsx` native tiles; previews open through overlays (after
  U4). Proof: parity with image and file attachments.
- **U11 Tool row parity coverage.** `engine/native/tools/toolRows.parity.test.tsx`
  has one test; cover every tool kind (static, expandable, apply_patch,
  shell, subagent, guest presentation, error, pending, live duration) and
  their collapsed/expanded and mobile forms. Fix any difference found.
- **U12 One text selection menu per list.** Today each assistant message
  mounts `AssistantSelectionMenu` (`engine/native/assistant/assistantIslands.tsx`,
  mounted in `assistantMessage.tsx`). Change `message/TextSelectionMenu.tsx`
  so one instance, mounted in `MessageList.tsx` next to `IslandHost`, keeps its
  `selectionchange`, `mousedown`, `mouseup` and touch listeners on the
  transcript scroll node for its whole life and resolves the owning answer per
  event: the answer body is `[data-chat-quote-root][data-message-text-export-root]`,
  its message id is the reading key, and the owner comes from the ordered
  range (`range.startContainer`), as `message/selectionOwner.ts` expects, so a
  backward drag across two slices of one answer stays with that answer.
  Selections inside a shown page card (`message/parts/ShownToolCard.tsx`) stay
  with that card's own menu. When the owning body is replaced while a quote
  comment is open, the comment follows the new body through the existing
  handoff (`hooks/useSelectionCommentHandoff.ts`). Then remove the
  per-message island. Start after U5 is picked (it owns
  `assistantMessage.tsx`). Proof: `message/TextSelectionMenu.render.test.tsx`
  extended with two answers, a backward drag across slices, a page card, and
  a body replaced during a comment; the coordinator runs verify
  `chat.selection.menu` and `chat.selection.kept-text`.

## Features only parity covers

Transcript features the engine now draws that no `bun run verify` scenario
plays in the running app; happy-dom parity is their only proof. Before the
branch lands, each gets a verify scenario (zone `scripts/verify/zones/chat.json`
unless noted), so the swap is proven in the app. Add a line here whenever a
picked unit replaces something no scenario plays, and strike it when its
scenario lands.

| Feature (source) | Scenario to add |
|---|---|
| Assistant attachment grid: file, PDF, issue and diagram tiles, image thumbnail with load failure (U10) | An answer with attachments shows its tiles; a file tile opens its preview, an issue tile opens the link, a diagram tile opens Files |
| Attachment and image previews through overlays, focus back on the opener, row held while open (U4) | Opening a prompt's image chip and an answer's file tile shows the preview; Escape closes it and focus returns to the chip; scrolling while it is open keeps it |
| Session notice parts in an answer: plugin, restart, moved, command failed, PR (link opens in chat), page answer, lead answer, extension wait; details open and close (U8) | A session with notice parts shows each line; opening details shows the Markdown body; the PR line opens the PR |
| Long assistant error with Show more / Show less, response details with formatted JSON (U5) | A provider error longer than the preview expands and collapses; Show details shows the JSON response |
| Reasoning disclosure opened and closed, live trace following its end, search reveal into an expanded body (U9) | Clicking a folded thinking block shows its text and folds it again; a live trace opened mid-stream keeps its end in view |
| Tooltips on native buttons through `data-row-tooltip` (U3, U10) | Hovering a tool row's quick-open button and an attachment tile shows its label |
| Grouped Read buttons opening their files (U11), webfetch and skill rows | A turn that read two files shows both on one row and each opens its file |
| Markdown in answers: file reference links, session links, code block copy and line-wrap toggle, the run button of a runnable block in a settled reply, a Mermaid diagram, an image gallery, a streaming code block keeping its lines (phase 2, U6) | An answer with each of these: the file link opens Files, the session link opens the session, Copy copies the code, Wrap toggles every block, Run runs the command, the diagram renders, the image opens the gallery; selecting a line of a code block while it streams keeps the selection |
| Prompt parts: attachment strip, inline attachment and reference chips, terminal and change-request context, shared page card, skill/agent/session mentions, RTL text (phase 2) | A prompt with each part renders it; chips open their targets |
| Page cards shown in place in a turn (phase 2) | A turn that rendered a page shows the card between its steps and keeps it while the turn runs |
| Timeline notices beyond shell and retry: prompt origin with its session link, compaction with live body, subagent run, revert and fork buttons on notices, details disclosure (U7) | A session with a compaction, a prompt sent from another session and a subagent run shows each notice; details open and close; Open session opens the origin |
| Waiting notice in a turn head before the first step (phase 2 review) | A plugin notice sent before the first step shows under the prompt |
| Focus kept in a sticky prompt while its answer streams (phase 2 review) | Tabbing to a sticky prompt's action during a stream keeps focus there |
| Rows released far away and built again keep store-held state: an opened tool row, an expanded Activity, an open reasoning block (engine) | Opening a tool row, scrolling a long session far up and back shows it still open |
| Selection kept across released rows while scrolling (engine, `useTranscriptSelectionHold`; today only `packages/ui/tests/chat-history-scroll.browser.mjs`) | Selecting from one answer, scrolling far away and back keeps the selection and copies it whole |
| One text selection menu per list (U12, when it lands) | The existing `chat.selection.menu` and `chat.selection.kept-text`, plus a backward drag across two slices of one answer |

## Verify scenario units

Each unit adds the verify scenario(s) for one row of *Features only parity
covers*, so the swap is proven in the running app. Run on the Windows laptop
(it runs verify; plan for 3-4x the Mac's time).

Rules for every unit:

- Read `scripts/verify/DOCUMENTATION.md` (*The feature map*, *Steps*,
  *Invariants*) first. A scenario is JSON in `scripts/verify/zones/chat.json`
  under an existing or new feature (with `what`, `reach`, `proof`, `sources`
  naming the engine files it proves); targets are names in
  `scripts/verify/vocabulary.json`; the model's reply is a scripted turn in
  `VERIFY_TURNS` in `scripts/perf/fixture-conversations.mjs` (a prompt the
  scenario sends with `session.send`, and `steps` of text, reasoning and tool
  calls, then an `answer`).
- Files a unit may touch: those three, plus files the scenario writes into
  the project through `file.write`. No product code and no other verify
  code. If the scenario needs a step `scripts/verify/steps.mjs` does not have,
  or it finds a product bug, stop and report it with the failing step and
  screenshot; the coordinator fixes it.
- Units share the three files: append new entries at the end of each list,
  never reorder, so branches merge.
- Assert what the user sees and gets (text, an opened panel, the clipboard,
  a file), with selectors on stable `data-*` and ARIA, never on Tailwind
  classes.
- Proof: `bun run verify -- chat.<feature>.<scenario>` passes three runs in a
  row on the branch, `bun run verify -- --changed` selects it, and the
  scenario fails when the feature is broken: show it by running it once
  against the commit before the feature landed or with the feature's
  behavior removed locally (not committed), and report that output.

| Unit | Row it proves (source) | Scenario | Fixture and steps |
|---|---|---|---|
| V1 | Assistant attachment grid (U10) | An answer with attachments shows file, PDF and issue tiles; a file tile opens its preview; an issue tile opens the link | A scripted turn whose tool result returns attachments (find how OpenCode turns a tool's attachments into assistant `file` parts; the `read` tool on an image or PDF written with `file.write` does) |
| V2 | Previews through overlays, focus return, row held (U4) | Opening an answer's file tile shows the preview; Escape closes it and focus returns to the tile; wheel-scrolling the transcript while the preview is open keeps it open | Reuses V1's turn; run after V1 |
| V3 | Session notice parts in an answer (U8) | Each notice line shows; Show details opens the Markdown body and hides it again; a PR line opens the PR in the chat's link handling | Notice parts are `openchamber` session-notice tool parts; find how the server writes them (plugin, restart, moved, command failed, PR) and seed them through a scripted turn or `session.seedMetadata` |
| V4 | Long error with Show more / Show less, response details (U5) | A provider error longer than the preview expands and collapses; Show details shows the formatted JSON body | Needs a fixture model that fails with a long message and a JSON response body; see how `chat.failure.provider-down` and `chat.notices.retry` produce errors |
| V5 | Reasoning disclosure and live trace (U9) | Clicking a folded thinking block shows its text and folds it again; a trace opened while it streams keeps its last line in view | Reuse `Think the migration through first.` or add a turn with long `reasoning` streamed slowly (`perf/stream-*` models) |
| V6 | Tooltips on native buttons (U1, U3, U10) | Hovering an answer's Copy, a tool row's quick open, the changed-files +N and an attachment tile shows each label | `hover` on each target, `see` the tooltip content (`[data-slot="tooltip-content"]`) with its text |
| V7 | Grouped Read buttons (U11) | A turn that read two files shows both on one row and each opens its file in Files | Scripted turn with two `read` calls on files written by `file.write` |
| V8 | Markdown links and media (phase 2) | In an answer: a file reference link opens Files at the file, a session link opens that session, an image opens the gallery, a Mermaid fence renders a diagram | Scripted answer with each element; the session link targets a session created in the scenario |
| V9 | Code block actions (U6) | Copy on a code block puts its code on the clipboard; Wrap toggles wrapping on every block; a runnable `bash` block in a settled reply shows Run and runs it | Scripted answer with two fences, one of them `bash` with a harmless command |
| V10 | Prompt parts (phase 2) | A prompt with an attached file, an inline attachment chip, a skill and an agent mention, and right-to-left text shows each; the attachment chip opens its preview | `chooseFiles` before sending from the composer, mentions typed in the composer |
| V11 | Hoisted page cards (phase 2) | A turn that rendered a page shows the card between its steps while the turn runs and after it settles | Reuse the `openchamber_render` turn of `verify_workflow`-style steps without `awaitAnswer` |
| V12 | Timeline notices beyond shell and retry (U7) | A compaction notice with its body, a prompt sent from another session with Open session, a subagent run notice; details open and close | Compaction through the session's compact command; the other prompt through `session.send` from a second session |
| V13 | Action menus by keyboard and press (U1 and U2 fixes) | Enter on an answer's More opens the menu with the first item focused; pressing More again closes it; the same for a prompt's More | No fixture beyond a completed turn |

Kept by the coordinator (they need judgement on the scroll contract): the
waiting notice in a turn head, focus kept in a sticky prompt while its answer
streams, rows released far away keeping store-held state, a selection kept
across released rows, and the selection menu across two slices of one long
answer.

## Parity oracle units (VM workers)

A parity test draws a row with today's React component and with the native
view and compares the DOM (`native/testing/parity.ts`). Five of the nine
compare against React components the product still renders: `ToolPart`,
`MarkdownRendererImpl`, `FileAttachment`, `ShownToolCard`, `ToolOutputDialog`
(islands). Those keep their live React oracle: while both renderers ship, the
oracle is what catches them drifting apart. `ChatMessage` lost its last
product render when the BTW panel moved to the shared transcript, so its
oracle is test-only until the stored-fixture conversion lands. Leave
`assistantMessage`, `userMessage`, `messagePopup`, `nativeMarkdown`,
`assistantFiles` and `toolRows` parity tests as they are.

Three parity tests are the only reason seven React components still exist:
`components/TurnItem.tsx`, `components/TurnLine.tsx`,
`components/LiveTurnActivity.tsx`, `components/NestedRow.tsx`,
`components/ActivityGroupLine.tsx`, `components/FoldLine.tsx` and
`message/TimelineNotice.tsx` have no importer outside tests (knip keeps them
because tests count as entries). Their oracle turns into stored fixtures, then
the components go.

Each unit is one branch off `explore/transcript-engine`, named
`engine/fixtures-<id>`, touching only the files it names.

How a fixture unit works, the same for P1-P3:

1. Add a temporary mode to the test (`PARITY_WRITE_FIXTURES=1`) that renders
   each case with the React oracle, normalizes it with the same `parityHtml`
   the test already uses, and writes it to
   `native/<folder>/__fixtures__/<test-name>/<case-slug>.html`, one file per
   case, with a first line `<!-- oracle: <component> at <commit> -->`.
2. Run it once at the branch base, commit the fixtures.
3. Change the test to compare the native view's `parityHtml` with the stored
   fixture and remove every import of the React oracle and of its providers
   used only for it. Delete the temporary mode. Case names and count stay the
   same.
4. Proof (in the commit body): the test passes; with one deliberate break in
   the native view (a changed class or a dropped attribute the cases cover)
   it fails, then the break is reverted; `grep` shows no import of the oracle
   component left in the test.

| Unit | Test file (under `packages/ui/src/components/chat/engine/native/`) | Oracle it drops | Cases | Proof command (from `packages/ui`) |
|---|---|---|---|---|
| P1 | `rows/lines.parity.test.tsx` | `ActivityGroupLine`, `FoldLine`, `TurnLine` | 6 | `bun test src/components/chat/engine/native/rows/lines.parity.test.tsx` |
| P2 | `rows/timelineNotice.parity.test.tsx` | `TurnItem`, `NestedRow`, `TimelineNotice` | 3 | `bun test src/components/chat/engine/native/rows/timelineNotice.parity.test.tsx` |
| P3 | `rows/turnFold.parity.test.tsx` | `TurnFold` and `TurnPagesRow` from `LiveTurnActivity`, `NestedRow`, `TimelineNotice` | 11 | `bun test src/components/chat/engine/native/rows/turnFold.parity.test.tsx` |
| P4 | After P1-P3 are picked: delete the seven components and their own tests `components/TurnItem.test.tsx` and `components/LiveTurnActivity.test.tsx`. Before deleting a test, name for each of its cases the native test or verify scenario that covers the same behavior; a case nothing covers moves to the native view's test instead of being dropped | the seven files | - | `bun run dead-code` reports nothing new; `node ../../scripts/run-isolated-tests.mjs src/components/chat src/hooks`; `bun run check:changed -- --fast` from the root |

P1-P3 run in parallel; P4 waits for them. Every unit also runs
`bun run check:changed -- --fast` from the repository root before its last
commit.

## Dead code

Removed once all units were picked: the prototype files (`engineIcons.ts`,
`markdownDom.ts`, `streamedMarkdown.ts`) and the exports the engine left
unused. `bun run dead-code` now reports only
`packages/web/server/lib/git/credential-helper.js` and `ssh-wrapper.js`,
which are unused on bohdan/dev too.

## Working tree

Clean after each commit; the branch is pushed to `origin/explore/transcript-engine`.

## Measurements

Prototype (web stand, headless Chrome, M5, before the real engine):

| | React (LegendList) | engine prototype |
|---|---|---|
| renderer CPU, agent turn streaming | 11.7% | 6.5% |
| renderer CPU, scrolling a long session | 20.9% | 11.3% |

Packaged desktop, real engine at `1abb8ad1f5` vs bohdan/dev: see *State on
2026-11-30* (the CPU session's paired harness; it supersedes `desk-bench.mjs`).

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
- `content-visibility: auto` on rows costs more than it saves: inside the
  build window it paints one frame with the reader's row moved, and switched
  on rows crossing the window it restyles whole subtrees and puts every
  skipped row under Chromium's internal intersection observation. Rows skip
  nothing (`9a5fc729c4`).
- Gate rules that bite ported code: no comments in product code except
  `// external:` and `// SAFETY:`; no `as` without `SAFETY`; no effects in
  components (named hooks in `src/hooks`); timers via `lib/timing`; no
  `mock.module` in tests; file-size ratchet (`useChatTimelineScroll` may not
  grow, hence `useActiveTurnSpy`, `useTranscriptSelectionHold`).
- When `expect(node).toBe(otherNode)` fails on happy-dom nodes, bun hangs
  printing them until the test times out; compare `a === b` instead.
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
