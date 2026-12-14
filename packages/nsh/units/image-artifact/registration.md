# image-artifact registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ImageArtifactFixture } from "./fixtures/image-artifact";
  ["image-artifact", ImageArtifactFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ImageArtifactFixture } from "./image-artifact";
  ["image-artifact", ImageArtifactFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/previews/ImageArtifact.tsx": {
      "module": "src/ui/image-artifact.tsx",
      "exports": {
        "ImageFullscreenButton": "ImageFullscreenButton",
        "ImageArtifact": "ImageArtifact"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "fullscreen",
  "fullscreen-exit",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_fullscreen from "./fullscreen.svg";
import icon_fullscreen_exit from "./fullscreen-exit.svg";
  "fullscreen": icon_fullscreen,
  "fullscreen-exit": icon_fullscreen_exit,
```

(`node tools/icons.mjs` writes both after the names are added; the two SVG files are committed.)

## packages/nsh/DOCUMENTATION.md

```md
| ImageArtifact, ImageFullscreenButton | `components/views/files/previews/ImageArtifact.tsx` | `src/ui/image-artifact.tsx` | Zoom, fit, actual size, wheel and touchpad-pinch zoom around the pointer, mouse-drag panning and double-click toggle are ported on NSH events (`onWheel`, `onPinch`, `onPressDown`/`onMouseMove`, `clickCount`); the zoom anchor is computed from the image's laid-out box instead of `getBoundingClientRect`. NSH `Scroll` has one axis, so a zoomed image wider than the panel clips instead of scrolling sideways. Touchscreen two-finger pinch and Safari's `gesture*` events are not ported. Arrow keys step to a neighbor while the focus is inside the viewer (keys bubble to its root); React also listens on the document and on the surrounding context panel or fullscreen dialog (`[data-context-panel]`, `lastPointerRegion`), which have no NSH counterpart, and `isEditableEventTarget` is moot since a focused NSH input reports no keys. `data-image-fullscreen-toggle` has no counterpart; the toggle has its own test ID. The neighbor buttons are placed by their tooltip trigger, since NSH's `Tooltip` wraps its child in a view. |
```

## Lifted props

None. `hooks/keyboard-shortcut-dom` (`isEditableEventTarget`) is not needed: a focused NSH input reports no key events.

## Needs from other units

- `action-toolbar`: React's `ButtonTooltip` is not exported by `src/ui/action-toolbar/action-toolbar.tsx`; this unit uses `Tooltip` of `src/ui/tooltip.tsx` with the same side and offset (React's `ButtonTooltip` adds an `inline-flex` span around the button).
- `scrollable-overlay`: NSH's `ScrollableOverlay` has no `onLayout`, `focusable` or pointer props and adds `pr-[6px]` that React's does not; this unit measures the viewport from the content view and the scroll event, and puts focus, wheel and press handlers on the content view. The overlay's own content view gets `grow`, so the content view's `h-full` (fit) and `min-h-full` (zoomed) resolve against the viewport's height as they do in React's scroll container; without it they resolve to 0 and fit measures a zero-height viewport. A zoomed image taller than the viewport still scrolls.
