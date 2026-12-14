# tracker-project-mapping registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TrackerProjectMappingFixture } from "./fixtures/tracker-project-mapping";
```

```tsx
  ["tracker-project-mapping", TrackerProjectMappingFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TrackerProjectMappingFixture } from "./tracker-project-mapping";
```

```ts
  ["tracker-project-mapping", TrackerProjectMappingFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/integrations/TrackerProjectMapping.tsx": {
      "module": "src/ui/tracker-project-mapping.tsx",
      "exports": {
        "TrackerProjectMapping": "TrackerProjectMapping"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| TrackerProjectMapping | `components/sections/integrations/TrackerProjectMapping.tsx` | `src/ui/tracker-project-mapping.tsx`: an issue tracker's default project and per-container project selects (project containers only; label `key · name`; a mapped path that is no longer a project stays as an option; Use default / None), the empty projects, empty containers and load failure notes; each choice saves the whole mapping and reports saving, saved or error | `trackers` is typed `Pick<TrackerAPI, "mappingGet" \| "mappingSet">`, the two calls the component makes; a full `TrackerAPI` still fits. The project list and the settings save state are lifted props. React's `t(key)` without parameters is `template(key)` here, so a copy key with a parameter shows it unfilled as React does. The fixture's no-projects state is a page parameter (`host.params.projects` / `?projects=none`), since React reads the projects from one global store |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `projects?: { id, path, label? }[]` (default `[]`) | `useProjectsInSidebarOrder(useProjectsStore(state => state.projects))` (`components/session/sidebar/list/useProjectsInSidebarOrder`, `stores/useProjectsStore`) |
| `onSaveStateChange?: ("saving" \| "saved" \| "error") => void` | `reportSettingsSaveState` (`lib/persistence`) |

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SettingsFieldRow` (`label`, `info`, `settingsItem`, children), `SettingsControlGroup` (`title`, `info`, children), `SETTINGS_FIELDS_STACK_CLASS` and `SETTINGS_SELECT_ROW_TRIGGER_CLASS` as NSH classes.
