# guest-attach-dialog registration

### packages/nsh/harness/Harness.tsx

```ts
import { GuestAttachDialogFixture } from "./fixtures/guest-attach-dialog";
  ["guest-attach-dialog", GuestAttachDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestAttachDialogFixture } from "./guest-attach-dialog";
  ["guest-attach-dialog", GuestAttachDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/GuestAttachDialog.tsx": {
      "module": "src/ui/guest-attach-dialog.tsx",
      "exports": {
        "GuestAttachDialog": "GuestAttachDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| guest-attach-dialog | `components/layout/GuestAttachDialog.tsx` | `src/ui/guest-attach-dialog.tsx` | The guest comes from `useGuestsStore` through the state binding; the description follows the item kind as React's. A phone or tablet (NSH's `platform.idiom`) gets `MobileFullscreenSurface`, the tablet as its dialog variant, where React asks `isMobileSurfaceRuntime()` and `useTabletLayout()`. Not ported: `registerBackLayer` (`lib/mobileBackLayers`, not admitted; NSH's back button reaches the surface's own close). The fixture shows one dialog at a time, by the `state` parameter. React has no tests of this component. |
```

## Lifted props

None.

## Needs from other units

- mobile-fullscreen-surface: `MobileFullscreenSurface` (`open`, `onClose`, `variant`, `title`, `ariaLabel`, `disableEscapeDismiss`, children) closing on the back button.
- plugin-pane: `PluginPane` (`mode`, `surface`, `item`, `onDismiss`, `onAttach`, `onSessionStarted`).
