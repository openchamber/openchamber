# project-general-tab registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectGeneralTabFixture } from "./fixtures/project-general-tab";
```

```tsx
  ["project-general-tab", ProjectGeneralTabFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectGeneralTabFixture } from "./project-general-tab";
```

```ts
  ["project-general-tab", ProjectGeneralTabFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectGeneralTab.tsx": {
      "module": "src/ui/project-general-tab.tsx",
      "exports": {
        "ProjectGeneralTab": "ProjectGeneralTab"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "shield-check",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_shield_check from "./shield-check.svg";
```

```ts
  "shield-check": icon_shield_check,
```

`src/ui/icons/shield-check.svg` (written by `node tools/icons.mjs`) is committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| ProjectGeneralTab | `packages/ui/src/components/sections/projects/ProjectGeneralTab.tsx` | `src/ui/project-general-tab.tsx` | `form` is typed as the seven fields the tab reads from `useProjectIdentityForm` and `setupState` as `load` and `reload`, which React's full values satisfy. The plans folder saves on blur and on Return (`onSubmit`) where React blurs the field on Enter. `oc-tile` is `bg-surface-muted`; `!font-normal` is `font-normal`. The tab returns its sections as React's fragment; the fixtures wrap them. The module has no React tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `updateProjectSetup`, `updateSharedProjectSetup` | `lib/openchamberConfig.ts` (not admitted) | a save reports failure (React's toast) |
| `ensureSharedSetupTrusted`, `resetSharedSetupTrust` | `lib/sharedTrustConfirmation.ts` (not admitted) | reviewing does nothing; revoking reports failure |
| `vscodeRuntime` | `isVSCodeRuntime()` (`lib/desktop.ts`, not admitted) | `false` |

## Fixture

Every state is its own form and setup: a trusted team file with notes in the repository, a team file waiting for trust, a missing and an invalid team file, loading without a project, a failed load, a narrow frame and right to left. `useConfigStore` (admitted) is left as it starts on both sides, so the model note shows the same.

## Needs from other units

- `settings-section`: `SettingsSection` (`title`, `info`, `settingsItem`, `contentClassName`, `testID`), `SettingsFieldRow`, `SettingsCheckboxRow` (with `testID`), `SETTINGS_HELPER_CLASS`.
- `commands-agent-selector`: `AgentSelector` with React's props.
- `model-selector`: `ModelSelector` with React's props.
- `project-repository-section`: `ProjectRepositorySection` with `projectRef`.
- `project-settings-bits`: `ProjectSetupUnavailable` taking a `setupState` with `load` and `reload`.
