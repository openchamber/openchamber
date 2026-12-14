# project-settings-bits registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectScopeChipFixture } from "./fixtures/project-settings-bits";
```

```tsx
  ["project-settings-bits", ProjectScopeChipFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectScopeChipFixture } from "./project-settings-bits";
```

```ts
  ["project-settings-bits", ProjectScopeChipFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectSettingsBits.tsx": {
      "module": "src/ui/project-settings-bits.tsx",
      "exports": {
        "ProjectScopeChip": "ProjectScopeChip",
        "ProjectSetupUnavailable": "ProjectSetupUnavailable"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No icons.

## packages/nsh/DOCUMENTATION.md

```md
| Project settings bits | `sections/projects/ProjectSettingsBits.tsx` | `src/ui/project-settings-bits.tsx`: `ProjectScopeChip` (Team as an info pill for a shared setup, Only me as a chip for a personal one) and `ProjectSetupUnavailable` (the failed read with Retry, which reloads, or the loading line) | Nothing; `type="button"` has no counterpart |
```

## Lifted props

None.

## Needs from other units

- `settings-cards`: `SettingsCardPill` with React's `tone` and children, `SettingsCardChip` with children, both with `testID`.
- `settings-section`: `SETTINGS_HELPER_CLASS` as the NSH class string of `typography-meta text-muted-foreground`.
