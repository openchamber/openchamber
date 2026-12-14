# Row drag preview

## `packages/nsh/harness/Harness.tsx`

```tsx
import { RowDragPreviewFixture } from "./fixtures/row-drag-preview";
  ["row-drag-preview", RowDragPreviewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { RowDragPreviewFixture } from "./row-drag-preview";
  ["row-drag-preview", RowDragPreviewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/RowDragPreview.tsx": {
      "module": "src/ui/row-drag-preview.tsx",
      "exports": {
        "RowDragPreview": "RowDragPreview"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Row drag preview | `session/sidebar/RowDragPreview.tsx` | `src/ui/row-drag-preview.tsx`: clipped sidebar surface and tile tint over a visual copy of the row | Native Shell cannot clone a DOM element or make arbitrary mounted controls inert. The drag owner supplies a visual-only JSX `copy`; pointer input and accessibility skip the preview. Drag gestures and bounds belong to the caller (`rowDrag.ts`, `rowDrag.test.ts`). |
```

## Lifted props

`copy` carries the visual snapshot produced by the caller (`copyDragSource` in
`packages/ui/src/components/session/sidebar/rowDrag.ts`). React passes a cloned
DOM `Element`; Native Shell takes the equivalent visual-only JSX. Pass a
fresh snapshot with no focusable controls, handlers or effects. The caller
omits the preview when it has no snapshot, as in React.
