# tunnel-settings registration

### packages/nsh/harness/Harness.tsx

```tsx
import { TunnelSettingsFixture } from "./fixtures/tunnel-settings";
  ["tunnel-settings", TunnelSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { TunnelSettingsFixture } from "./tunnel-settings";
  ["tunnel-settings", TunnelSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/TunnelSettings.tsx": {
      "module": "src/ui/tunnel-settings.tsx",
      "exports": {
        "TunnelSettings": "TunnelSettings"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "checkbox-blank-circle-fill",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_checkbox_blank_circle_fill from "./checkbox-blank-circle-fill.svg";
  "checkbox-blank-circle-fill": icon_checkbox_blank_circle_fill,
```

### packages/nsh/DOCUMENTATION.md

```md
| Tunnel settings | `sections/openchamber/TunnelSettings.tsx` | `src/ui/tunnel-settings.tsx` (`TunnelSettings`): provider and tunnel mode, setup and dependency hints, saved remote presets and masked tokens, a managed local config path, start, renew and stop, QR and connect link, lifetime options and redeemed links | The host supplies the authenticated tunnel operations, settings reads and writes, QR generator and file picker. The server remains the authority for enterprise policy and tunnel permissions. |
```

## Lifted props

- `host` supplies the typed results from the `runtimeFetch` tunnel check, status, provider, start and stop routes and the settings persistence operations. Without an adapter, status is an error and tunnel actions cannot run. On network or HTTP failure, `status` must reject; a successful empty preset list is authoritative. The host validates wire data before giving it to the component. The React retry sequence is owned by the port, including retaining an acknowledged mode across a recovery read and avoiding edits to a list that was never loaded.
- `generateQr` is the result of React's `QRCode.toDataURL` for the live connect URL, with 256 px output and a 2-module margin. Until the promise resolves, or if it fails, the preview shows React's placeholder. The fixture asset encodes an example URL. The host must never fetch the URL or send it to a remote encoder to make a QR code.
- `pickConfigPath` is the selected path from `requestFileAccess`, including the browser file picker fallback. The host returns null on cancellation and preserves the native path where the platform has one. The input validates and saves the result.
- `runtimePort` is the port computed from the active runtime URL or the current page's address after React's fallback. The `localPort` returned by tunnel status still takes precedence.

## Needs from other units

- `settings-section`: setup, connection and lifetime use `SettingsSection`, `SettingsFieldRow`, `SettingsStackedField`, `SettingsGroupTitle`, and `SettingsChipGroup`. The mode group's `testID` prefixes each chip by mode for native probes. Preserve React's chip activation and tooltip behavior.
- `settings-info-hint`: `SettingsInfoHint` carries the saved-token help.
- `jev-access-note`: `SETTINGS_LINK_CLASS` provides the documentation link style.

## Runtime ownership

- Web, Electron desktop, hosted mobile and Capacitor keep their existing React implementation and authenticated routes. VS Code omits this settings page.
- Native Shell receives a server-scoped host explicitly. Its enterprise lock mirrors the server status; the host uses the existing routes, whose enterprise check rejects start requests. Mount a new unit for a different runtime. There is no new listener, direct network capability, policy exception, or route in this unit.

## Controls and scenarios

- Provider, saved tunnel, HTTPS port and lifetime selects use the native select roles and names. Enter or Space opens, arrow keys browse and Escape returns focus to the trigger. Server writes, tunnel start and tunnel stop disable controls according to the React branch.
- Mode chips use native button activation and keep the selected mode pressed. Their tooltip explains the mode on hover or keyboard focus. A failed recovery read keeps presets unavailable; a saved mode survives a status read reporting a different running mode.
- Preset headers are buttons with expanded state. Return or Space toggles them; the row's name stays its label. The empty-list Create button opens the preset form. Token fields are masked and save on blur or explicit activation, with Save unavailable for blank tokens. The local field saves on blur and leaves Start disabled for an invalid extension.
- The connection buttons receive the same labels and busy states as React. Start and Stop retain the selected mode; Copy only writes the live link. The QR and approval fixtures use reserved example domains and never start a real tunnel.
