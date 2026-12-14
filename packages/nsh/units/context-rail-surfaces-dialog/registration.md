# Context rail surfaces dialog

## packages/nsh/harness/Harness.tsx

```tsx
import { contextRailSurfacesDialogFixtures } from "./fixtures/context-rail-surfaces-dialog";
  ...contextRailSurfacesDialogFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { contextRailSurfacesDialogFixtures } from "./context-rail-surfaces-dialog";
  ...contextRailSurfacesDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/layout/ContextRailSurfacesDialog.tsx": {
      "module": "src/ui/context-rail-surfaces-dialog.tsx",
      "exports": {
        "ContextRailSurfacesDialog": "ContextRailSurfacesDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Context rail surfaces dialog | `packages/ui/src/components/layout/ContextRailSurfacesDialog.tsx` | `src/ui/context-rail-surfaces-dialog.tsx`: saved group order, visibility, Show all and drag cancellation | Guest descriptors come from the caller. The shared native dialog's close button has a fixed English accessible name and no test ID. The Base UI arrow-handler guard has no native counterpart; the sortable list owns drag keys. |
```

## Lifted props

- `guestSurfaces`: result of `@/hooks/useGuestSurfaces`. Omit for the built-in panels only. The admitted `useUIStore` and surface registry own order, visibility, group membership and Workflows availability.
- `sheet`: the presentation decision from `@/lib/device` (`isMobile && !tabletLayout.enabled`). Native defaults to a sheet on phones and a modal elsewhere. A host can override that choice.

## Needs from other units

- `settings-sortable-visibility-list` owns checkbox and row activation, drag sensors, drag focus, tooltip and accessibility announcements. Each visibility row uses `${settingsItemPrefix}${item.id}` as its test ID; append `-reorder` for its handle and `-reorder-tooltip` for the tooltip. Send `onDraggingChange` at pickup, drop and cancellation; the list must consume Escape during keyboard drag so the modal stays open on that keypress. The dialog disables native Escape dismissal while held.
- `dialog/dialog` supplies the close button and focus containment. Its close button needs a translated accessibility label and a test ID; this unit uses the shared button as provided. The dialog has no React Base UI arrow handler to prevent.

## Verification frames

Each state ID is a fixture alias and mounts one live dialog. Use the width and height from `src/ui/context-rail-surfaces-dialog.states.ts` on both lanes; the narrow frame uses desktop pointer behavior, and the phone frame uses the sheet. The main reference files use `context-rail-surfaces-dialog` at 1280 × 800.

The React dialog always has built-in rows and never passes locked items. There is no empty list, disabled control, loading indicator or error view; the all-hidden warning leaves all visibility controls enabled. Mouse and touch drag sequences run in the behavior test because the interaction file's step vocabulary has no drag or touch gesture.
