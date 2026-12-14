# components/layout/sidebarFilesTree/useVirtualFileTree.ts

NSH port: `src/ported/components/layout/sidebarFilesTree/useVirtualFileTree.ts`. Same export and return fields, plus `treeWidth`, `onTreeScroll`, `onTreeViewportLayout` and `onTreeListLayout`; the virtualizer's arithmetic is exported for the tests, and `FileTreeListHandle` for the toggle hook.

## Replaced

| React | NSH |
|---|---|
| `@tanstack/react-virtual`'s `useVirtualizer` over the DOM scroll element | the same arithmetic for one lane in the module (measurements from `scrollMargin`, nearest-start range, `defaultRangeExtractor` with 12 rows of overscan, total size, `scrollToIndex` offsets for `auto` and `center` clamped to the content), over a windowed range from `onScroll`. A scroll renders again only when it changes the drawn range |
| `setTreeScrollElement(HTMLElement)` | `setTreeScrollElement(ScrollRef \| null)` as the tree `Scroll`'s `ref`, with `onTreeScroll` as its `onScroll` and `onTreeViewportLayout` as its `onLayout` |
| `attachTreeList(HTMLUListElement)`; `treeListRef` holds the `<ul>` | `attachTreeList(ViewRef \| null)` as the list view's `ref`; `treeListRef` holds a `FileTreeListHandle` whose `mountedRowPaths()` gives the drawn rows' disclosure paths, which React's toggle read with `querySelectorAll('[data-tree-disclosure-path]')` |
| `measureRow` as each `<li>`'s ref (ResizeObserver per row) | `measureRow(index, bounds)` from each drawn row's `onLayout`. A zero height keeps the cached or estimated size, a node row's height becomes the estimate for unmeasured node rows, a size change of a row above the viewport scrolls by the difference |
| the list's offset: `getBoundingClientRect` of list and scroller plus `scrollTop`, when they attach | `measure()` of both when they attach: the page positions' difference plus the scroll offset |
| `--oc-file-tree-width` written on the list's style, one write per frame | `treeWidth`: the widest row wider than the list (`onTreeListLayout` gives the list's width), one write per frame |
| `handleTreeFocus(FocusEvent)` reading the row from `event.target.closest('[data-tree-row-path]')` | `handleTreeFocus(rowPath)` from each row's `onFocus` (or `onFocusIn`) |
| `handleTreeBlur(FocusEvent)`, ignoring focus that stays in the list | `handleTreeBlur()` from the list's `onFocusOut`, which fires only when the focus leaves the list |
| reveal: skip while `offsetParent === null`; centre a row not drawn or wholly outside the viewport by its DOM rect, else `auto` | skip while the scroll view has no height; the same decision from the drawn range and the measured rows |
| `requestAnimationFrame` | NSH's global `requestAnimationFrame` |

Rows, pinned rows (`moveDragPath`, the focused row, `slidingRowPaths`) and the reveal-once-per-selection rule are React's code unchanged, with packages/ui's `buildFileTreeRows` and `withPinnedRowIndexes`.

## Not ported

- The virtualizer's follow-up after `scrollToIndex` when the target's size was still an estimate (it re-scrolls across frames once the row measures). The port scrolls once with the sizes it has; the tree's rows are one height, so the estimate is the measured size after the first row.
- Restoring `scrollLeft` around the width remeasure: NSH's `Scroll` has one axis, so the tree does not scroll sideways. `treeWidth` is kept for a consumer that draws rows to the widest one.
- React measures every drawn row again with the width variable released; NSH keeps each row's last reported width and drops those no longer wider than the list.
- Focus moving inside the list onto a view that is no row: React clears the focused row, NSH keeps the last one until the focus leaves the list.

## Tests

`tests/ported/components/layout/sidebarFilesTree/useVirtualFileTree.test.tsx`: packages/ui's five cases (a row not drawn lands centred, a drawn row off screen lands centred, centring stays in bounds, a clipped row moves only enough, rows on screen keep the position) on the same geometry, run on the port's arithmetic instead of happy-dom's layout, plus the drawn window and overscan.

## Importers

- `components/layout/SidebarFilesTree.tsx`.
