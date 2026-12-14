# desktop-server-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DesktopServerSectionFixture } from "./fixtures/desktop-server-settings";
```

```tsx
  ["desktop-server-settings", DesktopServerSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DesktopServerSectionFixture } from "./desktop-server-settings";
```

```ts
  ["desktop-server-settings", DesktopServerSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/DesktopServerSettings.tsx": {
      "module": "src/ui/desktop-server-settings.tsx",
      "exports": {
        "DesktopServerSection": "DesktopServerSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| DesktopServerSection | `components/sections/openchamber/DesktopServerSettings.tsx` | `src/ui/desktop-server-settings.tsx`: the desktop server section: status line (loading, unavailable, running since a time, restarting with blinking dot and busy dots, not responding) with a colored dot, keep-working checkbox (hidden where unsupported, disabled and explained for AppImage and policy), the launch-at-login slot, restart (only while running) and quit-and-stop buttons, and the failure line | `role="status"` is `accessibilityLiveRegion="polite"` (NSH has no status role). The desktop server actions of `lib/desktopServerService` are lifted props; without them keep-working and restart fail as React's do outside the desktop app (they return `false`), and quit does nothing. `useWaitingBlink` is `waitingBlink` of `src/ui/clock.ts` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `onSetKeepServerRunning?: (enabled) => Promise<boolean>` (default resolves `false`) | `setDesktopKeepServerRunning` (`lib/desktopServerService`) |
| `onRestartServer?: () => Promise<boolean>` (default resolves `false`) | `restartDesktopServer` (`lib/desktopServerService`) |
| `onQuitAndStopServer?: () => Promise<void>` | `quitAndStopDesktopServer` (`lib/desktopServerService`) |

`service` keeps React's shape (`{ status, loaded, refresh }`, the return of `useDesktopServerService`) as the `DesktopServerService` type.

The default pair uses the real browser no-IPC failure state and the native unavailable actions. `case=desktop-server-settings-restarting` supplies a held restart through fixture-only Electron IPC on React and through the native action prop. Both render the waiting state until the real action callback resolves. The native component also unlocks the controls if an injected action or status refresh rejects, so the user can retry. No React test mounts this section.

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SettingsSection` (`settingsItem`, `title`, `info`, `description` as an element, `contentClassName`, children, and a `testID`), `SettingsCheckboxRow` (`settingsItem`, `checked`, `onChange`, `disabled`, `label`, `info`, `ariaLabel`, `description`, and a `testID`) and `SETTINGS_OPTION_STACK_CLASS` as an NSH class. The unit passes React's `contentClassName="space-y-3"` unchanged.
