# desktop-network-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DesktopNetworkSettingsFixture } from "./fixtures/desktop-network-settings";
```

```tsx
  ["desktop-network-settings", DesktopNetworkSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DesktopNetworkSettingsFixture } from "./desktop-network-settings";
```

```ts
  ["desktop-network-settings", DesktopNetworkSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/DesktopNetworkSettings.tsx": {
      "module": "src/ui/desktop-network-settings.tsx",
      "exports": {
        "DesktopNetworkSettings": "DesktopNetworkSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Desktop network settings | `sections/openchamber/DesktopNetworkSettings.tsx` | `src/ui/desktop-network-settings.tsx`: the saved settings read once, the desktop UI password (replace, remove), LAN access (off when the password is removed, asking for one when turned on without it, blocked by enterprise policy), the LAN address to open now or after restart, the network restart draft, Save + restart with its errors | The password field is not masked and has no `required` (the landed `Input` has neither; `aria-invalid` is `invalid`); the field label is plain text instead of a `<label htmlFor>`; the port comes from the runtime API base URL only (NSH has no `window.location`). The React fixture runs it as the local desktop (Electron globals, the settings read answered in the page), so its states share one saved-settings snapshot and one restart-draft store; the variations are interactions |
```

## Lifted props

- `isLocalDesktop?: boolean` stands for `lib/desktop` (`isDesktopShell() && isDesktopLocalOriginActive()`). Absent, it is not the local desktop and the section draws nothing, as React off the desktop.
- `getDesktopLanAddress?: () => Promise<string | null>` and `restartDesktopApp?: () => Promise<boolean>` stand for `lib/desktop`'s functions. Absent, no address and the restart fails (React off the desktop).
- `networkAccessBlocked?: boolean` stands for `stores/useEnterprisePolicyStore` (`networkAccessBlocked`). Absent, not blocked.
- `setRestartDraft?`, `hasPendingRestart?`, `saveDesktopRestartDrafts?` stand for `sections/openchamber/desktopRestartDrafts` (`useDesktopRestartDrafts` and `saveDesktopRestartDrafts`). Absent, the unit keeps its own network draft, counts it as the pending restart, and saves it through `updateDesktopSettings` (`@/lib/persistence`, admitted).
- `loadDesktopSettings?: () => Promise<DesktopSettings | null>` defaults to `@/lib/persistence`'s (admitted); the prop lets a fixture answer the read.

## Needs from other units

- `input` (`src/ui/input/input.tsx`): a password mode and `required`.
- `settings-section`: `SettingsSection` (`title`, `contentClass`, `testID`), `SettingsStackedField` (`label` as text, `info`, `settingsItem`, `testID`, children), `SettingsCheckboxRow` (`checked`, `onChange`, `disabled`, `label`, `info`, `description` as an element, `ariaLabel`, `settingsItem`, `testID`; role button with `pressed`).

## Fixture cases

- Open either fixture with `case=desktop-network-settings-enterprise`, `case=desktop-network-settings-missing-password`, or `case=desktop-network-settings-load-failed`. The React fixture supplies the same settings through its actual settings read that the native fixture supplies through `loadDesktopSettings`.
- The settings and restart calls in the reference are fixture-only. The restart stays pending to capture the saving state without restarting a process. The native fixture only records whether the submitted password matches the synthetic test input.
- No React test mounts this section. The native tests cover layout with required React nodes, keyboard activation, disabled Save and LAN controls, and the drafts sent to persistence.
