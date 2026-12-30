# Transcript engine

The chat transcript is drawn by a DOM engine, not by a React list. React keeps the
chat column, the projection of messages into rows (`MessageList` runs the same
hooks: `useDisplayMessages`, `useTimelineRows`, the live tail), the list header
and footer, and "islands": the parts of a row that need React primitives or own
measured state. Everything else in a row is built by plain TypeScript into the
same elements, classes and `data-*` attributes the React components wrote, so the
stylesheet and every DOM reader (search highlighting, quotes, selection to
Markdown, image export, follow stops, the scroll spy) keep working unchanged.

## Ownership

- `transcriptList.ts` owns the rows inside the chat scroll node: their order,
  which rows are built, their measured heights, and keeping the reader's place
  when rows above them change. It knows nothing about what a row draws.
- `native/` owns what a row draws: `nativeRowRenderer.ts` dispatches per row
  kind (as `TimelineRow` and `TurnRow` did), `native/rows/`, `native/markdown/`,
  `native/tools/`, `native/user/`, `native/assistant/` hold the builders. `islandHub.ts` and
  `IslandHost.tsx` render the islands as portals into engine-owned nodes, inside
  the chat's providers.
- `hooks/useTranscriptList.ts` binds the list to its nodes and exposes the
  `TimelineListHandle` the scroll hook (`hooks/useChatTimelineScroll.ts`), the
  navigation handle (`timeline/useMessageListHandle.ts`) and fold motion use.
- Scroll behaviour (following the end, follow stops, page reveal, position
  memory, navigation) stays with `useChatTimelineScroll` and `lib/scroll`; the
  list gives it exact positions read from the DOM.

## Invariants

- Rows sit in normal flow in reading order. A row is a carrier
  (`.oc-transcript-row`, `contain: layout style paint`) holding the
  `[data-list-row]` node a renderer draws into. Rows of one turn share a group
  (`[data-transcript-turn]`); the sticky prompt row (`[data-sticky-row]`)
  sticks inside its group, so it leaves with its turn.
- A row is built (its content exists) while it is within three viewports of the
  scroll node; a built row more than six viewports away is released back to a
  shell that keeps its measured height. A turn's sticky prompt row counts as
  inside a window while any row of its turn is. The windows come from the
  list's own geometry (`transcriptWindow.ts`): after a scroll, a resize of the
  scroller, the list, its header or footer, a change of rows or the end of a
  hold, one frame callback binary-searches the row positions for the
  four window edges (after a scroll, only once the viewport has moved a
  quarter viewport since the last pass: the window builds three viewports
  ahead, so the edges cannot be reached sooner), builds the shells inside the build window and checks
  only built rows for release. The pass builds at once only the shells within
  a viewport of the screen and the sticky prompt rows it wants; the rest of the
  build window is built in idle time (`transcriptIdleBuild.ts`), nearest the
  screen first, at most 4 ms a slice, each row with its layout forced in that
  task, so the scroll frame pays style and layout only for rows it is about to
  show. Until the first queue has drained, only a quarter viewport around the
  screen builds at once: opening a long session styled and laid out 6,200
  elements in one task, two thirds of them off screen. Idle building waits while a panel or the sidebar moves: a
  side chat built its off-screen rows on the frames of its own opening. Each pass replaces the idle queue, and a slice waits while a newer pass
  is pending. After a change of rows it waits one
  frame, so the window is read after the resize observer has kept the reader
  in place. Queued builds and releases run after a fresh window pass when one
  is waiting, so a jump never releases the row it lands on. Rows a selection spans and a row holding
  focus are not released; once the hold or the focus ends, rows outside the
  window are released then. New rows next to built rows are built at once, from
  both neighbours, up to two viewports from each, so an opened fold or an
  appended reply never shows an empty shell.
- Every built row renders; no row skips rendering with `content-visibility`
  (see *Why rows do not use content-visibility*).
- Built rows stay under the resize observer; a shell is observed only from
  the moment the list writes its height (created, re-estimated, released)
  until the observer's next report, which keeps the anchor in place in that
  frame even when the list's total height did not change (one shell grew
  above the reader as another shrank below). Chromium checks every observed
  element on every frame, and a long history has thousands of shells.
- A shell's height comes from the
  row's estimate (`lib/turns/rowSizeEstimate.ts`) or, when the estimate is the
  same as when it was measured, the height measured in an earlier list of the
  same runtime, session and list width (`rowHeightMemory.ts`).
