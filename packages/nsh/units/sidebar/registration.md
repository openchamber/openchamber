# Sidebar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SidebarFixture, sidebarFixtureVariants } from "./fixtures/sidebar";
  ["sidebar", SidebarFixture],
  ...sidebarFixtureVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SidebarFixture, sidebarFixtureVariants } from "./sidebar";
  ["sidebar", SidebarFixture],
  ...sidebarFixtureVariants,
```

## packages/nsh/ui-units.json

```json
    "components/layout/Sidebar.tsx": {
      "module": "src/ui/sidebar.tsx",
      "exports": {
        "Sidebar": "Sidebar"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Sidebar | `packages/ui/src/components/layout/Sidebar.tsx` | `src/ui/sidebar.tsx` | NSH reports an adjustable grip and a region; it has no vertical separator or complementary landmark. Native responder ownership replaces DOM pointer capture. The host supplies window-edge reveal and shared layout coordination; native themes and refs replace DOM attributes and CSS width publication. |
```

## Lifted props

- `layoutAnimationMs` replaces `hooks/useLayoutAnimationMs.ts`. It defaults to 180 ms when the shared UI store enables layout animations, and to zero when they are disabled or the system requests reduced motion.
- `layoutAnimation` replaces the shared begin, resize hold and settlement functions in `lib/layoutAnimation.ts`. Without a coordinator, the sidebar schedules its own content hiding when the close animation ends.
- `onPublishedWidthChange(width, resizing)` replaces the root and titlebar `--oc-left-sidebar-width` writes in `Sidebar.tsx`. It reports the clamped open width while closed and the live width during a drag. Without the callback, only the sidebar uses the width.
- `direction` can supply the direction of a subtree. It defaults to the NSH locale direction.
- `peek` keeps the React prop's state, duration and callbacks. Its overlay ref points to a `ViewRef`, and its animation completion callback takes no DOM event. The app owns edge dwell, Escape and hold-open rules in the React counterpart `components/layout/useSidebarPeek.ts`.

## Needs from other units

None. The landed `ScrollableOverlay` and `ErrorBoundary` provide the scroll viewport and error handling.

In React the children sit directly in the scroll container, so a child's `h-full` (the session sidebar's root) is the viewport's height. NSH's scroll view puts its children in a content view; the sidebar gives that view `grow`, so it is at least the viewport's height and a child's `h-full` resolves against it. Without it the session sidebar's list (a `flex-1` region) has no height and draws no rows.

The paired variants exercise a real child error, both peek animations, and the titlebar's live-width publication. The drag test covers the `Sidebar` integration in `TitlebarLeftControls.test.tsx`: the cap changes before pointer release, then retains the committed width. The other tests in that file belong to the titlebar controls.
