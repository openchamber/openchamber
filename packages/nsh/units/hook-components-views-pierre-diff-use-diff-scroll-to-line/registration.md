# useDiffScrollToLine for NSH

`packages/ui/src/components/views/pierreDiff/useDiffScrollToLine.ts` is not ported. It scrolls Pierre's DOM diff: it searches the diff's shadow root for `[data-line]` rows, calls `scrollIntoView` on a row or its current find mark, and drives `@pierre/diffs`' `VirtualizedFileDiff` and `Virtualizer` (`getLinePosition`, `markDOMDirty`, `scrollTo`, `revealLine`). In NSH the diff is the native `DiffView` (`nsh/base`), so none of those objects exist; `pierre-diff-viewer` is hand work with that view (`DOCUMENTATION.md`, *react-dom in NSH*).

## What NSH needs

`DiffViewRef` can scroll to a change (`goToHunk`), a file (`scrollToFile`) and the next or previous change, but not to a line. The port of this hook is one call once it can:

- `scrollToLine(target: { lineNumber, side: "additions" | "deletions", align?: "start" | "center" }): boolean` on `DiffViewRef`, scrolling the line of that side into view (revealing it when collapsed unchanged lines hide it) and returning whether the line exists.

With it, `useDiffScrollToLine` becomes: clear `pendingCodeScrollRef` and return `true` when the view scrolled; return `false` when the line is outside a partial patch (the React `isWithinHunk` and `fileDiff.isPartial` checks, which are pure and can be kept).

Until then, `goToHunk` on the change that contains the line lands on that change's first row, not the line; that is a behavior difference, so it is not shipped as the port.

## Lifted props

None; nothing is ported.

## Tests

packages/ui has no test of this hook.

## Importers

- `pierre-diff-viewer` (`components/views/PierreDiffViewer.tsx`)
