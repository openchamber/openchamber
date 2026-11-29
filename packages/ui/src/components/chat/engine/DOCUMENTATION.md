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
  `native/tools/`, `native/user/` hold the builders. `islandHub.ts` and
  `IslandHost.tsx` render the islands as portals into engine-owned nodes, inside
  the chat's providers.
- `useTranscriptList.ts` binds the list to its nodes and exposes the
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
  scroll node; a built row more than ten viewports away is released back to a
  shell that keeps its measured height. Rows a selection spans and a row holding
  focus are not released; once the hold or the focus ends, rows outside the
  window are released then. New rows next to built rows are built at once, from
  both neighbours, up to two viewports from each, so an opened fold or an
  appended reply never shows an empty shell.
- A row outside the build window skips style, layout and paint
  (`[data-row-far]`, `content-visibility: auto`); a row inside it always
  renders. A row whose content changed while skipped takes its new size when
  it enters the window, three viewports away, where the list keeps the reader
  in place within that frame.
- A shell's height, and a built row's `contain-intrinsic-size`, come from the
  row's estimate (`lib/turns/rowSizeEstimate.ts`) or, when the estimate is the
  same as when it was measured, the height measured in an earlier list of the
  same runtime, session and list width (`rowHeightMemory.ts`).
- Once the reader left the end (`sizeAnchoring`, the scroll hook's
  `endPinningReleased`), the list keeps an anchor: the row at the viewport's
  top and its offset from it (the first row when the viewport's top is in the
  list header). A scroll moves the anchor's offset by the scroll's delta; after
  a row or the list changes size, and on each scroll, the list moves the
  viewport so the anchor keeps its offset, and takes the row now at the top
  once the anchor left the viewport. Its own writes do not move the anchor. At
  the end the scroll hook keeps the end, and the list keeps no anchor.
- On touch layouts a correction during a scroll is applied as a transform on
  the content and written as one scroll offset 150 ms after the last scroll
  event; within two viewports of the start it is written at once.
- A hidden list (an inactive KeepAlive entry) observes nothing and builds
  nothing; it keeps its rows and resumes on show.
- A renderer writes only what changed: a view compares its input before it
  touches the DOM, and the live tail's publish reaches only the tail's rows.

## Decisions

### Why rows stay in the DOM and not a virtualizer's recycled containers

LegendList unmounted rows as they left a small window and placed them
absolutely; every remount restyled, laid out and parsed Markdown again, and its
position estimates needed a set of patches (deferred size corrections, DOM order
restore, shrink on width change) that this list does not need: positions come
from normal flow. `content-visibility: auto` skips style, layout and paint of
rows off screen while their text stays in the DOM for selection, find and the
accessibility tree. Rows further than ten viewports are released so DOM memory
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

### Why rows near the viewport do not use content-visibility

A skipped row whose content changed takes its real size when the browser finds
it relevant again, at a point of the frame after the resize observer may
already have run, and a compensation that jumps the viewport can make more
skipped rows relevant whose new sizes arrive only in the next frame: one frame
painted with the reader's row moved. Rows within the build window render, and
the list turns skipping on and off itself, three viewports away.

### Why the compensation runs in the resize observer

The observer reports sizes after layout and before paint, so the viewport moves
in the frame that changed, with positions that are already final.

### Why islands are portals into one host

One `IslandHost` per transcript renders every island; an island whose element
did not change is skipped by React. Portals keep the chat's providers (theme,
i18n, the column session, runtime APIs) without wrapping each island in them,
and a commit from a layout effect or an animation frame renders before paint.
