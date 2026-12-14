# use-file-tree-rendering registration

### packages/nsh/harness/Harness.tsx

```tsx
import { UseFileTreeRenderingFixture } from "./fixtures/use-file-tree-rendering";
  ["use-file-tree-rendering", UseFileTreeRenderingFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseFileTreeRenderingFixture } from "./use-file-tree-rendering";
  ["use-file-tree-rendering", UseFileTreeRenderingFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/view/useFileTreeRendering.tsx": {
      "module": "src/ui/use-file-tree-rendering.tsx",
      "exports": {
        "useFileTreeRendering": "useFileTreeRendering"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| File tree rendering | `views/files/view/useFileTreeRendering.tsx` | `src/ui/use-file-tree-rendering.tsx`: `useFileTreeRendering(args)` returns `treeListRef` (a view ref setter) and `renderTree(dir, depth)`, the files view's tree: a `FileRow` per node with its git status or folder badge, open and active state and the shared context-menu path, expanded folders' children, and a folder's load error row with retry | A hand-written unit (a hook that returns a render function). The row's `sticky inset-s-0 w-[100cqw]` (stays in view while the tree scrolls sideways) has no counterpart; the error row is a plain row. `t` is not an argument: the unit's text comes from NSH's `t`. `files` needs only `downloadFile` |
```

## Lifted props

| Argument | Stands for | Absent |
|---|---|---|
| `normalizePath?: (path) => string` | `normalizePath` (`components/views/files/view/fileViewPaths.ts`) | The path as given |
| `toggleWithMotion?: (path, expanded, commit) => void` | `useFileTreeDisclosure(treeListRef)` (`components/views/files/useFileTreeDisclosure.ts`), the expand and collapse animation | `commit()` at once |

The expanded check reads `tabs.expandedPathSet` instead of `useFilesViewTabsStore.getState().byRoot[root].expandedPaths` (`stores/useFilesViewTabsStore.ts`, not shared); both hold the same paths.

## Needs from other units

- view-file-row: `FileRow` with React's props.
- file-tree-row-parts: `FileTreeIndentGuides({ depth })`.
