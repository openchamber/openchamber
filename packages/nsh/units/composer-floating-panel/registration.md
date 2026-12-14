# composer-floating-panel registration

## packages/nsh/harness/Harness.tsx

```
import { ComposerFloatingPanelFixture } from "./fixtures/composer-floating-panel";
  ["composer-floating-panel", ComposerFloatingPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ComposerFloatingPanelFixture } from "./composer-floating-panel";
  ["composer-floating-panel", ComposerFloatingPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/ComposerFloatingPanel.tsx": {
      "module": "src/ui/composer-floating-panel.tsx",
      "exports": {
        "ComposerFloatingPanel": "ComposerFloatingPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ComposerFloatingPanel | `components/chat/composer/ui/ComposerFloatingPanel.tsx` | `src/ui/composer-floating-panel.tsx` | `.chat-input-column` is drawn as a centered column at most 48rem wide with 16 pt side padding (React's padding is `clamp(0.75rem, 2.5vw, 1rem)`, 16 px from a 640 px wide window). `.oc-glass-popover` and `.oc-glass-floating` are the glass popover fill with its backdrop blur, the floating shadow and the floating hairline edges, as the tooltip card draws them. The clearance the panel publishes to the composer column (`composerInsetReaders`, through `[data-composer-bound]` in the DOM) is reported through `onClearanceChange` from the panel's laid-out height plus its 12 pt gap, and withdrawn with `null` when the panel goes. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `onClearanceChange` | `publishFloatingPanelClearance(column, …)` / `withdrawFloatingPanelClearance(column)` of `components/chat/composer/state/composerInsetReaders` (not shared); `null` withdraws |
| `initialTailReserve` | `readFloatingPanelTailReserve(column)`, read once when `holdReserve` is set; absent: 0 |

## Needs from other units

- `glass-popup-motion` (not written yet): `GlassPopupMotion` with React's `className` and children.
- The composer that hosts the panel counts mounted panels per column (React's `mountedPanels` and `data-floating-panel`); with `onClearanceChange` that bookkeeping belongs to the host.
