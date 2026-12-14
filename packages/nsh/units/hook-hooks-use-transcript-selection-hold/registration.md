# useTranscriptSelectionHold for NSH

Port of `packages/ui/src/hooks/useTranscriptSelectionHold.ts` to `src/ported/hooks/useTranscriptSelectionHold.ts`. The export keeps its name; it runs under `useHook` (`src/state/hooks`).

## What was replaced

| React | NSH |
|---|---|
| `document`'s `selectionchange` listener and `document.getSelection()` | The `selection` argument: the latest `onSelectionChange` event of the transcript's `selectable` view (`text`, `anchor`, `focus`). The caller keeps it in a signal and passes its value. |
| `engine.rowKeyOfNode(selection.anchorNode / focusNode)` | `selection.anchor?.key` / `selection.focus?.key`: NSH names the `List` item each end is in by its key. |
| `scroller: HTMLElement` and `scroller.contains(node)` | Gone. The event comes only from the transcript's own selectable view, so a selection with neither end in a row is inside the transcript and keeps the hold, as React does for ends inside the scroller. A cleared selection (`text` empty) releases the hold. |
| `engineRef: RefObject<TranscriptList>` | `RefObject<TranscriptSelectionHoldEngine>`: `hold`, `indexOfKey` and `rows` keys, which `TranscriptList` satisfies structurally. |
| Closure state of one `useEffect` per scroller | `useRef` for the held keys and their release, an effect per selection change, and a cleanup on unmount or engine change. |

The order of a hold change is React's: take the new hold, then release the previous one, so rows held by both never drop out.

## Not ported

- The repair of a hidden anchor (`fixedEnd`, `isHidden`, `caretRect`, `document.elementFromPoint`, `selection.setBaseAndExtent`). In the browser, recycling the anchor's row can move the anchor to a visible node, and the hook puts it back. NSH reports each end by its list item key and offset, so there is no DOM node to lose. If the native list also drops a selection end when it recycles an item, that belongs in the native selection, not in JS.

## Who should import it

- `hooks/useTranscriptList.ts` is the only importer in packages/ui. It is not a unit in the map: it drives the DOM transcript engine. NSH's transcript (`src/chat/Transcript.tsx`, a native `List` with Rust rows) would call this hook only if its list virtualizes selected rows away. It should pass its `List`'s selection event and an engine over its row keys.

## Tests

packages/ui has no test of this hook. `tests/ported/hooks/useTranscriptSelectionHold.test.ts` hosts it on the hooks layer with a fake engine. It covers: holding the rows between the ends in either direction; growing a hold by taking the new one before releasing the old; no second hold of the same rows; an end outside the rows widening from the rows already held; a selection with no end in a row changing nothing; a cleared selection releasing; unknown keys holding nothing; and release on unmount.
