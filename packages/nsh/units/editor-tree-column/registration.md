# Editor tree column

## packages/nsh/harness/Harness.tsx

```tsx
import { EditorTreeColumnFixture } from "./fixtures/editor-tree-column";
  ["editor-tree-column", EditorTreeColumnFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { EditorTreeColumnFixture } from "./editor-tree-column";
  ["editor-tree-column", EditorTreeColumnFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/EditorTreeColumn.tsx": {
      "module": "src/ui/editor-tree-column.tsx",
      "exports": {
        "EditorTreeColumn": "EditorTreeColumn"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Editor tree column | `layout/EditorTreeColumn.tsx` | `src/ui/editor-tree-column.tsx`: keeps the tree mounted, resizes with the native responder, and saves the last width on release, cancellation or window blur | NSH has no vertical `separator` role. The grip is a non-tab-stop `adjustable` control with screen-reader resize actions. |
```

## Lifted props

- `layoutDirection?: "ltr" | "rtl"` replaces the element direction lookup from `@/lib/i18n` when the column is in a subtree with a different direction. Without it the column uses the current NSH locale direction.

`@/stores/useUIStore` is already admitted. NSH responder and window lifecycle events replace `@/hooks/useWindowPointerRelease`, so the caller supplies no release handler.

## Needs from other units

None.

The comparison step list can hover but cannot drag or interrupt a pointer gesture. The headless tests use a held drag, release and a lifecycle change for those paths.
