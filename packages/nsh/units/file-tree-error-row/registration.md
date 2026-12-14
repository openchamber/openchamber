# File tree error row

## packages/nsh/harness/Harness.tsx

```tsx
import { FileTreeErrorRowFixture } from "./fixtures/file-tree-error-row";

  ["file-tree-error-row", FileTreeErrorRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileTreeErrorRowFixture } from "./file-tree-error-row";

  ["file-tree-error-row", FileTreeErrorRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/sidebarFilesTree/FileTreeErrorRow.tsx": {
      "module": "src/ui/file-tree-error-row.tsx",
      "exports": {
        "FileTreeErrorRow": "FileTreeErrorRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| File tree error row | `packages/ui/src/components/layout/sidebarFilesTree/FileTreeErrorRow.tsx` | `src/ui/file-tree-error-row.tsx` | The browser's message `title` uses a native pointer hint. A tree wider than its viewport passes `viewportWidth` in place of the CSS container query. React has no disabled retry or tests specific to this row. |
```

## Lifted props

None. The indentation calculation comes from the admitted `components/views/files/fileTreeRow.ts`. The optional `viewportWidth` supplies the containing viewport's width when the native row's immediate parent is wider. Otherwise, the row fills its parent.

## Needs from other units

`file-tree-row-parts` supplies `FileTreeIndentGuides({ depth })`. The refresh control uses a native button-role view because the landed `Button` cannot attach a tooltip to its focus target or handle a long press.

## Retry control

The visible label is the button's accessible name. Tab focuses the button and shows the hint and hover fill. Enter, Space and a press send the row's directory once. Escape closes the hint and leaves focus on the button. A touch hold shows the hint without sending a retry. React's button has no disabled, loading or selected state.

The fixtures start with the hint closed. `interactions.json` opens the real retry hint through hover and keyboard focus and exercises its dismissal and activation. The message's browser title is outside the React fixture tree; NSH shows the full message with a native hint.
