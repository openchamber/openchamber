# open-chamber-page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { OpenChamberPageFixture } from "./fixtures/open-chamber-page";
  ["open-chamber-page", OpenChamberPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpenChamberPageFixture } from "./open-chamber-page";
  ["open-chamber-page", OpenChamberPageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/OpenChamberPage.tsx": {
      "module": "src/ui/open-chamber-page.tsx",
      "exports": { "OpenChamberPage": "OpenChamberPage" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| OpenChamberPage | `components/sections/openchamber/OpenChamberPage.tsx` | `src/ui/open-chamber-page.tsx`: application settings page routing and settings visibility by web, local/remote desktop, Capacitor and VS Code | The settings host provides the surface and runtime endpoint revision. The settings availability gate keeps the outbound proxy rule, and runtime-dependent sections are remounted by key. |
```

## Lifted props

- `surface` represents React's `isDesktopShell`, `isDesktopLocalOriginActive`, `isVSCodeRuntime`, `isWebRuntime` and `isCapacitorApp` values for the current runtime.
- `runtimeEndpointEpoch` changes when the runtime endpoint changes. The settings host owns the subscription and passes the updated revision.

## Needs from other units

The settings-page-layout and settings-section ports supply layout and the availability provider/gate. Every imported settings section supplies its own settings controls, state and proof fixtures. `OpenChamberPage` owns no interactive control; its tests compare page composition, including content-free aliases and VS Code gates. There are no adjacent React page tests.
