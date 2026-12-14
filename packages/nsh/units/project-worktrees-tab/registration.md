# project-worktrees-tab registration

### packages/nsh/harness/Harness.tsx

```ts
import { ProjectWorktreesTabFixture } from "./fixtures/project-worktrees-tab";
  ["project-worktrees-tab", ProjectWorktreesTabFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectWorktreesTabFixture } from "./project-worktrees-tab";
  ["project-worktrees-tab", ProjectWorktreesTabFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectWorktreesTab.tsx": {
      "module": "src/ui/project-worktrees-tab.tsx",
      "exports": {
        "ProjectWorktreesTab": "ProjectWorktreesTab"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| project-worktrees-tab | `components/sections/projects/ProjectWorktreesTab.tsx` | `src/ui/project-worktrees-tab.tsx` | Create command, setup and teardown command lists (shared before personal, numbered, skipped in replace mode, shared rows locked when the shared file is invalid, a per-row menu to share, make personal or remove), replace and wait checkboxes, and the manage worktrees link, all through `projectSetupModel` (admitted). React's fragment is one column `View` carrying the test id. The not-a-git-repository section shows when the lifted `checkIsGitRepository` resolves false. Not ported: Escape in a command field reverting the draft (NSH `Input` takes no key handler; Enter and blur commit as in React), and `!font-normal` on Add command is `font-normal`. |
```

## Lifted props

- `checkIsGitRepository`: `checkIsGitRepository` from `lib/gitApi` (not admitted). Absent, the git check never settles and the tab draws as for a repository, as React does while its check is pending.
- `updateProjectSetup`: `updateProjectSetup` from `lib/openchamberConfig` (not admitted). Absent, a write reports failure (error toast) and reloads.
- `saveWorktreeSetupWaitEnabled`: `saveWorktreeSetupWaitEnabled` from `lib/openchamberConfig` (not admitted). Absent, as above.

## Needs from other units

- `settings-section`: `SettingsSection` (`title`, `settingsItem`, `info`, `titleAccessory`, `testID`, children), `SettingsCheckboxRow` (`settingsItem`, `checked`, `onChange`, `label`, `testID`), `SETTINGS_HELPER_CLASS`, `SETTINGS_OPTION_STACK_CLASS` as NSH class strings.
- `settings-cards`: `SettingsCardPill` (`tone`, children).
- `settings-info-hint`: `SettingsInfoHint` (children).
- `project-settings-bits`: `ProjectScopeChip` (`source`), `ProjectSetupUnavailable` (`setupState`).
