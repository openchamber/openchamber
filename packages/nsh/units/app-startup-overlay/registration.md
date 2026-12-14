# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AppStartupOverlayFixture } from "./fixtures/app-startup-overlay";

  ["app-startup-overlay", AppStartupOverlayFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AppStartupOverlayFixture } from "./app-startup-overlay";

  ["app-startup-overlay", AppStartupOverlayFixture],
```

## packages/nsh/ui-units.json

```json
    "components/ui/AppStartupOverlay.tsx": {
      "module": "src/ui/app-startup-overlay.tsx",
      "exports": {
        "AppStartupOverlay": "AppStartupOverlay"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| App startup overlay | `ui/AppStartupOverlay.tsx` | `src/ui/app-startup-overlay.tsx` | The native window uses `surface-background` instead of the browser bootstrap's `--splash-background`. NSH exposes the announcement as polite live text; it has no `status` role. The absolute overlay mounts in the window's root layout. |
```

## Lifted props

None. NSH `reduceMotion()` supplies the platform preference read by `motion/react` in React.

## Capture

The default fixture is a matrix. On GTK, wait for `id:app-startup-overlay-narrow-slow` before capturing, with a timeout of at least 15,000 ms. The React fixture exposes test IDs after the actual status paragraphs mount. The loading and animated examples mount at that point so they are captured before their own slow hints appear. The matrix uses Arabic to cover translated text and wrapping.

For the interaction scripts, pass the `from` value as `state` to the React fixture query and NSH host parameters. The slow-hint script needs a wait timeout of at least 11,000 ms. The underlay press marker appears after the fade window so the resulting layout compares after dismissal; the headless test also checks that the press went through while the overlay was still mounted.
