# environment-variables-settings registration

### packages/nsh/harness/Harness.tsx

```tsx
import { EnvironmentVariablesSettingsFixture } from "./fixtures/environment-variables-settings";
  ["environment-variables-settings", EnvironmentVariablesSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { EnvironmentVariablesSettingsFixture } from "./environment-variables-settings";
  ["environment-variables-settings", EnvironmentVariablesSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/EnvironmentVariablesSettings.tsx": {
      "module": "src/ui/environment-variables-settings.tsx",
      "exports": {
        "EnvironmentVariablesSettings": "EnvironmentVariablesSettings"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Environment variables settings | `sections/openchamber/EnvironmentVariablesSettings.tsx` | `src/ui/environment-variables-settings.tsx`: the user environment section (enterprise note, the load failure, the variables editor and saved secrets disabled until loaded, the restart note with Restart OpenCode after a variable changed, the shared-service note), saves reported through `reportSettingsSaveState` and a failure toast | Reading and writing the environment, restarting OpenCode, the shared-service flag and enterprise mode are the host's: lifted props; React's fixture answers `/api/environment` itself |
```

## Lifted props

- `fetchEnvironment`, `updateEnvironment` stand for `fetchUserEnvironment`, `updateUserEnvironment` (`lib/environmentApi.ts`). Absent: the section stays loading, and a save fails with the toast.
- `restartOpenCode` stands for `restartOpenCodeWithFeedback(t)` (`lib/restartOpenCode.ts`). Absent: nothing restarts.
- `connectedToSharedService` stands for `useSharedOpenCodeService()` (`hooks/useSharedOpenCodeService.ts`); `enterpriseMode` for `useEnterpriseMode()` (`stores/useEnterprisePolicyStore.ts`). Absent: false.

## Needs from other units

- `settings-section` (W5): `SettingsSection` (`title`, `info`, `settingsItem`, children) and `SETTINGS_HELPER_CLASS`.
- `environment-variables-editor` (`names`, `disabled`, `onSet`, `onRemove`) and `saved-secrets-list` (`names`, `disabled`, `onRemove`).
