## `packages/nsh/harness/Harness.tsx`

```tsx
import { GitSettingsFixture, gitSettingsFixtures } from "./fixtures/git-settings";
  ["git-settings", GitSettingsFixture],
  ...gitSettingsFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { GitSettingsFixture, gitSettingsFixtures } from "./git-settings";
  ["git-settings", GitSettingsFixture],
  ...gitSettingsFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/GitSettings.tsx": {
      "module": "src/ui/git-settings.tsx",
      "exports": {
        "GitSettings": "GitSettings"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Git Settings | `packages/ui/src/components/sections/openchamber/GitSettings.tsx` | `src/ui/git-settings.tsx`: Git changes layout, Gitmoji, and gitignored-file visibility | The gitignored-file preference and its setter come from the caller until `lib/filesViewShowGitignored` is admitted. No adjacent React tests. |
```

## Lifted props

- `showGitignored` is the current boolean from `@/lib/filesViewShowGitignored`'s `useFilesViewShowGitignored`. Its default is `false`.
- `setFilesViewShowGitignored` is the setter from the same module. The owner updates the live value and saves it; if absent, pressing the row leaves the default value unchanged.

The Gitmoji and layout preferences use the admitted config store, UI store, and persistence module. A missing field or failed read keeps the current store value. The section mounts after the read settles, and a failed save keeps the optimistic value on this page as in React.

## Needs from other units

`settings-section` (W5) supplies the five primitives and `SETTINGS_OPTION_STACK_CLASS` (6 pt vertical gap). `testID` tags the section, control group, radio group, and each row. `controlTestID` on `SettingsRadioOption` and `SettingsCheckboxRow` tags the focusable indicator for the matching browser control. The row and indicator each have their own tab stop, and pressing the indicator must not activate its row. Radio rows and dots accept Enter and Space; arrow keys do not change selection. Checkbox rows accept Enter and Space; their boxes accept Space. The shared controls own hover, focus and pressed styling.

## Fixture entry points

`git-settings` renders the default, narrow, and mirrored frames together. The fixture aliases named by `gitSettingsCases` render the other states individually on both sides. The settings stores and persistence cache are singletons, so different saved values and pending or failed reads need separate fixture entries. Interaction `from` values select the matching frame or alias.

No mounted control in React is disabled. A pending read has no controls, and a selected radio leaves the preference unchanged. A failed read and an empty response both reveal the section with its current settings. The narrow French fixture uses the same translated labels as the app and wraps its longest label.
