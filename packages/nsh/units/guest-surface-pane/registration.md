# guest-surface-pane registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GuestSurfacePaneFixture } from "./fixtures/guest-surface-pane";
  ["guest-surface-pane", GuestSurfacePaneFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestSurfacePaneFixture } from "./guest-surface-pane";
  ["guest-surface-pane", GuestSurfacePaneFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/GuestSurfacePane.tsx": {
      "module": "src/ui/guest-surface-pane.tsx",
      "exports": {
        "GuestSurfacePane": "GuestSurfacePane"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| GuestSurfacePane | `components/layout/GuestSurfacePane.tsx` | `src/ui/guest-surface-pane.tsx` | The SurfaceClient socket, its viewer IDs, frame decoding and the clipboard write are the owner's (lifted props); the frame is an `Image` of the decoded frame instead of a `<canvas>`. `role="application"` has no NSH role (`group`); `data-terminal-owner` has no counterpart. React's focus ring names `--interactive-selection-border`, which no theme defines, so Chromium draws no ring and neither does NSH. A key cannot stop bubbling in NSH (`captureKeys="all"` only takes it from native defaults). Pointer down for buttons other than the primary one is not reported by NSH (their release is); `keyCode` is not sent (optional in the protocol). Paste reads the clipboard on the paste chord, since a view has no `onPaste`. `pointer-coarse:h-11` follows the phone and tablet idioms. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `guestActive` | `isGuestActive(guest)` of `lib/guests/capabilities` (not in shared-modules.json); absent: `false`, the unavailable message |
| `touch` | `isMobile \|\| hasTouchOnlyPointer` of `useDeviceInfo` (`lib/device`) |
| `connection` | `SurfaceClient`'s `onConnection` (`lib/guests/surface-client`); absent: `{ status: "connecting" }`, React's initial state |
| `control` | `SurfaceClient`'s `onControl`; absent: `{ controller: "none", mine: false }` |
| `frame` | `SurfaceClient`'s `onFrame` decoded (`src` an image URL of the frame, its size, title and `agentActive`); absent: no frame |
| `onInput` | `SurfaceClient.sendInput`, one batch per animation frame |
| `onRequestClipboard` | `SurfaceClient.requestClipboard` after a copy chord's batch; the owner writes the answer with `copyTextToClipboard` (`lib/clipboard`) |
| `onRelease` | `SurfaceClient.release` |
| `onRetry` | `SurfaceClient.retry` |
| `onResize` | `SurfaceClient.resize` with the pane's size in device pixels, debounced 250 ms (React's `ResizeObserver`) |

## Needs from other units

None.

## Fixture notes

The React fixture feeds the real `SurfaceClient`: it sets a URL auth token (`setRuntimeUrlAuthToken`) and replaces `window.WebSocket` with a socket that plays each state's host messages (hello, control, a 96×60 PNG frame, ended); a "lost" connection opens and closes once, then stays pending, so the status stays "reconnecting". The guests store holds the same guests in both fixtures.