- Once the reader left the end (`sizeAnchoring`, the scroll hook's
  `endPinningReleased`), the list keeps an anchor: the row at the viewport's
  top and its offset from it (the first row when the viewport's top is in the
  list header). A scroll moves the anchor's offset by the scroll's delta; after
  a row or the list changes size, and on each scroll, the list moves the
  viewport so the anchor keeps its offset. After each scroll the anchor then
  steps up to the row now at the viewport's top (`transcriptAnchor.ts`,
  `anchorAtTop`; not while a row's height moves, `RowMotions.moving`), and the
  list takes the row at the top once the anchor left the viewport. Its own
  writes do not move the anchor. At the end the scroll hook keeps the end, and
  the list keeps no anchor: a scroll while the end is pinned drops it. The pin
  reaches the list a React render after the hook changes it, so an anchor left
  from before a jump to the end (Scroll to bottom) or from a return to the end
  missed the scrolls that followed; the reader's next gesture away from the
  end found it and moved the viewport back to it: a few pixels after a return,
  the whole way back to the old position after Scroll to bottom.
- A removed anchor passes to the nearest kept row with every removed row
  between them counted (`nearestKeptAnchor`). It counted only the anchor's own
  height, so a turn's end that dropped a run of preview rows above the answer
  left the anchor short by the rest of the run.
- While the reader scrolls up, the anchor is the last row that starts inside
  the viewport (`anchorAtBottom`), and 150 ms after the last scroll event it
  steps back to the row at the top. Rows enter at the top on the way up, and a
  row that enters before it has its final height (a shell the build has not
  reached, a row whose skipped content is laid out as it comes into view) then
  changes size above the anchor, where the viewport is moved for it. With the
  anchor at the top that row was the anchor itself, its top stayed and
  everything under it jumped: 300 to 700 px at a time in a finger scroll
  through a long session on an iPhone. At rest, and on any press inside the
  transcript (`settleAnchor`, from `useTranscriptList`), the top row is the
  anchor again, so a row the reader opens grows downward; a hidden list drops
  the direction.
- A scroll event that arrives between an idle build and the next frame leaves
  the anchor alone (`IdleBuilds.settling`). A row built in idle time takes its
  final height in that frame (a prompt adds its Show more link once it has
  measured its clamp), the resize observer then reports the height the frame
  draws, and a scroll event before it would move the viewport for the height
  in between: 31 px one way and back on the next frame. The skipped
  check is not replayed when that frame begins: replayed, it met the same
  height in between and brought the 31 px back. The next scroll or size change
  runs it, and an anchor that left the viewport meanwhile is taken again.
- On touch layouts a correction during a scroll is applied as a transform on
  the content and written as one scroll offset 150 ms after the last scroll
  event; within two viewports of the start it is written at once. The start is
  judged by where the reader is, `scrollTop` plus the correction owed: judged
  by `scrollTop` alone, a reader owed 4,000 px after a long scroll up passed
  the start of the content with the scroll node still thousands of pixels from
  its own and saw an empty transcript until the scroll rested.
- A hidden list (an inactive KeepAlive entry) observes nothing and builds
  nothing; it keeps its rows and resumes on show. When the entry is evicted,
  `useTranscriptList` disposes the list and renderer after React removes the
  portals into its DOM. The row views then release their global subscriptions,
  which would otherwise keep detached Markdown and its DOM alive. An insertion
  effect distinguishes eviction from Activity hiding. If Fast Refresh reruns
  the effect for the same instance, setup cancels that pending disposal.
- A renderer writes only what changed: a view compares its input before it
  touches the DOM, and the live tail's publish reaches only the tail's rows.
