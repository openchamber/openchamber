# Session activity indicator registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionActivityIndicatorFixture } from "./fixtures/session-activity-indicator";
  ["session-activity-indicator", SessionActivityIndicatorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionActivityIndicatorFixture } from "./session-activity-indicator";
  ["session-activity-indicator", SessionActivityIndicatorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/SessionActivityIndicator.tsx": {
      "module": "src/ui/session-activity-indicator.tsx",
      "exports": {
        "SessionActivityIndicator": "SessionActivityIndicator"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "circle",
  "terminal",
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_circle from "./circle.svg";
import icon_terminal from "./terminal.svg";
import icon_timer from "./timer.svg";
  "circle": icon_circle,
  "terminal": icon_terminal,
  "timer": icon_timer,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session activity indicator | `packages/ui/src/components/session/SessionActivityIndicator.tsx` | `src/ui/session-activity-indicator.tsx`: nine status marks, the running spinner preference, and the translated native hint or styled tooltip | `animatedActivityIndicators` comes from the caller until the display store is admitted. The DOM state attribute has no native counterpart. The native tooltip is pointer-transparent; React can keep its popup open when hovered. Raw touch events cannot suppress an enclosing row's eventual native press. |
```

## Lifted props

- `animatedActivityIndicators?: boolean` carries the selected value from `packages/ui/src/stores/useSessionDisplayStore.ts`. When omitted, the indicator uses the store default: static icons.

## Needs from other units

None.

## Fixture coverage

The animation setting is global in React, so the animated and restored states use the same mounted rows through `interactions.json`. The React fixture updates the real display store and locale dictionary. It tags the rendered SVG and popup after they mount. The narrow shell mark opens the long English label; the RTL timer mark opens the Arabic label after the locale changes.

Both marks with styled tooltips are passive spans in React and stay out of the Tab order. Hover opens the tooltip, and a press or Escape dismisses it. The plain mark uses the platform title hint. The interaction schema has no touch step; the headless behavior test exercises a held touch and cancellation on movement.
