# Mobile fullscreen surface registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileFullscreenSurfaceFixture } from "./fixtures/mobile-fullscreen-surface";
import { mobileFullscreenSurfaceStates } from "../src/ui/mobile-fullscreen-surface.states";
  ["mobile-fullscreen-surface", MobileFullscreenSurfaceFixture],
  ...mobileFullscreenSurfaceStates.map(({ id }) => [id, MobileFullscreenSurfaceFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MobileFullscreenSurfaceFixture } from "./mobile-fullscreen-surface";
import { mobileFullscreenSurfaceStates } from "../../../src/ui/mobile-fullscreen-surface.states";
  ["mobile-fullscreen-surface", MobileFullscreenSurfaceFixture],
  ...mobileFullscreenSurfaceStates.map(({ id }) => [id, MobileFullscreenSurfaceFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "apps/MobileFullscreenSurface.tsx": {
      "module": "src/ui/mobile-fullscreen-surface.tsx",
      "exports": {
        "MobileFullscreenSurface": "MobileFullscreenSurface"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| MobileFullscreenSurface | `packages/ui/src/apps/MobileFullscreenSurface.tsx` | `src/ui/mobile-fullscreen-surface.tsx`: fullscreen and centered dialog, deferred body, native modal focus, chat-aligned insets | Capacitor's half-travel keyboard rider uses WebView compositor keyframes. The native keyboard inset moves the layout to the same resting position. |
```

## Lifted props

- `chatInsets?: { left: number; right: number }` supplies `@/lib/mobileChatInsets`. It defaults to zero on both sides and only applies to the chat-aligned dialog.

## Fixture entries

`mobile-fullscreen-surface` opens the fullscreen state. Each state ID also registers the same fixture with that state selected. Use these IDs for the interaction start states and for layouts of the other variants. A fixture opens one modal at a time so its portal, focus and backdrop work as they do in the app.

The `state` and `case` selectors work in both fixtures. The headerless empty case drives the real React dialog with zero focusable descendants and the native modal with the same props.

`MobileFullscreenSurface.escape.test.tsx` maps to the exact native dismissal count for unhandled Escape and to the child's handled-Escape probe with zero dismissals. The IME Escape contract is also covered by composing in the input and checking that the first Escape leaves the dialog open; a subsequent Escape outside composition dismisses it. Tab and Shift+Tab wrap across the enabled controls; the initial focus and returned opener focus are checked by activating the focused control with Enter.
