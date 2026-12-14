## `packages/nsh/harness/Harness.tsx`

```tsx
import { DiffViewToggleFixture } from "./fixtures/diff-view-toggle";
  ["diff-view-toggle", DiffViewToggleFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DiffViewToggleFixture } from "./diff-view-toggle";
  ["diff-view-toggle", DiffViewToggleFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/DiffViewToggle.tsx": {
      "module": "src/ui/diff-view-toggle.tsx",
      "exports": {
        "DiffViewToggle": "DiffViewToggle"
      },
      "values": {
        "DiffViewMode": "DiffViewMode"
      },
      "hand": true
    },
    "src/ui/diff-view-toggle.tsx#DiffViewToggle": {
      "className": {
        "to": "className",
        "classes": true
      },
      "iconClassName": {
        "to": "iconClassName",
        "classes": true
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Diff view toggle | `packages/ui/src/components/chat/message/DiffViewToggle.tsx` | `src/ui/diff-view-toggle.tsx`: controlled layout toggle with a translated tooltip | The native toolbar button does not take class overrides; `className` applies to its layout wrapper. The shared tooltip owns platform focus, hover and dismissal behavior. |
```

## Lifted props

None.

## Needs from other units

- `src/ui/action-toolbar/action-toolbar.tsx`: A toolbar button needs to accept the caller's `className` so style overrides apply directly to the control. This unit applies layout classes to a wrapping view and forwards `iconClassName` through the toolbar's `iconClass` prop.
- `src/ui/tooltip.tsx`: The shared native tooltip owns pointer and long-press behavior. For full React parity, it needs to open on visible keyboard focus of a child trigger on every desktop platform and close on Escape. Native tooltips have platform-specific focus behavior and do not handle Escape.

The React fixture tags Base UI's open portal by matching its popup and trigger open attributes. `DiffViewToggle` has no controlled tooltip prop, so the interaction fixture opens the real tooltip by hovering the button. There is no disabled, loading, empty or error branch in the React component.
