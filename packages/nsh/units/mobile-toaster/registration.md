## `packages/nsh/harness/Harness.tsx`

```tsx
import { mobileToasterFixtures } from "./fixtures/mobile-toaster";

  ...mobileToasterFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { mobileToasterFixtures } from "./mobile-toaster";

  ...mobileToasterFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileToaster.tsx": {
      "module": "src/ui/mobile-toaster.tsx",
      "exports": {
        "MobileToaster": "MobileToaster"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| MobileToaster | `apps/MobileToaster.tsx` | `src/ui/mobile-toaster.tsx`: top-centered Sonner banners, 16 points below the native safe area and any host-reported viewport pan | The landed Sonner port takes one scalar offset for both axes. It cannot apply independent safe-area side insets or Sonner's phone-width rule. Native uses the host's viewport pan value in place of browser viewport events. |
```

## Lifted props

- `safeAreaTop`: overrides the top inset measured by NSH's `safeAreaInsets()` when the host supplies its own. React reads `--oc-safe-area-top` from the shell's CSS.
- `visualViewportOffsetTop`: the top pan reported by the host. React reads `window.visualViewport.offsetTop` in `useVisualViewportOffsetTop` in `packages/ui/src/apps/MobileToaster.tsx`. Defaults to zero and follows React's whole-point rounding and zero floor.

## Needs from other units

- `src/ui/sonner.tsx` needs independent top, left, and right offsets and a fluid banner width on viewports up to 600 points. Its scalar `offset` currently gives top placement priority and also increases the side margins when the top inset or pan grows. A 312-point pan leaves no usable banner width on a 390-point phone.
- Sonner owns gestures, stack focus, and timers. The native stack dismisses its newest toast on Escape and swipes right. React collapses its focused stack on Escape, opens it with Alt+T, and uses an upward swipe for top-center toasts. The native toast publisher needs React's `dismissible` option to model a disabled close control. React's repaired-settings notification also belongs to this dependency.

## Fixture captures

The default capture is `mobile-toaster`. Each state uses its own fixture registration on both sides so only one default toast stack subscribes at a time. Use the width in `src/ui/mobile-toaster.states.ts` for each state capture, including 320 points for `mobile-toaster-narrow` and 360 for `mobile-toaster-rtl`, so the reference runs its actual mobile CSS. The panned state uses a wide viewport to exercise the vertical offset without exhausting the native stack's horizontal space.

Both fixtures expose the missing visual viewport and negative offset cases. F9 pans the viewport by 312.4 points and pressing F9 again restores the original viewport. The behavior assertions check the banner's resulting position and leave it mounted throughout.
