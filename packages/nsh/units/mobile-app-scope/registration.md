## packages/nsh/harness/Harness.tsx

```tsx
import { MobileAppScopeFixture } from "./fixtures/mobile-app-scope";
  ["mobile-app-scope", MobileAppScopeFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileAppScopeFixture } from "./mobile-app-scope";
  ["mobile-app-scope", MobileAppScopeFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileAppScope.tsx": {
      "module": "src/ui/mobile-app-scope.tsx",
      "exports": {
        "MobileAppScope": "MobileAppScope"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MobileAppScope | `packages/ui/src/apps/MobileAppScope.tsx` | `src/ui/mobile-app-scope.tsx`: supplies live mobile actions without a layout wrapper | Tracker item listeners and routing are supplied by the host. The React listeners depend on browser, Capacitor and Electron APIs. |
```

## Lifted props

- `mountTrackerItemRequests` stands for `@/components/sourceBoard/trackerItemRequest`, which mounts `useTrackerItemRequestAnswers` and `useDesktopTrackerItemClicks`. The host can start its listener at mount, read the current `actions` through the supplied accessor, and return a cleanup. With no host listener, the scope renders its children and provides actions without subscribing to tracker requests.

The scope uses NSH context for the role of `@/apps/mobileAppContext`. `useMobileAppActions()` returns an accessor that follows the nearest scope and reads `null` outside one. `MobileAppActions` is the original React type.
