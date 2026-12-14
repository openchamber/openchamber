# file-tree-fallback-list registration

## packages/nsh/harness/Harness.tsx

```tsx
import { FileTreeFallbackListFixture } from "./fixtures/file-tree-fallback-list";
```

```tsx
  ["file-tree-fallback-list", FileTreeFallbackListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileTreeFallbackListFixture } from "./file-tree-fallback-list";
```

```ts
  ["file-tree-fallback-list", FileTreeFallbackListFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/sidebarFilesTree/FileTreeFallbackList.tsx": {
      "module": "src/ui/file-tree-fallback-list.tsx",
      "exports": {
        "FileTreeFallbackList": "FileTreeFallbackList"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| File tree fallback list | `layout/sidebarFilesTree/FileTreeFallbackList.tsx` | `src/ui/file-tree-fallback-list.tsx`: content search results, searching, no files found, name search results (the path cut from its start, the selected row, a press opening a preview and a second press within 400 ms pinning it), the root's load error with Refresh, loading, nothing once the tree is drawn | Dragging a result (`draggable`, the internal file path type, `fileTreeDragClick`, `fileTreeMoveDrag`, `treePaths`): NSH has no HTML drag source; `onMatchDragStart`/`onMatchDragEnd` are passed to the content results unchanged. `onDoubleClick` is a second press within 400 ms (NSH has no double-click event). `fileTreeRowStateClassName`'s `[--oc-file-tree-row-fill:…]` custom properties are dropped (no CSS variables in NSH) |
```

## Lifted props

None: every value comes in as React's props; `fileTreeRowStateClassName` (`components/views/files/fileTreeRow`) is admitted.

## Unadmitted modules used

- `components/views/files/useFileContentSearch` for `fileContentMatchKey`, which `FileContentSearchResults` uses to mark the match the tree last opened, as React's results do.

## Needs from other units

- `file-content-search-results`: `FileContentSearchResults` (`state`, `activeMatchKey`, `onOpen`, `onDragStart`, `onDragEnd`, `testID`).
- `file-type-icon`: `FileTypeIcon` (`filePath`, `extension`, `class`).
