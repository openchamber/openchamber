## `packages/nsh/harness/Harness.tsx`

```tsx
import { IpadSidebarResizeHandleFixture } from "./fixtures/ipad-sidebar-resize-handle";
  ["ipad-sidebar-resize-handle", IpadSidebarResizeHandleFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { IpadSidebarResizeHandleFixture } from "./ipad-sidebar-resize-handle";
  ["ipad-sidebar-resize-handle", IpadSidebarResizeHandleFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/IpadSidebarResizeHandle.tsx": {
      "module": "src/ui/ipad-sidebar-resize-handle.tsx",
      "exports": {
        "IpadSidebarResizeHandle": "IpadSidebarResizeHandle"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| iPad sidebar resize handle | `apps/IpadSidebarResizeHandle.tsx` | `src/ui/ipad-sidebar-resize-handle.tsx`: logical edges, controlled drag indicator, native responder callbacks | NSH uses `adjustable` and has no vertical orientation attribute. `handleProps` exposes the pointer lifecycle with native events. Sidebar width and persistence belong to the caller. |
```

## Lifted props

None. The React component already receives its label, resize state and handlers from the caller. The native `handleProps` callbacks receive `GestureResponderEvent`, including `identifier` and `pageX`.

## Interaction coverage

Both fixtures expose the same nine left/right, inactive/active, narrow, long-label and RTL states. The layout test requires each frame, hit area and indicator on both sides. The shared interaction script checks that hovering or using the keyboard leaves the indicator unchanged in LTR and RTL. The step format has no drag operation. The native behavior test drives a drag outside the hit area, checks the live indicator and physical delta, and covers release and touch cancellation. React has no disabled or keyboard activation path for this handle.

NSH grants one native responder at a time. When both sidebars are open, the first handle keeps the gesture until release. React can capture a separate finger on each handle.
