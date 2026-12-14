# useEdgeSwipe for NSH

Port of `packages/ui/src/apps/useEdgeSwipe.ts` to `src/ported/apps/useEdgeSwipe.ts`. The export keeps its name, its options and React's thresholds (edge zone 32, 80 on Android; distance 64 and off-axis ratio 0.7, or 140 and 0.4 at the end of wide content). It runs under `useHook` (`src/state/hooks`).

## What was replaced

| React | NSH |
|---|---|
| `ref: RefObject<HTMLElement>` and `addEventListener('touchstart' / 'touchend' / 'touchcancel')` on it | The hook returns `EdgeSwipeHandlers` for the container view: `onTouchStart`, `onTouchEnd`, `onTouchCancel`, `onLayout` and `onSelectionChange`. A `ViewRef` cannot take listeners, so the signature is `useEdgeSwipe(options): EdgeSwipeHandlers`: `const swipe = useHook(() => useEdgeSwipe({...}))`, then `<View {...swipe()}>`. |
| `touch.clientX` / `clientY` and `element.clientWidth` | `pageX` / `pageY` of NSH's touch, and the width from the view's `onLayout`. As in React, the container is assumed to start at the window's left edge. |
| `window.Capacitor.getPlatform()` | `platform.os === "android"` from `nsh`. |
| `document.getSelection()`, `selectionchange` and `selectstart` | `onSelectionChange` of the selectable content inside the container (NSH reports the outermost selectable view's selection): non-empty `text` blocks or cancels the gesture, as a non-collapsed selection does, and `dragging` cancels it, as `selectstart` does. |
| `resolveGestureOwner(event.target, container, fromLeftEdge)`: walks DOM ancestors, reads `scrollWidth`, `clientWidth`, `scrollLeft`, `getComputedStyle().overflowX` and `direction` | The `gestureOwner(event, fromLeftEdge)` option. A caller with horizontally scrolling content (a wide table, code) tracks its `Scroll`'s offset through `onScroll` and answers `"content"` while it can still scroll toward the swipe, `"content-end"` at its end, `"drawer"` otherwise (React's rules, RTL included). Without it, every edge touch belongs to the drawer, as in React when nothing under the finger scrolls horizontally. |
| Listener removal in the effect's cleanup | A `useEffect` on `enabled` that drops the pending gesture when the drawer is disabled, re-enabled or unmounted. |

## Not ported

- `resolveGestureOwner` itself: NSH exposes no ancestor walk or computed overflow for a touch's target. The caller decides through `gestureOwner`.
- The browser case where `touchend` arrives before `selectionchange` (React's test reads the range directly): NSH delivers the selection through `onSelectionChange`, and the hook only knows the selection from those events.

## Who should import it

- `mobile-app` (`apps/MobileApp.tsx`)
- `mobile-workspace-drawer` (`apps/MobileWorkspaceDrawer.tsx`)
- `mobile-sessions-sheet` (`apps/MobileSessionsSheet.tsx`)

## Tests

`tests/ported/apps/useEdgeSwipe.test.ts` ports `apps/useEdgeSwipe.test.tsx` onto the hooks layer, for both edges: ordinary swipes open; an existing selection blocks the whole gesture; selecting during a swipe cancels it even when the selection clears; selection start (`dragging`) cancels before any text exists; an empty selection report does not block; cancellation abandons; wide content owning the gesture, the end-of-content distance and strict angle (120 px across stays, 160 px across with 60 px down opens and with 70 px down does not); vertical, short and non-edge gestures ignored. Added: disabling and re-enabling drops a pending gesture even with no touch in between; a swipe toward its own edge is ignored; two fingers do not start a swipe; unmounting drops a pending gesture. React's tests of RTL scroll offsets and `overflow-x: hidden` belong to the caller's `gestureOwner`.
