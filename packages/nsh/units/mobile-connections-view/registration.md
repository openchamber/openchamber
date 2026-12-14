# Mobile connections view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileConnectionsViewFixture, mobileConnectionsViewFixtures } from "./fixtures/mobile-connections-view";
  ["mobile-connections-view", MobileConnectionsViewFixture],
  ...mobileConnectionsViewFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileConnectionsViewFixture, mobileConnectionsViewFixtures } from "./mobile-connections-view";
  ["mobile-connections-view", MobileConnectionsViewFixture],
  ...mobileConnectionsViewFixtures,
```

## packages/nsh/ui-units.json

```json
    "apps/MobileConnectionsView.tsx": {
      "module": "src/ui/mobile-connections-view.tsx",
      "exports": {
        "MobileConnectionsView": "MobileConnectionsView"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "cloud-off",
  "edit",
  "link",
  "lock",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_cloud_off from "./cloud-off.svg";
import icon_edit from "./edit.svg";
import icon_link from "./link.svg";
import icon_lock from "./lock.svg";
  "cloud-off": icon_cloud_off,
  "edit": icon_edit,
  "link": icon_link,
  "lock": icon_lock,
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile connections view | `apps/MobileConnectionsView.tsx` | `src/ui/mobile-connections-view.tsx`: welcome, saved connections, machine actions, credentials, pairing and QR sheets | The host owns connection operations, persistence and camera access. |
```

## Lifted props

- `connection` is the result of `useMobileConnection(onConnected)`, wired by the host to call `onConnected` after a successful connection. The absent model shows a first run with no saved records, no error and no pending password.
- `savedIds` is the set computed from instance IDs and `pushServerIdOf`. `activeConnectionId` is the matching ID from `isActiveRuntimeConnection`. Both default to empty. `displayAddresses` and `pendingAddress` are the display strings from `connectionDisplayUrl`. The relay-only label comes from the existing locale key.
- `editFields` combines `loadMobileConnectionHeaders` and `createMobileHeaderDrafts`; the native form receives the initial URL, existing token and header drafts. Without it the view only has the connection's display address and inline token. Never omit the loader when editing configured headers.
- `buildHeaderValues` is the header editor's serialization from `mobileRequestHeaders`. An entered header without the serializer stops the submission. The host retains the header validation and origin rules.
- `relayActive` is the result of `isRelayModeActive`. `scanConnectionQr` wraps the runtime scanner; absence means `isQrScanSupported` is false. `scanBlinkClass` supplies the current `useWaitingBlink` result.
- `forgetPushToken` is `forgetPushTokenForConnection`; the native view waits for it before removing the connection. The caller handles the navigation callback after removal of the current or last connection.

## Needs from other units

- `mobile-sheet-list` takes a string label and an inline string `meta`. This uses those props for the secondary connection rows. Exact React layout needs a stacked label/metadata slot with the connection spinner in the trailing metadata slot.
- `mobile-connection-debug-panel`, `mobile-machine-list`, `mobile-connection-headers`, `mobile-connection-heartbeat` and `mobile-qr-scanner-overlay` own their respective controls. The same exported names and React props are used here.

Press or keyboard activation opens manual setup, starts scanning, connects, opens the actions sheet, edits, or requests deletion. The delete action changes its name to the selected connection's confirmation; the second activation removes it. Escape and focus restoration belong to the shared sheet. The native password field takes focus automatically, masks input, and submits through the same unlock action as the button. The welcome logo and the current card in instances open diagnostics after a 700 ms long press. The interaction format has no long-press step.
