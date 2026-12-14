# mobile-browser-surface registration

## packages/nsh/harness/Harness.tsx

```
import { MobileBrowserSurfaceFixture } from "./fixtures/mobile-browser-surface";
  ["mobile-browser-surface", MobileBrowserSurfaceFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MobileBrowserSurfaceFixture } from "./mobile-browser-surface";
  ["mobile-browser-surface", MobileBrowserSurfaceFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileBrowserSurface.tsx": {
      "module": "src/ui/mobile-browser-surface.tsx",
      "exports": {
        "MobileBrowserSurface": "MobileBrowserSurface"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MobileBrowserSurface | `apps/MobileBrowserSurface.tsx` | `src/ui/mobile-browser-surface.tsx` | The host's isolation result gates the whole browser before any draft routing. Pending renders nothing; refusal shows the same notice. The draft's preparing state uses `SpacePreparing`; its ready directory keys the browser alongside the original directory used to persist the tab. |
```

## Lifted props

- `previewIsolation`: the trusted host's `previewFramesIsolated()` result. The browser mounts only on `true`; an absent result is pending. Hosted web establishes `true` without consulting the Capacitor bridge.
- `effectiveDirectory`: `useEffectiveDirectory()`'s result. Absent gives the original empty owner-directory fallback.
- `draftSpace`: `useDraftRemoteTarget()`'s result. Absent means no draft space; the shared `panelContentDirectory` selects the current directory.

## Needs from other units

- `browser-pane`: `BrowserPane` with the original `registerBackHandler`, `showHome` and `visible` behavior, and the host's isolated WebView configuration. Forwarding these props does not itself enforce WebView isolation. The host must leave the gate pending or refused until its preview runtime can provide that isolation.

The component owns no buttons. Browser interactions belong to `browser-pane`. Both fixture entry points accept `state=<case id>` because the real React draft and native bridge are global. The reference configures those sources for the selected case and intercepts fixture dev-server discovery with an empty result. The default layout test checks the ready state; the native behavior tests cover every state. There is no dedicated React test file.

## Surfaces

The shared React wrapper is used by hosted mobile and Capacitor. Desktop and VS Code do not mount this mobile wrapper. The Native Shell port does not add a listener, tunnel or server route.

