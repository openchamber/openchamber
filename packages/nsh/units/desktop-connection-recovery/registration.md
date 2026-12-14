# Registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { DesktopConnectionRecoveryFixture } from "./fixtures/desktop-connection-recovery";
  ["desktop-connection-recovery", DesktopConnectionRecoveryFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DesktopConnectionRecoveryFixture } from "./desktop-connection-recovery";
  ["desktop-connection-recovery", DesktopConnectionRecoveryFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/onboarding/DesktopConnectionRecovery.tsx": {
      "module": "src/ui/desktop-connection-recovery.tsx",
      "exports": {
        "DesktopConnectionRecovery": "DesktopConnectionRecovery"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "download",
  "loader",
  "macbook",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_download from "./download.svg";
import icon_loader from "./loader.svg";
import icon_macbook from "./macbook.svg";
  "download": icon_download,
  "loader": icon_loader,
  "macbook": icon_macbook,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Desktop connection recovery | `packages/ui/src/components/onboarding/DesktopConnectionRecovery.tsx` | `src/ui/desktop-connection-recovery.tsx`: recovery variants, retry and connection actions, and server update states | Host label and address sanitization stay with the desktop caller; the unit takes display-safe values and omits the address if they are absent. |
```

## Lifted props

- `descriptionHost?: string` supplies the display-safe host from `components/onboarding/desktopRecoveryConfig.ts` (`descriptionParams.host`). The desktop caller chooses and redacts the trimmed label or the address. When omitted, the unit uses the safe address if the label is absent, or React's localized placeholder.
- `redactedHostUrl?: string` supplies `redactSensitiveUrl(hostUrl)` from `lib/desktopHosts.ts`. The unit omits the address panel if there is no display-safe value. It never prints raw `hostUrl` or `hostLabel`.

## Fixture

Capture the full matrix at 1280×2400. The `case=desktop-connection-recovery-rtl` fixture loads Arabic before showing the RTL frame on both renderers. The default matrix keeps English copy and includes a long Arabic host name. Retry and update change the fixture's controlled props; the connection-choice callbacks leave screen navigation to the caller.
