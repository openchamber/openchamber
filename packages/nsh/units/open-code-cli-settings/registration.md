# open-code-cli-settings registration

## packages/nsh/harness/Harness.tsx

```
import { OpenCodeCliSettingsFixture } from "./fixtures/open-code-cli-settings";
  ["open-code-cli-settings", OpenCodeCliSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { OpenCodeCliSettingsFixture } from "./open-code-cli-settings";
  ["open-code-cli-settings", OpenCodeCliSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/OpenCodeCliSettings.tsx": {
      "module": "src/ui/open-code-cli-settings.tsx",
      "exports": {
        "OpenCodeCliSettings": "OpenCodeCliSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| OpenCodeCliSettings | `components/sections/openchamber/OpenCodeCliSettings.tsx` | `src/ui/open-code-cli-settings.tsx` | Desktop settings are read and written through `lib/persistence` and the update-notification toggle goes through `useUIStore`, as React. The enterprise-pinned binary, the shared-service connection probe, the desktop shell check and file picker, the OpenCode configuration reload, the restart with feedback and the shared service's restart command are lifted props. The browse button's `title` is not ported (it carries an accessibility label). `!font-normal` is `font-normal`. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `pinnedBinary` | `useEnterprisePolicyStore((s) => s.opencodeBinary)` of `stores/useEnterprisePolicyStore`; absent: `null`, not pinned |
| `connectedToSharedService` | `useSharedOpenCodeService(refreshKey)` of `hooks/useSharedOpenCodeService`, called with the refresh key that grows after each save, restart or switch; absent: not connected |
| `isDesktopShell`, `requestFileAccess` | `isDesktopShell()` and `requestFileAccess()` of `lib/desktop`; absent: not the desktop shell, browse disabled |
| `reloadOpenCodeConfiguration` | `reloadOpenCodeConfiguration` of `stores/useAgentsStore`; its error with `requiresManualRestart` shows the manual-restart warning |
| `restartOpenCode` | `restartOpenCodeWithFeedback(t)` of `lib/restartOpenCode` |
| `sharedServiceRestartCommand` | `SHARED_SERVICE_RESTART_COMMAND` of `lib/sharedOpenCodeService` (`opencode service restart`) |

## Needs from other units

- `settings-section` (not written yet): `SettingsSection` (`title`), `SettingsFieldRow` (`settingsItem`, `label`, `info`, `description`, `alignEnd`, `controlClassName`, children), `SettingsInset` (`className`), `SettingsCheckboxRow` (`settingsItem`, `checked`, `onChange`, `disabled`, `label`, `info`, `ariaLabel`), `SETTINGS_ICON_BUTTON_CLASS`, `SETTINGS_OPTION_STACK_CLASS`, with React's prop names.
- `external-open-code-plugin-banner` (not written yet): `ExternalOpenCodePluginBanner` with `refreshKey`.

## Fixture notes

`OpenCodeCliSettings` takes no props in React, so the three states (base, narrow, right to left) draw the same content.
