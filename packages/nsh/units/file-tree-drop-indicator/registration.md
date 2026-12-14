# File tree drop indicator registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileTreeDropIndicatorFixture } from "./fixtures/file-tree-drop-indicator";
  ["file-tree-drop-indicator", FileTreeDropIndicatorFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FileTreeDropIndicatorFixture } from "./file-tree-drop-indicator";
  ["file-tree-drop-indicator", FileTreeDropIndicatorFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/sidebarFilesTree/FileTreeDropIndicator.tsx": {
      "module": "src/ui/file-tree-drop-indicator.tsx",
      "exports": {
        "FileTreeDropIndicator": "FileTreeDropIndicator"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "folder-received",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_folder_received from "./folder-received.svg";
  "folder-received": icon_folder_received,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| File tree drop indicator | `layout/sidebarFilesTree/FileTreeDropIndicator.tsx` | `src/ui/file-tree-drop-indicator.tsx`: upload target, spinning upload progress, and move target; upload takes precedence | The DOM `title` does not open a tooltip because the indicator ignores pointer events. The translated path remains in the accessible text. No React tests for this component. |
```

## Lifted props

None.

## Needs from other units

None.
