# Detached panel rail registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { DetachedPanelRailFixture } from "./fixtures/detached-panel-rail";
  ["detached-panel-rail", DetachedPanelRailFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DetachedPanelRailFixture } from "./detached-panel-rail";
  ["detached-panel-rail", DetachedPanelRailFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/DetachedPanelRail.tsx": {
      "module": "src/ui/detached-panel-rail.tsx",
      "exports": {
        "DetachedPanelRail": "DetachedPanelRail"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "picture-in-picture-2",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_picture_in_picture_2 from "./picture-in-picture-2.svg";
  "picture-in-picture-2": icon_picture_in_picture_2,
```

## `packages/nsh/theme/derived.json`

```json
    "detached-rail-selected": { "over": ["var(--interactive-selection)", "var(--oc-chat-background)"] },
    "detached-rail-selected-focus": { "over": ["var(--interactive-hover)", "var(--oc-chat-background)"] },
```

Regenerate `packages/nsh/theme/themes/*.theme.json` from these entries during batch verification. The selection and focus layers each replace the gradient over the chat background.

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Detached panel rail | `layout/DetachedPanelRail.tsx` | `src/ui/detached-panel-rail.tsx`: both orientations, window actions and tooltips | The host supplies window actions. NSH has no per-part theme override for `icon-rail`. The native tooltip cannot stay open by taking pointer input itself. |
```

## Lifted props

- `showContextPanelWindow?: () => void` delegates to the window owner's `showContextPanelWindow` from `@/lib/contextWindow/owner`. Without an owner, pressing the control has no effect, as in React.
- `bringContextPanelBack?: () => void` delegates to the window owner's `bringContextPanelBack` from the same module. The default is the same no-op.

## Fixture behavior

The React fixture starts the real context-window owner with a local stand-in for the browser window. Both fixtures accept the no-owner case. A touch or pen hold opens the hint without invoking the window action, including touch on a desktop. Native tooltips still cannot stay open when the pointer moves from the rail into the hint itself.
