# Window layout

## packages/nsh/harness/Harness.tsx

```tsx
import { WindowLayoutFixture, windowLayoutVariants } from "./fixtures/window-layout";
  ["window-layout", WindowLayoutFixture],
  ...windowLayoutVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { WindowLayoutFixture, windowLayoutVariants } from "./window-layout";
  ["window-layout", WindowLayoutFixture],
  ...windowLayoutVariants,
```

## packages/nsh/ui-units.json

```json
    "components/layout/WindowLayout.tsx": {
      "module": "src/ui/window-layout.tsx",
      "exports": { "WindowLayout": "WindowLayout" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Window layout | `components/layout/WindowLayout.tsx` | `src/ui/window-layout.tsx`: switches between the main workspace and detached context window | The owner supplies the role and tracker-request subscription. |
```

## Lifted props

- `contextWindow` is the result of `isContextWindow`. The native window owner derives it from the detached context window identity; the default is the main workspace.
- `subscribeTrackerItemRequests` is the setup and cleanup of `TrackerItemRequests`, which renders nothing. It covers tracker request answers and desktop tracker clicks. Only the main workspace starts that subscription.
- `mainLayout`, `contextLayout`, and `accountConsent` pass through the runtime data and actions belonging to those child units. The consent prompt is mounted exclusively with the main workspace.

There are no window-router controls and no React tests specific to this router. The paired fixtures boot the two real layouts; the native tests check the exclusive branch and main-only tracker subscription. The main layout, context layout and consent prompt own their corresponding controls.
