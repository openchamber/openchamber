# project-environment-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectEnvironmentSectionFixture } from "./fixtures/project-environment-section";
```

```tsx
  ["project-environment-section", ProjectEnvironmentSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectEnvironmentSectionFixture } from "./project-environment-section";
```

```ts
  ["project-environment-section", ProjectEnvironmentSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectEnvironmentSection.tsx": {
      "module": "src/ui/project-environment-section.tsx",
      "exports": {
        "ProjectEnvironmentSection": "ProjectEnvironmentSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Project environment section | `sections/projects/ProjectEnvironmentSection.tsx` | `src/ui/project-environment-section.tsx`: the project's variables read once (loading, failed), the variables editor, the environment command with Save (trimmed, then run) or Run again and the last run's status (applied, timeout, unrecognized output, spawn, too large, exit code, stopped), the agents switch (hidden in enterprise mode), the saved secrets, save state and toasts | The command field submits on Return through the `Input`'s `onSubmit` (NSH has no `<form>`); `font-mono text-xs` goes to the text inside the field (`inputClass`) |
```

## Lifted props

- `environmentApi?: Pick<typeof EnvironmentApi, "fetchProjectEnvironment" | "reloadProjectEnvironment" | "updateProjectEnvironment">` stands for `lib/environmentApi`. Absent, every request fails: the section says it could not read the variables.
- `enterpriseMode?: boolean` stands for `stores/useEnterprisePolicyStore` (`useEnterpriseMode`). Absent, not enterprise.
- `projectRef` is typed `{ id: string; path: string }`, the shape of `lib/openchamberConfig`'s `ProjectRef`.

## Needs from other units

- `environment-variables-editor`: `EnvironmentVariablesEditor` (`names`, `disabled`, `onSet`, `onRemove`, `testID`).
- `saved-secrets-list`: `SavedSecretsList` (`names`, `disabled`, `onRemove`, `testID`).
- `settings-section`: `SettingsSection` (`title`, `info`, `settingsItem`, `testID`, children), `SettingsCheckboxRow` (`checked`, `onChange`, `label`, `description`, `disabled`, `testID`; role button with `pressed`), `SETTINGS_FIELD_LABEL_CLASS`, `SETTINGS_HELPER_CLASS`.
- `settings-info-hint`: `SettingsInfoHint` with text children and `testID`.
