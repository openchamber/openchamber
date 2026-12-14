## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileQrScannerOverlayFixture } from "./fixtures/mobile-qr-scanner-overlay";
  ["mobile-qr-scanner-overlay", MobileQrScannerOverlayFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileQrScannerOverlayFixture } from "./mobile-qr-scanner-overlay";
  ["mobile-qr-scanner-overlay", MobileQrScannerOverlayFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileQrScannerOverlay.tsx": {
      "module": "src/ui/mobile-qr-scanner-overlay.tsx",
      "exports": {
        "MobileQrScannerOverlay": "MobileQrScannerOverlay",
        "MobileQrConnectionLoading": "MobileQrConnectionLoading"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile QR scanner and connection loading | `apps/MobileQrScannerOverlay.tsx` | `src/ui/mobile-qr-scanner-overlay.tsx` | The scanner host provides the camera preview and mounts the overlay over it in a positioned surface with the underlying app hidden from input and accessibility. NSH uses a polite live region for loading because it has no `status` role. |
```

## `packages/nsh/theme/derived.json`

```json
    "qr-scanner-scrim": "color-mix(in srgb, var(--surface-background) 18%, transparent)",
```

The theme generator resolves this entry for the verification batch. Both icons already exist in the NSH registry.

## Lifted props

- `qrScanDrawsOwnScreen?: boolean` supplies `apps/mobileQrScan.ts`'s platform decision. It defaults to true on Android, where the component draws the scanner guide, instructions and Cancel button. Other platforms get the opaque cover while the native scanner presents its own UI.

## Native host and reference fixture

The host puts the scanner overlay above the camera preview in a positioned view covering the screen. The host also owns sibling visibility, input and accessibility while the scanner is mounted. NSH has no document background, DOM sibling observer, DOM ref or `aria-modal` attribute. The component uses native safe-area insets and cancels when the app enters the background.

The React fixture mounts each scanner mode with its matching Capacitor platform and the Arabic dictionary. It moves the portals into their frames for tree capture and returns them to `document.body` before React removes them. Fixture styles keep the frames and portals visible despite the scanner's production sibling-hiding effect.

The React overlay has no colocated tests or disabled control. `apps/mobileQrScan.test.ts` exercises the separate camera plugin and payload parsing; this unit exercises the overlay's cancellation and loading UI.
