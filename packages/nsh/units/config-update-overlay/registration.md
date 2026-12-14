# Config update overlay registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ConfigUpdateOverlayFixture } from "./fixtures/config-update-overlay";

  ["config-update-overlay", ConfigUpdateOverlayFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ConfigUpdateOverlayFixture } from "./config-update-overlay";

  ["config-update-overlay", ConfigUpdateOverlayFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/ui/ConfigUpdateOverlay.tsx": {
      "module": "src/ui/config-update-overlay.tsx",
      "exports": {
        "ConfigUpdateOverlay": "ConfigUpdateOverlay"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Config update overlay | `ui/ConfigUpdateOverlay.tsx` | `src/ui/config-update-overlay.tsx`: the shared update state controls the centered animated logo and translucent backdrop | Web viewport positioning uses an absolute view in NSH. Mount it under the full-window root, alongside the screen content. No React component tests. |
```

## Lifted props

None. The unit subscribes to the admitted `@/lib/configUpdate` store.

## Needs from other units

None. The landed `OpenChamberLogo` draws the animated logo and honors reduced motion.

## Fixture state and input

The default capture shows the active cases together. With `state=config-update-overlay-idle`, the real component mounts with an idle store. The fixtures use F9 to start an update and F8 to finish one. The overlay has no controls and Escape does not dismiss it. The store can hold a long message, but React shows only the logo, with its translated accessible name.
