# Session menu slots

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionMenuSlotsFixture } from "./fixtures/session-menu-slots";
  ["session-menu-slots", SessionMenuSlotsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionMenuSlotsFixture } from "./session-menu-slots";
  ["session-menu-slots", SessionMenuSlotsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/sessionMenuSlots.tsx": {
      "module": "src/ui/session-menu-slots.tsx",
      "exports": {
        "contextSessionMenuSlots": "contextSessionMenuSlots",
        "dropdownSessionMenuSlots": "dropdownSessionMenuSlots"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Session menu slots | `session/sidebar/sessions/sessionMenuSlots.tsx` | `src/ui/session-menu-slots.tsx`: dropdown and context slot sets with composable submenu trigger and content | The native menu owns the popup and its scrollbar. The submenu inherits the parent popup's fill, and its content class, style and ref apply inside that popup. DOM click events and render overrides have no native counterpart. |
```

## Lifted props

None. `usePopupScrollerRef` combines a DOM scroller ref and the caller ref for an attached scrollbar. The native submenu manages overflow itself and passes the caller's ref to the content view.

## Needs from other units

- The shared dropdown and context menu units have a fused submenu with a string label. A composable submenu needs a trigger element, an independently styled popup, and a way to register its trigger in the parent menu's keyboard navigation. This unit uses `nsh/base`'s `Submenu` for the split slots, so ordinary keys, hover, selection and dismissal go through the native menu. An isolated shared Ctrl+N/P registry keeps its navigation inside the focused submenu; Ctrl+N/P on the parent still skips the split trigger. NSH's popup inherits the parent menu's chrome, including its fill, so the context submenu cannot use React's opaque fill independently. Popup classes and styles land on the content view; Base UI's trigger `openOnHover` and delay overrides have no native counterparts.
- Native item selection has no DOM event. The slot keeps `onClick`, dropdown `onSelect`, and `closeOnClick`; event coordinates, `preventDefault()` and `asChild`/`render` are unavailable through the shared item. An owner that anchors a second popup on selection needs a native view anchor.

## Fixtures

The static context state opens the real React menu with a context event at the trigger's start edge. The other open states use root or submenu props. Interaction captures can select their `from` state with the React `state` query parameter and the NSH `state` host parameter so only that menu handles keys.

The React source has no tests named `sessionMenuSlots*.test.tsx` and owns no loading, error or selected-state branches. The fixture tests the role, label and disabled behavior of the actual shared controls.
