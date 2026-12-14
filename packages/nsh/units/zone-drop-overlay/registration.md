# zone-drop-overlay registration

The overlay covers the window, so each state has its own fixture registration. Capture the narrow state at 640×480 on both sides; the others use 1280×800. The frame tag remains present when there is no drag. React's fixture sets the real zone-drag store, waits for the fixture locale, and adopts the actual portal under the untransformed capture root. It returns the portal to `body` on cleanup.

## packages/nsh/harness/Harness.tsx

```
import { ZoneDropOverlayFixture } from "./fixtures/zone-drop-overlay";
  ["zone-drop-overlay", ZoneDropOverlayFixture],
  ["zone-drop-overlay-bottom", ZoneDropOverlayFixture],
  ["zone-drop-overlay-none", ZoneDropOverlayFixture],
  ["zone-drop-overlay-no-drag", ZoneDropOverlayFixture],
  ["zone-drop-overlay-hidden-zone", ZoneDropOverlayFixture],
  ["zone-drop-overlay-context-window", ZoneDropOverlayFixture],
  ["zone-drop-overlay-hidden-plate", ZoneDropOverlayFixture],
  ["zone-drop-overlay-no-icon", ZoneDropOverlayFixture],
  ["zone-drop-overlay-explicit-icon", ZoneDropOverlayFixture],
  ["zone-drop-overlay-guest-icon", ZoneDropOverlayFixture],
  ["zone-drop-overlay-long", ZoneDropOverlayFixture],
  ["zone-drop-overlay-narrow", ZoneDropOverlayFixture],
  ["zone-drop-overlay-rtl", ZoneDropOverlayFixture],
  ["zone-drop-overlay-pass-through", ZoneDropOverlayFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

Put this fixture import first. Its setup module writes `contextWindow=fixture-window` before the UI store or another fixture can cache the window role.

```
import { ZoneDropOverlayFixture } from "./zone-drop-overlay";
  ["zone-drop-overlay", ZoneDropOverlayFixture],
  ["zone-drop-overlay-bottom", ZoneDropOverlayFixture],
  ["zone-drop-overlay-none", ZoneDropOverlayFixture],
  ["zone-drop-overlay-no-drag", ZoneDropOverlayFixture],
  ["zone-drop-overlay-hidden-zone", ZoneDropOverlayFixture],
  ["zone-drop-overlay-context-window", ZoneDropOverlayFixture],
  ["zone-drop-overlay-hidden-plate", ZoneDropOverlayFixture],
  ["zone-drop-overlay-no-icon", ZoneDropOverlayFixture],
  ["zone-drop-overlay-explicit-icon", ZoneDropOverlayFixture],
  ["zone-drop-overlay-guest-icon", ZoneDropOverlayFixture],
  ["zone-drop-overlay-long", ZoneDropOverlayFixture],
  ["zone-drop-overlay-narrow", ZoneDropOverlayFixture],
  ["zone-drop-overlay-rtl", ZoneDropOverlayFixture],
  ["zone-drop-overlay-pass-through", ZoneDropOverlayFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "github",
  "layout-bottom",
  "layout-center",
  "pages",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_github from "./github.svg";
import icon_layout_bottom from "./layout-bottom.svg";
import icon_layout_center from "./layout-center.svg";
import icon_pages from "./pages.svg";
  "github": icon_github,
  "layout-bottom": icon_layout_bottom,
  "layout-center": icon_layout_center,
  "pages": icon_pages,
```

## packages/nsh/theme/derived.json

The zone fills React computes in the class (`bg-[color-mix(...)]`). Add under `tokens`, then run `node theme/codegen.mjs`:

```json
    "zone-drop-active": "color-mix(in srgb, var(--primary) 8%, var(--background))",
    "zone-drop-idle": "color-mix(in srgb, var(--foreground) var(--oc-tile-tone), var(--background))",
```

## packages/nsh/ui-units.json

```json
    "components/layout/ZoneDropOverlay.tsx": {
      "module": "src/ui/zone-drop-overlay.tsx",
      "exports": {
        "ZoneDropOverlay": "ZoneDropOverlay"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Zone drop overlay | `layout/ZoneDropOverlay.tsx`, `lib/workspace/zones.ts`, `lib/surfaces/registry.ts` (shared) | `src/ui/zone-drop-overlay.tsx` in an NSH `Overlay`: scrim fading in on the next frame, idle and hovered targets, context-window plates and center target, and a chip following the pointer | Drag state, window role and pointer position are supplied by the host. Target and chip radii use the default React corner scale; NSH does not expose React's custom `--oc-corners` override. Guest icon rendering belongs to `guest-rail-icon`. |
```

## Lifted props

- `drag?: ZoneDrag | null` and `hovered?: ContextZone | null`: the results of `useZoneDragStore` (`./zoneDrag`). No drag means no overlay. No hovered zone means every visible target is idle. `drag.label` is the caller's translated built-in label or the guest's own label, as in React.
- `inContextWindow?: boolean`: the result of `isContextWindow()` (`lib/contextWindow/role`). Absent means the main window has no plates and labels its bottom target "Bottom".
- `pointer?: { x, y } | null`: the latest window pointer position during this drag, in physical window coordinates. Before the first move, the chip starts at the physical top left in either direction. The host clears the position between drags.

## Needs from other units

- `guest-rail-icon` (not present in this worktree): `GuestIcon` (`icon`, `iconSrc`, `class`). It owns drawing the guest source and its fallback.

## Interaction and test coverage

`ZoneDropOverlay.tsx` has no React component tests. The geometry helper's tests belong to `zoneDropTargets.ts`; this unit consumes its rects and the store's hovered zone. The overlay itself has no controls, focus targets, accessible name, role, or disabled state. Its scrim, targets and chip stay out of the accessibility tree and take no presses or keys. The interaction fixture puts an enabled button named "Close" underneath to verify pointer movement, pointer presses, and Tab/Enter without adding controls to the overlay.