- Rows move by height (`rowMotion.ts`, `heightMotion.ts`). A row that arrives
  in a live turn while the list is shown grows from 0 to its height on a
  critically damped spring (0.32 s), and a part that arrives in a message row
  after that row was first drawn does the same (`native/assistant/partMotion.ts`).
  A part moves into its box and back with `moveBefore`, so an extension block's
  iframe inside it keeps running. Where `moveBefore` is missing the move reloads
  the frame, and the chat block's shell sends `hello` from a new window; the host
  answers that new window, so the block still draws. Other extension surfaces
  keep the old rule and can still go blank (#9879).
  That holds at the very end of the transcript too: the end follow pins the
  scroll to the end in the frame the height changes, so a row growing in at
  the end lifts the transcript above it (see *Why the follow pins and the
  content moves* in `lib/scroll/DOCUMENTATION.md`). Rows that leave the tail
  in the same change shrink out on that spring. A full group preview swaps
  rows and parts at their natural height in one frame. A fold
  the reader toggles, and a fold that closes by itself, springs the height of
  the region below its header (0.20 s). Only the one box that moves gets a
  height: the row's carrier when one row moves, a `[data-row-motion]` wrapper
  around the carriers when several do. Its content is clipped, and its bottom
  edge is feathered over 24 px while it moves; an opening box's feather
  narrows to the distance it has left, so it is gone as the spring's slow
  tail lands and the last line never sharpens in one frame. A built prompt
  row whose parts change (its comment and quote cards arrive as separate
  context messages after the send, and the server's copy replaces the
  optimistic one) moves from the height it had to the new one
  (`RowMotions.regrow`) instead of jumping, unless it is already moving.
  A box gives up and lands at once only after its target has stood still for
  three durations (or 6 s in all): a reply row that arrives while it streams
  chases a target that grows every frame, and a hold counted from the start
  cut it off about a second in, so the rest of its height landed in one
  frame and pushed the transcript by a couple of hundred pixels.
  Leaving rows stay mounted, and
  out of the list's data, until their height lands, at most twice the
  duration; a row whose key comes back meanwhile is revived, and the spring
  reverses from where it is with its speed. At rest the height goes back to
  `auto`. What does not grow: rows of the first build, of a list that is not
  connected, of a prepend (no older row before them), lines (`turn-line`,
  `earlier-lines`), the later pieces of a cut answer, rows built from shells,
  a change the reader made through the turn's own header (`still`), anything
  under `prefers-reduced-motion`, a box inside a box that already moves, a
  growth taller than the viewport, and a box more than a viewport off screen. A
  fold whose header is above the viewport, or whose visible travel is over
  1000 px, lands at once, and a fold moves only the part above the viewport's
  bottom. Every read of a frame happens before every write, in one shared
  frame loop (`lib/motion/springLoop.ts`). While a row moves, the list reports
  its presented size (`getState().sizeAtIndex`), does not remember its height,
  does not release it, and does not step its anchor.

## Data path

1. `MessageList` runs the projection hooks (`useDisplayMessages`,
   `useTimelineRows`, the live tail) and gets `RenderRow[]` and a
   `TimelineRowContextValue` (`env`: row callbacks, turn state, the live tail
   store). `useNativeContext` builds the `NativeContext`: the island sink,
   i18n, device, session, directory, the UI settings rows read, and one
   environment per builder family (`user`, `assistant`, `toolRows`).
2. `useTranscriptList` (in `hooks/`) creates one `TranscriptList` and one
   `NativeRowRenderer` per mounted list and passes rows, `env` and context on
   each render.
3. `TranscriptList` diffs rows by key into slots, builds the slots inside the
   build window (`renderer.build`), calls `renderer.update` for built slots
   whose row object changed, `renderer.release` for slots leaving the release
   window, then `renderer.commit()` once per pass.
4. `NativeRowRenderer` holds one `RowView` per built slot. `RowView`
   (`native/rows/rowView.ts`) dispatches on the row kind to a view; every view
   is a `NativeView<Input>`: an `element`, `update(input, context)` that
   compares input and writes only what changed, and `dispose()`.
5. Live text does not go through React: the renderer subscribes to
   `env.liveTail` and calls `refreshLive()` on built views, which read the tail
   for their own message and part ids; then it commits the islands.
6. A new `env` or context (settings, i18n, device change) reaches every built
   view through `setEnvironment`, again followed by one commit.
7. A hidden list (`KeepAlive` mode `hidden`) disconnects, and a disconnected
   list runs no layout effects, so a turn that settles meanwhile cannot reach
   its rows. `useTranscriptList` calls `renderer.setSuspended(true)` on
   disconnect: every built view renders again with a context whose
   `toolRows.clockPaused` is true, and a running row releases its clock-driven
   work (the shimmer slots, the reasoning dots, the tool duration tickers).
   When the list is shown again React runs the hook's layout effects in
   declaration order, so `setSuspended(false)` comes after the effects that
   applied an `env`, rows or context changed while the list was hidden. It
   runs before `connect()` and renders every built view again with the real
   context.

## Islands

An island is a React element the engine renders into a node it owns. The
engine owns every node; React owns only what is inside an island's host node.

### API

Three ways to put React into the transcript, chosen by what the piece is:

1. **Row islands**: `context.islands` (`IslandSink`):
   `mount(host, element) -> { update(element), dispose() }` and
   `requestCommit()`. For React content that is part of a row's layout and is
   visible while the row is built.
2. **List overlays**: `context.overlays` (`OverlaySink`, implemented by
   `IslandHub`): `open(anchor, element) -> { update(element), close() }`. For
   a menu, dropdown, dialog, sheet or popover opened from a row. `IslandHost`
   renders open overlays after the row islands, inside the scroll node, so an
   overlay element must be a primitive that portals its content (Dialog, Menu,
   Popover, Sheet, anchored to `anchor` where it positions). While it is open
   the list keeps the anchor's row built: `open` takes a hold on the row that
   contains `anchor` (`TranscriptList.hold`), `close()` releases it once. The
   opener passes an `onOpenChange` that calls `close()` and, when focus was
   inside the overlay, moves it back to `anchor`. Opening is always a user
   action; nothing is mounted for a closed overlay, and a view closes the
   overlays it opened in `dispose()`.
3. **List singletons**: one React component per list for behavior every row
   shares, driven by DOM attributes and delegated listeners on the list root:
   - Tooltips: `MessageList` mounts one `DelegatedTooltip`
     (`components/ui/row-tooltip.tsx`) on the scroll node. A native element
     with `data-row-tooltip="<label>"` gets the same `Tooltip` as
     `HoverTooltip`, on top, after the same delay, opened by a mouse
     `pointerover` or a `:focus-visible` focus and closed on leave, press,
     key, click and scroll. No tooltip island per button.
   - Native `title` tooltips: Chromium draws them in a system popup above other
     apps, also for a window in the background: on a mouse move over it.
     `useUnattendedTitles` empties the `title` under
     the pointer while the window is unattended and puts it back on return or
     leave, so every other title and the focused window stay as written. A
     view may rewrite the title meanwhile; the new value is held instead.
     The attribute is emptied, not removed, because Chromium otherwise takes
     an ancestor's title. In-page tooltips stay in an unfocused window: they
     cannot leave it.
   - `TranscriptSelectionMenu` (`native/TranscriptSelectionMenu.tsx`): one
     `TextSelectionMenu` in answer mode (`answerSelection`) on the scroll
     node. Its mouse, touch and `selectionchange` listeners stay mounted, so
     no press reaches a menu that is not listening yet. The owner of a
     selection is the answer body (`[data-chat-quote-root]` with
     `data-message-text-export-root`) that holds the start of the ordered
     range and owns the range (`answerRootOfSelection`), so a backward drag
     across two slices of one answer stays with that answer, and prompts and
     page cards (their own quote roots) are not taken. A selection that ends
     past the answer body without taking text or media there, as a triple
     click does, belongs to it too; its quote is cut back to the answer, before
     the footer (`rangeWithinOwner`). Read aloud uses the selected message. An open quote comment re-resolves its range from the
     anchor when the answer body is drawn again (`useCommentAnchorRestore`).
     A turn whose rows hold a selection or an editor keeps them through the
     row build (`isTurnHeld` in `timeline/useSupersededTurns.ts`). No
     selection menu per message. A version that remounted one menu for the
     answer under the pointer was tried and dropped: the new instance
     installed its listeners after the first `mousedown`.

Rules shared by all three:

- `mount`, `update`, `dispose`, `open` and `close` only record the change. The
  renderer commits once after a pass (build/update/release, live tail publish,
  environment change); `IslandHost` renders row islands and overlays as
  portals, keyed by id, in one React commit. A change that does not come from
  a pass (an async load, a timer, an endpoint check, a native click that
  changes an island's props) calls `requestCommit()`, which commits in a
  microtask.
- `update` with the same element object is a no-op; views keep the last props,
  compare, and pass a new element only when they changed.
- Island budget: a built row mounts a row island only for visible content that
  needs React (a heavy or lazy renderer, a measured or animated component, a
  live controller of store state). Idle interactivity is never a row island:
  buttons and action strips are native, their tooltips go through
  `data-row-tooltip`, their menus and dialogs through `overlays.open` when the
  user opens them. A row that shows only text, tool headers and actions mounts
  zero islands.
- A released row disposes all its islands. State that must survive a release
  lives in a store keyed by message or part id (expansion, disclosure,
  collapse, pin state), as it did with LegendList. The list keeps a row built
  while focus is inside it, while an overlay anchored in it is open and while a
  selection hold covers it, so focus and open menus are never lost to a
  release.
- Hosts: a row island mounts into `islandHost(tag?)` from `native/dom.ts`, an
  engine-owned `div` or `span` with `data-oc-island` and `display: contents`,
  placed where the React component's root would be. The one exception is a
  native element whose whole content is the island (a tool body, a result
  card slot): it may be the host itself. A native element that also holds
  native children never is; the island gets its own `islandHost()` inside it.
  A host never moves between parents while mounted. DOM readers that walk children (CSS child
  combinators, selection to Markdown, table measurement, image export) treat
  `[data-oc-island]` as transparent; `isInsideIsland(node, root)` tells native
  code whether a node belongs to an island under its own root.
- Context an island needs beyond the chat's providers goes in through a
  decorating sink (an `IslandSink` that wraps each element in a provider
  before handing it on). No row needs one today. Islands never read engine
  objects through module state.
- `IslandHost` is rendered inside the scroll node, so React events from
  islands bubble through the chat's handlers (`focusScrollContainer`).
- Events: native views bind listeners on their own elements and remove them in
  `dispose()`. Delegation on the list root is used only by the singletons
  above; per-element listeners are cheap next to the DOM they belong to, and a
  measurement must show otherwise before more delegation is added.

### Boundary

Native (plain TypeScript in `native/`): everything a row draws from its input
alone: row chrome, lines, turn and fold structure, message shells and bodies,
text parts, Markdown prose and code bodies, static tool rows and tool headers,
user bubbles and context parts, durations, notices' chrome, action strips and
footers (buttons, copy feedback, model and agent labels, changed-file chips).
Native code builds the same tags, classes, `data-*` and ARIA the React
components did, binds its own event listeners, and calls the same store
actions and helpers.

A row island when the piece is visible and needs one of:
- a component that measures itself or animates through hooks (prompt collapse,
  measured scrollbars, the activity preview motion);
- a lazy chunk or a heavy renderer (Mermaid, HTML and UI page frames, UI
  blocks, diffs, virtualized code, generated images, received page cards);
- a live controller subscribed to stores whose output is React state (shell
  and subagent tool controllers, guest completions).

An overlay: every React UI primitive with its own portal, focus or keyboard
model (menus, dropdowns, dialogs, sheets, popovers), opened from a native
trigger. A list singleton: tooltips and the text selection menu.

The rule for a new piece: port it native when it is DOM from input; keep the
existing React component as an island or overlay when it matches the lists
above, rather than rewriting a primitive. When a component mixes both, split
it so React covers only the primitive (the trigger button is native, the menu
is the overlay). Store subscriptions an action strip needs (pin state, guest
actions, selection mode) reach native views through `NativeContext`
environments built by hooks in `useNativeContext`, not through a React island
per row.

### Porting contract

- Harness: `native/testing/dom.ts` (`installDom()`, call it before importing
  anything that touches the DOM, then import the rest dynamically) and
  `native/testing/parity.ts` (`ParityHarness`: the chat's providers from
  `ParityProviders.tsx`, the native context, `IslandHost` with overlays,
  `oracleHtml()` / `nativeHtml()` through `parityHtml`, which removes
  comments, normalizes React ids and styles, unwraps island hosts, and drops
  tooltip wiring: `data-row-tooltip` on native elements and Base UI's
  tooltip-trigger attributes on React ones, so a test asserts tooltip labels
  itself). New parity tests use it; `islandHub.test.tsx` shows
  the pattern.
- Parity: a `*.parity.test.tsx` renders the native view in happy-dom and
  compares `canonicalHtml` (`native/canonicalHtml.ts`) with island hosts
  unwrapped. The expected markup comes from the React component for the same
  input, either rendered in the test or stored as a fixture. A
  DOM difference is a bug unless the doc of that module names it. Behavior
  that HTML does not show (a click calling a store action, keyboard handling,
  focus, a tooltip label, an overlay opening) gets its own assertion in the
  same test. Each test file runs alone (`bun test <file>` in `packages/ui`; the
  repo runs test files isolated), and a test that touches stores seeds them
  right before it acts. Compare DOM nodes as `expect(a === b).toBe(true)`:
  when `toBe(node)` fails, bun prints the happy-dom node and the test hangs
  until its timeout.
- React components still rendered by the product stay as live oracles so the
  two renderers cannot drift silently. Turn lines, turn folds, and timeline
  notices compare against canonical HTML captured from their retired React
  renderers. The fixture header identifies the renderer and source commit.
- Updates: a view compares its input with the last one before touching the DOM;
  a live publish touches only views of the tail's message.
- Dispose: a view removes its listeners, observers, animations, timers, row
  islands and open overlays.
- Files: React elements only in `.tsx` files that create island or overlay
  elements; the views stay framework-free. Effects only in named hooks under
  `src/hooks`; timers through `lib/timing`. No comments in product code
  except `// external:` and `// SAFETY:`.

## Decisions

### Why a fold line's title is mixed from the tool title colour

`FOLD_TITLE_CLASS` sits a step below the answer's text and takes full strength
while the line is pointed at or focused. It is mixed from the theme's own
`--tools-title`, so a custom colour keeps its hue.

### Why recorded buttons name a variant and not their classes

Recorded markup writes `[Button ghost icon] h-6 w-6`: the variant, the size and
the row's own classes. `withLiveButtons` fills in the rest from the React `Button`
as it is now, so a native button is compared with the live control and a restyled
`Button` needs no new recording.

### Why rows stay in the DOM and not a virtualizer's recycled containers

LegendList unmounted rows as they left a small window and placed them
absolutely; every remount restyled, laid out and parsed Markdown again, and its
position estimates needed a set of patches (deferred size corrections, DOM order
restore, shrink on width change) that this list does not need: positions come
from normal flow. A built row off screen costs nothing while it does not
change, and its text stays in the DOM for selection, find and the
accessibility tree. Rows further than six viewports are released so DOM memory
stays bounded in a very long session.

### Why the list keeps an anchor and does not add up size changes

Summing the growth of the rows above the viewport took the row straddling the
viewport's top as the reader's, and after a prepend from the list header that
was the row above the one the reader saw: it then grew and pushed the reader's
row down by its growth (638 px in `tests/chat-history-scroll.browser.mjs`). An
anchor names the reader's row once and holds its offset through any mix of
insertions, removals and size changes.

### Why a scroll shifts the anchor instead of reading it again

A scroll handler that reads positions forces a layout that already holds size
changes the resize observer has not reported yet (a highlight that landed, an
image that loaded): an anchor taken there absorbs them, and nothing moves the
viewport for them. Moving the anchor's offset by the scroll's delta needs no
layout read; the check that follows compensates such a change at once.

### Why whoever holds a row names it as the list's anchor

Opening a session at a remembered place, an unread reply or a message link
aligns one row for several frames (`alignViewportAnchor`, `useNavigationSettle`)
while the rows above it take their real height. When that alignment runs before
the list's resize observer, the list takes its scroll write for the reader's,
shifts its own anchor by it and then compensates the same growth again: the row
was painted away from its place by the whole growth for a frame or more (171 px
on a cold open, 39,000 px when older history arrived above it). The holder calls `anchorNode` after each alignment, so the list
keeps the held row at the offset it was just given.

### Why the anchor steps to the top row after a scroll

A scroll moves the anchor with the content, so after the reader scrolled up
most of a screen the anchor was a row near the screen's bottom. An item that
then opened above it grew upward, because the list kept the row below it in
place, and a long fold closed after scrolling into it and back removed the
anchor and threw its header down by a row (400 px and 180 px in
`tests/chat-history-scroll.browser.mjs`). The step reads row positions, but
only after the scroll's own check moved the viewport for the old anchor in
the same layout, so a size change the observer has not reported yet is
compensated there and is not absorbed into the new anchor. Summing reported
heights instead read no layout but could disagree with the layout that check
had just used, and the observer's report then moved the viewport again. A
row whose height moves is inside a box that is shorter than its content for a
moment, and a row taken then would carry the rest of the motion into the next
check, so the step waits until the motion ends.

### Why a correction first takes in a scroll the list has not seen

A row that changes size in the same frame as a scroll reaches the resize
observer before the scroll event: the browser runs the observer after the
frame's layout and the scroll event at the start of the next. The anchor's
offset did not yet hold that scroll, so the correction read the reader's own
scroll as the content moving and wrote it back; a wheel scroll through rows
the list was building lost steps. `keepAnchor` now moves the anchor's offset
by any change of `scrollTop` it has not seen and that the list did not write
itself, as the scroll event would, before it measures. The scroll event and
the check share one account (`takeScroll`): the list's own write, the
browser's clamp, or the reader's scroll. A drop that lands at the end of a
scroll range shorter than the one last seen is the browser clamping after
content shrank (Safari's elastic bounce back to the end keeps the range, and
counts as the reader's) and does not move the anchor, whichever of the two
sees it first; a reader's scroll that ends exactly at the new end in the same
frame looks the same and is counted as a clamp. The step to the top row runs
at the end of a check that took in a scroll, from the scroll event or not yet
seen, so a scroll the check answered with its own write still hands the anchor
over; a check for a size change alone keeps the reader's row, which after a
prepend from the list header is below rows that still grow. A scroll event
reads its delta before a touch correction it flushes, which is the list's own
write.

### Why a streamed reply hands its glide on

A live reply shows finished blocks (`lib/streamTextCommit.ts`), and a model that
sends a piece every 100 ms finishes the next block while the last one still
grows. The text part used to end the running growth there: the block that was
growing landed in one frame, several blocks at once got no growth at all, and a
table never did, because React fills its island after the text is written and
the part had found nothing to grow. Every frame was on time and the transcript
still jumped by 130 to 220 px, so a frame count does not show it
(`profile:chat-motion --rhythm` counts such snaps). Now one growth runs at a
time and the next one starts from the height and the speed of the one it
replaces. It moves the last block when only that one grew, and the whole text
part otherwise. A piece that brings an island always starts one, which reads
the height in the next frame, once the island is filled.

### Why rows grow in and folds move by height

The maintainer's decision: the transcript's motion while an agent works should
feel like opencode-rune's, where every row opens from nothing and a fold glides.
The rejected alternative changed the layout at once and drew 220 ms of
transforms over it: rows below a fold slid with `translateY`, opened rows were
clipped along the same edge, and closed rows were copied into an inert overlay
outside the scroller and faded there; a running group's window shift replayed
as a glide of its rows. It read as a slide over a jump, not as content opening,
and every new row and part still arrived at once. A height that springs moves
what is below in normal flow, so the follow, the scroll spy and the list's
anchor all see the height the reader sees, and nothing is drawn twice.

A new row at the end of a turn takes the 8 px gap below the turn from the row
above it (`gapBelow`), so its growth starts at that gap: started at 0, the
transcript shrank by 8 px and grew back on every step, and the follow moved
the chat down and up with it. The gap is read from the computed padding, which
costs a style recalculation and no layout. When the server confirms a comment
in the same update, subtract that gap from the prompt's starting height too.
Otherwise both rows hold it until the prompt shrinks, lifting the chat a
second time before the first word arrives.

A fold toggle and a fold that closes by itself tell the list before the rows
change (`hooks/useFoldMotion.ts`, `RowsMotionIntent`); the list finds the rows
that open below the header or leave from under it. A settling turn's work can
leave in several runs around the pages that stay, and each run is a region of
its own.

### Why rows ahead of the screen build in idle time

A scroll frame built every shell the window wanted, and the style and layout
of those rows landed in that frame: on M5 scroll the scroll spy, the first
reader after the build, carried 11.7 ms/s of forced style and 3.4 ms/s of
forced layout that was the new rows' own. The window builds three viewports
ahead, so all but the rows about to come on screen can wait for idle time;
building each there with its layout forced takes that work out of the frames
the reader watches. Shells keep their estimated or remembered height until
built, and the anchor keeps the reader's row in place through the change, as
for any built row.

### Why rows do not use content-visibility

A skipped row whose content changed takes its real size when the browser finds
it relevant again, at a point of the frame after the resize observer may
already have run, so rows near the viewport never skipped. Rows between the
build and keep windows used to skip (`content-visibility: auto`, switched by
the list), but switching it as rows crossed the build window restyled,
relaid and repainted their whole subtree, and Chromium watches every skipped
element with an internal intersection observer. In the packaged desktop app
with accessibility on, the same build scrolled with 24% less main thread time
on an M5 without the skip, and 27-36% less at 4x CPU throttle (frames over
20 ms 47 -> 18). A built row that does not change costs nothing off screen, so
the list keeps at most six viewports of them and skips nothing.

### Why only nearby code actions blur on Electron

The code toolbar's backdrop filter promotes it to a compositor layer even
while its row is outside the scroller. The native code actions share an
observer per transcript and drop the filter beyond a 192 px margin. New
toolbars start with blur, and row disposal unobserves their elements.

### Why the list reports geometry with the touch correction included

On touch, a correction the list owes while the reader's finger scrolls is
held as a `translateY` on the content node (`deferredShift`) and written to
`scrollTop` once the scroll rests. Meanwhile `scrollTop` is not where the
reader is. Chromium does not shrink `scrollHeight` for content moved up by a
transform, and does grow it for content moved down. So the distance to the
end the reader sees is `scrollHeight - scrollTop - clientHeight -
max(shift, 0)`; `reportAtEnd` and `getState()` (`scroll` is `scrollTop +
shift`, `contentLength` is `scrollHeight + min(shift, 0)`) use that one
geometry, so the at-end report and the scroll hook's own check of it agree.
With no correction pending, which is always the case off touch, both are
the plain DOM numbers.

### Why the compensation runs in the resize observer

The observer reports sizes after layout and before paint, so the viewport moves
in the frame that changed, with positions that are already final.

### Why islands are portals into one host

One `IslandHost` per transcript renders every island; an island whose element
did not change is skipped by React. Portals keep the chat's providers (theme,
i18n, the column session, runtime APIs) without wrapping each island in them,
and a commit from a layout effect or an animation frame renders before paint.

### Why idle interactivity is not a row island

In the React transcript every message carried its action strip, selection
menu and tooltip roots as components subscribed to stores, mounted whether or
not anyone hovered them. As row islands they would keep that cost per built
row, and the build window holds dozens of rows. Native buttons cost a few
elements; menus and dialogs exist only while open, as overlays; tooltips and
the selection menu are one component per list. The cost of React then scales
with what the reader opens, not with the length of the session.

### Why overlays hold their row

A menu or dialog anchored in a row loses its anchor, focus and state if the
row is released while it is open (a scroll, a long stream pushing the row out
of the release window). The list already keeps focused rows and selection
holds built; an open overlay is one more holder of its row key, counted
together with the others, so closing one holder never releases a row another
still needs.

### Why one island host attribute

Hosts with `display: contents` keep layout identical, but DOM readers that
walk children (child combinators in CSS, selection to Markdown, table
measurement) still see the host element. With one attribute, `data-oc-island`,
each reader handles hosts once, and a new island kind does not need its own
CSS or reader change.

### Why timeline notices use the column's session environment

Prompt origins and subagent runs resolve the latest live session across
directories, with the saved origin title and message time as fallbacks. The
column shares that lookup, surface mode, and session actions across its notices.
Changes to session activity timestamps alone leave the environment unchanged.
Dispatched results show their place only while the hub has paired machines.
Canonical HTML fixtures preserve notice markup. Delegated tooltip labels
replace Base UI's private trigger marker and generated trigger ID.

### Why timeline notice bodies keep their shared renderers

The notice disclosure and session action buttons are native. Expanded details
and live compaction bodies reuse the measured reasoning body, including its
close transition. The Open session button is a native child of that body's
action slot. Session-notice lines reuse the assistant session-notice renderer;
shell and subagent notices reuse the tool row for their output and live state.

### Why the windows are not intersection observers

The list first registered every row, shells included, with two
`IntersectionObserver`s (300% and 1000% margins). Chrome recomputes every
target's intersection on each scrolled frame: in the packaged desktop app
with accessibility on, that was about 43% of the renderer's main thread while
scrolling a long session (93 ms/s on an M5, 238 ms/s at 4x CPU throttle),
and scrolling cost more CPU than the React list it replaced. Rows sit in
normal flow, so the list finds the window edges by binary search over row
positions, a few dozen geometry reads per frame however long the history is.

### Why suspending the list renders every built row again

On reveal React runs the hook's rows effect before the connect effect, so rows
that changed while the list was hidden are rendered with the paused context and
`setSuspended(false)` has to replace it. On hide, a running row can sit
anywhere in the list: a shell or a background task stays `running` after the
model has moved on. Re-rendering only the live tail and the live fold head left
such a row on its 20 Hz clock while the list was hidden, and left it paused
after the list was shown. The renderer cannot ask a view whether its output
reads `clockPaused`: tool rows, the reasoning part, turn folds and notice
disclosures all do.

`setSuspended` therefore renders every built view on each change of the flag,
in idle slices of 4 ms (`ClockRefresh`): inside the commit that pass ran twice
per session switch, for the list that left and the one that returned. A row
that updates meanwhile leaves the queue. A new `env` still updates all rows at
once, unless `clockPaused` is the only difference. A predicate naming the views that
read the flag would fail silently for the next one, and a pause store that the
views subscribe to would change each of them.
