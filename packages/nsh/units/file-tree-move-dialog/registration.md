## `packages/nsh/harness/Harness.tsx`

```tsx
import { fileTreeMoveDialogFixtures } from "./fixtures/file-tree-move-dialog";
  ...fileTreeMoveDialogFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { fileTreeMoveDialogFixtures } from "./file-tree-move-dialog";
  ...fileTreeMoveDialogFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/sidebarFilesTree/FileTreeMoveDialog.tsx": {
      "module": "src/ui/file-tree-move-dialog.tsx",
      "exports": {
        "FileTreeMoveDialog": "FileTreeMoveDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| File tree move dialog | `layout/sidebarFilesTree/FileTreeMoveDialog.tsx` | `src/ui/file-tree-move-dialog.tsx`: the pending move, both actions and the shared confirmation preference | Uses a native dialog overlay and scroll indicator instead of the DOM portal and attached popup scrollbar. The caller can supply the destination label from `treePaths.ts`. There are no React tests beside the component. |
```

## Lifted props

`targetDirectoryLabel?: string` is the display value from `components/layout/sidebarFilesTree/treePaths.ts#getDropTargetLabel`. The default derives the label from the two paths using the admitted `lib/path-utils.ts` normalizer. The preference and its setter still come from the admitted `stores/useUIStore.ts`.

## Needs from other units

The shared Dialog supplies the modal, backdrop, Escape handling and focus scope. A native `Scroll` keeps the actions reachable when the message overflows.

## Verification frames

Open each state using its ID as the fixture unit. Each gets its own viewport because the backdrop covers the window and only one modal can receive input at a time. Use 320×480 for `file-tree-move-dialog-narrow`, 320×280 for `file-tree-move-dialog-overflow`, and 1280×800 for the other states. The RTL fixture loads the Arabic catalog.
