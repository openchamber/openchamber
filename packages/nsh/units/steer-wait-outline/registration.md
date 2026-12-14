## `packages/nsh/harness/Harness.tsx`

```tsx
import { SteerWaitOutlineFixture } from "./fixtures/steer-wait-outline";
  ["steer-wait-outline", SteerWaitOutlineFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SteerWaitOutlineFixture } from "./steer-wait-outline";
  ["steer-wait-outline", SteerWaitOutlineFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/SteerWaitOutline.tsx": {
      "module": "src/ui/steer-wait-outline.tsx",
      "exports": {
        "SteerWaitOutline": "SteerWaitOutline"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Steer wait outline | `packages/ui/src/components/chat/message/SteerWaitOutline.tsx` | `src/ui/steer-wait-outline.tsx`: a native canvas strokes the shared rounded path, with dash lengths scaled to close at the seam | The DOM observer and inherited CSS radii are replaced by the bubble's measured `roundedBox` prop |
```

## Lifted props

- `roundedBox` replaces the measured box from `@/hooks/useRoundedBox`. Pass the overlay's border-box width and height in points, with the bubble's four physical corner radii. Update the prop when the bubble resizes or its radii change. A missing, null, or nonpositive-size box draws no stroke.

The outline is decorative, ignores pointer events, and has no controls, timers, or keyboard paths. The 1.5-second wait is owned by the React caller. The shared `steerOutlinePath` already has geometry cases in the shared-module suite; there are no React tests for the component itself.
