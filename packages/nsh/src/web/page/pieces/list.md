# Lists

`components/list.ts` is the engine's `List` with its props and its ref. Rows stand in the page's own flow, each in a cell known by its key, with spacers for the runs that are not built. `list-rows.ts` holds heights and keys and knows no elements.

- **Place.** The browser's scroll anchoring holds the row on screen while rows above it change. A row cut by the top edge is that row: what grows inside it moves what is under it, as in the engine. It anchors to a container, and so holds nothing, after a jump into rows that were not built. `keepPlace` moves the page then. While a finger drags, nothing writes `scrollTop`: the difference waits in a margin over the rows until the finger is gone and the page rests.
- **When.** `settle` builds, measures and places before the frame is painted: in the list's `ResizeObserver`, on scroll, and right after rows come or go, because `measure()` would otherwise see a list without its new rows.
- **Jumps.** A target holds until its row is measured and in place. An animated one ends when the reader uses the wheel, a finger, the pointer or a key.
- **Selections.** `onSelectionChange` of a view around a list names the rows at both ends (`anchor`, `focus`), as the engine does. The chat's Comment, Ask and Add to chat need them.
- **Rows that stay.** Rows far off screen leave, except `keptIndices`, a row with focus and its neighbors, one under a finger, the ends of a selection, and what `keepRow(node)` holds until its answer is called. A popover opened from a row needs that.
- A list inside a row of another list watches that row too, so a size counts only for a cell the list itself holds.
- Nothing else may write the `scrollTop` of a list or set `overflow-anchor` in one.
- A text or picture that changes its height after its row was built needs no call. `lacks()` names what no list of the app uses: `horizontal`, `inverted`, `separator`, `numColumns`, `fitWidth`.
- `prepareMeasure` (`measure.ts`) runs between putting new rows in place and measuring them. What lays itself out by script, such as a Markdown table, does so in a `beforeMeasure`, or its row gets its real height a frame late.
