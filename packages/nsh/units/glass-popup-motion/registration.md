## packages/nsh/harness/Harness.tsx

```tsx
import { GlassPopupMotionFixture } from "./fixtures/glass-popup-motion";
  ["glass-popup-motion", GlassPopupMotionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GlassPopupMotionFixture } from "./glass-popup-motion";
  ["glass-popup-motion", GlassPopupMotionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/GlassPopupMotion.tsx": {
      "module": "src/ui/glass-popup-motion.tsx",
      "exports": {
        "GlassPopupMotion": "GlassPopupMotion"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Glass popup motion | `chat/composer/ui/GlassPopupMotion.tsx` | `src/ui/glass-popup-motion.tsx`: standard and brief enter and exit, with controlled presence and fade-only reduced motion | Native views have no DOM attribute bag or first-child lookup. `renderGlass` binds the fade to the glass surface; plain `children` fade as a group. |
```

## Lifted props

- `open` replaces the presence value from `motion/react`'s `usePresence`. It defaults to `true`. Keep the wrapper mounted and set `open` to `false` to play its exit.
- `onExitComplete` replaces `usePresence`'s `safeToRemove` callback for a caller retaining keyed wrappers during exit. The unit releases its own view automatically after the exit.
- `renderGlass` replaces `firstElementChild` lookup. Bind the opacity argument to the glass surface's `style.opacity` so the motion does not fade a blurred surface through an ancestor.
- The native `reduceMotion` preference replaces `motion/react`'s `useReducedMotion` directly.
