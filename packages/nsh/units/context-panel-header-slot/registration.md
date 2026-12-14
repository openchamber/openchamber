# `packages/nsh/harness/Harness.tsx`

```tsx
import { ContextPanelHeaderSlotProviderFixture } from "./fixtures/context-panel-header-slot";

  ["context-panel-header-slot", ContextPanelHeaderSlotProviderFixture],
```

# `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ContextPanelHeaderSlotProviderFixture } from "./context-panel-header-slot";

  ["context-panel-header-slot", ContextPanelHeaderSlotProviderFixture],
```

# `packages/nsh/ui-units.json`

```json
    "components/layout/contextPanelHeaderSlot.tsx": {
      "module": "src/ui/context-panel-header-slot.tsx",
      "exports": {
        "ContextPanelHeaderSlotProvider": "ContextPanelHeaderSlotProvider",
        "ContextPanelHeaderToolbar": "ContextPanelHeaderToolbar"
      }
    },
    "components/layout/contextPanelHeaderSlotContext.ts": {
      "module": "src/ui/context-panel-header-slot.tsx",
      "exports": {},
      "values": {
        "useInContextPanelHeader": "useInContextPanelHeader"
      }
    },
```

# `packages/nsh/DOCUMENTATION.md`

```md
| Context panel header slot | `layout/contextPanelHeaderSlot.tsx` | `src/ui/context-panel-header-slot.tsx`: the header renders a slot signal; a null provider keeps the toolbar inline | DOM portal targets and `data-context-panel-toolbar` have no native node or attribute. The header reads the slot's entries to decide when to show its fallback title. No adjacent React test. |
```

## Header owner

Create the target with `createContextPanelHeaderSlot()`, render `{slot()}` inside the header, and pass `value={slot}` to the provider for the active surface. Show the fallback title when `slot().length === 0`. Leave the toolbar unmounted when the title should remain: a mounted toolbar with null children still fills the slot, as it does in React. Pass `null` to keep a surface inline, including one nested inside an active provider. Import `useInContextPanelHeader` from this unit in NSH so it reads the native provider.

## Lifted props

None. The existing `value` prop takes an NSH slot signal or `null` in place of the DOM element or `null`.

## Needs from other units

None.
