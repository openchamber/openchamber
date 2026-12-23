# work-status-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusPanelFixture } from "./fixtures/work-status-panel";
  ["work-status-panel", WorkStatusPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusPanelFixture } from "./work-status-panel";
  ["work-status-panel", WorkStatusPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusPanel.tsx": {
      "module": "src/ui/work-status-panel.tsx",
      "exports": {
        "WorkStatusPanel": "WorkStatusPanel"
      }
    },
```

## packages/nsh/theme/derived.json

```json
    "oc-glass-panel": {
      "light": "color-mix(in srgb, var(--surface-muted) 52%, transparent)",
      "dark": "color-mix(in srgb, var(--surface-muted) 50%, transparent)"
    },
    "oc-status-column": {
      "light": "color-mix(in srgb, var(--surface-foreground) 1.5%, var(--oc-chat-background))",
      "dark": "color-mix(in srgb, var(--surface-foreground) 1%, var(--oc-chat-background))"
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Work status panel | `chat/work-status/WorkStatusPanel.tsx` | `src/ui/work-status-panel.tsx`: dock and overlay, scroll restoration, empty panel and sections dialog | The host supplies section presence, layout reservation, outside-press registration and todo demand. |
```

## Lifted props

| Prop | React source and fallback |
|---|---|
| `sectionLayout` | Resolved `useWorkStatusSectionLayout()` result. The fallback uses the current surface's saved order and hidden sections without extension or availability data. |
| `renderedSections` | Count from `WorkStatusPresenceProvider`; the initial React count is one. |
| `onColumnChange` | `setWorkStatusColumn`; a docked host receives the reservation and its beside-panel state. |
| `onTodoDemand` | `useLoadSessionTodos`; runs only while the dialog is open or the visible panel allows Tasks. |
| `observeOutsidePress` | The React outside-press listener. The host must exclude the panel, its switch and associated popups when notifying the panel. Escape is handled by the panel. |
| `onOverlayDismiss` | Host close action. The fallback sets the existing overlay flag in the UI store. |

## Keyboard and accessibility

The surface has the Work status accessible name. The Choose sections icon and the all-hidden link are named buttons; Enter or Space activates them. Hover shows the icon's tooltip and keyboard focus has a ring. They are disabled in a closed or unpopulated panel. The sections dialog owns focus, Escape, and return to its opener. An outside press or Escape dismisses the overlay while its own dialog is closed.

## Needs from other units

- `work-status-section-list`: the React props including resolved layout, and a live visible-section count that the host can feed to the panel. The first section's heading needs the same end padding as the React panel's heading selector. Docked descendants need to inherit the dock surface when they compute a color explicitly; this port paints the panel and scroll fades with `oc-status-column`.
- `work-status-sections-dialog`: controlled `open` and `onOpenChange` plus focus return to the button that opened it.
- `scroll-shadow`: its `surfaceClass` already places both bands over the dock and uses a mask in the overlay, so a separate `ScrollShadowBands` export is unnecessary.
