## `packages/nsh/harness/Harness.tsx`

```tsx
import { HunkActionsFixture } from "./fixtures/hunk-actions";
  ["hunk-actions", HunkActionsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { HunkActionsFixture } from "./hunk-actions";
  ["hunk-actions", HunkActionsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/HunkActions.tsx": {
      "module": "src/ui/hunk-actions.tsx",
      "exports": {
        "HunkActions": "HunkActions"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "arrow-go-back",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
  "arrow-go-back": icon_arrow_go_back,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| HunkActions | `views/git/HunkActions.tsx` | `src/ui/hunk-actions.tsx` | The diff passes `actionOffset` in points in place of its inherited CSS variable. Native press dispatch takes the nearest control; there is no DOM pointer propagation or `data-hunk-actions` attribute. The capsule uses focus-within to reveal its controls and the shared tooltip follows native focus and dismissal behavior. |
```

## Lifted props

- `actionOffset?: number` replaces the inherited `--oc-hunk-action-offset` set by `components/views/pierreDiff/useHunkActionTargets.ts`. It defaults to 4 points.

## Needs from other units

- `Tooltip` opens on hover and long press. For keyboard parity it needs to open when a nested trigger button takes keyboard-visible focus, including on macOS, and close on Escape without moving focus. The shared tooltip is used as shipped.
- `Button` has no pointer-down event. NSH routes action presses to the nearest pressable, which keeps the action from also pressing the diff row. There is no separate DOM pointer-down propagation to cancel.
