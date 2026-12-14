# connect-computer-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ConnectComputerDialogFixture } from "./fixtures/connect-computer-dialog";
```

```tsx
  ["connect-computer-dialog", ConnectComputerDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ConnectComputerDialogFixture } from "./connect-computer-dialog";
```

```ts
  ["connect-computer-dialog", ConnectComputerDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/remote-instances/ConnectComputerDialog.tsx": {
      "module": "src/ui/connect-computer-dialog.tsx",
      "exports": {
        "ConnectComputerDialog": "ConnectComputerDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ConnectComputerDialog | `components/sections/remote-instances/ConnectComputerDialog.tsx` | `src/ui/connect-computer-dialog.tsx`: the add-device dialog: computer or phone choice (computer only with remote machines), device name, the phone's transport chips (relay, LAN, local; unavailable ones disabled with their reason) with the fallback option, the LAN hint or the link to network settings, the error line and create; once created, the QR code for a phone, the link with copy (copied for 2 s) and done | `clientAuth` is typed `Pick<ClientAuthAPI, "createPairingSession">`, the one call it makes. The visually hidden description (`sr-only`) is the dialog's `accessibilityDescription`. There is no form or fieldset: create is a press and the inputs are disabled while creating. Copy uses NSH's `Clipboard.writeText`. The QR code, the enterprise policy and the desktop checks are lifted props (see registration.md). The fixture shows one dialog per page, chosen by `host.params.state` / `?state=` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `remoteMachines?: boolean` (default `true`, the policy without enterprise mode) | `useEnterprisePolicyStore.remoteMachines` |
| `networkAccessBlocked?: boolean` | `useEnterprisePolicyStore.networkAccessBlocked` |
| `isDesktopShell?: boolean`, `isDesktopLocalOriginActive?: boolean` (default `false`) | `isDesktopShell()`, `isDesktopLocalOriginActive()` (`lib/desktop`) |
| `fallbackOrigin?: string` | `window.location.origin`, used when the runtime has no API base URL |
| `qrDataUrl?: (text) => Promise<string>` (no QR image without it) | `QRCode.toDataURL(text, { width: 1024, margin: 4, errorCorrectionLevel: "L" })` (the `qrcode` package) |

`openSettingsAt` comes from `useUIStore` through the state binding, and `captureRuntimeInstance` / `getRuntimeApiBaseUrl` from NSH's `@/lib/runtime-switch`, as in React.

## Fixture notes

`connect-computer-dialog-computer-no-address` has no LAN address and no relay: the computer link then needs the page's own origin, which is loopback in both fixtures (NSH passes `fallbackOrigin` `http://127.0.0.1:3000`; the React reference page is served from localhost), so create shows the `hubNeedsAddress` error. The React fixture tags `-copy`, `-done`, `-kind` and `-transport` as NSH names them. The desktop branches of the LAN hint (the network settings link, the enterprise block) need a desktop shell in React and have no state.

## Needs from other units

- `settings-section` (not written yet): `SettingsChipGroup` (`value`, `options` with `disabled` and `tooltip` as an element, `onChange`, `aria-label`, `className`, `testID`) and `SettingsStackedField` (`label` as text, `info` as an element, `controlClassName`).
- `settings-stacked-panels` (not written yet): `SettingsStackedPanels` with `active` and `panels` as `[key, element]` pairs.
- `jev-access-note` (not written yet): `SettingsInlineLink` with `onClick` and a text child.
- `add-device-fallback-option` (not written yet): `AddDeviceFallbackOption` with `transport`, `hasLanUrl`, `checked`, `onChange`.
