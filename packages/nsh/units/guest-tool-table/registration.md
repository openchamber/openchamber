## `packages/nsh/harness/Harness.tsx`

```tsx
import { GuestToolTableFixture } from "./fixtures/guest-tool-table";
  ["guest-tool-table", GuestToolTableFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { GuestToolTableFixture } from "./guest-tool-table";
  ["guest-tool-table", GuestToolTableFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/GuestToolTable.tsx": {
      "module": "src/ui/guest-tool-table.tsx",
      "exports": {
        "GuestToolTable": "GuestToolTable"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Guest tool table | `packages/ui/src/components/chat/message/parts/GuestToolTable.tsx` | `src/ui/guest-tool-table.tsx`: read-only table with shared column widths, wrapping cells, horizontal overlay scrolling, and a translated count after 200 rows | The native scrollbar thumb is its painted fill; React measures a thumb with transparent hit padding. The browser's cross-cell clipboard formatting has no native table-specific equivalent; native text selection still spans cells. |
```

## Lifted props

None. `readPath` and `stringifyTemplateValue` come from the admitted `@/lib/guests/tool-presentation` module.

## Needs from other units

None. `OverlayScroll` provides the horizontal viewport and scrollbar. The landed `ScrollableOverlay` has a vertical viewport and always reserves a gutter.

## Fixture and input

The capped fixture crops the table from the top so row 200 and the French count fit in the viewport. Both fixtures still render all 200 rows.

Only an overflowing viewport takes Tab focus. Left and Right scroll it, and Tab leaves it. The table, rows, headers and cells use their read-only accessibility roles. Headers and cells take their names from their text. The overlay thumb is hidden from the accessibility tree.
