# file-content-search-results registration

## packages/nsh/harness/Harness.tsx

```tsx
import { FileContentSearchResultsFixture } from "./fixtures/file-content-search-results";
  ["file-content-search-results", FileContentSearchResultsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileContentSearchResultsFixture } from "./file-content-search-results";
  ["file-content-search-results", FileContentSearchResultsFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/views/files/FileContentSearchResults.tsx": {
      "module": "src/ui/file-content-search-results.tsx",
      "exports": {
        "FileContentSearchResults": "FileContentSearchResults"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| FileContentSearchResults | `components/views/files/FileContentSearchResults.tsx` → `src/ui/file-content-search-results.tsx` | The `<li>` rows are views in the caller's list (NSH has no `listitem` role). A double press is the press event's `clickCount` of 2: the row opens on each press and pins on the second, as React's `onClick` twice plus `onDoubleClick`. Dragging a match out (`draggable`, `onDragStart`, `onDragEnd`) is not ported: NSH views have no drag source; the props are dropped. `fileTreeRowStateClassName` is written out without its `--oc-file-tree-row-fill` property, which only the file tree's row menus read. The row's `title` is a tooltip; `data-file-tree-path` has no counterpart. The active row reports `selected` to accessibility. |
```

## Lifted props

- `fileContentMatchKey?: (match) => string`: `components/views/files/useFileContentSearch` `fileContentMatchKey` (not in shared-modules.json). Absent: no row is marked active.

## Needs from other units

- `file-content-match-summary`: `FileContentMatchSummary` (`match`).

## React fixture

Each state wraps the rows in a `<ul>` (React's caller does); rows are tagged in order by `resultRowIds`, and each match's button as `-button`.
