## `packages/nsh/harness/Harness.tsx`

```tsx
import { NodePlanViewFixture } from "./fixtures/node-plan-view";
  ["node-plan-view", NodePlanViewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { NodePlanViewFixture } from "./node-plan-view";
  ["node-plan-view", NodePlanViewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/NodePlanView.tsx": {
      "module": "src/ui/node-plan-view.tsx",
      "exports": {
        "NodePlanView": "NodePlanView"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Node plan view | `views/NodePlanView.tsx` | `src/ui/node-plan-view.tsx`: selectable raw text with the translated fallback for `null` | The shared native scroller is vertical; Chromium's automatic tab stop for an overflowing viewport has no matching handoff in the shared NSH scroller. |
```

## Lifted props

None. `plan` is already required in React; it carries the `ViewedNodePlan` data shape from `@/lib/viewedNodePlan` without loading the store.

## Needs from other units

`ScrollableOverlay` and `ScrollShadow` would need to forward focus and keyboard props to their viewport to reproduce Chromium's automatic tab stop and keyboard scrolling when content overflows. Vertical scrolling is covered directly by the behavior test; the interaction manifest's steps do not include scroll gestures.
