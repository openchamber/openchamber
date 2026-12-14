# guest-panel-content: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { GuestPanelContentFixture, GuestPanelContentTranslatedFixture } from "./fixtures/guest-panel-content";
```

```tsx
  ["guest-panel-content", GuestPanelContentFixture],
  ["guest-panel-content-translated", GuestPanelContentTranslatedFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestPanelContentFixture, GuestPanelContentTranslatedFixture } from "./guest-panel-content";
```

```ts
  ["guest-panel-content", GuestPanelContentFixture],
  ["guest-panel-content-translated", GuestPanelContentTranslatedFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/GuestPanelContent.tsx": {
      "module": "src/ui/guest-panel-content.tsx",
      "exports": {
        "GuestPanelContent": "GuestPanelContent"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| guest-panel-content | `components/layout/GuestPanelContent.tsx` | `src/ui/guest-panel-content.tsx` | Props only. The docked page keeps its requested size (`onResize` from the plugin pane) above `GUEST_SURFACE_DOCK_SIZE_MIN` and under half the panel (`max-h-[50%]`/`max-w-[50%]`); the four docks lay out as React's `flex-col`, `flex-col-reverse`, `flex-row`, `flex-row-reverse` with the border on the side that faces the surface. The size transition classes are written as React's. |
```

## Lifted props

- `page` and `surface` pass along the resolved state and actions needed by the two child units. The guest panel owns the dock placement and size.

## Needs from other units

- Not written yet, used with React's names and props: `plugin-pane` (`PluginPane`, `onResize` with a number or `null`), `guest-surface-pane` (`GuestSurfacePane`). A machine's page is the guest host's `MachineGuestPane` (`app/guests/machine-guest-pane`: `nodeId`, `guestId`, `active`, `testID`).
- A machine's mode (`machinePluginOf`) goes to `MachineGuestPane` before any other branch, as React's goes to `MachinePluginPane`, so it never reaches this computer's `PluginPane`, surface or dock.
- The fixture drives the guest catalog for both child renderers. An actual frame resize message and controls on a live surface need the plugin and surface units wired to the owner. The layout tests cover every dock, clamping, mirror order and the undocked branches.
