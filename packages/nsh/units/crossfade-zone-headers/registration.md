# crossfade-zone-headers registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CrossfadeZoneHeadersFixture } from "./fixtures/crossfade-zone-headers";
  ["crossfade-zone-headers", CrossfadeZoneHeadersFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CrossfadeZoneHeadersFixture } from "./crossfade-zone-headers";
  ["crossfade-zone-headers", CrossfadeZoneHeadersFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/session/sidebar/projects/CrossfadeZoneHeaders.tsx": {
      "module": "src/ui/crossfade-zone-headers.tsx",
      "exports": {
        "CrossfadeZoneHeaders": "CrossfadeZoneHeaders",
        "CrossfadeZoneHeader": "CrossfadeZoneHeader"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| CrossfadeZoneHeaders, CrossfadeZoneHeader | `components/session/sidebar/projects/CrossfadeZoneHeaders.tsx` → `src/ui/crossfade-zone-headers.tsx` | Native Shell keeps each live header under its original parent. A stationary slot reserves the header's height and provides a stable measurement while the header shifts to the top. `onLayerChange` lets callers raise the enclosing row when headers are nested under separate siblings. The outgoing header fades for 150 ms with pointer input off; it is the live header, so its focus and keyboard handlers survive until and after it returns to its slot. React can fade a separate inert snapshot while its live header is already back in its slot. The pinned NSH API has no subtree snapshot or live reparenting. Reduced motion skips the fade. |
```

## Lifted props

- `scrollOffset?: number` on `CrossfadeZoneHeaders`: the scroller's vertical offset (React reads `scrollRef.current.scrollTop` and listens to its `scroll` event; an NSH `ScrollRef` has neither). The owner of the `Scroll` passes `event.offset.y` from its `onScroll`. Absent: 0, as an unscrolled list.
- `scrollRef` is `{ current: ScrollRef | null }` instead of `React.RefObject<HTMLElement | null>`.
- `virtualStart?: number` on `CrossfadeZoneHeader`: the virtualizer's logical header start relative to the scroller. In React, `SessionSidebarRows` supplies `data-sidebar-virtual-start` and `CrossfadeZoneHeaders` adds the slot's local layout offset. Native callers pass the resulting header start and lay the row out at that position. When omitted or nonfinite, the unit measures the slot relative to the scroller, matching React's ordinary row fallback.

## Needs from other units

- The NSH port of `SessionProjectScroller` passes `scrollOffset` from `ScrollableOverlay`'s `onScroll` and supplies the header start when it uses a virtual row.
- A caller that nests headers under separate zone or virtual row views uses `onLayerChange` to apply the reported `zIndex` to those sibling views. The value returns to `undefined` in flow or when the header unmounts. Headers that already share a parent need no callback.
- `zoneHeaderHosts.fillStuckZoneHeaders` is a DOM clone patch for the sidebar drag preview. The native preview needs to draw its header from the row's data; this unit does not maintain a separate portal host for it.

## Interactions

The wrapper has no role, accessible name, tab stop, or keyboard handler of its own. The virtual fixture supplies two child buttons. Pinned is enabled and activates once per pointer press, Enter, or Space. Tab focuses it and shows its keyboard focus fill. Projects is disabled, skips Tab, and never activates. ArrowDown is fixture wiring that scrolls to the Projects boundary while Pinned keeps focus. The behavior test also uses `app.scroll` to check both sides of that boundary and the reverse handoff.

`CrossfadeZoneHeaders.test.tsx`, "uses virtual row starts for zone handoffs": the native test checks the first header at offset 99, the second at exactly 100, and the first again on return to 0. "Keeps the first header's focus and the list's scroll offset through a handoff" checks the original test's scroll-jump regression at offset 100, continued focus, and the original button's activation after handoff.
