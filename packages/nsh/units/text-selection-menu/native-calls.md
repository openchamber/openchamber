# text-selection-menu native calls

`TextSelectionMenu` reads the selection through one adapter, `textSelection?: NativeTextSelection` (exported from `src/ui/text-selection-menu.tsx`). The test-build owner implements it on top of NSH's text selection. Every rect is in the root view's points (the coordinates of `onSelectionChange`'s `pageBounds` and of `Overlay`), the space the menu is placed in.

What NSH has today and covers part of this: a `selectable` view's `onSelectionChange({ text, start, bounds, pageBounds, anchor, focus, dragging })`, and `ViewRef.clearSelection()`. What it lacks: watching a selection from a container that is not itself the `selectable` view, the selection's markdown, the message it is in, one rect per selected line, re-measuring after a scroll, a quote anchor, and a typed character outside an input.

```ts
type TextSelectionRect = { left: number; top: number; width: number; height: number };

type TextSelectionEvent =
  | { type: "selection"; text: string; markdownText?: string; rect?: TextSelectionRect; messageId?: string | null;
      anchor?: ChatQuoteAnchor | null; dragging?: boolean; frame?: boolean; dismiss?: boolean; clear?: () => void }
  | { type: "moved" }
  | { type: "typed"; text: string };

type NativeTextSelection = {
  observe(container: ViewRef, options: { answerSelection: boolean; frameSelections: boolean },
          listener: (event: TextSelectionEvent) => void): () => void;
  measure(container: ViewRef): TextSelectionRect | null;
  hasSelection(container: ViewRef): boolean;
  clear(container: ViewRef): void;
  lineRects?(container: ViewRef): readonly TextSelectionRect[] | null;
  captureAnchor?(container: ViewRef): ChatQuoteAnchor | null;
  boundary?(container: ViewRef): { top: number; bottom: number } | null;
};
```

| Call | Signature | Replaces in React | Depends on it |
|---|---|---|---|
| `observe` → `selection` event | `listener({ type: "selection", text, markdownText, rect, messageId, dragging })` on every change of the selection the container owns, and once with `text: ""` when it leaves the container or empties. `text` is what a copy gives; `markdownText` the selection as markdown (`rangeToMarkdown`); `rect` the box around it; `messageId` the `data-message-id` of the message the selection starts in. With `answerSelection` the container owns a selection whose answer root (`answerRootOfSelection`) is inside it; without, the rule of `ownsSelection` (a selection in a nested page card or prompt is not this menu's). Unsubscribe by the returned function | `document` `selectionchange`, `window.getSelection()`, `selection.toString()`, `getRangeAt(0)`, `ownsSelection`, `answerRootOfSelection`, `resolveShadowSelectionRange` + `getBoundingClientRect`, `rangeToMarkdown`, `closest('[data-message-id]')` | Every state: the menu opens only from this event |
| `observe` → `dragging` | `dragging: true` while a pointer or handle drag extends the selection (also the moment a press lands in the container), then a report with `dragging: false` once it ends | `mousedown` on the container (sets dragging, hides the menu) and `document` `mouseup` with its 10 ms recheck | The menu hiding while dragging and reopening on release; NSH's `onSelectionChange` already has `dragging` |
| `observe` → frame report | `listener({ type: "selection", frame: true, text, rect, anchor, clear, dismiss })` for a selection a page frame inside the container reports, only when `frameSelections`. `rect` is already in root points (the frame's box plus the page's rect, `frameRectInApp`); `clear` clears it in the page; `dismiss: true` means another page took the selection over | `onFrameSelection` (`openchamber:frame-selection` events from `HtmlRenderFrame`'s iframe) | Both fixtures open the menu this way; tests "a selection a page frame reports opens the menu", the clear and takeover cases |
| `observe` → `moved` | `listener({ type: "moved" })` when the selection's box moves without the selection changing: a scroll of any scroll view around it, the message redrawn (the quote found again, `useCommentAnchorRestore`), a resize | `document` `scroll` (capture) with a frame throttle, `useCommentAnchorRestore`'s `onRestored` | The menu following its selection while scrolling; `anchorVisible` hiding it when the selection leaves the chat's boundary |
| `observe` → `typed` | `listener({ type: "typed", text })` for a printable key with no Ctrl, Cmd or Alt, outside an input, an editable text and an IME composition, typed while the menu is shown; the native side consumes it only when the menu takes it (the menu then opens the comment with that character) | `window` `keydown` + `getTypeToCommentText` (`lib/typeToComment`) | Interaction `text-selection-menu-desktop-typed-comment`; test "typing over a shown menu opens the comment" |
| `measure` | The current box of the selection (or, in comment mode, of the quote it held) in root points; `null` once there is none | `pending.range.getBoundingClientRect()` / `measureRect()` in `followAnchor` | Following on `moved`; placement `above`/`below` |
| `hasSelection` | Whether the container still owns a non-empty selection | `window.getSelection()?.toString().trim()` in the outside-press handler | A press outside the menu closes it only when nothing is selected (or in comment mode, or for a frame selection) |
| `clear` | Clears the selection the container owns; the `selectable` view then reports `""` | `window.getSelection()?.removeAllRanges()` | Ask, Read aloud, Comment, approval and Add to notes clearing the selection; NSH's `ViewRef.clearSelection()` on the selectable view does this |
| `lineRects` | One rect per selected line, root points | `useCommentQuoteRects` (`range.getClientRects()`) | The comment highlight (`<id>-highlight-<n>`); absent, the whole selection's rect is marked |
| `captureAnchor` | The quote's `ChatQuoteAnchor` (text, prefix, suffix, start, and the page part for a page) of the current selection inside the message, as `captureChatQuoteAnchor(roots, range)` builds it | `captureChatQuoteAnchor`, `findChatQuoteRoots` | The anchor a comment or an approval files with its quote, which marks it in the message later |
| `boundary` | Top and bottom of the scroll view that bounds the menu (the chat transcript, or a view marked as the menu's boundary) in root points; `null` when there is none | `containerRef.current.closest('[data-scrollbar="chat"], [data-selection-menu-boundary]').getBoundingClientRect()` | Placement below when there is no room above inside the chat; hiding the menu while its selection is scrolled out |

React behaviour when `textSelection` is absent: nothing is ever selected, so the menu stays closed (`position.show` false), which is what React draws with an empty selection.
