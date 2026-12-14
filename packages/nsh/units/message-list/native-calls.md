# message-list: native calls

What the message list needs from NSH or `openchamber-native` that NSH 0.9.0 does not give, with the signature the unit assumes. Each comes in through the optional `native` prop (`MessageListNative` in `src/ui/message-list.tsx`) or a slot; without it the unit does what React does when the DOM has nothing to report.

Already in NSH and used as is: `List` (`initialScrollAtEnd`, `stickyHeaderIndices`, `maintainVisibleContentPosition.autoscrollToBottomThreshold`, `onScroll` with `contentSize` and `size`), `ListRef.scrollToIndex` / `scrollToOffset` / `scrollToEnd`, and `ListRef.measureScrollPosition()` for the reading position (anchor capture and restore).

## 1. Row geometry: `rowLayout`

```ts
rowLayout(list: ListRef, index: number): { offset: number; size: number } | null
```

- Synchronous. `offset`: the row's start along the list's axis, in content points, from the first row's start (React: `carrierTop(slot) - listTop()`); `size`: its measured height, or its estimate when not measured. `null` for an index outside the list.
- Native shape it maps to: `ListRef.layoutOfIndex(index)`, read from the list's own layout of this turn, as `measureScrollPosition` is but synchronous.
- Replaces: `TranscriptList.getState().positionAtIndex` / `sizeAtIndex` (DOM `getBoundingClientRect` of each row slot).
- Depends on it: `TimelineListHandle.getState()` from `registerList`, which `useChatTimelineScroll` and `timelineScrollAnchoring.getRowBottom` read to keep the last prompt in place and to place the composer gap. Absent: `undefined`, React's value for a row that is not built.

## 2. Selection inside the transcript (slot `selectionMenu`)

```ts
PartText onSelectionChange(event: { partId: string; messageId: string; start: number; end: number; text: string; bounds: Bounds } | null): void
PartText.select(partId: string, start: number, end: number): void
PartText.clearSelection(): void
```

- A text selection inside one rendered part, with its UTF-16 range, its text and its bounds in the list's coordinates; `null` when it ends. A selection across rows reports each part's range (`messageId`, `partId` per range).
- Replaces: `TranscriptSelectionMenu`'s `document.getSelection()` and `Range.getBoundingClientRect()` on the scroller, and the selection hold `useTranscriptSelectionHold` keeps while rows recycle.
- Depends on it: the selection menu (quote, comment, copy) a `transcript-selection-menu` unit draws into `selectionMenu`, and keeping a selection when its row scrolls out and back. Absent: no menu.

## 3. Hold a row while it is used: no prop

```ts
ListRef.holdRow(key: string): () => void
```

- Keeps the row with `key` built (not recycled) until the returned release runs.
- Replaces: `hub.setRowHolder` / `TranscriptList.hold([key])`, which React uses while an island popup (tool output, image preview) is open over a row.
- Depends on it: a popup from a row staying open when the row scrolls out of view. `chat-message` opens its own native overlays, so this is listed for parity; nothing in the unit calls it yet.

## 4. Hover while scrolling: no prop

- The list does not apply `hover:` styles to the rows under a still pointer while it scrolls, and applies them again on the next pointer move.
- Replaces: `useScrollHoverPause` (a scroller attribute that turns hover off during scroll).
- Depends on it: rows' hover colors during a wheel scroll in the layout lanes' hover states. Absent: NSH's own behaviour.
